// Floating Sidebar Menu — Shadow DOM, theme-aware, sticky across re-renders
(function () {
  class ChatGPTFloatingMenu {
    constructor() {
      this.hostId = "cgpt-floatbar-host";
      this.root = null;
      this._removalObserver = null;
      this._heartbeat = null;
      this.isHidden = false;
      this.suppressShow = false;
      this.init();
    }

    init() {
      this.setupSelectionMenu();
      this.createUIInShadow();
      this.observeForRemoval();
      this.listenForTOCClose();
      this.listenForTOCEvents();
      this.listenForTheme();
      this.listenForPinUpdates();
      this.listenForFlowDocEvents();
      this.applyTheme(this.detectDarkMode());
      this.checkInitialState();
      this.setupTextSelectionMenu();
      // Initialize Notion dialogs for saved notes export
      this.initializeNotionDialogs();
      this.injectGlobalStyles();
    }

    injectGlobalStyles() {
      const style = document.createElement('style');
      style.id = 'cgpt-global-overrides';
      style.textContent = `
        /* Ensure ChatGPT/Radix popovers (Attach menu, Model switcher) appear above Visual Canvas (z=21000) */
        [data-radix-popper-content-wrapper], 
        [role="menu"],
        .popover {
          z-index: 2147483647 !important;
        }
      `;
      document.head.appendChild(style);
    }

    listenForFlowDocEvents() {
        document.addEventListener('cgpt-send-to-flow-doc', (e) => {
            const { text, html } = e.detail;
            if (!html && !text) return;

            // Get CID
            const m = window.location.href.match(/\/c\/([a-z0-9-]{36})/);
            const cid = m ? m[1] : 'default-chat';
            const storageKey = `cgpt-writing-${cid}`;

            chrome.storage.local.get([storageKey], (res) => {
                const data = res[storageKey] || {};
                let content = data.content || '';
                
                // Append logic
                // If content is empty or placeholder, start fresh
                if (!content || content.includes('Press "/ + format"')) {
                    content = '';
                }
                
                // Use HTML to preserve format
                // Wrap in a div to ensure separation and styling context
                const blockToAdd = html || text.replace(/\n/g, '<br>');
                const newBlock = `<div class="cgpt-imported-block" style="margin-top: 12px;">${blockToAdd}</div>`;
                content += newBlock;

                const newData = {
                    title: data.title || 'Untitled',
                    content: content
                };

                chrome.storage.local.set({ [storageKey]: newData }, () => {
                   // If panel is open, update it
                   if (this.isWritingMode) {
                       // Update properties
                       this.writingContent = content;
                       const editor = document.querySelector('#cgpt-writing-panel div[contenteditable="true"]:not([placeholder])');
                       if (editor) {
                           // If editor is focused, we might want to insert at cursor? 
                           // But simplifies to append for now.
                           // Actually, overwriting innerHTML while user types is bad. But this is triggered by user click on a message, so likely they are not typing in the doc simultaneously.
                           editor.innerHTML = content;
                           // Scroll to bottom
                           const container = editor.parentElement; // content wrapper
                           if(container) container.scrollTop = container.scrollHeight;
                       }
                   } else {
                       // Open it
                       this.toggleWritingMode();
                       // toggleWritingMode reads storage, so it will see the new content
                   }
                });
            });
        });
        
        // Listen for export content events (from edit mode)
        document.addEventListener('cgpt-export-content', (e) => {
            const { text, html } = e.detail;
            if (!html && !text) return;
            
            // Show export menu with options
            this.showQuickExportMenu(text, html);
        });
    }

    showQuickExportMenu(text, html) {
        const isDark = document.documentElement.classList.contains('dark');
        const self = this;
        
        // Remove existing menu if any
        const existing = document.querySelector('.cgpt-quick-export-menu');
        if (existing) existing.remove();
        
        const menu = document.createElement('div');
        menu.className = 'cgpt-quick-export-menu';
        menu.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: ${isDark ? '#2d2d30' : '#fff'};
            border: 1px solid ${isDark ? '#444' : '#ddd'};
            border-radius: 12px;
            padding: 16px;
            z-index: 2147483647;
            box-shadow: 0 10px 40px rgba(0,0,0,0.3);
            min-width: 200px;
        `;
        
        menu.innerHTML = `
            <div style="font-size: 14px; font-weight: 600; margin-bottom: 12px; color: ${isDark ? '#eee' : '#333'};">Export to</div>
            <button class="cgpt-export-notion" style="width: 100%; padding: 10px; margin-bottom: 8px; background: ${isDark ? '#3a3a3a' : '#f5f5f5'}; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; display: flex; align-items: center; gap: 8px; color: ${isDark ? '#eee' : '#333'};">
                <span style="font-size: 16px;">📓</span> Notion
            </button>
            <button class="cgpt-export-gdocs" style="width: 100%; padding: 10px; margin-bottom: 8px; background: ${isDark ? '#3a3a3a' : '#f5f5f5'}; border: none; border-radius: 6px; cursor: pointer; font-size: 13px; display: flex; align-items: center; gap: 8px; color: ${isDark ? '#eee' : '#333'};">
                <span style="font-size: 16px;">📄</span> Google Docs
            </button>
            <button class="cgpt-export-cancel" style="width: 100%; padding: 8px; background: none; border: none; color: ${isDark ? '#888' : '#666'}; cursor: pointer; font-size: 12px;">Cancel</button>
        `;
        
        document.body.appendChild(menu);
        
        // Notion export - reuse Flow Doc's exact popup dialog
        menu.querySelector('.cgpt-export-notion').onclick = () => {
            menu.remove();
            // Set writingContent and writingTitle for the global build function
            this.writingTitle = 'Edited Message';
            this.writingContent = html || text.replace(/\n/g, '<br>');
            
            // Use Flow Doc's exposed dialogs
            chrome.storage.local.get(['navgpt_notion_token', 'navgpt_notion_workspace'], (result) => {
                const token = result.navgpt_notion_token;
                if (!token) {
                    // Show Flow Doc's connect dialog
                    if (window.showWritingNotionConnectDialog) {
                        window.showWritingNotionConnectDialog();
                    } else {
                        alert('Please open Flow Doc first to connect Notion.');
                    }
                } else {
                    // Show Flow Doc's page select dialog
                    if (window.showWritingNotionPageSelectDialog) {
                        window.showWritingNotionPageSelectDialog(token, result.navgpt_notion_workspace || 'Notion');
                    } else {
                        alert('Please open Flow Doc first to export to Notion.');
                    }
                }
            });
        };
        
        // Google Docs export - reuse Flow Doc's exact popup dialog
        menu.querySelector('.cgpt-export-gdocs').onclick = () => {
            menu.remove();
            // Set writingContent and writingTitle for the dialog to use
            this.writingTitle = 'Edited Message';
            this.writingContent = html || text.replace(/\n/g, '<br>');
            
            // Use Flow Doc's exposed dialogs
            chrome.storage.local.get(['navgpt_google_token'], (res) => {
                if (res.navgpt_google_token) {
                    // Show Flow Doc's Google Docs select dialog
                    if (window.showWritingGoogleDocsSelectDialog) {
                        window.showWritingGoogleDocsSelectDialog(res.navgpt_google_token);
                    } else {
                        alert('Please open Flow Doc first to export to Google Docs.');
                    }
                } else {
                    // Show Flow Doc's connect dialog
                    if (window.showWritingGoogleDocsConnectDialog) {
                        window.showWritingGoogleDocsConnectDialog();
                    } else {
                        alert('Please open Flow Doc first to connect Google Docs.');
                    }
                }
            });
        };
        
        // Cancel
        menu.querySelector('.cgpt-export-cancel').onclick = () => menu.remove();
        
        // Close on click outside
        setTimeout(() => {
            document.addEventListener('click', function closeMenu(e) {
                if (!menu.contains(e.target)) {
                    menu.remove();
                    document.removeEventListener('click', closeMenu);
                }
            });
        }, 100);
    }

    triggerNotionExportForContent(html, text) {
        // Build Notion blocks from HTML content
        const temp = document.createElement('div');
        temp.innerHTML = html || text.replace(/\n/g, '<br>');
        
        const blocks = [];
        
        // Simple parseRichText for inline formatting
        const parseRichText = (node) => {
            const result = [];
            const traverse = (n, style = {}) => {
                if (n.nodeType === 3) {
                    let t = n.textContent.replace(/\s+/g, ' ');
                    if (t) {
                        result.push({
                            type: 'text',
                            text: { content: t },
                            annotations: {
                                bold: style.bold || false,
                                italic: style.italic || false,
                                code: style.code || false,
                                strikethrough: false,
                                underline: false,
                                color: 'default'
                            }
                        });
                    }
                } else if (n.nodeType === 1) {
                    const newStyle = { ...style };
                    const tag = n.tagName.toLowerCase();
                    if (tag === 'b' || tag === 'strong') newStyle.bold = true;
                    if (tag === 'i' || tag === 'em') newStyle.italic = true;
                    if (tag === 'code') newStyle.code = true;
                    n.childNodes.forEach(c => traverse(c, newStyle));
                }
            };
            traverse(node);
            if (result.length === 0) result.push({ type: 'text', text: { content: '' } });
            return result;
        };
        
        // Process nodes into blocks
        const processNode = (node) => {
            if (node.nodeType === 3) {
                const t = node.textContent.trim();
                if (t) {
                    blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: t } }] } });
                }
                return;
            }
            if (node.nodeType !== 1) return;
            
            const tag = node.tagName.toLowerCase();
            
            if (['div', 'span', 'section'].includes(tag)) {
                node.childNodes.forEach(c => processNode(c));
                return;
            }
            
            if (tag === 'h1') blocks.push({ object: 'block', type: 'heading_1', heading_1: { rich_text: parseRichText(node) } });
            else if (tag === 'h2') blocks.push({ object: 'block', type: 'heading_2', heading_2: { rich_text: parseRichText(node) } });
            else if (tag === 'h3') blocks.push({ object: 'block', type: 'heading_3', heading_3: { rich_text: parseRichText(node) } });
            else if (tag === 'p') {
                const t = node.textContent.trim();
                if (t) blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: parseRichText(node) } });
            }
            else if (tag === 'ul' || tag === 'ol') {
                const type = tag === 'ul' ? 'bulleted_list_item' : 'numbered_list_item';
                node.querySelectorAll('li').forEach(li => {
                    blocks.push({ object: 'block', type, [type]: { rich_text: parseRichText(li) } });
                });
            }
            else if (tag === 'pre') {
                blocks.push({ object: 'block', type: 'code', code: { rich_text: parseRichText(node), language: 'plain text' } });
            }
            else if (tag === 'blockquote') {
                blocks.push({ object: 'block', type: 'quote', quote: { rich_text: parseRichText(node) } });
            }
            else {
                const t = node.textContent.trim();
                if (t) blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: parseRichText(node) } });
            }
        };
        
        temp.childNodes.forEach(n => processNode(n));
        
        if (blocks.length === 0) {
            blocks.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: text || '' } }] } });
        }
        
        // Now show Notion page select dialog
        this.showNotionPageSelectForBlocks(blocks);
    }

    showNotionPageSelectForBlocks(blocks) {
        const isDark = document.documentElement.classList.contains('dark');
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:2147483647; width:400px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; display:flex; flex-direction:column; max-height:70vh; color:${isDark ? '#eee' : '#333'};`;
        
        dialog.innerHTML = `
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
                <span style="font-size:16px; font-weight:600;">Export to Notion</span>
                <button id="cgpt-notion-exp-close" style="background:none; border:none; cursor:pointer; font-size:20px; color:inherit;">&times;</button>
            </div>
            <div id="cgpt-notion-exp-list" style="flex:1; overflow-y:auto; min-height:150px; max-height:300px; margin-bottom:16px;">
                <div style="padding:20px; text-align:center;">Loading pages...</div>
            </div>
            <button id="cgpt-notion-exp-btn" disabled style="padding:10px; background:${isDark ? '#444' : '#eee'}; color:${isDark ? '#888' : '#999'}; border:none; border-radius:6px; font-weight:500; cursor:not-allowed;">Select a page</button>
        `;
        
        document.body.appendChild(dialog);
        
        const list = dialog.querySelector('#cgpt-notion-exp-list');
        const exportBtn = dialog.querySelector('#cgpt-notion-exp-btn');
        let selectedPageId = null;
        
        dialog.querySelector('#cgpt-notion-exp-close').onclick = () => dialog.remove();
        
        chrome.storage.local.get(['navgpt_notion_token'], (result) => {
            const token = result.navgpt_notion_token;
            chrome.runtime.sendMessage({ action: 'notion_search', token, query: '' }, (res) => {
                if (res && res.success && res.data) {
                    list.innerHTML = '';
                    res.data.forEach(page => {
                        const title = page.title || 'Untitled';
                        const icon = page.icon?.emoji || '📄';
                        const item = document.createElement('div');
                        item.style.cssText = `padding:10px; border-radius:6px; cursor:pointer; margin-bottom:4px; background:${isDark ? '#3a3a3a' : '#f5f5f5'}; font-size:13px; display:flex; align-items:center; gap:8px;`;
                        item.innerHTML = `<span>${icon}</span><span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${title}</span>`;
                        item.onclick = () => {
                            list.querySelectorAll('div').forEach(d => { d.style.background = isDark ? '#3a3a3a' : '#f5f5f5'; d.style.color = ''; });
                            item.style.background = '#3b82f6';
                            item.style.color = '#fff';
                            selectedPageId = page.id;
                            exportBtn.disabled = false;
                            exportBtn.style.background = '#10a37f';
                            exportBtn.style.color = '#fff';
                            exportBtn.style.cursor = 'pointer';
                            exportBtn.textContent = 'Export';
                        };
                        list.appendChild(item);
                    });
                    if (res.data.length === 0) {
                        list.innerHTML = '<div style="padding:20px; text-align:center; color:#888;">No pages found</div>';
                    }
                } else {
                    list.innerHTML = '<div style="padding:20px; text-align:center; color:#f66;">Error loading pages</div>';
                }
            });
        });
        
        exportBtn.onclick = () => {
            if (!selectedPageId) return;
            exportBtn.textContent = 'Exporting...';
            exportBtn.disabled = true;
            
            chrome.storage.local.get(['navgpt_notion_token'], (result) => {
                chrome.runtime.sendMessage({ 
                    action: 'notion_append', 
                    token: result.navgpt_notion_token, 
                    blockId: selectedPageId, 
                    children: blocks 
                }, (res) => {
                    if (res && res.success) {
                        dialog.remove();
                        this.showToast('Exported to Notion!');
                    } else {
                        alert('Export failed: ' + (res?.error || 'Unknown'));
                        exportBtn.textContent = 'Export';
                        exportBtn.disabled = false;
                    }
                });
            });
        };
    }

    // ---------- Shadow host & UI ----------
    ensureHost() {
      let host = document.getElementById(this.hostId);
      if (!host) {
        host = document.createElement("div");
        host.id = this.hostId;
        // Mount on <html> so React body remounts can’t wipe it
        document.documentElement.appendChild(host);
      }
      // Ensure host has high z-index to sit above visual overlay (20000)
      host.style.position = 'absolute';
      host.style.zIndex = '21002';
      host.style.top = '0';
      host.style.left = '0';
      host.style.width = '0';
      host.style.height = '0';
      
      if (!host.shadowRoot) host.attachShadow({ mode: "open" });
      this.root = host.shadowRoot;
      return this.root;
    }

    createUIInShadow() {
      const root = this.ensureHost();
      if (root.getElementById("cgpt-floatbar")) return; // already built

      // Load CSS from external file
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = chrome.runtime.getURL("floating_menu.css");
      link.type = "text/css";

      // Build UI (icons only, with tooltips)
      const wrap = document.createElement("div");
      wrap.id = "cgpt-floatbar";
      wrap.setAttribute("role", "toolbar");
      wrap.setAttribute("aria-orientation", "vertical");

      const btn = (id, tip, svg) => `
        <button class="btn" id="cgpt-btn-${id}" data-tip="${tip}" aria-label="${tip}" tabindex="0">
          ${svg}
        </button>
      `;

      // Line icons (Feather/Lucide style)
      
      // Chat Outline -> List
      const svgBullet = `
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="8" y1="6" x2="21" y2="6"></line>
          <line x1="8" y1="12" x2="21" y2="12"></line>
          <line x1="8" y1="18" x2="21" y2="18"></line>
          <line x1="3" y1="6" x2="3.01" y2="6"></line>
          <line x1="3" y1="12" x2="3.01" y2="12"></line>
          <line x1="3" y1="18" x2="3.01" y2="18"></line>
        </svg>`;
      
      // Saved Notes -> Bookmark
      const svgNote = `
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
        </svg>`;
      
      // Chat History -> Clock
      const svgChats = `
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
        </svg>`;
        
      // Visual Canvas -> Whiteboard
      const svgVisual = `
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="14" rx="2"></rect>
          <path d="M8 21h8"></path>
          <path d="M12 18v3"></path>
        </svg>`;
      
      // Chat Manager -> Folder
      const svgFolder = `
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
        </svg>`;
      // Writing Doc -> Doc Write
      const svgWriting = `
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"></path>
          <path d="M14 2v6h6"></path>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <line x1="10" y1="9" x2="8" y2="9"></line>
        </svg>`;

      // Order: Visual Canvas, Saved Notes, Chat Manager, Chat History, Writing Doc, Chat Outline
      wrap.innerHTML =
        btn("visual", "Flow Board", svgVisual) +
        btn("writing", "Flow Doc", svgWriting) +
        btn("notes", "Saved Notes", svgNote) +
        btn("outline", "Chat Flow", svgBullet) +
        btn("work-manager", "Chat Manager", svgFolder) +
        btn("all-chats", "Chat History", svgChats);

      // Attach everything
      root.appendChild(link);
      root.appendChild(wrap);
      // Ensure current theme is applied after (re)creating UI
      this.applyTheme(this.detectDarkMode());

      // Apply hidden state if needed
      if (this.isHidden) {
        wrap.style.display = "none";
      }

      // Wire actions
      root.getElementById("cgpt-btn-visual").addEventListener("click", async () => {
         const allowed = await this.checkPaywallStatus();
         if (allowed) {
            this.showVisualOverlay();
            this.markActive("visual");
         } else {
             this.showPaywallModal();
         }
      });
      root.getElementById("cgpt-btn-notes").addEventListener("click", () => {
        this.showNotesOverlay();
        this.markActive("notes");
      });
      root.getElementById("cgpt-btn-work-manager").addEventListener("click", () => {
        this.showWorkManagerOverlay();
        this.markActive("work-manager");
      });
      root.getElementById("cgpt-btn-all-chats").addEventListener("click", () => {
        this.showAllChatsOverlay();
        this.markActive("all-chats");
      });
      root.getElementById("cgpt-btn-writing").addEventListener("click", () => {
        this.toggleWritingMode();
      });
      root.getElementById("cgpt-btn-outline").addEventListener("click", () => {
        this.suppressShow = true;
        this.hide();
        // Prefer new unified sidebar toggle
        if (window.CGPT_toggleSidebar) {
          window.CGPT_toggleSidebar('toc');
        } else {
          this.openTOC();
        }
        this.markActive("outline");
      });
    }

  initializeNotionDialogs() {
    // Make Notion dialog functions available globally for saved notes export
    // These will be properly defined when toggleWritingMode is called
    // But we ensure they're callable even before that
    if (!window.showWritingNotionConnectDialog) {
      // Trigger writing mode initialization silently to define the functions
      const isDark = document.documentElement.classList.contains('dark') || 
                     document.body.classList.contains('dark-mode');
      
      // Define minimal versions that will trigger full initialization
      window.showWritingNotionConnectDialog = () => {
        // Ensure writing mode is initialized
        if (!this.isWritingMode) {
          this.toggleWritingMode();
          this.toggleWritingMode(); // Toggle back off
        }
        // Now call the real function
        if (window.showWritingNotionConnectDialog) {
          window.showWritingNotionConnectDialog();
        }
      };
      
      window.showWritingNotionPageSelectDialog = (token, workspace) => {
        // Ensure writing mode is initialized  
        if (!this.isWritingMode) {
          this.toggleWritingMode();
          this.toggleWritingMode(); // Toggle back off
        }
        // Now call the real function
        if (window.showWritingNotionPageSelectDialog) {
          window.showWritingNotionPageSelectDialog(token, workspace);
        }
      };
    }
  }

  toggleWritingMode() {
    this.isWritingMode = !this.isWritingMode;
    
    // Find the main chat container. 
    const main = document.querySelector('main');
    
    // Remove existing panel if present
    const existingPanel = document.getElementById('cgpt-writing-panel');
    if (existingPanel) existingPanel.remove();
    
    if (!this.isWritingMode) {
        // Restore Layout
        if (main) {
            main.style.width = '';
            main.style.maxWidth = '';
            main.style.flex = '';
            main.style.transition = '';
        }
        this.markActive(null);
        return;
    }
    
    this.markActive('writing');
    
    // Helper to get CID
    const getCid = () => {
       const m = window.location.href.match(/\/c\/([a-z0-9-]{36})/);
       return m ? m[1] : 'default-chat';
    };
    const cid = getCid();
    const storageKey = `cgpt-writing-${cid}`;

    // Apply 60% Width
    if (main) {
        main.style.transition = 'width 0.3s ease, max-width 0.3s ease';
        main.style.width = '60%';
        main.style.maxWidth = '60%';
        main.style.flex = '0 0 60%'; 
    }
    
    // Create Panel (40%)
    const isDark = this.detectDarkMode();
    const panel = document.createElement('div');
    panel.id = 'cgpt-writing-panel';
    panel.style.cssText = `
        position: fixed;
        top: 0;
        right: 0;
        width: 40%;
        height: 100vh;
        background: ${isDark ? '#191919' : '#fff'};
        border-left: 1px solid ${isDark ? '#333' : '#e5e5e5'};
        z-index: 50; 
        display: flex;
        flex-direction: column;
        box-shadow: -4px 0 20px rgba(0,0,0,0.1);
        animation: slideInRight 0.3s ease;
        font-family: Söhne, ui-sans-serif, system-ui, -apple-system, sans-serif;
    `;
    
    // Animation
    const style = document.createElement('style');
    style.textContent = `
        @keyframes slideInRight { from { transform: translateX(100%); } to { transform: translateX(0); } }
        /* Editor List Styles */
        #cgpt-writing-panel ul { list-style-type: disc !important; margin-left: 24px !important; padding-left: 20px !important; }
        #cgpt-writing-panel ol { list-style-type: decimal !important; margin-left: 24px !important; padding-left: 20px !important; }
        #cgpt-writing-panel li { margin-bottom: 4px; display: list-item !important; }
        /* Divider Styles */
        #cgpt-writing-panel hr { border: 0 !important; border-top: 2px solid ${isDark ? '#444' : '#ddd'} !important; margin: 50px 0 !important; display: block !important; }
    `;
    panel.appendChild(style);
    
    // Header
    const header = document.createElement('div');
    header.style.cssText = `
        padding: 16px 24px;
        border-bottom: 1px solid ${isDark ? '#333' : '#e5e5e5'};
        display: flex;
        justify-content: space-between;
        align-items: center;
        height: 60px;
    `;
    header.innerHTML = `
        <div style="font-weight: 600; font-size: 16px; color: ${isDark ? '#ececf1' : '#202123'}; display:flex; align-items:center; gap:8px;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
            Flow Doc
        </div>
        <div style="display:flex; gap:8px;">
           <div style="position:relative;">
               <button id="cgpt-writing-export" title="Export" style="background:none; border:none; color:inherit; cursor:pointer; opacity:0.6; padding:4px; display:flex; align-items:center; justify-content:center;">
                   <svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                     <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
                     <polyline points="16 6 12 2 8 6"></polyline>
                     <line x1="12" y1="2" x2="12" y2="15"></line>
                   </svg>
               </button>
               <div id="cgpt-writing-export-menu" style="display:none; position:absolute; top:30px; right:0; background:${isDark ? '#2d2d30' : '#fff'}; border:1px solid ${isDark ? '#444' : '#ddd'}; border-radius:8px; box-shadow:0 10px 25px rgba(0,0,0,0.2); z-index:200; flex-direction:column; min-width:140px; overflow:hidden;">
                    <button data-fmt="doc" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
                       <span>📄</span> Docs
                    </button>
                    <button data-fmt="pdf" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
                       <span>📑</span> PDF
                    </button>
                    <button data-fmt="text" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
                       <span>📝</span> Text
                    </button>
                    <button data-fmt="json" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
                       <span>📦</span> JSON
                    </button>
                    <button data-fmt="google" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
                       <svg viewBox="0 0 24 24" fill="currentColor" style="width:20px; height:20px;"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.8 0-8.6-3.893-8.6-8.72s3.8-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .533 5.333.533 12S5.867 24 12.48 24c3.44 0 6.013-1.133 8.053-3.24 2.08-2.08 2.76-5.013 2.76-7.44 0-.733-.053-1.44-.16-2.133h-10.653z"/></svg> Google Docs
                    </button>
                    <button data-fmt="notion" style="text-align:left; padding:12px 16px; background:none; border:none; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
                        <svg viewBox="0 0 24 24" style="width:20px; height:20px;" fill="currentColor"><path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047.28.047.606v14.178c0 1.492 0 3.451-2.988 3.358-.746.046-1.026-.047-2.196-.466L3.292 20.065c-.28 0-.513-.746-.513-1.026V4.442c0-.327.28-.653 1.68-.234zm2.848 10.352L14.722 6.54v8.16l-7.415 8.02V14.56zm10.729 4.57V8.59l-2.614 2.146v8.438l2.614-1.26v.933z"/></svg> Notion
                    </button>
               </div>
           </div>
           <button id="cgpt-writing-close" title="Close" style="background:none; border:none; color:inherit; cursor:pointer; opacity:0.6; padding:4px;"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>
        </div>
    `;
    panel.appendChild(header);
    
    // Editor Area
    const editorContainer = document.createElement('div');
    editorContainer.style.cssText = `
        flex: 1;
        overflow-y: auto;
        padding: 40px; 
        cursor: text;
    `;
    
    // Title Input 
    const titleInput = document.createElement('div');
    titleInput.contentEditable = "true";
    titleInput.setAttribute('placeholder', 'Untitled');
    titleInput.style.cssText = `
        font-size: 32px;
        font-weight: 700;
        color: ${isDark ? '#ececf1' : '#202123'};
        margin-bottom: 24px;
        outline: none;
        line-height: 1.2;
    `;
    
    // Editor Body
    const editor = document.createElement('div');
    editor.contentEditable = "true";
    editor.style.cssText = `
        font-size: 16px;
        line-height: 1.6;
        color: ${isDark ? '#ececf1' : '#374151'};
        outline: none;
        min-height: 300px;
        /* white-space: pre-wrap; REMOVED to avoid extra spaces with HTML content */
    `;
    
    // Load Data
    titleInput.innerText = 'Loading...';
    editor.innerHTML = '';
    
    chrome.storage.local.get([storageKey], (res) => {
        const data = res[storageKey] || {};
        this.writingTitle = data.title || '';
        this.writingContent = data.content || '';
        
        titleInput.innerText = this.writingTitle || 'Untitled';
        if (this.writingContent) {
            editor.innerHTML = this.writingContent;
        } else {
            editor.innerHTML = `<p style="color:#aaa;">Press "/ + format" then "Space" to format text, ex: write "/h2" then press "space" for Heading 2</p>`;
        }
    });

    const saveToStorage = () => {
        const data = {
            title: titleInput.innerText,
            content: editor.innerHTML
        };
        chrome.storage.local.set({ [storageKey]: data });
        this.writingTitle = data.title;
        this.writingContent = data.content;
    };

    const placeholderText = "Press \"/ + format\" then \"Space\" to format text, ex: write \"/h2\" then press \"space\" for Heading 2";
    const placeholderHtml = `<p style="color:#aaa;">${placeholderText}</p>`;

    titleInput.addEventListener('input', saveToStorage);
    editor.addEventListener('input', saveToStorage);
    
    // Placeholder Logic
    editor.addEventListener('focus', () => {
        if (editor.innerHTML.includes(placeholderText)) {
            editor.innerHTML = '';
        }
    });

    editor.addEventListener('blur', () => {
        if (!editor.innerText.trim()) {
             editor.innerHTML = placeholderHtml;
        }
    });

    // --- Selection Menu for Writing Doc ---
    editor.addEventListener('mouseup', (e) => {
        const selection = window.getSelection();
        const text = selection.toString().trim();
        
        // Remove existing menu
        let menu = document.getElementById('cgpt-writing-selection-menu');
        if (!text || text.length === 0) {
            if (menu) menu.style.display = 'none';
            return;
        }
        
        // Create menu if doesn't exist
        if (!menu) {
            menu = document.createElement('div');
            menu.id = 'cgpt-writing-selection-menu';
            const isDark = this.detectDarkMode();
            menu.style.cssText = `
                position: fixed;
                display: flex;
                align-items: center;
                gap: 4px;
                background: ${isDark ? '#2d2d2d' : '#fff'};
                border: 1px solid ${isDark ? '#555' : '#ddd'};
                border-radius: 8px;
                padding: 4px 6px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.2);
                z-index: 2147483647;
            `;
            
            // Send to Chat Button
            const sendBtn = document.createElement('button');
            sendBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>`;
            sendBtn.title = 'Send to Chat (as Context)';
            sendBtn.style.cssText = `display:flex; align-items:center; justify-content:center; width:32px; height:32px; border:none; border-radius:6px; background:transparent; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;`;
            sendBtn.onmouseenter = () => { sendBtn.style.background = isDark ? '#444' : '#f0f0f0'; sendBtn.style.color = isDark ? '#fff' : '#333'; };
            sendBtn.onmouseleave = () => { sendBtn.style.background = 'transparent'; sendBtn.style.color = isDark ? '#aaa' : '#666'; };
            
            sendBtn.onclick = (e) => {
                 e.stopPropagation();
                 e.preventDefault();
                 const selText = window.getSelection().toString().trim();
                 if (!selText) return;
                 
                 // --- Setup Interceptors to ensure it gets sent ---
                 const ensureInterceptors = () => {
                       if (!window._cgptInterceptorsSet) {
                           window._cgptCombineAndSend = () => {
                               const contexts = window._cgptContextTexts || [];
                               if (contexts.length === 0) return false;
                               const pArea = document.querySelector('#prompt-textarea');
                               const uText = (pArea.innerText || pArea.textContent || '').trim();
                               if (!uText) return false;
                               
                               let combinedText = '';
                               if (contexts.length === 1) {
                                   combinedText = `Context:\n${contexts[0].text}\n\n---\n\nUser question: ${uText}`;
                               } else {
                                   combinedText = 'Contexts:\n';
                                   contexts.forEach((ctx, i) => combinedText += `${i + 1}. ${ctx.text}\n`);
                                   combinedText += `\n---\n\nUser question: ${uText}`;
                               }
                               
                               pArea.textContent = combinedText;
                               pArea.innerText = combinedText;
                               pArea.dispatchEvent(new Event('input', { bubbles: true }));
                               
                               const f = document.querySelector('form');
                               if(f && f.querySelector('.cgpt-pills-container')) f.querySelector('.cgpt-pills-container').remove();
                               window._cgptContextTexts = [];
                               return true;
                           };

                           const addListener = (type, handler) => document.addEventListener(type, handler, true);
                           
                           addListener('keydown', (ev) => {
                               if (ev.key === 'Enter' && !ev.shiftKey) {
                                   const ctx = window._cgptContextTexts || [];
                                   if (ctx.length > 0 && window._cgptCombineAndSend) {
                                       const t = ev.target;
                                       if (t && (t.id === 'prompt-textarea' || t.closest('#prompt-textarea'))) {
                                           ev.preventDefault();
                                           ev.stopPropagation();
                                           ev.stopImmediatePropagation();
                                           if (window._cgptCombineAndSend()) {
                                               setTimeout(() => {
                                                   const ne = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
                                                   t.dispatchEvent(ne);
                                               }, 50);
                                           }
                                       }
                                   }
                               }
                           });
                           
                           addListener('submit', (ev) => {
                               const ctx = window._cgptContextTexts || [];
                                   if (ctx.length > 0 && window._cgptCombineAndSend) {
                                   ev.preventDefault();
                                   if (window._cgptCombineAndSend()) setTimeout(() => ev.target.submit(), 50);
                               }
                           });
                           
                           addListener('click', (ev) => {
                               const ctx = window._cgptContextTexts || [];
                               if (ctx.length > 0 && window._cgptCombineAndSend) {
                                   const btn = ev.target.closest('button[data-testid="send-button"]') || ev.target.closest('button[type="submit"]');
                                   if (btn) {
                                       ev.preventDefault();
                                       ev.stopPropagation();
                                       ev.stopImmediatePropagation();
                                       if (window._cgptCombineAndSend()) setTimeout(() => btn.click(), 50);
                                   }
                               }
                           });
                           
                           window._cgptInterceptorsSet = true;
                           console.log('[NavGPT] Interceptors initialized via writing mode');
                       }
                 };
                 ensureInterceptors();

                 const noteId = 'doc-' + Date.now();
                 
                 // Pills Logic (Replicated)
                 const promptArea = document.querySelector('#prompt-textarea');
                 const form = document.querySelector('form');
                 
                 if (promptArea && form) {
                     if (!window._cgptContextTexts) window._cgptContextTexts = [];
                     window._cgptContextTexts.push({ id: noteId, text: selText });
                     
                     let pillsContainer = form.querySelector('.cgpt-pills-container');
                     if (!pillsContainer) {
                         pillsContainer = document.createElement('div');
                         pillsContainer.className = 'cgpt-pills-container';
                         pillsContainer.style.cssText = 'display:flex; flex-wrap:wrap; padding:4px 8px;';
                         form.insertBefore(pillsContainer, form.firstChild);
                     }
                     
                     const pill = document.createElement('div');
                     pill.className = 'cgpt-note-pill';
                     pill.dataset.noteId = noteId;
                     pill.style.cssText = `display:inline-flex; align-items:center; gap:6px; background:${isDark ? '#2d2d2d' : '#e8e8e8'}; border:1px solid ${isDark ? '#555' : '#ccc'}; border-radius:16px; padding:4px 8px 4px 10px; margin:4px; max-width:200px; font-size:12px;`;
                     
                     pill.innerHTML = `
                         <span>📋</span>
                         <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:120px;">${selText.substring(0, 25)}${selText.length > 25 ? '...' : ''}</span>
                         <span class="cgpt-pill-remove" style="cursor:pointer; display:flex; align-items:center; justify-content:center; width:16px; height:16px; border-radius:50%; margin-left:2px; opacity:0.6; transition:opacity 0.2s;">
                           <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                         </span>
                     `;
                     
                     // Remove logic
                     const removeBtn = pill.querySelector('.cgpt-pill-remove');
                     removeBtn.onmouseenter = () => removeBtn.style.opacity = '1';
                     removeBtn.onmouseleave = () => removeBtn.style.opacity = '0.6';
                     removeBtn.onclick = (e) => {
                         e.stopPropagation();
                         pill.remove();
                         window._cgptContextTexts = window._cgptContextTexts.filter(item => item.id !== noteId);
                         const container = form.querySelector('.cgpt-pills-container');
                         if (container && container.children.length === 0) container.remove();
                     };

                     pillsContainer.appendChild(pill);
                     
                     showToast('Added to Chat Context');
                     menu.style.display = 'none';
                     window.getSelection().removeAllRanges();
                     
                     // Focus Chat? Maybe optional.
                     // promptArea.focus(); 
                 }
            };
            
            menu.appendChild(sendBtn);

            // --- Save to Notes Button ---
            const saveBtn = document.createElement('button');
            saveBtn.title = 'Save to Notes';
            // Save Note SVG (from chat window)
            saveBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`;
            saveBtn.style.cssText = sendBtn.style.cssText; // Reuse basic styles
            saveBtn.onmouseenter = () => { saveBtn.style.background = isDark ? '#444' : '#f0f0f0'; saveBtn.style.color = isDark ? '#fff' : '#333'; };
            saveBtn.onmouseleave = () => { saveBtn.style.background = 'transparent'; saveBtn.style.color = isDark ? '#aaa' : '#666'; };
            
            saveBtn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                const selText = window.getSelection().toString().trim();
                if (!selText) return;
                
                const menuRect = menu.getBoundingClientRect();
                // Reuse showSaveContextPopup (assuming available on `this`)
                // Pass null for messageId since it's from doc
                if (typeof this.showSaveContextPopup === 'function') {
                    this.showSaveContextPopup(menuRect, selText, null);
                    menu.style.display = 'none'; 
                    window.getSelection().removeAllRanges();
                } else {
                    console.warn('[NavGPT] showSaveContextPopup not found');
                }
            };
            menu.appendChild(saveBtn);

            // --- Sticky Note Button ---
            const stickyBtn = document.createElement('button');
            stickyBtn.title = 'Create Sticky Note';
            // Sticky Note SVG (File+Plus style)
            stickyBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
               <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"></path>
               <path d="M14 2v6h6"></path>
               <line x1="12" y1="18" x2="12" y2="12"></line>
               <line x1="9" y1="15" x2="15" y2="15"></line>
            </svg>`;
            stickyBtn.style.cssText = sendBtn.style.cssText;
            stickyBtn.onmouseenter = () => { stickyBtn.style.background = isDark ? '#444' : '#f0f0f0'; stickyBtn.style.color = isDark ? '#fff' : '#333'; };
            stickyBtn.onmouseleave = () => { stickyBtn.style.background = 'transparent'; stickyBtn.style.color = isDark ? '#aaa' : '#666'; };
            
            stickyBtn.onclick = (e) => {
                e.stopPropagation();
                e.preventDefault();
                const selText = window.getSelection().toString().trim();
                if (!selText) return;

                // Sticky Creation Logic
                 // Check if Visual Overlay is active
                const overlay = document.getElementById('cgpt-visual-overlay');
                if (overlay && overlay.style.display !== 'none') {
                     const rect = menu.getBoundingClientRect();
                     document.dispatchEvent(new CustomEvent('cgpt-create-sticky-request', { 
                         detail: { text: selText, x: rect.left, y: rect.top } 
                     }));
                     menu.style.display = 'none';
                     window.getSelection().removeAllRanges();
                     return;
                }

                // Fallback / Offline Logic
                // Get CID helper if available, else regex
                let cid = 'default';
                const m = window.location.href.match(/\/c\/([a-z0-9-]{36})/);
                if(m) cid = m[1];

                const safeText = selText.replace(/\n/g, '<br>');
                const key = `cgpt-visual-${cid}`;
                
                chrome.storage.local.get([key], (result) => {
                    let state = result[key] || {};
                    if (!state.manualCards) state.manualCards = [];

                    // Smart Placement
                    const BOX_W = 260; const BOX_H = 260;
                    const startX = 100; const startY = 100;
                    let cx = startX; let cy = startY;
                    let attempts = 0;
                    const existing = state.manualCards.map(c => ({x: parseFloat(c.x), y: parseFloat(c.y)}));
                    
                    while (attempts < 50) {
                         const isClear = !existing.some(p => Math.abs(p.x - cx) < BOX_W && Math.abs(p.y - cy) < BOX_H);
                         if (isClear) break;
                         const radius = Math.floor(attempts / 8) + 1;
                         const angle = (attempts % 8) * (Math.PI / 4);
                         const dist = radius * 260;
                         cx = startX + Math.cos(angle) * dist;
                         cy = startY + Math.sin(angle) * dist;
                         attempts++;
                    }

                    const newItem = {
                        id: Date.now().toString(),
                        text: safeText,
                        x: cx, y: cy,
                        type: 'sticky'
                    };
                    
                    state.manualCards.push(newItem);
                    chrome.storage.local.set({ [key]: state }, () => {
                        document.dispatchEvent(new CustomEvent('cgpt-visual-update-request', { detail: { cid } }));
                        if(typeof showToast === 'function') showToast('Sticky note created');
                        menu.style.display = 'none';
                        window.getSelection().removeAllRanges();
                    });
                });
            };
            menu.appendChild(stickyBtn);
            document.body.appendChild(menu);
        }
        
        // Position Menu
        const range = selection.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        
        let left = rect.left + rect.width / 2 - 20; // Centered
        let top = rect.top - 50;
        
        // Ensure within viewport
        if (left < 10) left = 10;
        if (top < 10) top = rect.bottom + 10;
        
        menu.style.display = 'flex';
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
    });
    
    // Hide menu on click outside
    document.addEventListener('mousedown', (e) => {
        const menu = document.getElementById('cgpt-writing-selection-menu');
        if (menu && !menu.contains(e.target) && !editor.contains(e.target)) {
            menu.style.display = 'none';
        }
    });
    
    // Container click focuses editor
    editorContainer.addEventListener('click', (e) => {
        if (e.target === editorContainer) {
             editor.focus();
        }
    });
    
    editorContainer.appendChild(titleInput);
    editorContainer.appendChild(editor);
    panel.appendChild(editorContainer);
    
    document.body.appendChild(panel);
    
    const showToast = (message) => {
        const toast = document.createElement('div');
        // Blue tick icon (monochrome style with blue accent)
        toast.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>${message}</span>
        `;
        toast.style.cssText = `
            position: fixed; top: 24px; left: 50%; transform: translateX(-50%) translateY(-10px);
            background: #ffffff; color: #171717; padding: 10px 18px; border-radius: 99px;
            font-size: 14px; font-weight: 500; box-shadow: 0 10px 30px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.05);
            z-index: 2147483647; opacity: 0; transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
            display: flex; align-items: center; gap: 10px; pointer-events: none;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        `;
        document.body.appendChild(toast);
        
        // Animation
        requestAnimationFrame(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateX(-50%) translateY(0)';
        });
        
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(-50%) translateY(-10px)';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    };

    // Events
    header.querySelector('#cgpt-writing-close').addEventListener('click', () => this.toggleWritingMode());

    // --- Export Logic ---
    const exportBtn = header.querySelector('#cgpt-writing-export');
    const exportMenu = header.querySelector('#cgpt-writing-export-menu');
    
    exportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        exportMenu.style.display = exportMenu.style.display === 'flex' ? 'none' : 'flex';
    });

    document.addEventListener('click', (e) => {
        if(exportMenu && exportMenu.style.display === 'flex' && !exportBtn.contains(e.target) && !exportMenu.contains(e.target)) {
            exportMenu.style.display = 'none';
        }
    });

    // Handle Menu Item Clicks
    exportMenu.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const fmt = btn.dataset.fmt;
            if(fmt) handleWritingExport(fmt);
        });
    });

    const handleWritingExport = (format) => {
        exportMenu.style.display = 'none';
        const title = this.writingTitle || 'Untitled';
        const contentHtml = this.writingContent || '';
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = contentHtml;
        const contentText = tempDiv.innerText;

        if (format === 'json') {
             const data = { title, content: contentHtml, text: contentText };
             const blob = new Blob([JSON.stringify(data, null, 2)], {type: 'application/json'});
             const url = URL.createObjectURL(blob);
             const a = document.createElement('a');
             a.href = url;
             a.download = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.json`;
             a.click();
        } else if (format === 'text') {
             const blob = new Blob([`Title: ${title}\n\n${contentText}`], {type: 'text/plain'});
             const url = URL.createObjectURL(blob);
             const a = document.createElement('a');
             a.href = url;
             a.download = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`;
             a.click();
        } else if (format === 'doc' || format === 'pdf') {
             let htmlContent = `
               <html>
               <head>
                 <meta charset="utf-8">
                 <title>${title}</title>
                 <style>
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; max-width: 800px; margin: 40px auto; line-height: 1.6; color: #333; }
                    h1 { border-bottom: 2px solid #eee; padding-bottom: 10px; }
                    .content { font-size: 16px; white-space: pre-wrap; }
                 </style>
               </head>
               <body>
                 <h1>${title}</h1>
                 <div class="content">${contentHtml}</div>
               </body></html>
             `;
             
             if (format === 'doc') {
                 const blob = new Blob(['\ufeff', htmlContent], { type: 'application/msword' });
                 const url = URL.createObjectURL(blob);
                 const a = document.createElement('a');
                 a.href = url;
                 a.download = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.doc`;
                 a.click();
             } else {
                 const win = window.open('', '_blank', 'width=900,height=800');
                 if (win) {
                     win.document.write(htmlContent);
                     win.document.close();
                     setTimeout(() => { win.focus(); win.print(); }, 500);
                 } else {
                     alert("Please allow popups to export PDF");
                 }
             }
        } else if (format === 'notion') {
             chrome.storage.local.get(['navgpt_notion_token', 'navgpt_notion_workspace'], (result) => {
                 if (!result.navgpt_notion_token) {
                     showWritingNotionConnectDialog();
                 } else {
                     showWritingNotionPageSelectDialog(result.navgpt_notion_token, result.navgpt_notion_workspace);
                 }
             });
        } else if (format === 'google') {
             chrome.storage.local.get(['navgpt_google_token'], (result) => {
                 if (!result.navgpt_google_token) {
                     showWritingGoogleDocsConnectDialog();
                 } else {
                     showWritingGoogleDocsSelectDialog(result.navgpt_google_token);
                 }
             });
        }
    };

    // --- Writing Notion Helpers ---
    const WritingNotionAPI = {
         search: (token, query) => {
             return new Promise((resolve, reject) => {
                 chrome.runtime.sendMessage({ action: 'notion_search', token, query }, (res) => {
                     if (res && res.success) {
                         const results = res.data.results.map(page => ({
                            id: page.id,
                            title: extractTitle(page),
                            icon: page.icon,
                            object: page.object
                         }));
                         resolve(results);
                     } else {
                         reject(new Error(res ? res.error : 'Search failed'));
                     }
                 });
             });
         },
         createPage: (token, parentId, parentType, title, children) => {
             return new Promise((resolve, reject) => {
                 const body = {
                     parent: { [parentType === 'database' ? 'database_id' : 'page_id']: parentId },
                     properties: {
                         [parentType === 'database' ? 'Name' : 'title']: {
                             title: [{ text: { content: title } }]
                         }
                     },
                     children: children
                 };
                 chrome.runtime.sendMessage({ action: 'notion_create_page', token, body }, (res) => {
                     if (res && res.success) resolve(res.data);
                     else reject(new Error(res ? res.error : 'Page creation failed'));
                 });
             });
         },
         appendBlocks: (token, blockId, children) => {
             return new Promise((resolve, reject) => {
                 chrome.runtime.sendMessage({ action: 'notion_append', token, blockId, children }, (res) => {
                     if (res && res.success) resolve(res.data);
                     else reject(new Error(res ? res.error : 'Export failed'));
                 });
             });
         }
    };

    const extractTitle = (page) => {
        if (page.properties?.title?.title?.length > 0) return page.properties.title.title[0].plain_text;
        if (page.properties?.Name?.title?.length > 0) return page.properties.Name.title[0].plain_text;
        return 'Untitled';
    };

    // Shared Helper: Parse Inline Styles (Bold, Italic, Code) from HTML
    const parseRichText = (node, preserveWhitespace = false) => {
        const richText = [];
        
        const areStylesEqual = (s1, s2) => {
           if (!s1 || !s2) return false;
           return s1.bold === s2.bold && 
                  s1.italic === s2.italic &&
                  s1.code === s2.code &&
                  s1.underline === s2.underline &&
                  s1.strikethrough === s2.strikethrough &&
                  s1.color === s2.color;
        };

        const traverse = (n, style = {}) => {
            if (n.nodeType === 3) { // Text Node
                let text = n.textContent;
                
                if (!preserveWhitespace) {
                    // Normalize whitespace: replace newlines/tabs/multiple spaces with single space
                    text = text.replace(/\s+/g, ' ');
                }

                if (text.length > 0) {
                    const currentAnnotations = {
                            bold: style.bold || false,
                            italic: style.italic || false,
                            code: style.code || false,
                            strikethrough: false,
                            underline: style.underline || false,
                            color: 'default'
                    };

                    const last = richText[richText.length - 1];
                    // Merge if styles match and length is safe
                    if (last && areStylesEqual(last.annotations, currentAnnotations) && (last.text.content.length + text.length) < 2000) {
                        last.text.content += text;
                    } else {
                        richText.push({
                            type: 'text',
                            text: { content: text },
                            annotations: currentAnnotations
                        });
                    }
                }
            } else if (n.nodeType === 1) { // Element Node
                const newStyle = { ...style };
                const tag = n.tagName.toLowerCase();
                
                if (tag === 'b' || tag === 'strong' || n.style.fontWeight === 'bold' || parseInt(n.style.fontWeight) >= 600) newStyle.bold = true;
                if (tag === 'i' || tag === 'em' || n.style.fontStyle === 'italic') newStyle.italic = true;
                if (tag === 'code') newStyle.code = true;
                if (tag === 'u') newStyle.underline = true;
                
                n.childNodes.forEach(c => traverse(c, newStyle));
            }
        };
        
        traverse(node);
        
        if (richText.length === 0) richText.push({ type: 'text', text: { content: '' } }); // Empty fallback

        // Trim start/end if we are normalizing whitespace
        if (!preserveWhitespace && richText.length > 0) {
            if (richText[0].text.content) richText[0].text.content = richText[0].text.content.trimStart();
            if (richText[richText.length - 1].text.content) richText[richText.length - 1].text.content = richText[richText.length - 1].text.content.trimEnd();
        }
        
        // Failsafe: limit items
        if (richText.length > 100) {
            const keep = richText.slice(0, 99);
            const tail = richText.slice(99);
            const tailText = tail.map(t => t.text.content).join('');
            keep.push({
                type: 'text', text: { content: tailText },
                annotations: { bold: false, italic: false, code: false, strikethrough: false, underline: false, color: 'default' }
            });
            return keep;
        }
        return richText;
    };

    // Helper: Convert HTML to formatted plain text (preserves structure)
    const htmlToFormattedText = (htmlContent) => {
        const temp = document.createElement('div');
        temp.innerHTML = htmlContent || '';
        
        let result = '';
        
        // Get plain text from a node, stripping all HTML
        const getTextContent = (node) => {
            let text = '';
            if (node.nodeType === 3) {
                text = node.textContent;
            } else if (node.nodeType === 1) {
                // Skip certain elements
                if (node.tagName.toLowerCase() === 'br') {
                    return ' ';
                }
                Array.from(node.childNodes).forEach(child => {
                    text += getTextContent(child);
                });
            }
            return text;
        };
        
        const processNode = (node) => {
            if (node.nodeType === 3) {
                // Text node - normalize whitespace
                let text = node.textContent.replace(/\s+/g, ' ');
                result += text;
                return;
            }
            
            if (node.nodeType !== 1) return;
            
            const tag = node.tagName.toLowerCase();
            
            // Handle lists specially - process each li as a bullet item
            if (tag === 'ul' || tag === 'ol') {
                // Ensure we start on a new line
                if (result.length > 0 && !result.endsWith('\n')) {
                    result += '\n';
                }
                
                Array.from(node.children).forEach(li => {
                    if (li.tagName.toLowerCase() === 'li') {
                        // Get all text content from the li, normalized
                        let liText = getTextContent(li).replace(/\s+/g, ' ').trim();
                        if (liText) {
                            result += '• ' + liText + '\n';
                        }
                    }
                });
                
                // Add extra line after list
                result += '\n';
                return;
            }
            
            // Skip li since we handle them in ul/ol
            if (tag === 'li') return;
            
            // Block elements that need line breaks
            const blockTags = ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre'];
            const isBlock = blockTags.includes(tag);
            
            // Add line break before block elements
            if (isBlock && result.length > 0 && !result.endsWith('\n\n') && !result.endsWith('\n')) {
                result += '\n\n';
            }
            
            // Handle line breaks
            if (tag === 'br') {
                result += '\n';
                return;
            }
            
            // Process children
            Array.from(node.childNodes).forEach(child => processNode(child));
            
            // Add line break after block elements
            if (isBlock) {
                result = result.trimEnd() + '\n\n';
            }
        };
        
        Array.from(temp.childNodes).forEach(node => processNode(node));
        
        // Clean up excessive newlines and whitespace
        result = result.replace(/\n{3,}/g, '\n\n').replace(/[ \t]+\n/g, '\n').trim();
        
        return result;
    };

    // Helper: Clean and optimize HTML for Google Docs export
    const cleanHtmlForGoogleDocs = (htmlContent) => {
        const temp = document.createElement('div');
        temp.innerHTML = htmlContent || '';
        
        // Remove problematic attributes and styles
        const cleanNode = (node) => {
            if (node.nodeType !== 1) return;
            
            // Remove style attribute (Google Docs handles its own styling)
            node.removeAttribute('style');
            node.removeAttribute('class');
            node.removeAttribute('id');
            
            // Remove data attributes
            Array.from(node.attributes).forEach(attr => {
                if (attr.name.startsWith('data-')) {
                    node.removeAttribute(attr.name);
                }
            });
            
            // Process children
            Array.from(node.childNodes).forEach(child => cleanNode(child));
        };
        
        // Convert any div to p for better paragraph handling
        const convertDivsToP = (container) => {
            const divs = Array.from(container.querySelectorAll('div'));
            divs.forEach(div => {
                // Only convert if it contains text directly
                if (div.querySelector('h1, h2, h3, ul, ol, blockquote')) return;
                const p = document.createElement('p');
                p.innerHTML = div.innerHTML;
                div.replaceWith(p);
            });
        };
        
        // Remove empty paragraphs and normalize whitespace
        const removeEmptyBlocks = (container) => {
            const blocks = Array.from(container.querySelectorAll('p, div'));
            blocks.forEach(block => {
                const text = block.textContent.trim();
                if (!text && !block.querySelector('img, br')) {
                    block.remove();
                }
            });
        };
        
        cleanNode(temp);
        convertDivsToP(temp);
        removeEmptyBlocks(temp);
        
        return temp.innerHTML;
    };

    const buildWritingNotionBlocks = (includeTitle = false) => {
         const blocks = [];
         
         // Only include title if explicitly requested
         if (includeTitle) {
             blocks.push({
                 object: 'block', type: 'heading_1',
                 heading_1: { rich_text: [{ type: 'text', text: { content: this.writingTitle || 'Untitled' } }] }
             });
         }
         
         const temp = document.createElement('div');
         temp.innerHTML = this.writingContent || '';

         // Recursive Block Builder
         const nodeToBlocks = (node) => {
             const result = [];
             
             if (node.nodeType === 3) {
                 let t = node.textContent;
                 // Normalize for top-level text nodes too
                 t = t.replace(/\s+/g, ' ').trim();
                 
                 if (t) {
                     result.push({
                         object: 'block', type: 'paragraph',
                         paragraph: { rich_text: [{ type: 'text', text: { content: t } }] }
                     });
                 }
                 return result;
             }
             
             if (node.nodeType !== 1) return []; // Skip comments

             const tag = node.tagName.toLowerCase();

             // Unwrap Containers (div, section, main, article)
             // cgpt-imported-block is a div, so this unboxing is critical for preserving internal structure
             if (tag === 'div' || tag === 'section' || tag === 'main' || tag === 'article') {
                 Array.from(node.childNodes).forEach(child => {
                     result.push(...nodeToBlocks(child));
                 });
                 return result;
             }

             // Headings
             if (['h1', 'h2', 'h3'].includes(tag)) {
                  const type = tag === 'h1' ? 'heading_1' : (tag === 'h2' ? 'heading_2' : 'heading_3');
                  result.push({
                      object: 'block', type: type,
                      [type]: { rich_text: parseRichText(node) }
                  });
             }
             // Lists
             else if (tag === 'ul' || tag === 'ol') {
                 const type = tag === 'ul' ? 'bulleted_list_item' : 'numbered_list_item';
                 Array.from(node.children).forEach(li => {
                     if (li.tagName.toLowerCase() === 'li') {
                         result.push({
                             object: 'block', type: type,
                             [type]: { rich_text: parseRichText(li) }
                         });
                         // Note: Nested lists inside LI are not handled deep here due to Notion API append limitations 
                         // (you can't easily nest blocks in one append call unless you define children).
                         // For now, flattening is safer.
                     }
                 });
             }
             // Quote
             else if (tag === 'blockquote') {
                 result.push({
                     object: 'block', type: 'quote',
                     quote: { rich_text: parseRichText(node) }
                 });
             }
             // Code
             else if (tag === 'pre') {
                 result.push({
                     object: 'block', type: 'code',
                     code: { rich_text: parseRichText(node, true), language: 'plain text' }
                 });
             }
             // Divider
             else if (tag === 'hr') {
                 result.push({ object: 'block', type: 'divider', divider: {} });
             }
             // Table
             else if (tag === 'table') {
                  const rows = Array.from(node.querySelectorAll('tr'));
                  if (rows.length > 0) {
                      const tableRows = rows.map(tr => {
                          const cells = Array.from(tr.querySelectorAll('td, th')).map(td => parseRichText(td));
                          // Notion requires consistent row width. 
                          return { type: 'table_row', table_row: { cells: cells } };
                      });
                      const width = tableRows[0].table_row.cells.length || 1;
                      // Ensure all rows have same width? Notion might error if not. 
                      // Simple fix: filter rows mismatching width or clamp? Notion usually handles simple tables.
                      result.push({
                          object: 'block', type: 'table',
                          table: {
                              table_width: width,
                              children: tableRows
                          }
                      });
                  }
             }
             // Paragraphs and fallback
             else {
                 // Exclude placeholder/empty
                 if (node.textContent.includes('Write, Use "/" + Space')) return [];
                 const txt = node.textContent.trim();
                 // If allow image? node.querySelector('img')... 
                 
                 if (txt) {
                     result.push({
                         object: 'block', type: 'paragraph',
                         paragraph: { rich_text: parseRichText(node) }
                     });
                 }
             }
             return result;
         };

         // Iterate top-level nodes
         Array.from(temp.childNodes).forEach(node => {
             blocks.push(...nodeToBlocks(node));
         });
         
         return blocks;
    };

    const showWritingNotionConnectDialog = () => {
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:25010; width:320px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; text-align:center;`;
        dialog.innerHTML = `
            <div style="font-size:18px; font-weight:600; margin-bottom:12px;">Notion</div>
            <p style="font-size:14px; color:${isDark ? '#aaa' : '#666'}; margin-bottom:24px;">Connect your Notion workspace.</p>
            <button id="cgpt-w-n-auth" style="width:100%; padding:10px; background:#000; color:#fff; border:none; border-radius:6px; font-weight:600; cursor:pointer; margin-bottom:12px;">Connect Notion</button>
            <button id="cgpt-w-n-cancel" style="width:100%; padding:8px; background:none; border:none; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Cancel</button>
        `;
        document.body.appendChild(dialog); 
        
        dialog.querySelector('#cgpt-w-n-cancel').onclick = () => dialog.remove();
        dialog.querySelector('#cgpt-w-n-auth').onclick = () => {
             const btn = dialog.querySelector('#cgpt-w-n-auth');
             btn.innerHTML = 'Connecting...';
             chrome.runtime.sendMessage({ action: 'notion_auth' }, (response) => {
                 if (response && response.success) {
                     chrome.storage.local.set({
                         navgpt_notion_token: response.token,
                         navgpt_notion_workspace: response.workspaceName
                     }, () => {
                         dialog.remove();
                         showWritingNotionPageSelectDialog(response.token, response.workspaceName);
                     });
                 } else {
                     alert('Connection failed');
                     btn.innerHTML = 'Connect Notion';
                 }
             });
        };
    };

    const showWritingNotionPageSelectDialog = (token, workspaceName) => {
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:25010; width:400px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; display:flex; flex-direction:column; max-height:80vh;`;
        dialog.innerHTML = `
            <div style="font-size:16px; font-weight:600; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span>Export to ${workspaceName}</span>
                    <button id="cgpt-w-n-header-reconnect" style="font-size:11px; padding:2px 6px; border:1px solid ${isDark ? '#555' : '#ddd'}; background:none; border-radius:4px; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Update access</button>
                </div>
                <button id="cgpt-w-n-close" style="background:none; border:none; cursor:pointer;">✕</button>
            </div>
            <input type="text" id="cgpt-w-n-search" placeholder="Search pages..." style="padding:10px; border-radius:6px; border:1px solid ${isDark ? '#444' : '#ddd'}; background:${isDark ? '#3a3a3a' : '#f5f5f5'}; margin-bottom:12px;">
            <div id="cgpt-w-n-list" style="flex:1; overflow-y:auto; min-height:200px; display:flex; flex-direction:column; gap:4px; margin-bottom:16px;"></div>
            
            <div style="font-size:13px; margin-bottom:12px; display:flex; align-items:center; gap:8px;"></div>
            
            <div style="display:flex; justify-content:flex-end; gap: 10px;">            
                 <button id="cgpt-w-n-create-sub" disabled style="padding:8px 16px;  color:${isDark ? '#fff' : '#333'}; border:none; border-radius:6px; font-weight:500; cursor:pointer; opacity:0.5;">Create new page</button>
                 <button id="cgpt-w-n-add-existing" disabled style="padding:8px 16px;  color:#fff; border:none;
                 background:${isDark ? '#444' : '#eee'}; border-radius:6px; font-weight:500; cursor:pointer; opacity:0.5;">Export</button>

            </div>
        `;
        document.body.appendChild(dialog);
        
        const list = dialog.querySelector('#cgpt-w-n-list');
        const searchInput = dialog.querySelector('#cgpt-w-n-search');
        
        const btnExport = dialog.querySelector('#cgpt-w-n-add-existing');
        const btnCreateNew = dialog.querySelector('#cgpt-w-n-create-sub');
        const headerReconnectBtn = dialog.querySelector('#cgpt-w-n-header-reconnect');

        // Header Reconnect Handler
        headerReconnectBtn.onclick = () => {
            chrome.storage.local.remove(['navgpt_notion_token', 'navgpt_notion_workspace'], () => {
                dialog.remove();
                showWritingNotionConnectDialog();
            });
        };
        
        let selectedPageId = null;
        let selectedPageType = null;
        let pages = [];

        const loadPages = async (query = '') => {
            list.innerHTML = `<div style="padding:20px; text-align:center;">Searching...</div>`;
            try {
                pages = await WritingNotionAPI.search(token, query);
                renderList();
            } catch (e) {
                list.innerHTML = `<div style="padding:10px; color:red;">Error: ${e.message}</div>`;
            }
        };

        const renderList = () => {
            list.innerHTML = '';
            if (pages.length === 0) {
                 list.innerHTML = `
                    <div style="padding:24px; text-align:center; color:${isDark ? '#aaa' : '#666'}; font-size:13px; line-height:1.6;">
                        <div style="font-weight:600; margin-bottom:8px;">No pages found</div>
                        <div style="margin-bottom:16px;">
                            Make sure you have granted access to the specific pages you want to export to.
                            <br>Go to the page in Notion > <b>...</b> > <b>Connections</b> > Add <b>FlowSpace</b>.
                        </div>
                        <button id="cgpt-w-n-reconnect" style="padding:8px 12px; background:${isDark ? '#444' : '#eee'}; border:none; border-radius:6px; cursor:pointer; color:inherit; font-size:12px;">
                            Reconnect & Update Access
                        </button>
                    </div>
                 `;
                 
                 const reconnectBtn = list.querySelector('#cgpt-w-n-reconnect');
                 if(reconnectBtn) {
                     reconnectBtn.onclick = () => {
                         chrome.storage.local.remove(['navgpt_notion_token', 'navgpt_notion_workspace'], () => {
                             dialog.remove();
                             showWritingNotionConnectDialog();
                         });
                     };
                 }
                 return;
            }
            pages.forEach(p => {
                const item = document.createElement('div');
                item.style.cssText = `padding:10px; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:10px; font-size:13px; border:1px solid transparent;`;
                const icon = p.icon?.emoji || (p.object === 'database' ? '🗄️' : '📄');

                item.innerHTML = `<span>${icon}</span> <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${p.title}</span>`;
                item.onclick = () => {
                    selectedPageId = p.id;
                    selectedPageType = p.object;
                    
                    // Button Logic
                    if (p.object === 'database') {
                        // Database: Export (Append) not allowed, only Create New
                        btnExport.disabled = true;
                        btnExport.style.opacity = '0.5';
                        
                        btnCreateNew.disabled = false;
                        btnCreateNew.style.opacity = '1';
                    } else {
                        // Page: Both allowed
                        btnExport.disabled = false;
                        btnExport.style.opacity = '1';
                        
                        btnCreateNew.disabled = false;
                        btnCreateNew.style.opacity = '1';
                    }

                    Array.from(list.children).forEach(c => c.style.background = 'none');
                    item.style.background = isDark ? '#3b82f6' : '#bfdbfe';
                };
                list.appendChild(item);
            });
        };
        
        loadPages();
        let timer;
        searchInput.oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => loadPages(e.target.value), 500); };
        dialog.querySelector('#cgpt-w-n-close').onclick = () => dialog.remove();
        
        // Handler: Export (Append)
        btnExport.onclick = async () => {
             if (!selectedPageId) return;
             btnExport.innerHTML = 'Exporting...';
             try {
             const blocks = window.buildWritingNotionBlocks(false); // Don't include title for append
                 await WritingNotionAPI.appendBlocks(token, selectedPageId, blocks);
                 showToast('Exported successfully!');
                 dialog.remove();
             } catch (e) {
                 alert('Export failed: ' + e.message);
                 btnExport.innerHTML = 'Export';
             }
        };

        // Handler: Create New Page (Sub Page)
        btnCreateNew.onclick = async () => {
             if (!selectedPageId) return;
             btnCreateNew.innerHTML = 'Creating...';
             try {
                 const blocks = window.buildWritingNotionBlocks(false); // Don't include title in body, it's the page name
                 await WritingNotionAPI.createPage(token, selectedPageId, selectedPageType, this.writingTitle || 'Untitled', blocks);
                 showToast('Page created successfully!');
                 dialog.remove();
             } catch (e) {
                 alert('Export failed: ' + e.message);
                 btnCreateNew.innerHTML = 'Create new page';
             }
        };
    };
    
    // --- Writing Google Docs Helpers ---
    const WritingGoogleAPI = {
         search: (token, query) => {
             return new Promise((resolve, reject) => {
                 chrome.runtime.sendMessage({ action: 'google_search', token, query }, (res) => {
                     if (res && res.success) resolve(res.data);
                     else reject(new Error(res ? res.error : 'Search failed'));
                 });
             });
         },
         createDoc: (token, parentId, name, htmlContent) => {
             return new Promise((resolve, reject) => {
                 chrome.runtime.sendMessage({ action: 'google_create', token, parentId, name, htmlContent }, (res) => {
                     if (res && res.success) resolve(res.data);
                     else reject(new Error(res ? res.error : 'Create failed'));
                 });
             });
         },
         appendContent: (token, docId, htmlContent) => {
              return new Promise((resolve, reject) => {
                  chrome.runtime.sendMessage({ action: 'google_append', token, docId, htmlContent }, (res) => {
                      if (res && res.success) resolve(res.data);
                      else reject(new Error(res ? res.error : 'Append failed'));
                  });
              });
         },
         appendRichContent: (token, docId, segments) => {
              return new Promise((resolve, reject) => {
                  chrome.runtime.sendMessage({ action: 'google_append_rich', token, docId, segments }, (res) => {
                      if (res && res.success) resolve(res.data);
                      else reject(new Error(res ? res.error : 'Append failed'));
                  });
              });
         }
    };

    const showWritingGoogleDocsConnectDialog = () => {
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:25010; width:320px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; text-align:center;`;
        dialog.innerHTML = `
            <div style="font-size:18px; font-weight:600; margin-bottom:12px;">Google Docs</div>
            <p style="font-size:14px; color:${isDark ? '#aaa' : '#666'}; margin-bottom:24px;">Connect your Google account.</p>
            <button id="cgpt-w-g-auth" style="width:100%; padding:10px; background:#000; color:#fff; border:none; border-radius:6px; font-weight:600; cursor:pointer; margin-bottom:12px;">Connect Google</button>
            <button id="cgpt-w-g-cancel" style="width:100%; padding:8px; background:none; border:none; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Cancel</button>
        `;
        document.body.appendChild(dialog); 
        
        dialog.querySelector('#cgpt-w-g-cancel').onclick = () => dialog.remove();
        dialog.querySelector('#cgpt-w-g-auth').onclick = () => {
             const btn = dialog.querySelector('#cgpt-w-g-auth');
             btn.innerHTML = 'Connecting...';
             chrome.runtime.sendMessage({ action: 'google_auth' }, (response) => {
                 if (response && response.success) {
                     chrome.storage.local.set({
                         navgpt_google_token: response.token
                     }, () => {
                         dialog.remove();
                         showWritingGoogleDocsSelectDialog(response.token);
                     });
                 } else {
                     alert('Connection failed: ' + (response ? response.error : 'Unknown'));
                     btn.innerHTML = 'Connect Google';
                 }
             });
        };
    };

    const showWritingGoogleDocsSelectDialog = (token) => {
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:25010; width:400px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; display:flex; flex-direction:column; max-height:80vh;`;
        dialog.innerHTML = `
            <div style="font-size:16px; font-weight:600; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span>Export to Google Docs</span>
                    <button id="cgpt-w-g-reconnect" style="font-size:11px; padding:2px 6px; border:1px solid ${isDark ? '#555' : '#ddd'}; background:none; border-radius:4px; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Reconnect</button>
                </div>
                <button id="cgpt-w-g-close" style="background:none; border:none; cursor:pointer;">✕</button>
            </div>
            <p style="font-size:12px; color:${isDark ? '#aaa' : '#666'}; margin-bottom:12px;">Select a <b>Folder</b> to create a doc inside it, or a <b>Document</b> to append. <br>Or just click <b>Create New Doc</b> to save in your root Drive.</p>
            <div id="cgpt-w-g-list" style="flex:1; overflow-y:auto; min-height:200px; display:flex; flex-direction:column; gap:4px; margin-bottom:16px;">Searching...</div>
            
            <div style="display:flex; justify-content:flex-end; gap: 10px;">            
                 <button id="cgpt-w-g-create-new" style="padding:8px 16px;  color:${isDark ? '#fff' : '#333'}; border:none; border-radius:6px; font-weight:500; cursor:pointer;">Create New Doc</button>
                 <button id="cgpt-w-g-append" disabled style="padding:8px 16px;  color:#fff; border:none;
                 background:${isDark ? '#444' : '#eee'}; border-radius:6px; font-weight:500; cursor:pointer; opacity:0.5;">Append to Doc</button>
            </div>
        `;
        document.body.appendChild(dialog);
        
        const list = dialog.querySelector('#cgpt-w-g-list');
        const btnCreate = dialog.querySelector('#cgpt-w-g-create-new');
        const btnAppend = dialog.querySelector('#cgpt-w-g-append');
        const btnReconnect = dialog.querySelector('#cgpt-w-g-reconnect');
        
        // Track selection
        let selectedId = null;
        let selectedMime = null;

        btnReconnect.onclick = () => {
             chrome.storage.local.remove(['navgpt_google_token'], () => {
                 dialog.remove();
                 showWritingGoogleDocsConnectDialog();
             });
        };
        
        const loadFiles = async () => {
            try {
                const files = await WritingGoogleAPI.search(token);
                list.innerHTML = '';
                if (!files || files.length === 0) {
                    list.innerHTML = `
                        <div style="padding:20px; text-align:center; color:${isDark ? '#aaa' : '#666'}; font-size:13px;">
                            No recent files found in this app.<br>
                            Click <b>Create New Doc</b> to start.
                        </div>`;
                    // Ensure create is enabled even if empty
                    return;
                }
                
                files.forEach(f => {
                    const item = document.createElement('div');
                    item.style.cssText = `padding:10px; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:10px; font-size:13px; border:1px solid transparent;`;
                    const isFolder = f.mimeType.includes('folder');
                    
                    const emoji = isFolder ? '📁' : '📄';

                    item.innerHTML = `<span>${emoji}</span> <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${f.name}</span>`;
                    item.onclick = () => {
                        selectedId = f.id;
                        selectedMime = f.mimeType;

                        Array.from(list.children).forEach(c => c.style.background = 'none');
                        item.style.background = isDark ? '#3b82f6' : '#bfdbfe';
                        
                        // Button Context Logic
                        if (isFolder) {
                             btnCreate.innerHTML = 'Create in Folder';
                             btnCreate.onclick = () => createDoc(f.id);
                             btnCreate.disabled = false;
                             btnCreate.style.opacity = '1';
                             
                             btnAppend.disabled = true;
                             btnAppend.style.opacity = '0.5';
                        } else {
                             btnCreate.innerHTML = 'Create New Doc'; // Reset
                             btnCreate.onclick = () => createDoc(null); // Back to root creation default

                             btnAppend.disabled = false;
                             btnAppend.style.opacity = '1';
                        }
                    };
                    list.appendChild(item);
                });
            } catch (e) {
                list.innerHTML = `<div style="padding:10px; color:red;">Error: ${e.message}</div>`;
            }
        };
        
        loadFiles();
        
        dialog.querySelector('#cgpt-w-g-close').onclick = () => dialog.remove();
        
        const createDoc = async (parentId) => {
             btnCreate.innerHTML = 'Creating...';
             try {
                 const title = this.writingTitle || 'Untitled';
                 document.body.style.cursor = 'wait';
                 
                 // Clean HTML for Google Docs
                 const cleanContent = cleanHtmlForGoogleDocs(this.writingContent || '');
                 const html = `<html><head><title>${title}</title></head><body>${cleanContent}</body></html>`;
                 
                 await WritingGoogleAPI.createDoc(token, parentId, title, html); // parentId null = root
                 
                 document.body.style.cursor = 'default';
                 showToast('Document created successfully!');
                 dialog.remove();
             } catch (e) {
                 document.body.style.cursor = 'default';
                 alert('Error: ' + e.message);
                 btnCreate.innerHTML = 'Create New Doc';
             }
        };

        // Default create action (Root)
        btnCreate.onclick = () => createDoc(null);

        const appendDoc = async (docId) => {
             // Use closed-over selectedId if argument not passed
             const targetId = docId || selectedId;
             if (!targetId) return;

             btnAppend.innerHTML = 'Appending...';
             try {
                 // Clean HTML for Google Docs - append without title
                 const cleanContent = cleanHtmlForGoogleDocs(this.writingContent || '');
                 const html = cleanContent;
                 
                 await WritingGoogleAPI.appendContent(token, targetId, html);
                 showToast('Appended successfully!');
                 dialog.remove();
             } catch (e) {
                 alert('Error: ' + e.message);
                 btnAppend.innerHTML = 'Append to Doc';
             }
        };

        btnAppend.onclick = () => appendDoc(selectedId);
    };

    // Make Notion dialogs and block builder globally accessible for saved notes export
    window.showWritingNotionConnectDialog = showWritingNotionConnectDialog;
    window.showWritingNotionPageSelectDialog = showWritingNotionPageSelectDialog;
    window.buildWritingNotionBlocks = buildWritingNotionBlocks;
    
    window.showWritingGoogleDocsConnectDialog = showWritingGoogleDocsConnectDialog;
    window.showWritingGoogleDocsSelectDialog = showWritingGoogleDocsSelectDialog;
    
    // Initialize Slash Menu
    this.setupSlashMenu(editor);

  } // End toggleWritingMode

  setupSlashMenu(editor) {
      // 1. Create Menu UI
      let menu = document.getElementById('cgpt-slash-menu');
      if (menu) menu.remove();
      
      menu = document.createElement('div');
      menu.id = 'cgpt-slash-menu';
      const isDark = this.detectDarkMode();
      menu.style.cssText = `
          position: fixed; display: none; flex-direction: column;
          background: ${isDark ? '#2d2d30' : '#fff'};
          border: 1px solid ${isDark ? '#444' : '#ddd'};
          border-radius: 6px;
          box-shadow: 0 4px 12px rgba(0,0,0,0.2);
          z-index: 22000; width: 220px; max-height: 300px;
          overflow-y: auto; padding: 6px; font-family: -apple-system, sans-serif;
      `;
      document.body.appendChild(menu);
  
      const commands = [
          { id: 'h1', label: 'Heading 1', icon: 'H1', desc: 'Big section heading', cmd: 'formatBlock', val: 'H1' },
          { id: 'h2', label: 'Heading 2', icon: 'H2', desc: 'Medium section heading', cmd: 'formatBlock', val: 'H2' },
          { id: 'h3', label: 'Heading 3', icon: 'H3', desc: 'Small section heading', cmd: 'formatBlock', val: 'H3' },
          { id: 'p', label: 'Paragraph', icon: 'P', desc: 'Standard text', cmd: 'formatBlock', val: 'P' },
          { id: 'ul', label: 'Bullet List', icon: '•', desc: 'Create a simple bulleted list', cmd: 'insertUnorderedList' },
          { id: '.', label: 'Bullet List', icon: '•', desc: 'Shortcut', cmd: 'insertUnorderedList', hidden: true },
          { id: 'ol', label: 'Numbered List', icon: '1.', desc: 'Create a list with numbering', cmd: 'insertOrderedList' },
          { id: '1.', label: 'Numbered List', icon: '1.', desc: 'Shortcut', cmd: 'insertOrderedList', hidden: true },
          // Removed quote and code as requested
          { id: 'div', label: 'Divider', icon: '—', desc: 'Visually divide sections', cmd: 'insertHorizontalRule' },
          { id: 'd', label: 'Divider', icon: '—', desc: 'Shortcut', cmd: 'insertHorizontalRule', hidden: true },
          { id: 'bold', label: 'Bold', icon: 'B', desc: 'Toggle bold', cmd: 'bold' },
          { id: 'italic', label: 'Italic', icon: 'I', desc: 'Toggle italic', cmd: 'italic' }
      ];
  
      let activeIndex = 0;
      let filteredCommands = [];
  
      const renderMenu = (filter = '') => {
          menu.innerHTML = '';
          filteredCommands = commands.filter(c => 
              !c.hidden && // Filter out hidden shortcuts
              (c.id.toLowerCase().startsWith(filter.toLowerCase()) || 
              c.label.toLowerCase().includes(filter.toLowerCase()))
          );
  
          if (filteredCommands.length === 0) {
              menu.style.display = 'none';
              return;
          }
  
          filteredCommands.forEach((cmd, idx) => {
              const item = document.createElement('div');
              const isActive = idx === activeIndex;
              item.style.cssText = `
                  padding: 8px 12px; cursor: pointer; border-radius: 4px;
                  display: flex; align-items: center; gap: 10px;
                  background: ${isActive ? (isDark ? '#3b82f6' : '#edf5ff') : 'transparent'};
                  color: ${isActive && isDark ? '#fff' : (isDark ? '#ececf1' : '#333')};
                  transition: background 0.1s;
              `;
              item.innerHTML = `
                  <div style="width:24px; height:24px; display:flex; align-items:center; justify-content:center; border:1px solid ${isDark ? '#555' : '#eee'}; border-radius:4px; font-size:11px; font-weight:700; background:${isDark ? '#333' : '#fff'}; color:${isDark ? '#fff' : '#000'};">${cmd.icon}</div>
                  <div style="flex:1;">
                      <div style="font-size:13px; font-weight:600;">${cmd.label}</div>
                      <div style="font-size:11px; opacity:0.7;">${cmd.desc}</div>
                  </div>
              `;
              item.onmouseenter = () => { activeIndex = idx; renderMenu(filter); };
              // Use mousedown to prevent focus loss from editor
              item.onmousedown = (e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  executeCmd(cmd);
              };
              menu.appendChild(item);
          });
          
          if (filteredCommands.length > 0) {
               menu.style.display = 'flex';
               // Auto-scroll
               const activeItem = menu.children[activeIndex];
               if(activeItem) activeItem.scrollIntoView({ block: 'nearest' });
          }
      };
  
      const executeCmd = (cmd) => {
          editor.focus();
          
          const sel = window.getSelection();
          if (!sel.rangeCount) return;

          const range = sel.getRangeAt(0);
          let textNode = range.startContainer;
          
          // Handle case where selection is on the Element (e.g. <div>|</div>)
          if (textNode.nodeType === 1) {
              if (textNode.childNodes.length > 0 && range.startOffset > 0) {
                  // Try to get the text node before the cursor
                  const child = textNode.childNodes[range.startOffset - 1];
                  if (child.nodeType === 3) {
                      textNode = child;
                  } else if (range.startOffset < textNode.childNodes.length) {
                      // Or maybe the one after? (Unlikely for end-of-typing)
                      const next = textNode.childNodes[range.startOffset];
                      if(next.nodeType === 3) textNode = next; 
                  }
              } else if (textNode.childNodes.length > 0) {
                  // specific case for start
                  const first = textNode.firstChild;
                   if (first.nodeType === 3) textNode = first;
              }
          }

          // 1. Remove the slash command text (e.g., "/bold")
          if (textNode.nodeType === 3) {
             const content = textNode.textContent;
             // We assume the cursor is AFTER the command if triggered by Space/Enter
             // or we need to find the command string ending at cursor or near it.
             
             // The simple lastIndexOf strategy works if we assume user JUST typed it.
             const offset = range.endOffset;
             const slashIndex = content.lastIndexOf('/', offset - 1);
             
             if (slashIndex !== -1) {
                 const cmdRange = document.createRange();
                 cmdRange.setStart(textNode, slashIndex);
                 cmdRange.setEnd(textNode, offset);
                 cmdRange.deleteContents();
                 
                 // Fix for Cursor Jumping:
                 // If the text node is now empty (or nearly so), the cursor might jump to the previous line.
                 // We insert a Zero Width Space to hold the line open and the cursor in place.
                 if (textNode.textContent.length === 0) {
                     const zws = document.createTextNode('\u200B');
                     textNode.parentNode.insertBefore(zws, textNode);
                     textNode.parentNode.removeChild(textNode); // Remove empty old node
                     textNode = zws; // Update reference
                     
                     // Reset selection to this new node
                     const r = document.createRange();
                     r.setStart(textNode, 1); // After ZWS
                     r.collapse(true);
                     sel.removeAllRanges();
                     sel.addRange(r);
                 }
             }
          }

          // 2. Execute Command
          // Inline commands: Apply to the WHOLE BLOCK text (User requirement: "format existing text")
          const inlineCmds = ['bold', 'italic', 'underline', 'strikeThrough', 'subscript', 'superscript'];
          
          if (inlineCmds.includes(cmd.cmd) || (cmd.cmd === 'formatBlock' && cmd.val === 'PRE')) {
              // Select the entire parent block content to apply style
              const parentBlock = textNode.parentElement || editor;
              
              // Don't select if it's the editor root itself, try to find closest block
              const block = parentBlock.closest('div, p, h1, h2, h3, h4, h5, li, blockquote, pre') || parentBlock;
              
              if (block && block !== editor && block.isContentEditable) {
                  const blockRange = document.createRange();
                  blockRange.selectNodeContents(block);
                  sel.removeAllRanges();
                  sel.addRange(blockRange);
                  
                  // Execute
                  if (cmd.cmd === 'formatBlock') { // Code block case
                      document.execCommand('formatBlock', false, cmd.val);
                  } else {
                      document.execCommand(cmd.cmd, false, null);
                  }
                  
                  // Collapse to end
                  sel.collapseToEnd();
              } else {
                   // Fallback for weird selection
                   document.execCommand(cmd.cmd, false, null);
              }
          } 
          else {
              // Block Commands (Headings, Lists, etc.)
              if (cmd.cmd === 'formatBlock' || cmd.cmd === 'insertUnorderedList' || cmd.cmd === 'insertOrderedList') {
                   // If textNode is effectively empty or we just deleted the content, 
                   // ensure we are targeting the current block element.
                   const parent = textNode.parentElement || editor;
                   const block = parent.closest('div, p, h1, h2, h3, h4, h5, li') || parent;
                   
                   if(block && block !== editor) {
                       // We don't need to select ALL for headings usually, but ensuring focus is inside the block helps.
                       // Use collapse to Start of block to prevent jumping? 
                       // actually execCommand works best on a collapsed cursor INSIDE the block.
                       
                       // Just ensure selection is *inside* this block.
                       if (!sel.containsNode(block, true)) {
                           const r = document.createRange();
                           r.selectNodeContents(block);
                           r.collapse(false); // End
                           sel.removeAllRanges();
                           sel.addRange(r);
                       }
                   }
              }
              
              if (cmd.cmd === 'formatBlock') {
                   document.execCommand('formatBlock', false, cmd.val);
              } else {
                   document.execCommand(cmd.cmd, false, cmd.val || null);
              }
          }
          
          menu.style.display = 'none';
          activeIndex = 0;
      };
  
      // Listeners
      editor.addEventListener('keydown', (e) => {
          if (menu.style.display === 'flex') {
              if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  activeIndex = (activeIndex + 1) % filteredCommands.length;
                  renderMenu(menu.dataset.filter || '');
              } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  activeIndex = (activeIndex - 1 + filteredCommands.length) % filteredCommands.length;
                  renderMenu(menu.dataset.filter || '');
              } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filteredCommands[activeIndex]) executeCmd(filteredCommands[activeIndex]);
              } else if (e.key === 'Escape') {
                  menu.style.display = 'none';
              }
          }
          
          // Direct Execution (Space)
          if (e.code === 'Space' && !e.shiftKey) { 
               const sel = window.getSelection();
               if (sel.isCollapsed && sel.anchorNode.nodeType === 3) {
                   const text = sel.anchorNode.textContent;
                   const offset = sel.anchorOffset;
                   const slashIndex = text.lastIndexOf('/', offset);
                   if (slashIndex !== -1 && slashIndex < offset) {
                       const typedCode = text.substring(slashIndex + 1, offset).toLowerCase();
                       // Strict match for direct commands (no partials)
                       const match = commands.find(c => c.id === typedCode);
                       if (match) {
                           e.preventDefault(); 
                           executeCmd(match); 
                       }
                   }
               }
          }
      });
  
      editor.addEventListener('keyup', (e) => {
          if (e.key === '/') {
               activeIndex = 0;
               menu.dataset.filter = '';
               renderMenu('');
               positionMenu();
               return;
          }
          
          if (menu.style.display === 'flex') {
               // Update Filter
               const sel = window.getSelection();
               if(sel.rangeCount) {
                   const text = sel.anchorNode.textContent;
                   const slashIdx = text.lastIndexOf('/');
                   if(slashIdx !== -1) {
                       const query = text.substring(slashIdx + 1);
                       if(query.includes(' ') || query.length > 10) { 
                           menu.style.display = 'none'; 
                       } else {
                           menu.dataset.filter = query;
                           renderMenu(query);
                       }
                   } else {
                       menu.style.display = 'none';
                   }
               }
          }
      });
      
      const positionMenu = () => {
          const sel = window.getSelection();
          if(sel.rangeCount) {
              const range = sel.getRangeAt(0);
              const rect = range.getBoundingClientRect();
              menu.style.top = (rect.bottom + 8) + 'px';
              menu.style.left = rect.left + 'px';
          }
      };
      
      // Close on click outside
      document.addEventListener('mousedown', (e) => {
          if (menu && menu.style.display === 'flex' && !menu.contains(e.target) && !editor.contains(e.target)) {
              menu.style.display = 'none';
          }
      });
  }
    showSaveContextPopup(rect, text, messageId) {
        let popup = document.getElementById('cgpt-save-context-popup');
        if (popup) popup.remove();

        popup = document.createElement('div');
        popup.id = 'cgpt-save-context-popup';
        const isDark = document.documentElement.classList.contains('dark');
        
        popup.style.cssText = `
            position: fixed;
            display: flex;
            flex-direction: column;
            gap: 6px;
            background: ${isDark ? '#2d2d2d' : '#ffffff'};
            border: 1px solid ${isDark ? '#444' : '#ddd'};
            border-radius: 8px;
            padding: 8px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25);
            z-index: 2147483647;
            width: 260px;
            font-family: -apple-system, sans-serif;
            animation: fadeIn 0.1s ease;
        `;
        
        // Add style for fadeIn
        if (!document.getElementById('cgpt-popup-style')) {
             const s = document.createElement('style');
             s.id = 'cgpt-popup-style';
             s.textContent = `@keyframes fadeIn { from { opacity:0; transform:translateY(-5px); } to { opacity:1; transform:translateY(0); } }`;
             document.head.appendChild(s);
        }

        popup.innerHTML = `
            <textarea placeholder="Add optional context/comment..." style="
                width: 100%;
                height: 50px;
                padding: 6px;
                border-radius: 6px;
                border: 1px solid ${isDark ? '#555' : '#ccc'};
                background: ${isDark ? '#383838' : '#fff'};
                color: ${isDark ? '#fff' : '#333'};
                font-size: 13px;
                resize: none;
                font-family: inherit;
                outline: none;
            "></textarea>
            <div style="display:flex; justify-content:flex-end; gap:6px;">
                <button id="cgpt-ctx-cancel" style="
                    padding: 4px 10px;
                    border-radius: 4px;
                    border: 1px solid ${isDark ? '#555' : '#ddd'};
                    background: transparent;
                    color: ${isDark ? '#aaa' : '#666'};
                    font-size: 11px;
                    cursor: pointer;
                ">Cancel</button>
                <button id="cgpt-ctx-save" style="
                    padding: 4px 10px;
                    border-radius: 4px;
                    border: none;
                    background: #10a37f;
                    color: white;
                    font-size: 11px;
                    font-weight: 500;
                    cursor: pointer;
                ">Save</button>
            </div>
        `;

        document.body.appendChild(popup);

        // Position
        const top = rect.bottom + 10;
        const left = rect.left;
        
        // Boundary checks
        popup.style.top = `${Math.min(top, window.innerHeight - 200)}px`;
        popup.style.left = `${Math.min(left, window.innerWidth - 300)}px`;

        const textarea = popup.querySelector('textarea');
        textarea.focus();

        // Handlers
        const close = () => {
            popup.remove();
            document.removeEventListener('mousedown', checkClickOutside);
        };

        const save = () => {
            const comment = textarea.value.trim();
            const comments = comment ? [comment] : [];
            
            chrome.storage.local.get({ saved_notes: [] }, (res) => {
                 const notes = res.saved_notes;
                 const newNote = {
                     id: Date.now().toString(),
                     text: text,
                     chatName: document.title,
                     url: window.location.href,
                     timestamp: new Date().toISOString(),
                     labels: [], 
                     pinned: false, 
                     comments: comments,
                     messageId: messageId || null
                 };
                 notes.unshift(newNote);
                 chrome.storage.local.set({ saved_notes: notes }, () => {
                     this.showToast('Saved to notes');
                     close();
                     // Also close selection menu
                     const menu = document.getElementById('cgpt-chat-selection-menu');
                     if(menu) menu.style.display = 'none';
                     window.getSelection().removeAllRanges();
                 });
             });
        };

        popup.querySelector('#cgpt-ctx-cancel').onclick = close;
        popup.querySelector('#cgpt-ctx-save').onclick = save;
        
        textarea.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                save();
            }
            if (e.key === 'Escape') close();
        });

        const checkClickOutside = (e) => {
            if (!popup.contains(e.target)) {
                close();
            }
        };
        
        // Delay adding listener to prevent immediate close if generated by click
        setTimeout(() => document.addEventListener('mousedown', checkClickOutside), 100);
    }


  setupSelectionMenu() {
    let menu = null;

    const getCid = () => {
      const m = window.location.href.match(/\/c\/([a-z0-9-]{36})/);
      return m ? m[1] : 'default-chat';
    };

    const isDarkTheme = () => document.documentElement.classList.contains('dark');

    const handleMouseUp = (e) => {
        const sel = window.getSelection();
        const text = sel.toString().trim();
        
        if (!text || text.length === 0) {
          if (menu) menu.style.display = 'none';
          return;
        }

        // Check if inside assistant message
        let node = sel.anchorNode;
        if (node && node.nodeType === 3) node = node.parentElement;
        if (!node) return;

        // Robust selector
        const assistantMsg = node.closest('.markdown, .prose, [data-message-author-role="assistant"], .agent-turn');
        
        if (!assistantMsg) {
          if (menu) menu.style.display = 'none';
          return;
        }

        // Found valid selection in assistant message:
        // Allow native menu to show (removed stopPropagation)

        // Create Menu if not exists
        if (!menu) {
          menu = document.createElement('div');
          menu.id = 'cgpt-chat-selection-menu';
          const isDark = isDarkTheme();
          menu.style.cssText = `
            position: fixed;
            display: none;
            align-items: center;
            gap: 6px;
            background: ${isDark ? '#2d2d2d' : '#ffffff'};
            border: 1px solid ${isDark ? '#444' : '#ddd'};
            border-radius: 8px;
            padding: 4px 6px;
            box-shadow: 0 4px 12px rgba(0,0,0,0.2);
            z-index: 2147483647 !important;
            pointer-events: auto;
          `;

          // Send to Visual Canvas Button
          const sendBtn = document.createElement('button');
          sendBtn.title = 'Create Sticky Note in Visual Canvas';
          // Use File+Plus icon instead of Paper Plane to match Visual Canvas Stickies
          sendBtn.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
               <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"></path>
               <path d="M14 2v6h6"></path>
               <line x1="12" y1="18" x2="12" y2="12"></line>
               <line x1="9" y1="15" x2="15" y2="15"></line>
          </svg>`;
          sendBtn.style.cssText = `
            display: flex; align-items: center; justify-content: center;
            width: 32px; height: 32px;
            border: none; border-radius: 6px;
            background: transparent; color: inherit;
            cursor: pointer; transition: background 0.2s;
          `;
          sendBtn.onmouseenter = () => sendBtn.style.background = isDarkTheme() ? '#3e3f42' : '#f0f0f0';
          sendBtn.onmouseleave = () => sendBtn.style.background = 'transparent';

          sendBtn.onmousedown = (e) => e.stopPropagation(); // Prevent clearing selection
          sendBtn.onclick = (e) => {
            e.preventDefault();
            let finalText = window.getSelection().toString().trim();
            if(!finalText && menu.dataset.selectedText) finalText = menu.dataset.selectedText;
            
            if (!finalText) return;
            const selText = finalText;
            
            // Check if Visual Overlay is active
            const overlay = document.getElementById('cgpt-visual-overlay');
            if (overlay && overlay.style.display !== 'none') {
                 console.log('[NavGPT] Visual Overlay active, dispatching sticky request...');
                 // Dispatch to Visual Overlay for correct placement
                 const rect = menu.getBoundingClientRect();
                 document.dispatchEvent(new CustomEvent('cgpt-create-sticky-request', { 
                     detail: { 
                         text: selText, 
                         x: rect.left, 
                         y: rect.top 
                     } 
                 }));
                 console.log('[NavGPT] Dispatch sent.');
                 menu.style.display = 'none';
                 window.getSelection().removeAllRanges();
                 return;
            }

            const cid = getCid();
            
            // Create Sticky Note logic (Fallback/Offline)
            const safeText = selText.replace(/\n/g, '<br>');
            const key = `cgpt-visual-${cid}`;
            
            chrome.storage.local.get([key], (result) => {
                let state = result[key] || {};
                if (!state.manualCards) state.manualCards = [];

                // Smart Placement (replicated for global scope)
                const BOX_W = 260;
                const BOX_H = 260;
                const startX = 100; 
                const startY = 100;
                
                let cx = startX;
                let cy = startY;
                let attempts = 0;
                
                const existing = state.manualCards.map(c => ({x: parseFloat(c.x), y: parseFloat(c.y)}));
                
                while (attempts < 50) {
                     const isClear = !existing.some(p => Math.abs(p.x - cx) < BOX_W && Math.abs(p.y - cy) < BOX_H);
                     if (isClear) break;
                     
                     const radius = Math.floor(attempts / 8) + 1;
                     const angle = (attempts % 8) * (Math.PI / 4);
                     const dist = radius * 260;
                     
                     cx = startX + Math.cos(angle) * dist;
                     cy = startY + Math.sin(angle) * dist;
                     attempts++;
                }

                const newItem = {
                    id: Date.now().toString(),
                    text: safeText,
                    x: cx,
                    y: cy,
                    type: 'sticky'
                };
                
                state.manualCards.push(newItem);
                
                chrome.storage.local.set({ [key]: state }, () => {
                    document.dispatchEvent(new CustomEvent('cgpt-visual-update-request', { detail: { cid } }));
                    showToast('Sticky note created');
                    menu.style.display = 'none';
                    window.getSelection().removeAllRanges();
                });
            });
          };

          // Save Note Button
          const saveBtn = document.createElement('button');
          saveBtn.title = 'Save to Notes';
          saveBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`;
          saveBtn.style.cssText = `
            display: flex; align-items: center; justify-content: center;
            width: 32px; height: 32px;
            border: none; border-radius: 6px;
            background: transparent; color: inherit;
            cursor: pointer; transition: background 0.2s;
          `;
          saveBtn.onmouseenter = () => saveBtn.style.background = isDarkTheme() ? '#3e3f42' : '#f0f0f0';
          saveBtn.onmouseleave = () => saveBtn.style.background = 'transparent';

          saveBtn.onmousedown = (e) => e.stopPropagation();
          saveBtn.onclick = (e) => {
             e.stopPropagation();
             e.preventDefault();
             let finalText = window.getSelection().toString().trim();
             if(!finalText && menu.dataset.selectedText) finalText = menu.dataset.selectedText;
             const selText = finalText;
             if (!selText) return;
             
             // Get menu rect for positioning
             const menuRect = menu.getBoundingClientRect();
             
             // Capture messageId
             let messageId = null;
             const anchor = window.getSelection().anchorNode;
             if (anchor) {
                 const msgEl = anchor.parentElement ? anchor.parentElement.closest('[data-message-id]') : null;
                 if (msgEl) messageId = msgEl.getAttribute('data-message-id');
             }

             this.showSaveContextPopup(menuRect, selText, messageId);
          };

          menu.appendChild(sendBtn);
          
          // Send to Writing Canvas Button
          const writingBtn = document.createElement('button');
          writingBtn.title = 'Send to Writing Doc';
          writingBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>`;
          writingBtn.style.cssText = `
            display: flex; align-items: center; justify-content: center;
            width: 32px; height: 32px;
            border: none; border-radius: 6px;
            background: transparent; color: inherit;
            cursor: pointer; transition: background 0.2s;
          `;
          writingBtn.onmouseenter = () => writingBtn.style.background = isDarkTheme() ? '#3e3f42' : '#f0f0f0';
          writingBtn.onmouseleave = () => writingBtn.style.background = 'transparent';

          writingBtn.onmousedown = (e) => e.stopPropagation();
          writingBtn.onclick = (e) => {
             e.stopPropagation();
             e.preventDefault();
             let finalText = window.getSelection().toString().trim();
             if(!finalText && menu.dataset.selectedText) finalText = menu.dataset.selectedText;
             const selText = finalText;
             if (!selText) return;
             
             const cid = getCid();
             const storageKey = `cgpt-writing-${cid}`;
             
             chrome.storage.local.get([storageKey], (res) => {
                 const data = res[storageKey] || {};
                 let content = data.content || '';
                 
                 // Append
                 const cleanContent = content.replace(/<p style="color:#aaa;">Press "\/ \+ format" then "Space" to format text, ex: write "\/h2" then press "space" for Heading 2<\/p>/g, '')
                                             .replace(/<p>Press 'space' to ask AI, or just start writing...<\/p>/g, '');
                 content = cleanContent + (cleanContent ? '\n\n' : '') + selText;
                 
                 const newData = { ...data, content };
                 
                 chrome.storage.local.set({ [storageKey]: newData }, () => {
                     // Update local state
                     this.writingContent = content;
                     
                     // Update if open
                     const panel = document.getElementById('cgpt-writing-panel');
                     if (panel) {
                         const editor = panel.querySelector('[contenteditable="true"]:not([placeholder="Untitled"])');
                         if (editor) editor.innerHTML = content; 
                     }
                     
                     showToast('Sent to Writing Doc');
                     if (menu) menu.style.display = 'none';
                     window.getSelection().removeAllRanges();
                 });
             });
          };
          menu.appendChild(writingBtn);

          // Add Divider
          const div = document.createElement('div');
          div.style.cssText = 'width:1px; height:20px; background: ' + (isDarkTheme() ? '#555' : '#ddd');
          menu.appendChild(div);
          menu.appendChild(saveBtn);
          document.body.appendChild(menu);
        }

        // Position Menu (Fixed)
        // Store text to persist if selection is lost
        if (text) menu.dataset.selectedText = text;

        if (window.getSelection().rangeCount === 0) return;
        
        const range = window.getSelection().getRangeAt(0);
        const rect = range.getBoundingClientRect();
        
        const menuHeight = 40;
        const menuWidth = 80;
        
        // Position BELOW selection to avoid native menu overlap
        let top = rect.bottom + 8; // Default below
        let left = rect.left + (rect.width / 2) - (menuWidth / 2);
        
        // Check if falls off bottom
         if (top > window.innerHeight - 50) {
             // Fallback to above if not enough space below
             top = rect.top - menuHeight - 12;
         }
         
         left = Math.max(10, Math.min(left, window.innerWidth - menuWidth - 10));

        menu.style.display = 'flex';
        menu.style.top = top + 'px';
        menu.style.left = left + 'px';
        
        const isDark = isDarkTheme();
        menu.style.background = isDark ? '#2d2d2d' : '#ffffff';
        menu.style.border = isDark ? '1px solid #444' : '1px solid #ddd';
        menu.style.color = isDark ? '#fff' : '#333';
        
    };

    const showToast = (text) => {
        const t = document.createElement('div');
        // Blue tick icon
        t.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>${text}</span>
        `;
        t.style.cssText = `
            position: fixed; top: 24px; left: 50%; transform: translateX(-50%) translateY(-10px);
            background: #ffffff; color: #171717; padding: 10px 18px; border-radius: 99px;
            font-size: 14px; font-weight: 500; box-shadow: 0 10px 30px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.05);
            z-index: 2147483647; opacity: 0; transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
            display: flex; align-items: center; gap: 10px; pointer-events: none;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        `;
        document.body.appendChild(t);
        
        requestAnimationFrame(() => {
            t.style.opacity = '1';
            t.style.transform = 'translateX(-50%) translateY(0)';
        });
        
        setTimeout(() => {
            t.style.opacity = '0';
            t.style.transform = 'translateX(-50%) translateY(-10px)';
            setTimeout(() => t.remove(), 300);
        }, 2000);
    };

    // Keyboard Shortcuts Listener
    document.addEventListener('keydown', (e) => {
        // Only trigger if text is selected
        const sel = window.getSelection();
        const text = sel.toString().trim();
        if (!text) return;

        // Ensure selection is within assistant message (reuse logic from handleMouseUp logic implicitly by checking menu visibility or re-validating)
        // For robustness, we'll re-validate context briefly or just allow it if menu is visible?
        // Let's re-validate context to be safe.
        let node = sel.anchorNode;
        if (node && node.nodeType === 3) node = node.parentElement;
        if (!node) return;
        // Valid Contexts:
        // 1. Assistant Message (.markdown, .prose, etc.)
        // 2. Visual Canvas (.cgpt-visual-content, .cgpt-v-card, .cgpt-v-section)
        // 3. Flow Doc / Writing Mode (#cgpt-writing-panel, .cgpt-writing-editor)
        
        const validContext = node.closest('.markdown, .prose, [data-message-author-role="assistant"], .agent-turn, .cgpt-visual-content, #cgpt-writing-panel, #cgpt-assistant-sidebar');
        if (!validContext) return;

        // CTRL + (No Shift/Alt) + Shortcuts
        if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey) {
            
            // Sticky Note: Ctrl + Q (Quick Note)
            if (e.key.toLowerCase() === 'q') {
                e.preventDefault();
                e.stopPropagation();
                
                const menu = document.getElementById('cgpt-chat-selection-menu');
                if (menu) {
                    const btn = menu.querySelector('button[title="Create Sticky Note in Visual Canvas"]');
                    if (btn) btn.click();
                }
            }

            // Save Note: Ctrl + S (Save) - Overrides "Save Page As"
            if (e.key.toLowerCase() === 's') {
                e.preventDefault();
                e.stopPropagation();
                const menu = document.getElementById('cgpt-chat-selection-menu');
                if (menu) {
                    const btn = menu.querySelector('button[title="Save to Notes"]');
                    if (btn) btn.click();
                }
            }

            // Write: Ctrl + E (Edit/Editor)
            if (e.key.toLowerCase() === 'e') {
                e.preventDefault();
                e.stopPropagation();
                const menu = document.getElementById('cgpt-chat-selection-menu');
                if (menu) {
                     const btn = menu.querySelector('button[title="Send to Writing Doc"]');
                     if (btn) btn.click();
                }
            }
            
            // Chat: Ctrl + A (Add to Context)
             if (e.key.toLowerCase() === 'a') {
                e.preventDefault();
                e.stopPropagation();
                
                // Logic for "Add to Context Pill"
                const noteId = 'doc-' + Date.now();
                const promptArea = document.querySelector('#prompt-textarea');
                const form = document.querySelector('form');
                
                if (promptArea && form) {
                     if (!window._cgptContextTexts) window._cgptContextTexts = [];
                     window._cgptContextTexts.push({ id: noteId, text: text });
                     
                     let pillsContainer = form.querySelector('.cgpt-pills-container');
                     if (!pillsContainer) {
                         pillsContainer = document.createElement('div');
                         pillsContainer.className = 'cgpt-pills-container';
                         pillsContainer.style.cssText = 'display:flex; flex-wrap:wrap; padding:4px 8px;';
                         form.insertBefore(pillsContainer, form.firstChild);
                     }
                     
                     const pill = document.createElement('div');
                     pill.className = 'cgpt-note-pill';
                     pill.dataset.noteId = noteId;
                     const isDark = isDarkTheme();
                     pill.style.cssText = `display:inline-flex; align-items:center; gap:6px; background:${isDark ? '#2d2d2d' : '#e8e8e8'}; border:1px solid ${isDark ? '#555' : '#ccc'}; border-radius:16px; padding:4px 8px 4px 10px; margin:4px; max-width:200px; font-size:12px;`;
                     
                     pill.innerHTML = `
                         <span>📋</span>
                         <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:120px;">${text.substring(0, 25)}${text.length > 25 ? '...' : ''}</span>
                         <span class="cgpt-pill-remove" style="cursor:pointer; display:flex; align-items:center; justify-content:center; width:16px; height:16px; border-radius:50%; margin-left:2px; opacity:0.6; transition:opacity 0.2s;">
                           <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                         </span>
                     `;
                     
                     const removeBtn = pill.querySelector('.cgpt-pill-remove');
                     removeBtn.onmouseenter = () => removeBtn.style.opacity = '1';
                     removeBtn.onmouseleave = () => removeBtn.style.opacity = '0.6';
                     removeBtn.onclick = (e) => {
                         e.stopPropagation();
                         pill.remove();
                         window._cgptContextTexts = window._cgptContextTexts.filter(item => item.id !== noteId);
                         const container = form.querySelector('.cgpt-pills-container');
                         if (container && container.children.length === 0) container.remove();
                     };

                     pillsContainer.appendChild(pill);
                     showToast('Added to Chat Context');
                     window.getSelection().removeAllRanges();
                     const menu = document.getElementById('cgpt-chat-selection-menu');
                     if(menu) menu.style.display = 'none';
                }
            }
        }
    });

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('keyup', (e) => {
        // Also support keyboard selection (Shift+Arrows)
        if (e.key === 'Shift') handleMouseUp(e);
    });
    
    document.addEventListener('mousedown', (e) => {
        if (menu && menu.style.display !== 'none') {
            if (!menu.contains(e.target)) {
                menu.style.display = 'none';
            }
        }
    });

    window.addEventListener('scroll', () => {
         if (menu) menu.style.display = 'none';
    }, { capture: true, passive: true });
  }

    // --- Paywall Logic ---

    getConversationId() {
        const m = window.location.href.match(/\/c\/([a-z0-9-]{36})/);
        return m ? m[1] : 'default-chat';
    }

    async checkPaywallStatus() {
        const cid = this.getConversationId();
        
        // 1. Check Local Cache for Pro Status
        const local = await chrome.storage.local.get(['pro_status', 'visual_canvas_usage']);
        if (local.pro_status === true) return true;

        // 2. Check Server for Pro Status (via Background)
        try {
            const response = await chrome.runtime.sendMessage({ 
                action: 'check_paywall_status', 
                installationId: cid 
            });

            if (response && response.success && response.data.pro) {
                chrome.storage.local.set({ pro_status: true });
                return true;
            }
        } catch (e) {
            console.error("Paywall Check Failed:", e);
        }

        // 3. Check Free Tier Usage
        // Limit: 3 unique chats
        let usage = local.visual_canvas_usage || [];
        
        // If already used in this chat, allow
        if (usage.includes(cid)) return true;

        // If usage < 3, allow and track
        if (usage.length < 3) {
            usage.push(cid);
            chrome.storage.local.set({ visual_canvas_usage: usage });
            return true;
        }

        // Limit reached
        return false;
    }

    showPaywallModal() {
        const modalId = 'cgpt-paywall-modal';
        if (document.getElementById(modalId)) return;

        const modal = document.createElement('div');
        modal.id = modalId;
        modal.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
            background: rgba(0,0,0,0.7); z-index: 22000;
            display: flex; align-items: center; justify-content: center;
            font-family: Söhne, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Noto Sans, sans-serif, Helvetica Neue, Arial, Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji;
            backdrop-filter: blur(4px);
        `;

        // Sparkle Icon SVG
        const sparkleIcon = `
        <svg width="60" height="60" viewBox="0 0 60 60" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M30 0L33.5 24.5L58 28L33.5 31.5L30 56L26.5 31.5L2 28L26.5 24.5L30 0Z" fill="#FFE600"/>
            <path d="M48 6L50 18L62 20L50 22L48 34L46 22L34 20L46 18L48 6Z" fill="#00D1FF"/>
            <path d="M12 36L14 48L26 50L14 52L12 64L10 52L-2 50L10 48L12 36Z" fill="#FF80FF"/>
        </svg>
        `;

        const checkIcon = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10a37f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        `;

        modal.innerHTML = `
            <div style="
                background: #18181b; 
                color: #fff;
                padding: 40px; 
                border-radius: 16px; 
                width: 420px;
                box-shadow: 0 20px 50px rgba(0,0,0,0.5);
                text-align: center; 
                position: relative;
                border: 1px solid #333;
            ">
                <button id="cgpt-paywall-close" style="
                    position: absolute; top: 16px; right: 16px; 
                    background: none; border: none; color: #888; 
                    cursor: pointer; padding: 4px;
                    display: flex; align-items: center; justify-content: center;
                    transition: color 0.2s;
                ">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>

                <div style="margin-bottom: 24px; display: flex; justify-content: center; filter: drop-shadow(0 0 10px rgba(255,230,0,0.3));">
                    ${sparkleIcon}
                </div>

                <h2 style="
                    font-size: 28px; 
                    font-weight: 700; 
                    margin: 0 0 12px 0;
                    letter-spacing: -0.5px;
                ">Upgrade to Pro</h2>

                <p style="
                    font-size: 15px; 
                    color: #a1a1aa; 
                    line-height: 1.5; 
                    margin: 0 0 32px 0;
                    padding: 0 10px;
                ">
                    You've reached the free limit of 3 Visual Canvas chats. Upgrade to unlock unlimited visual thinking.
                </p>

                <div style="
                    background: #27272a; 
                    border-radius: 8px; 
                    padding: 20px;
                    text-align: left;
                    margin-bottom: 32px;
                ">
                    <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px; font-size: 15px;">
                        ${checkIcon} <span>Unlimited Visual Canvas</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 12px; margin-bottom: 12px; font-size: 15px;">
                        ${checkIcon} <span>Priority Support</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 12px; font-size: 15px;">
                        ${checkIcon} <span>Early Access features</span>
                    </div>
                </div>

                <button id="cgpt-paywall-upgrade" style="
                    background: #10a37f; 
                    color: white; 
                    border: none; 
                    padding: 14px; 
                    border-radius: 8px; 
                    font-weight: 600; 
                    cursor: pointer; 
                    font-size: 16px;
                    width: 100%;
                    transition: background 0.2s;
                    box-shadow: 0 4px 12px rgba(16, 163, 127, 0.3);
                ">
                    Unlock Pro - $5/mo
                </button>
                
                <div style="margin-top: 16px; font-size: 13px; color: #666; display: flex; justify-content: center; gap: 8px; align-items: center;">
                    <span>Secure payment via Stripe</span>
                    <span style="width: 3px; height: 3px; background: #666; border-radius: 50%;"></span>
                    <button id="cgpt-paywall-restore" style="
                        background: none; border: none; padding: 0; color: #888; 
                        text-decoration: underline; cursor: pointer; font-size: 13px;
                    ">Restore Purchase</button>
                </div>
            </div>
        `;
        
        document.body.appendChild(modal);

        // Hover effects
        const btn = modal.querySelector('#cgpt-paywall-upgrade');
        btn.onmouseenter = () => btn.style.background = '#0d8a6a';
        btn.onmouseleave = () => btn.style.background = '#10a37f';
        
        const closeBtn = modal.querySelector('#cgpt-paywall-close');
        closeBtn.onmouseenter = () => closeBtn.style.color = '#fff';
        closeBtn.onmouseleave = () => closeBtn.style.color = '#888';

        const restoreBtn = modal.querySelector('#cgpt-paywall-restore');
        restoreBtn.onmouseenter = () => restoreBtn.style.color = '#aaa';
        restoreBtn.onmouseleave = () => restoreBtn.style.color = '#888';


        modal.querySelector('#cgpt-paywall-close').onclick = () => modal.remove();

        modal.querySelector('#cgpt-paywall-upgrade').onclick = async () => {
            try {
                btn.innerText = 'Loading...';
                const cid = this.getConversationId();
                const returnUrl = window.location.href;
                
                const response = await chrome.runtime.sendMessage({
                    action: 'create_checkout_session',
                    payload: {
                        installation_id: cid,
                        return_url: returnUrl
                    }
                });
                
                if (response && response.success && response.data.url) {
                    window.location.href = response.data.url;
                } else {
                    alert('Error starting checkout: ' + (response?.error || 'Unknown error'));
                    btn.innerText = 'Unlock Pro - $5/mo';
                }
            } catch (e) {
                console.error(e);
                alert('Connection Error');
                btn.innerText = 'Unlock Pro - $5/mo';
            }
        };

        modal.querySelector('#cgpt-paywall-restore').onclick = async () => {
            restoreBtn.innerText = 'Checking...';
            const cid = this.getConversationId();
            try {
                const response = await chrome.runtime.sendMessage({ 
                    action: 'check_paywall_status', 
                    installationId: cid 
                });

                if (response && response.success && response.data.pro) {
                    chrome.storage.local.set({ pro_status: true });
                    alert('Purchase Restored! You have Pro access.');
                    modal.remove();
                    this.showVisualOverlay();
                    this.markActive("visual");
                } else {
                    alert('No subscription found for this chat ID.');
                    restoreBtn.innerText = 'Restore Purchase';
                }
            } catch (e) {
                alert('Check failed: ' + e.message);
                restoreBtn.innerText = 'Restore Purchase';
            }
        };
    }


    showVisualOverlay() {
      const OVERLAY_ID = 'cgpt-visual-overlay';
      let overlay = document.getElementById(OVERLAY_ID);
      const chatTitle = (document.title || 'Prompts').replace(' - ChatGPT', '');
      
      const updateLayout = () => {
         if (!overlay || overlay.style.display === 'none') return;
         
         const leftOffset = 0; // Cover full screen including sidebar

         overlay.style.left = '0px';
         overlay.style.bottom = '0px';
         overlay.style.width = '100vw';
         
         // Cutout Logic for Input
         const form = document.querySelector('form');
         if (form) {
             const rect = form.getBoundingClientRect();
             // We create a polygon that covers the whole screen but "dips" into a hole for the form
             // Note: clip-path polygon winding. A simple way for a bottom-notch or hole:
             // 0,0 -> 100%,0 -> 100%,100% -> right,100% -> right,top -> left,top -> left,100% -> 0,100% -> 0,0
             
             // Coordinates
             const rLeft = rect.left;
             const rRight = rect.right;
             const rTop = rect.top;
             const rBottom = rect.bottom; // Usually window height or close
             const winH = window.innerHeight;
             
             // Ensure we don't break if rect is weird
             if (rRight > rLeft && rBottom > rTop) {
                 // Notch from bottom
                 // If there is space below the form, we expose it too? 
                 // Usually user wants the input. The input sits at bottom.
                 // Let's cut from rTop down to bottom of screen for that width.
                 
                 const poly = `polygon(
                    0% 0%, 
                    0% 100%, 
                    ${rLeft}px 100%, 
                    ${rLeft}px ${rTop}px, 
                    ${rRight}px ${rTop}px, 
                    ${rRight}px 100%, 
                    100% 100%, 
                    100% 0%
                 )`;
                 overlay.style.clipPath = poly;
             } else {
                 overlay.style.clipPath = 'none';
             }
             
             // Update Sidebar Position
             // Update Sidebar Position
             const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
             
             // Shared Metrics
             const GAP = 20; 
             const PROMPT_ICON_BOTTOM = 96; // 20 top + 32 prompt + 12 gap + 32 graph
             const bottomDist = winH - rTop; 
             const bottomOffset = bottomDist + GAP;
             
             // Prompt List Max Height
             // WindowHeight - Top(20) - BottomOffset - GraphIcon(44)
             const promptMaxH = winH - 20 - bottomOffset - 44;
             overlay.style.setProperty('--prompt-max-height', `${promptMaxH}px`);

             if (sidebar) {
                 sidebar.style.top = '72px';
                 sidebar.style.bottom = `${bottomOffset}px`;
                 sidebar.style.height = 'auto';
             }
         } else {
             overlay.style.clipPath = 'none';
             // Fallback
             overlay.style.setProperty('--prompt-max-height', 'calc(100vh - 144px)');
             // Fallback if no form
             const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
             if (sidebar) {
                 sidebar.style.top = '72px';
                 sidebar.style.bottom = '30px';
                 sidebar.style.height = 'auto';
             }
         }
      };
      
      // Observe form resize (textarea growth)
      this._formObserver = new ResizeObserver(() => updateLayout());
      const existingForm = document.querySelector('form');
      if (existingForm) this._formObserver.observe(existingForm);

      if (overlay) {
        const titleSpan = overlay.querySelector('.cgpt-v-prompt-header span');
        if(titleSpan) titleSpan.textContent = chatTitle;
        overlay.style.display = 'flex';
        updateLayout();
        window.addEventListener('resize', updateLayout);
        
        // Reload content if switching chats
        if (overlay.reloadContent) {
           overlay.reloadContent();
        }
        
        return;
      }

      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.style.cssText = `
        position: fixed; top: 0; right: 0;
        z-index: 20000;
        background: var(--navgpt-bg, #f9f9f9);
        color: var(--navgpt-fg, #333);
        display: flex; flex-direction: column;
        overflow: hidden;
        font-family: Söhne, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, Cantarell, Noto Sans, sans-serif, Helvetica Neue, Arial, Apple Color Emoji, Segoe UI Emoji, Segoe UI Symbol, Noto Color Emoji;
      `;
      
      // Theme
      const isDark = this.detectDarkMode();
      if (isDark) {
         overlay.style.background = '#202123'; // Darker bg for infinite canvas feel
         overlay.style.color = '#ececf1';
      }

      const loadingBarStyle = `
          @keyframes cgpt-loading-bar { 
              0% { transform: translateX(-100%); } 
              50% { transform: translateX(0%); } 
              100% { transform: translateX(100%); } 
          }
      `;

      overlay.innerHTML = `
        <style>${loadingBarStyle}</style>
        <!-- Loading Bar -->
        <div id="cgpt-v-loading" style="position:absolute; top:50%; left:50%; transform:translate(-50%, -50%); z-index:20001; width:200px; height:4px; background:${isDark ? '#444' : '#eee'}; border-radius:2px; overflow:hidden; pointer-events:none;">
            <div style="width:100%; height:100%; background:${isDark ? '#fff' : '#10a37f'}; animation: cgpt-loading-bar 1.5s infinite linear;"></div>
        </div>

        <div style="position:absolute; top:20px; left:50%; transform:translateX(-50%); z-index:100; display:flex; gap:8px; background:${isDark ? '#2d2d30' : '#fff'}; border:1px solid ${isDark ? '#444' : '#ddd'}; border-radius:8px; padding:4px; box-shadow:0 2px 10px rgba(0,0,0,0.1);">
           <button id="cgpt-v-add-sticky" title="Create Sticky Note" style="padding:6px; background:none; border:none; cursor:pointer; color:inherit; border-radius:4px; display:flex; align-items:center; justify-content:center;">
               <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                   <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"></path>
                   <path d="M14 2v6h6"></path>
                   <line x1="12" y1="18" x2="12" y2="12"></line>
                   <line x1="9" y1="15" x2="15" y2="15"></line>
               </svg>
           </button>
           <div style="width:1px; height:16px; background:${isDark ? '#444' : '#ddd'}; margin:0 2px;"></div>
           <button id="cgpt-v-add-shape" title="Add Shape" style="padding:6px; background:none; border:none; cursor:pointer; color:inherit; border-radius:4px; display:flex; align-items:center; justify-content:center;">
               <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                   <rect x="3" y="3" width="7" height="7"></rect>
                   <circle cx="17.5" cy="6.5" r="3.5"></circle>
                   <path d="M3 13h18v8H3z"></path>
               </svg>
           </button>
           <div style="width:1px; height:16px; background:${isDark ? '#444' : '#ddd'}; margin:0 2px;"></div>
           <button id="cgpt-v-add-section" title="Add Section" style="padding:6px; background:none; border:none; cursor:pointer; color:inherit; border-radius:4px; display:flex; align-items:center; justify-content:center;">
               <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="3 3">
                 <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
               </svg>
           </button>
           <div style="width:1px; height:16px; background:${isDark ? '#444' : '#ddd'}; margin:0 2px;"></div>
           <button id="cgpt-v-add-text" title="Add Text" style="padding:6px; background:none; border:none; cursor:pointer; color:inherit; border-radius:4px; display:flex; align-items:center; justify-content:center;">
               <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                   <path d="M4 7V4h16v3"></path>
                   <path d="M9 20h6"></path>
                   <path d="M12 4v16"></path>
               </svg>
           </button>
           <div style="width:1px; height:16px; background:${isDark ? '#444' : '#ddd'}; margin:0 2px;"></div>
           <button id="cgpt-v-add-comment" title="Add Comment" style="padding:6px; background:none; border:none; cursor:pointer; color:inherit; border-radius:4px; display:flex; align-items:center; justify-content:center;">
               <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                 <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
               </svg>
           </button>
           <div style="width:1px; height:16px; background:${isDark ? '#444' : '#ddd'}; margin:0 2px;"></div>
           <button id="cgpt-v-export" title="Export" style="padding:6px; background:none; border:none; cursor:pointer; color:inherit; border-radius:4px; display:flex; align-items:center; justify-content:center;">
                <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
                  <polyline points="16 6 12 2 8 6"></polyline>
                  <line x1="12" y1="2" x2="12" y2="15"></line>
                </svg>
           </button>
        </div>
        
        <div id="cgpt-export-menu" style="display:none; position:absolute; top:70px; left:50%; transform:translateX(-50%); background:${isDark ? '#2d2d30' : '#fff'}; border:1px solid ${isDark ? '#444' : '#ddd'}; border-radius:8px; box-shadow:0 10px 25px rgba(0,0,0,0.2); z-index:200; flex-direction:column; min-width:140px; overflow:hidden;">
            <button data-fmt="gdocs" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
               <svg viewBox="0 0 24 24" fill="currentColor" style="width:20px; height:20px;"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.8 0-8.6-3.893-8.6-8.72s3.8-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .533 5.333.533 12S5.867 24 12.48 24c3.44 0 6.013-1.133 8.053-3.24 2.08-2.08 2.76-5.013 2.76-7.44 0-.733-.053-1.44-.16-2.133h-10.653z"/></svg> Google Docs
            </button>
            <button data-fmt="doc" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
               <span>📄</span> Docs
            </button>
            <button data-fmt="pdf" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
               <span>📑</span> PDF
            </button>
            <button data-fmt="text" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
               <span>📝</span> Text
            </button>
            <button data-fmt="json" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
               <span>📦</span> JSON
            </button>
            <button data-fmt="image" style="text-align:left; padding:12px 16px; background:none; border:none; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
               <span>🖼️</span> Image (PNG)
            </button>
            <button data-fmt="notion" style="text-align:left; padding:12px 16px; background:none; border:none; color:inherit; cursor:pointer; font-size:14px; width:100%; display:flex; align-items:center; gap:8px;">
                <svg viewBox="0 0 24 24" style="width:20px; height:20px;" fill="currentColor"><path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047.28.047.606v14.178c0 1.492 0 3.451-2.988 3.358-.746.046-1.026-.047-2.196-.466L3.292 20.065c-.28 0-.513-.746-.513-1.026V4.442c0-.327.28-.653 1.68-.234zm2.848 10.352L14.722 6.54v8.16l-7.415 8.02V14.56zm10.729 4.57V8.59l-2.614 2.146v8.438l2.614-1.26v.933z"/></svg> Notion
            </button>
        </div>

        <!-- Left Controls Container -->
        <div id="cgpt-v-left-controls" style="
            position: absolute;
            top: 20px;
            left: 20px;
            z-index: 100;
            display: flex;
            flex-direction: column;
            gap: 12px;
            align-items: flex-start;
        ">
            <!-- Styles for Scrollbar -->
            <style>
                #cgpt-v-prompt-items::-webkit-scrollbar {
                    width: 4px;
                }
                #cgpt-v-prompt-items::-webkit-scrollbar-track {
                    background: transparent;
                }
                #cgpt-v-prompt-items::-webkit-scrollbar-thumb {
                    background: ${isDark ? '#555' : '#ccc'};
                    border-radius: 4px;
                }
                #cgpt-v-prompt-items::-webkit-scrollbar-thumb:hover {
                    background: ${isDark ? '#666' : '#bbb'};
                }
            </style>
            <!-- Prompt List Container -->
            <div id="cgpt-v-prompt-list" style="
                position: relative;
                width: 32px; /* Default collapsed width */
                height: 32px;
                max-height: none;
                background: ${isDark ? '#2d2d30' : '#fff'};
                border: 1px solid ${isDark ? '#444' : '#ddd'};
                border-radius: 8px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.1);
                overflow: hidden;
                display: flex;
                flex-direction: column;
            ">
                <div class="cgpt-v-prompt-header" style="
                    padding: 0;
                    height: 32px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    gap: 12px;
                    border-bottom: none;
                    cursor: pointer;
                    white-space: nowrap;
                    color: ${isDark ? '#ececf1' : '#333'};
                ">
                    <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" class="icon-sm" stroke-linecap="round" stroke-linejoin="round" style="min-width: 14px;">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                    </svg>
                    <span style="font-weight: 600; opacity: 0; transition: opacity 0.2s; display: none;">${chatTitle}</span>
                </div>
                <div id="cgpt-v-prompt-items" style="
                    flex: 1;
                    overflow-y: auto;
                    padding: 8px;
                    display: none;
                    flex-direction: column;
                    gap: 8px;
                    opacity: 0; /* Default hidden */
                    transition: opacity 0.3s ease;
                ">
                    <!-- Items injected here -->
                </div>
            </div>


        </div>
        
        <div id="cgpt-v-text-menu" style="display:none; position:fixed; z-index:10050; background:${isDark ? '#2d2d30' : '#fff'}; border:1px solid ${isDark ? '#444' : '#ddd'}; border-radius:8px; box-shadow:0 4px 12px rgba(0,0,0,0.2); padding:4px;">
           <button id="cgpt-v-make-sticky" title="Create Sticky Note" style="padding:8px; background:none; border:none; cursor:pointer; color:inherit; border-radius:4px; display:flex; align-items:center; gap:6px; font-size:13px;">
               <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none">
                 <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"/>
                 <path d="M14 2v6h6"/>
                 <line x1="12" y1="18" x2="12" y2="12"/>
                 <line x1="9" y1="15" x2="15" y2="15"/>
               </svg>
               <span>Make Sticky Note</span>
           </button>
        </div>

        <div style="position:absolute; top:20px; right:20px; z-index:100; display:flex; gap:8px;">
           <button id="cgpt-visual-close-btn" style="background:${isDark ? '#2d2d30' : '#fff'}; border:1px solid ${isDark ? '#444' : '#ddd'}; border-radius:8px; padding:6px; cursor:pointer; color:${isDark ? '#ececf1' : '#333'}; box-shadow:0 2px 10px rgba(0,0,0,0.1); width:32px; height:32px; display:flex; align-items:center; justify-content:center;">
             <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
               </svg>
            </button>
         </div>


        <!-- Zoom Controls (Figma Style) -->
        <div id="cgpt-v-zoom-controls" style="
            position: absolute; 
            bottom: 20px; 
            right: 20px; 
            background: ${isDark ? '#2d2d30' : '#fff'}; 
            border: 1px solid ${isDark ? '#444' : '#ddd'}; 
            border-radius: 6px; 
            display: flex; 
            align-items: center; 
            box-shadow: 0 2px 5px rgba(0,0,0,0.1); 
            z-index: 100;
        ">
            <button id="cgpt-v-zoom-out" title="Zoom Out" style="padding: 8px 12px; background:none; border:none; cursor:pointer; color:inherit; border-right: 1px solid ${isDark ? '#444' : '#eee'}; display:flex; align-items:center;">
                <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none"><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            </button>
            <span id="cgpt-v-zoom-label" style="padding: 0 12px; font-size: 13px; font-weight: 500; min-width: 48px; text-align: center; cursor: pointer; user-select: none;">100%</span>
            <button id="cgpt-v-zoom-in" title="Zoom In" style="padding: 8px 12px; background:none; border:none; cursor:pointer; color:inherit; border-left: 1px solid ${isDark ? '#444' : '#eee'}; display:flex; align-items:center;">
                <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            </button>
        </div>

         <!-- Scrollable Canvas Container -->
         <!-- Scrollable Canvas Container -->
         <div id="cgpt-visual-viewport" style="width:100%; height:100%; overflow:hidden; position:relative; cursor: default; touch-action: none; background-color: ${isDark ? '#1e1e1e' : '#f5f5f5'}; background-image: radial-gradient(${isDark ? '#444' : '#d4d4d4'} 0.2px, transparent 0.2px); background-size: 20px 20px;">
            <div id="cgpt-visual-content" style="position:absolute; transform-origin: 0 0; will-change: transform; min-height: 100%; min-width: 100%;">
               <svg id="cgpt-visual-connections" style="position:absolute; top:0; left:0; width:1px; height:1px; overflow:visible; pointer-events:none; z-index:0;">
                   <defs>
                       <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="10" refY="3.5" orient="auto">
                           <polygon points="0 0, 10 3.5, 0 7" fill="${isDark ? '#888' : '#ccc'}" />
                       </marker>
                   </defs>
               </svg>
               <!-- Cards go here -->
            </div>
            </div>
         </div>

          <!-- Assistant Message Sidebar (Floating Left) -->
          <div id="cgpt-assistant-sidebar" style="position: absolute; top: 72px; left: 20px; width: 30vw; height: calc(100% - 152px); background: ${isDark ? '#2d2d30' : '#fff'}; border: 1px solid ${isDark ? '#444' : '#ddd'}; border-radius: 0px 24px 24px 24px; z-index: 1500; display: none; flex-direction: column; box-shadow: 0 4px 24px rgba(0,0,0,0.2);">
             <div style="padding: 16px; 
             border-radius: 0px 24px 0px 0px;border-bottom: 1px solid ${isDark ? '#444' : '#eee'}; display: flex; justify-content: space-between; align-items: center; background: inherit;">
                <span id="cgpt-sidebar-title" style="font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 90%;">Assistant Message</span>
                <div style="display:flex; align-items:center; gap:2px; margin-left: auto;">
                    <button id="cgpt-assistant-sidebar-edit" title="Edit Message" style="background:none; border:none; cursor:pointer; color:inherit; padding: 4px;">
                        <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                    </button>
                    <button id="cgpt-assistant-sidebar-export" title="Export Message" style="background:none; border:none; cursor:pointer; color:inherit; padding: 4px;">
                        <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path><polyline points="16 6 12 2 8 6"></polyline><line x1="12" y1="2" x2="12" y2="15"></line></svg>
                    </button>
                    <button id="cgpt-assistant-sidebar-close" style="background:none; border:none; cursor:pointer; color:inherit; padding: 4px;">
                        <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" stroke-width="2" fill="none"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                    </button>
                </div>
            </div>
            <style>
                #cgpt-assistant-sidebar-content {
                    -webkit-overflow-scrolling: touch;
                    will-change: scroll-position;
                    scroll-behavior: smooth;
                }
                #cgpt-assistant-sidebar-content h1, #cgpt-assistant-sidebar-content h2, #cgpt-assistant-sidebar-content h3, 
                #cgpt-assistant-sidebar-content h4, #cgpt-assistant-sidebar-content h5, #cgpt-assistant-sidebar-content h6 {
                    margin: 16px 0 8px 0; font-weight: 600;
                }
                #cgpt-assistant-sidebar-content h1 { font-size: 1.5em; }
                #cgpt-assistant-sidebar-content h2 { font-size: 1.3em; }
                #cgpt-assistant-sidebar-content h3 { font-size: 1.15em; }
                #cgpt-assistant-sidebar-content p { margin: 8px 0; }
                #cgpt-assistant-sidebar-content ul, #cgpt-assistant-sidebar-content ol { 
                    margin: 8px 0; padding-left: 24px; 
                }
                #cgpt-assistant-sidebar-content li { margin: 4px 0; }
                #cgpt-assistant-sidebar-content pre {
                    background: ${isDark ? '#1e1e1e' : '#f5f5f5'};
                    border-radius: 6px; padding: 12px; overflow-x: auto; margin: 12px 0;
                    font-family: 'Menlo', 'Monaco', 'Courier New', monospace; font-size: 13px;
                }
                #cgpt-assistant-sidebar-content code {
                    background: ${isDark ? '#3a3a3a' : '#e8e8e8'};
                    padding: 2px 6px; border-radius: 4px; font-family: 'Menlo', 'Monaco', 'Courier New', monospace; font-size: 0.9em;
                }
                #cgpt-assistant-sidebar-content pre code {
                    background: none; padding: 0;
                }
                #cgpt-assistant-sidebar-content blockquote {
                    border-left: 3px solid ${isDark ? '#555' : '#ddd'}; padding-left: 12px; margin: 12px 0; color: ${isDark ? '#aaa' : '#666'};
                }
                #cgpt-assistant-sidebar-content table {
                    border-collapse: collapse; width: 100%; margin: 12px 0;
                }
                #cgpt-assistant-sidebar-content th, #cgpt-assistant-sidebar-content td {
                    border: 1px solid ${isDark ? '#555' : '#ddd'}; padding: 8px; text-align: left;
                }
                #cgpt-assistant-sidebar-content th {
                    background: ${isDark ? '#3a3a3a' : '#f0f0f0'};
                }
                #cgpt-assistant-sidebar-content a { color: #10a37f; text-decoration: underline; }
                #cgpt-assistant-sidebar-content img { max-width: 100%; height: auto; border-radius: 4px; margin: 8px 0; }
                
                /* Custom Scrollbar */
                #cgpt-assistant-sidebar-content::-webkit-scrollbar {
                    width: 4px;
                }
                #cgpt-assistant-sidebar-content::-webkit-scrollbar-track {
                    background: transparent;
                }
                #cgpt-assistant-sidebar-content::-webkit-scrollbar-thumb {
                    background: ${isDark ? '#555' : '#ccc'};
                    border-radius: 4px;
                }
                #cgpt-assistant-sidebar-content::-webkit-scrollbar-thumb:hover {
                    background: ${isDark ? '#666' : '#bbb'};
                }
            </style>
            <div id="cgpt-assistant-sidebar-content" style="flex: 1; overflow-y: auto; padding: 20px; font-size: 14px; line-height: 1.6;"></div>
        </div>

       `;
      
      document.body.appendChild(overlay);

      // --- Logic ---
      const viewport = overlay.querySelector('#cgpt-visual-viewport');
      const content = overlay.querySelector('#cgpt-visual-content');
      const connectionsSvg = overlay.querySelector('#cgpt-visual-connections');
      const closeBtn = overlay.querySelector('#cgpt-visual-close-btn');
      const exportBtn = overlay.querySelector('#cgpt-v-export');
      const exportMenu = overlay.querySelector('#cgpt-export-menu');
      const textMenu = overlay.querySelector('#cgpt-v-text-menu');
      const makeStickyBtn = overlay.querySelector('#cgpt-v-make-sticky');

      // Selection Logic
      let selectionTimer = null;
      document.addEventListener('selectionchange', () => {
          if (selectionTimer) clearTimeout(selectionTimer);
          selectionTimer = setTimeout(() => {
              handleSelection();
          }, 200);
      });

      const handleSelection = () => {
          // We only care about selection if overlay is visible
          if (overlay.style.display === 'none') return;
          
          const sel = window.getSelection();
          if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
              if (textMenu) textMenu.style.display = 'none';
              return;
          }
          
          const txt = sel.toString().trim();
          if (!txt) {
              if (textMenu) textMenu.style.display = 'none';
              return;
          }
          
          // Check if inside a card
          const anchor = sel.anchorNode;
          const focus = sel.focusNode;
          const anchorEl = anchor.nodeType === 3 ? anchor.parentElement : anchor;
          const focusEl = focus.nodeType === 3 ? focus.parentElement : focus;
          
          // Must be inside .cgpt-v-card .cgpt-v-body (assistant or user)
          const cardBody = anchorEl.closest('.cgpt-v-body');
          if (!cardBody || !cardBody.closest('.cgpt-v-card') || !focusEl.closest('.cgpt-v-body')) {
              if (textMenu) textMenu.style.display = 'none';
              return;
          }

          // Only specific roles? User asked for "assistant message card". 
          // Let's check card role
          const card = cardBody.closest('.cgpt-v-card');
          if (!card || card.classList.contains('user')) { 
              // User specifically asked for assistant message card, but usually it's good for both.
              // Let's limit to assistant per request "assistant message card".
              // Actually the user said: "infinite canvas > assistant message card > edit > select text"
              // But wait, assistant cards are not editable by default? 
              // Ah, earlier we made them editable: "body.contentEditable = "true";"
              // So yes.
              if (card.classList.contains('user')) {
                   // Optional: decide if we want for user cards too? 
                   // User request says "assistant message card". I'll stick to that strictly?
                   // "infinite canvas > assistant message card > edit > select text"
                   // I will check for assistant role (which is usually absence of .user or presence of .assistant)
              }
          }
          
          // Show Menu
          const range = sel.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          
          if(textMenu) {
              textMenu.style.display = 'flex';
              // Position above selection
              const menuH = textMenu.offsetHeight || 40;
              const menuW = textMenu.offsetWidth || 150;
              
              let top = rect.top - menuH - 8;
              let left = rect.left + (rect.width/2) - (menuW/2);
              
              // Constraints
              if (top < 10) top = rect.bottom + 8;
              if (left < 10) left = 10;
              if (left + menuW > window.innerWidth) left = window.innerWidth - menuW - 10;
              
              textMenu.style.top = top + 'px';
              textMenu.style.left = left + 'px';
          }
      };

      if(makeStickyBtn) {
          makeStickyBtn.onmousedown = (e) => e.preventDefault(); // Prevent clearing selection
          makeStickyBtn.addEventListener('click', (e) => {
              e.stopPropagation(); // prevent lost selection?
              const sel = window.getSelection();
              if(!sel) return;
              const txt = sel.toString().trim();
              if(txt) {
                  const r = textMenu.getBoundingClientRect();
                  const vRect = overlay.querySelector('#cgpt-visual-viewport').getBoundingClientRect();
                  // Create sticky note at menu position (canvas coords)
                  const menuX = (r.left - vRect.left - state.panX) / state.scale;
                  const menuY = (r.top - vRect.top - state.panY) / state.scale;

                  const safeText = txt.replace(/\n/g, '<br>'); // preserve lines
                  
                  // Use Smart Placement even here to avoid overlaps if user clicks repeatedly or selects same text
                  // We use menu position as "seed" but check for collisions
                  let finalX = menuX + 20;
                  let finalY = menuY + 20;
                  
                  if (typeof findSmartPosition === 'function') {
                      const sp = findSmartPosition(finalX, finalY);
                      finalX = sp.x;
                      finalY = sp.y;
                  }

                  const newCard = {
                      id: Date.now().toString(),
                      text: safeText,
                      x: finalX,
                      y: finalY
                  };
                  manualCards.push(newCard);
                  saveState();
                  renderManualCards();
                  
                  // Clear selection
                  sel.removeAllRanges();
                  textMenu.style.display = 'none';
              }
          });
      }


       // Listen for external sticky creation requests (from sidebar/global selection)
       document.addEventListener('cgpt-create-sticky-request', (e) => {
           console.log('[NavGPT] Received sticky request', e.detail);
           if (!overlay || overlay.style.display === 'none') {
               console.log('[NavGPT] Overlay hidden/missing, ignoring.');
               return;
           }
           const { text, x, y } = e.detail;
           if (!text) return;
           
           try {
               // Calculate proper canvas position
               const vp = overlay.querySelector('#cgpt-visual-viewport');
               if(!vp) { console.error('[NavGPT] No viewport found'); return; }
               
               const vRect = vp.getBoundingClientRect();
               
               // Default to center if x,y missing
               let screenX = x || (vRect.left + vRect.width / 2);
               let screenY = y || (vRect.top + vRect.height / 2);
               
               // Ensure visibility vs Sidebar
               const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
               if (sidebar && sidebar.style.display !== 'none') {
                   const sbRect = sidebar.getBoundingClientRect();
                   if (screenX < sbRect.right + 20) {
                       screenX = sbRect.right + 50; 
                       if (screenY < sbRect.top) screenY = sbRect.top + 50;
                   }
               }
               
               // Safe State Access
               let panX = 0, panY = 0, scale = 1;
               if (typeof state !== 'undefined' && state) {
                   panX = state.panX || 0;
                   panY = state.panY || 0;
                   scale = state.scale || 1;
               } else {
                   console.warn('[NavGPT] State undefined, using defaults');
               }
               
               let canvasX = (screenX - vRect.left - panX) / scale;
               let canvasY = (screenY - vRect.top - panY) / scale;
               
               // Smart Placement
               if (typeof findSmartPosition === 'function') {
                   const sp = findSmartPosition(canvasX, canvasY);
                   canvasX = sp.x;
                   canvasY = sp.y;
               }

               const newCard = {
                   id: Date.now().toString(),
                   text: text.replace(/\n/g, '<br>'),
                   x: canvasX,
                   y: canvasY,
                   type: 'sticky'
               };
               
               if (typeof manualCards !== 'undefined') {
                   manualCards.push(newCard);
                   if (typeof saveState === 'function') saveState();
                   if (typeof renderManualCards === 'function') renderManualCards();
                   if (typeof showToast === 'function') showToast('Sticky note created');
                   console.log('[NavGPT] Sticky note created via request at', canvasX, canvasY);
               } else {
                   console.error('[NavGPT] manualCards undefined!');
               }
           } catch(err) {
               console.error('[NavGPT] Error processing sticky request:', err);
           }
       });

       // Helper to close export menu
       const shapeBtn = overlay.querySelector('#cgpt-v-add-shape');
       if (shapeBtn) {
           shapeBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               
               if (typeof showToast === 'function') showToast('Shape tool coming soon!');
           });
       }

       // Sidebar Export Logic
       const sidebarExportBtn = overlay.querySelector('#cgpt-assistant-sidebar-export');
       if (sidebarExportBtn) {
           sidebarExportBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               activeExportSource = 'sidebar';
               
               if(exportMenu) {
                   const rect = sidebarExportBtn.getBoundingClientRect();
                   const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
                   let leftPos = rect.left;
                   
                   if (sidebar) {
                       const sidebarRect = sidebar.getBoundingClientRect();
                       // Position to the RIGHT of the sidebar with some padding
                       leftPos = sidebarRect.right + 12;
                   }

                   // Align top with button, or slightly below header? 
                   // Let's align with button top for a "menu popping out side" look
                   exportMenu.style.top = rect.top + 'px';
                   exportMenu.style.left = leftPos + 'px'; 
                   exportMenu.style.transform = 'none';
                   exportMenu.style.display = 'flex';
                   
                   // Close other menus
                   if(textMenu) textMenu.style.display = 'none';
               }
           });
       }

       // Reset source on main export button
       if(exportBtn) {
           exportBtn.addEventListener('click', () => {
               activeExportSource = 'canvas';
               if(exportMenu) {
                    exportMenu.style.top = '70px';
                    exportMenu.style.left = '50%';
                    exportMenu.style.transform = 'translateX(-50%)';
               }
           });
       }

      const closeExportMenu = () => {
         if(exportMenu) exportMenu.style.display = 'none';
      };

      // Export Logic
      let activeExportSource = 'canvas'; 

      const handleExport = (format) => {
         closeExportMenu();

         let allItems = [];
         
         if (activeExportSource === 'sidebar') {
             const sidebarContent = overlay.querySelector('#cgpt-assistant-sidebar-content');
             if (sidebarContent) {
                 // Clone content or get HTML? 
                 // We want the text/html.
                 // For Notion/GDocs, existing logic uses .text and .html
                 allItems.push({
                     type: 'Assistant Message',
                     text: sidebarContent.innerText,
                     html: sidebarContent.innerHTML,
                     x: 0, y: 0
                 });
             }
         } else {
             // 1. Chat Cards - EXCLUDED FROM EXPORT
             // Only export manual sticky notes, not ChatGPT prompts/responses
             /*
             currentCards.forEach(c => {
                 const top = parseInt(c.element.style.top || 0);
                 const left = parseInt(c.element.style.left || 0);
                 const isUser = c.element.classList.contains('user');
                 const body = c.element.querySelector('.cgpt-v-body');
                 
                 // For export, we want the cleanest content
                 let text = body.innerText; 
                 let html = body.innerHTML;
                 
                 // If manual card, remove "Note Card" header? 
                 // Note: manual cards are stored in manualCards array, not currentCards usually?
                 // Wait, currentCards contains { element, collapsed }.
                 // renderManualCards doesn't push to currentCards.
                 
                 allItems.push({
                     type: isUser ? 'User Prompt' : 'Assistant Message',
                     text: text,
                     html: html,
                     x: left,
                     y: top
                 });
             });
             */
             
             // 2. Manual Sticky Notes (Only these are exported)
             // Filter by selected sections if any are selected
              let cardsToExport = manualCards;
         }
         
         // If sidebar source, we already populated allItems. 
         // If canvas source, we need to process cardsToExport.
         if (activeExportSource !== 'sidebar') {
             let cardsToExport = manualCards;


          if (typeof selectedManualIds !== 'undefined' && selectedManualIds.size > 0) {
               // Export only explicitly selected cards
               cardsToExport = manualCards.filter(c => selectedManualIds.has(c.id));
          } else {
               // Fallback: Check if any sections are selected
               const selectedSections = sections.filter(s => selectedSectionIds.has(s.id));

               if (selectedSections.length > 0) {
                   // Export cards from ALL selected sections
                   cardsToExport = manualCards.filter(data => {
                       // Check if card is in ANY of the selected sections
                       return selectedSections.some(selectedSection => {
                           const sX = selectedSection.x;
                           const sY = selectedSection.y;
                           const sW = selectedSection.width;
                           const sH = selectedSection.height;
                           
                           // Check containment (center point or strict?)
                           // Using approximation for dimensions if element not found
                           const cardEl = content.querySelector(`[data-manual-id="${data.id}"]`);
                           
                           // Default dimensions if not rendered
                           let cW = 240, cH = 100;
                           
                           if (data.type === 'sticky') {
                               cW = 240; cH = 240;
                           } else if (cardEl) {
                               cW = cardEl.offsetWidth;
                               cH = cardEl.offsetHeight;
                           }
                           
                           const cx = data.x + cW / 2;
                           const cy = data.y + cH / 2;
                           
                           return cx >= sX && cx <= (sX + sW) && cy >= sY && cy <= (sY + sH);
                       });
                   });
               }
          }

         cardsToExport.forEach(data => {
            allItems.push({
                type: '', // Removed "Note Card" label
                text: (data.text || '').replace(/<br\s*\/?>/gi, '\n'),
                html: (data.text || '').replace(/<br\s*\/?>/gi, '\n'), // Use plain text for HTML too, pre-wrap handles it
                x: data.x,
                y: data.y
            });
         });
         
         } // Close if activeExportSource !== 'sidebar'
         
         // Sort top-to-bottom, left-to-right
         allItems.sort((a, b) => (a.y - b.y) || (a.x - b.x));
         
         const baseTitle = (document.title || "Infinite Canvas").replace(' - ChatGPT', '');
         const title = `${baseTitle} Export`;
         const date = new Date().toLocaleString();

            if (format === 'notion') {
             
             // Check for existing token
             chrome.storage.local.get(['navgpt_notion_token', 'navgpt_notion_workspace'], (result) => {
                 
                 const token = result.navgpt_notion_token;
                 if (!token) {
                     // Show Connect Dialog
                     showNotionConnectDialog();
                 } else {
                     // Show Page Select Dialog
                     showNotionPageSelectDialog(token, result.navgpt_notion_workspace);
                 }
             });
             return;
          }

          if (format === 'gdocs') {
               try {
                   // For sidebar, use HTML content for formatted export
                   let htmlContent = '';
                   if (activeExportSource === 'sidebar') {
                       const sidebarContent = overlay.querySelector('#cgpt-assistant-sidebar-content');
                       if (sidebarContent) {
                           // Use the same cleanHtmlForGoogleDocs logic
                           const temp = document.createElement('div');
                           temp.innerHTML = sidebarContent.innerHTML;
                           
                           // Clean HTML for Google Docs
                           const cleanNode = (node) => {
                               if (node.nodeType !== 1) return;
                               node.removeAttribute('style');
                               node.removeAttribute('class');
                               node.removeAttribute('id');
                               Array.from(node.attributes).forEach(attr => {
                                   if (attr.name.startsWith('data-')) node.removeAttribute(attr.name);
                               });
                               Array.from(node.childNodes).forEach(child => cleanNode(child));
                           };
                           cleanNode(temp);
                           
                           // Remove empty blocks
                           const blocks = Array.from(temp.querySelectorAll('p, div'));
                           blocks.forEach(block => {
                               if (!block.textContent.trim() && !block.querySelector('img, br')) block.remove();
                           });
                           
                           htmlContent = temp.innerHTML;
                       }
                   }
                   
                   const notes = allItems.map(item => ({ 
                       text: item.text, 
                       html: activeExportSource === 'sidebar' ? htmlContent : item.html,
                       chatName: '', 
                       timestamp: undefined, 
                       comments: [] 
                   }));
                   const onSuccess = () => {
                       showToast('Exported successfully!', 3000);
                       selectedManualIds.clear();
                       selectedSectionIds.clear();
                       renderManualCards();
                       renderSections();
                   };
                   const exportDocTitle = `${baseTitle} - ${date}`;

                   chrome.storage.local.get(['navgpt_google_token'], (res) => {
                       if (res.navgpt_google_token) {
                           this.showGoogleDocsExportDialog(res.navgpt_google_token, notes, exportDocTitle, onSuccess);
                       } else {
                           this.showGoogleConnect((token) => {
                               this.showGoogleDocsExportDialog(token, notes, exportDocTitle, onSuccess);
                           });
                       }
                   });
               } catch (e) { console.error(e); alert(e.message); }
               return;
           }

          if (format === 'image') {
              if (typeof html2canvas === 'undefined') {
                  alert('Export library not ready. Please refresh the page and try again.');
                  return;
              }
              

               showToast('Generating image... Please wait.');
               const content = activeExportSource === 'sidebar' 
                   ? overlay.querySelector('#cgpt-assistant-sidebar-content') 
                   : document.getElementById('cgpt-visual-content');
              
              // Helper: Calculate bounds
              let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
              allItems.forEach(item => {
                  if (item.x < minX) minX = item.x;
                  if (item.y < minY) minY = item.y;
                  // Estimate width/height if not exact (cards usually 300px width, dynamic height)
                  // For better bounds, we might need actual DOM rects, but allItems has x/y data
                  // Let's use the actual DOM elements if possible, or fallback to data
                  // The DOM elements are children of content.
              });
              
              // We rely on html2canvas to capture the element's full scroll width/height
              // But we reset transform to ensure 1:1 scale
              
              html2canvas(content, {
                  backgroundColor: isDark ? '#1e1e1e' : '#f5f5f5',
                  scale: 2,
                  useCORS: true,
                  allowTaint: true,
                  logging: false,
                  // ignoreElements: (el) => el.id === 'cgpt-visual-connections', // Keep connections
                  onclone: (clonedDoc) => {
                      const targetId = activeExportSource === 'sidebar' ? 'cgpt-assistant-sidebar-content' : 'cgpt-visual-content';
                      const clonedContent = clonedDoc.getElementById(targetId);
                      if (clonedContent) {
                          clonedContent.style.transform = 'none';
                          clonedContent.style.left = '0px';
                          clonedContent.style.top = '0px';
                          
                          // Add Branding
                          const branding = clonedDoc.createElement('div');
                          branding.style.cssText = `
                              position: absolute; 
                              bottom: 20px; 
                              right: 20px; 
                              padding: 8px 16px;
                              background: ${isDark ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.8)'};
                              border-radius: 8px;
                              font-family: -apple-system, sans-serif;
                              font-size: 14px;
                              color: ${isDark ? '#fff' : '#333'};
                              z-index: 10000;
                              pointer-events: none;
                              box-shadow: 0 4px 12px rgba(0,0,0,0.1);
                          `;
                          branding.innerHTML = 'Generated by <b>FlowSpace</b>';
                          clonedContent.appendChild(branding);
                      }
                  }
              }).then(canvas => {
                  const url = canvas.toDataURL('image/png');
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `FlowSpace_Canvas_${new Date().toISOString().slice(0,10)}.png`;
                  a.click();
                   showToast('Image exported successfully!');
                   selectedManualIds.clear();
                   selectedSectionIds.clear();
                   renderManualCards();
                   renderSections();
              }).catch(err => {
                  console.error(err);
                  showToast('Export failed: ' + err.message);
              });
              
              return;
          }

          if (format === 'json') {
             const blob = new Blob([JSON.stringify(allItems, null, 2)], {type: 'application/json'});
             const url = URL.createObjectURL(blob);
             const a = document.createElement('a');
             a.href = url;
             a.download = 'canvas-export.json';
             a.click();
         } else if (format === 'text') {
             let content = `Title: ${title}\nDate: ${date}\n\n`;
             content += allItems.map(item => `${item.text}\n`).join('\n------------------\n\n');
             content += '\n\n------------------\nGenerated by FlowSpace - Visual Workspace for ChatGPT';
             const blob = new Blob([content], {type: 'text/plain'});
             const url = URL.createObjectURL(blob);
             const a = document.createElement('a');
             a.href = url;
             a.download = 'canvas-export.txt';
             a.click();
         } else if (format === 'doc' || format === 'pdf') {
             let htmlContent = `
               <html>
               <head>
                 <meta charset="utf-8">
                 <title>${title}</title>
                 <style>
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; max-width: 800px; margin: 40px auto; line-height: 1.6; color: #333; }
                    h1 { border-bottom: 2px solid #eee; padding-bottom: 10px; }
                    .meta { color: #888; margin-bottom: 30px; font-size: 0.9em; }
                    .card { border: 1px solid #e5e5e5; padding: 24px; margin-bottom: 24px; border-radius: 8px; background: #fff; page-break-inside: avoid; box-shadow: 0 2px 5px rgba(0,0,0,0.05); }
                    .type { font-weight: 700; color: #666; font-size: 0.85em; margin-bottom: 12px; text-transform: uppercase; letter-spacing: 0.5px; }
                     .content { font-size: 16px; white-space: pre-wrap; }
                    .content img { max-width: 100%; height: auto; border-radius: 4px; }
                    pre { background: #f5f5f5; padding: 12px; border-radius: 4px; overflow-x: auto; }
                    code { font-family: 'Menlo', 'Monaco', 'Courier New', monospace; font-size: 0.9em; }
                 </style>
               </head>
               <body>
                 <h1>${title}</h1>
                 <div class="meta">Exported on ${date}</div>
             `;
             
             allItems.forEach(item => {
                htmlContent += `
                  <div class="card">
                    <div class="content">${item.html}</div>
                  </div>
                `;
             });
             htmlContent += `
               <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eee; text-align: center; color: #888; font-size: 0.8em;">
                 Generated by <b>FlowSpace</b> - Visual Workspace for ChatGPT
               </div>
             </body></html>`;
             
             if (format === 'doc') {
                 // For "Docs", we can try msword MIME or just HTML
                 const blob = new Blob(['\ufeff', htmlContent], {
                     type: 'application/msword'
                 });
                 const url = URL.createObjectURL(blob);
                 const a = document.createElement('a');
                 a.href = url;
                 a.download = 'canvas-export.doc';
                 a.click();
             } else {
                 // PDF
                 const win = window.open('', '_blank', 'width=900,height=800');
                 if (win) {
                     win.document.write(htmlContent);
                     win.document.close();
                     // Wait for images etc?
                     setTimeout(() => {
                         win.focus();
                         win.print();
                         // win.close(); // Optional, keep open for debug or manual close
                     }, 500);
                 } else {
                     alert("Please allow popups to export PDF");
                 }
             }
         }
      };

      const showToast = (message, duration = 3000) => {
          
          const toast = document.createElement('div');
          // Blue tick icon
          toast.innerHTML = `
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>${message}</span>
          `;
          toast.style.cssText = `
              position: fixed; top: 24px; left: 50%; transform: translateX(-50%) translateY(-10px);
              background: #ffffff; color: #171717; padding: 10px 18px; border-radius: 99px;
              font-size: 14px; font-weight: 500; box-shadow: 0 10px 30px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.05);
              z-index: 2147483647; opacity: 0; transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
              display: flex; align-items: center; gap: 10px; pointer-events: none;
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          `;
          document.body.appendChild(toast); // Append to body to ensure visibility
          
          // Force reflow
          void toast.offsetHeight;
          
          // Animate in
          requestAnimationFrame(() => {
              toast.style.opacity = '1';
              toast.style.transform = 'translateX(-50%) translateY(0)';
          });
          
          setTimeout(() => {
              toast.style.opacity = '0';
              toast.style.transform = 'translateX(-50%) translateY(-10px)';
              setTimeout(() => toast.remove(), 300);
          }, duration);
      };

      // --- Notion Integration Helpers ---  
      

      const showNotionConnectDialog = () => {
        
        // Create Dialog
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:absolute; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:20000; width:320px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; text-align:center;`;
        
        dialog.innerHTML = `
            <div style="font-size:18px; font-weight:600; margin-bottom:12px; display:flex; align-items:center; justify-content:center; gap:8px;">
                <span>Notion</span>
            </div>
            <p style="font-size:14px; color:${isDark ? '#aaa' : '#666'}; margin-bottom:24px; line-height:1.5;">
                Connect your Notion workspace to export sticky notes directly to your pages.
            </p>
            <button id="cgpt-notion-auth-btn" style="width:100%; padding:10px; background:#000; color:#fff; border:none; border-radius:6px; font-weight:600; cursor:pointer; font-size:14px; margin-bottom:12px;">
                Connect Notion
            </button>
            <button id="cgpt-notion-cancel-btn" style="width:100%; padding:8px; background:none; border:none; color:${isDark ? '#aaa' : '#666'}; cursor:pointer; font-size:13px;">
                Cancel
            </button>
        `;
        
        overlay.appendChild(dialog);
        
        dialog.querySelector('#cgpt-notion-cancel-btn').addEventListener('click', () => dialog.remove());
        
        dialog.querySelector('#cgpt-notion-auth-btn').addEventListener('click', () => {
             const btn = dialog.querySelector('#cgpt-notion-auth-btn');
             btn.disabled = true;
             btn.innerHTML = 'Connecting...';
             
             
             chrome.runtime.sendMessage({ action: 'notion_auth' }, (response) => {
                 
                 if (response && response.success) {
                     // Save token
                     chrome.storage.local.set({
                         navgpt_notion_token: response.token,
                         navgpt_notion_workspace: response.workspaceName,
                         navgpt_notion_icon: response.workspaceIcon
                     }, () => {
                         dialog.remove();
                         if(typeof showToast === 'function') showToast('Notion Connected!');
                         // Immediately show page selector
                         showNotionPageSelectDialog(response.token, response.workspaceName);
                     });
                 } else {
                     btn.disabled = false;
                     btn.innerHTML = 'Connect Notion';
                     alert('Connection failed: ' + (response ? response.error : 'Unknown error'));
                 }
             });
        });
    };

    const showNotionPageSelectDialog = (token, workspaceName) => {
        
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:absolute; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:20000; width:400px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; display:flex; flex-direction:column; max-height:80vh;`;
        
        dialog.innerHTML = `
            <div style="font-size:16px; font-weight:600; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid ${isDark ? '#444' : '#eee'}; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span>Export to ${workspaceName || 'Notion'}</span>
                    <button id="cgpt-notion-header-reconnect" style="font-size:11px; padding:2px 6px; border:1px solid ${isDark ? '#555' : '#ddd'}; background:none; border-radius:4px; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Update access</button>
                </div>
                <button id="cgpt-notion-close" style="background:none; border:none; cursor:pointer; color:inherit;">✕</button>
            </div>
            
            <input type="text" id="cgpt-notion-search" placeholder="Search pages..." style="padding:10px; border-radius:6px; border:1px solid ${isDark ? '#444' : '#ddd'}; background:${isDark ? '#3a3a3a' : '#f5f5f5'}; color:inherit; margin-bottom:12px; font-size:14px; outline:none;">
            
            <div id="cgpt-notion-list" style="flex:1; overflow-y:auto; min-height:200px; display:flex; flex-direction:column; gap:4px; margin-bottom:16px;">
                <div style="padding:20px; text-align:center; color:${isDark ? '#666' : '#999'};">Loading pages...</div>
            </div>
            
            <div style="font-size:13px; margin-bottom:12px; display:flex; align-items:center; gap:8px;"></div>
            
            <div style="display:flex; justify-content:flex-end; gap: 10px;">
                             <button id="cgpt-notion-create-sub" disabled style="padding:8px 16px;  color:${isDark ? '#fff' : '#333'}; border:none; border-radius:6px; font-weight:500; cursor:pointer; opacity:0.5;">Create new page</button>
                 <button id="cgpt-notion-add-existing" disabled style="padding:8px 16px; background:${isDark ? '#444' : '#eee'};color:#fff; border:none; border-radius:6px; font-weight:500; cursor:pointer; opacity:0.5;">Export</button>
            </div>
        `;
        
        overlay.appendChild(dialog);
        
        const list = dialog.querySelector('#cgpt-notion-list');
        const searchInput = dialog.querySelector('#cgpt-notion-search');
        
        const btnExport = dialog.querySelector('#cgpt-notion-add-existing');
        const btnCreateNew = dialog.querySelector('#cgpt-notion-create-sub');
        const headerReconnectBtn = dialog.querySelector('#cgpt-notion-header-reconnect');

        // Header Reconnect Handler
        headerReconnectBtn.addEventListener('click', () => {
             chrome.storage.local.remove(['navgpt_notion_token', 'navgpt_notion_workspace'], () => {
                 dialog.remove();
                 showNotionConnectDialog();
             });
        });
        
        let selectedPageId = null;
        let selectedPageType = null;
        let pages = [];

        // Fetch Pages
        const loadPages = async (query = '') => {
            list.innerHTML = `<div style="padding:20px; text-align:center; color:${isDark ? '#666' : '#999'};">Searching...</div>`;
            try {
                
                const results = await NotionAPI.search(token, query);
                
                pages = results;
                renderList();
            } catch (e) {
                console.error('[NavGPT] Search error:', e);
                list.innerHTML = `<div style="padding:10px; color:#ef4444; font-size:13px;">Error: ${e.message}</div>`;
            }
        };

        const renderList = () => {
            list.innerHTML = '';
            if (pages.length === 0) {
                 list.innerHTML = `
                    <div style="padding:24px; text-align:center; color:${isDark ? '#aaa' : '#666'}; font-size:13px; line-height:1.6;">
                        <div style="font-weight:600; margin-bottom:8px;">No pages found</div>
                        <div style="margin-bottom:16px;">
                            Make sure you have granted access to the specific pages you want to export to.
                            <br>Go to the page in Notion > <b>...</b> > <b>Connections</b> > Add <b>NavGPT</b>.
                        </div>
                        <button id="cgpt-notion-reconnect" style="padding:8px 12px; background:${isDark ? '#444' : '#eee'}; border:none; border-radius:6px; cursor:pointer; color:inherit; font-size:12px;">
                            Reconnect & Update Access
                        </button>
                    </div>
                 `;
                 
                 const reconnectBtn = list.querySelector('#cgpt-notion-reconnect');
                 if(reconnectBtn) {
                     reconnectBtn.addEventListener('click', () => {
                         chrome.storage.local.remove(['navgpt_notion_token', 'navgpt_notion_workspace'], () => {
                             dialog.remove();
                             showNotionConnectDialog();
                         });
                     });
                 }
                 return;
            }
            pages.forEach(p => {
                const item = document.createElement('div');
                item.style.cssText = `padding:10px; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:10px; font-size:13px; border:1px solid transparent; transition:all 0.2s;`;
                
                const isDatabase = p.object === 'database';
                const icon = p.icon && p.icon.emoji ? p.icon.emoji : (isDatabase ? '🗄️' : '📄');
                
                item.innerHTML = `<span style="font-size:16px;">${icon}</span> <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${p.title}</span> ${isDatabase ? '<span style="font-size:10px; opacity:0.6; border:1px solid currentColor; border-radius:4px; padding:1px 4px;">DB</span>' : ''}`;
                
                item.addEventListener('mouseenter', () => item.style.background = isDark ? '#3e3f42' : '#f0f0f0');
                item.addEventListener('mouseleave', () => {
                    if (selectedPageId !== p.id) item.style.background = 'none';
                });
                item.addEventListener('click', () => {
                    selectedPageId = p.id;
                    selectedPageType = p.object;
                   
                    // Button Logic
                    if (p.object === 'database') {
                        // Database: Export not allowed
                        btnExport.disabled = true;
                        btnExport.style.opacity = '0.5';
                        
                        btnCreateNew.disabled = false;
                        btnCreateNew.style.opacity = '1';
                    } else {
                        // Page: Both allowed
                        btnExport.disabled = false;
                        btnExport.style.opacity = '1';
                        
                        btnCreateNew.disabled = false;
                        btnCreateNew.style.opacity = '1';
                    }
                    
                    // clear others
                    Array.from(list.children).forEach(c => c.style.background = 'none');
                    item.style.background = isDark ? '#3b82f6' : '#bfdbfe';
                });
                list.appendChild(item);
            });
        };
        
        // Initial Load
        loadPages();

        // Search Debounce
        let timer;
        searchInput.addEventListener('input', (e) => {
            clearTimeout(timer);
            timer = setTimeout(() => loadPages(e.target.value), 500);
        });

        dialog.querySelector('#cgpt-notion-close').addEventListener('click', () => dialog.remove());

        // Handler: Export (Append)
        btnExport.onclick = async () => {
             if (!selectedPageId) return;
             btnExport.innerHTML = 'Exporting...';
             try {
                 const blocks = buildNotionBlocks(); // From current context
                 await NotionAPI.appendBlocks(token, selectedPageId, blocks);
                 if(typeof showToast === 'function') showToast('Exported successfully!', 3000);
                 selectedManualIds.clear();
                 selectedSectionIds.clear();
                 renderManualCards();
                 renderSections();
                 dialog.remove();
             } catch (e) {
                 alert('Export failed: ' + e.message);
                 btnExport.innerHTML = 'Export';
             }
        };

        // Handler: Create New Page
        btnCreateNew.onclick = async () => {
             if (!selectedPageId) return;
             btnCreateNew.innerHTML = 'Creating...';
             try {
                 const blocks = buildNotionBlocks(); // From current context
                 const chatTitle = (document.title || "Infinite Canvas").replace(' - ChatGPT', '');
                 await NotionAPI.createPage(token, selectedPageId, selectedPageType, chatTitle, blocks);
                 if(typeof showToast === 'function') showToast('Page created!', 3000);
                 selectedManualIds.clear();
                 selectedSectionIds.clear();
                 renderManualCards();
                 renderSections();
                 dialog.remove();
             } catch (e) {
                 alert('Export failed: ' + e.message);
                 btnCreateNew.innerHTML = 'Create new page';
             }
        };
    };

    const NotionAPI = {
         search: (token, query) => {
             return new Promise((resolve, reject) => {
                 chrome.runtime.sendMessage({ action: 'notion_search', token, query }, (res) => {
                     if (res && res.success) {
                         const results = res.data.results.map(page => ({
                            id: page.id,
                            title: NotionAPI.extractTitle(page),
                            icon: page.icon,
                            object: page.object // 'page' or 'database'
                         }));
                         resolve(results);
                     } else {
                         reject(new Error(res ? res.error : 'Search failed'));
                     }
                 });
             });
         },
         extractTitle: (page) => {
            if (page.properties && page.properties.title && page.properties.title.title && page.properties.title.title.length > 0) return page.properties.title.title[0].plain_text;
            if (page.properties && page.properties.Name && page.properties.Name.title && page.properties.Name.title.length > 0) return page.properties.Name.title[0].plain_text;
            return 'Untitled';
         },
         createPage: (token, parentId, parentType, title, children) => {
             return new Promise((resolve, reject) => {
                 const body = {
                     parent: { [parentType === 'database' ? 'database_id' : 'page_id']: parentId },
                     properties: {
                         [parentType === 'database' ? 'Name' : 'title']: { 
                             title: [
                                 { text: { content: title } }
                             ]
                         }
                     },
                     children: children
                 };
                 chrome.runtime.sendMessage({ action: 'notion_create_page', token, body }, (res) => {
                     if (res && res.success) {
                         resolve(res.data);
                     } else {
                         reject(new Error(res ? res.error : 'Page creation failed'));
                     }
                 });
             });
         },
         appendBlocks: (token, blockId, children) => {
             return new Promise((resolve, reject) => {
                 chrome.runtime.sendMessage({ action: 'notion_append', token, blockId, children }, (res) => {
                     if (res && res.success) {
                         resolve(res.data);
                     } else {
                         reject(new Error(res ? res.error : 'Export failed'));
                     }
                 });
             });
         }
    };
    
    // Convert sticky notes to blocks
    const buildNotionBlocks = () => {
         const blocks = [];
         
         const baseTitle = (document.title || "Infinite Canvas").replace(' - ChatGPT', '');
         const title = `${baseTitle} Export`;
         blocks.push({
             object: 'block',
             type: 'heading_2',
             heading_2: {
                 rich_text: [{ type: 'text', text: { content: title } }]
             }
         });

          if (activeExportSource === 'sidebar') {
              const sidebarContent = overlay.querySelector('#cgpt-assistant-sidebar-content');
              if (sidebarContent) {
                  // Use same parsing logic as Flow Doc for formatted export
                  const temp = document.createElement('div');
                  temp.innerHTML = sidebarContent.innerHTML;
                  
                  // Local parseRichText function for sidebar export
                  const parseRichText = (node, preserveWhitespace = false) => {
                      const richText = [];
                      
                      const traverse = (n, style = {}) => {
                          if (n.nodeType === 3) {
                              let text = n.textContent;
                              if (!preserveWhitespace) {
                                  text = text.replace(/\s+/g, ' ');
                              }
                              if (text.length > 0) {
                                  const last = richText[richText.length - 1];
                                  const currentAnnotations = {
                                      bold: style.bold || false,
                                      italic: style.italic || false,
                                      code: style.code || false,
                                      strikethrough: false,
                                      underline: style.underline || false,
                                      color: 'default'
                                  };
                                  if (last && last.annotations.bold === currentAnnotations.bold && 
                                      last.annotations.italic === currentAnnotations.italic &&
                                      (last.text.content.length + text.length) < 2000) {
                                      last.text.content += text;
                                  } else {
                                      richText.push({
                                          type: 'text',
                                          text: { content: text },
                                          annotations: currentAnnotations
                                      });
                                  }
                              }
                          } else if (n.nodeType === 1) {
                              const newStyle = { ...style };
                              const tag = n.tagName.toLowerCase();
                              if (tag === 'b' || tag === 'strong') newStyle.bold = true;
                              if (tag === 'i' || tag === 'em') newStyle.italic = true;
                              if (tag === 'code') newStyle.code = true;
                              n.childNodes.forEach(c => traverse(c, newStyle));
                          }
                      };
                      
                      traverse(node);
                      
                      if (richText.length === 0) richText.push({ type: 'text', text: { content: '' } });
                      
                      if (!preserveWhitespace && richText.length > 0) {
                          if (richText[0].text.content) richText[0].text.content = richText[0].text.content.trimStart();
                          if (richText[richText.length - 1].text.content) richText[richText.length - 1].text.content = richText[richText.length - 1].text.content.trimEnd();
                      }
                      
                      return richText;
                  };
                  
                  // Recursive Block Builder (same as Flow Doc's buildWritingNotionBlocks)
                  const nodeToBlocks = (node) => {
                      const result = [];
                      
                      if (node.nodeType === 3) {
                          let t = node.textContent.replace(/\s+/g, ' ').trim();
                          if (t) {
                              result.push({
                                  object: 'block', type: 'paragraph',
                                  paragraph: { rich_text: [{ type: 'text', text: { content: t } }] }
                              });
                          }
                          return result;
                      }
                      
                      if (node.nodeType !== 1) return [];
                      
                      const tag = node.tagName.toLowerCase();
                      
                      // Unwrap containers
                      if (['div', 'section', 'main', 'article', 'cgpt-imported-block'].includes(tag)) {
                          if (!node.querySelector('h1, h2, h3, p, ul, ol, blockquote, pre')) {
                              const txt = node.textContent.replace(/\s+/g, ' ').trim();
                              if (txt) {
                                  result.push({
                                      object: 'block', type: 'paragraph',
                                      paragraph: { rich_text: parseRichText(node) }
                                  });
                              }
                          } else {
                              Array.from(node.childNodes).forEach(c => result.push(...nodeToBlocks(c)));
                          }
                          return result;
                      }
                      
                      // Headings
                      if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
                          const type = tag === 'h1' ? 'heading_1' : (tag === 'h2' ? 'heading_2' : 'heading_3');
                          result.push({
                              object: 'block', type: type,
                              [type]: { rich_text: parseRichText(node) }
                          });
                      }
                      // Paragraph
                      else if (tag === 'p') {
                          const txt = node.textContent.trim();
                          if (txt) {
                              result.push({
                                  object: 'block', type: 'paragraph',
                                  paragraph: { rich_text: parseRichText(node) }
                              });
                          }
                      }
                      // Lists
                      else if (tag === 'ul' || tag === 'ol') {
                          const type = tag === 'ul' ? 'bulleted_list_item' : 'numbered_list_item';
                          Array.from(node.children).forEach(li => {
                              if (li.tagName.toLowerCase() === 'li') {
                                  result.push({
                                      object: 'block', type: type,
                                      [type]: { rich_text: parseRichText(li) }
                                  });
                              }
                          });
                      }
                      // Quote
                      else if (tag === 'blockquote') {
                          result.push({
                              object: 'block', type: 'quote',
                              quote: { rich_text: parseRichText(node) }
                          });
                      }
                      // Code
                      else if (tag === 'pre') {
                          result.push({
                              object: 'block', type: 'code',
                              code: { rich_text: parseRichText(node, true), language: 'plain text' }
                          });
                      }
                      // Fallback
                      else {
                          const txt = node.textContent.trim();
                          if (txt) {
                              result.push({
                                  object: 'block', type: 'paragraph',
                                  paragraph: { rich_text: parseRichText(node) }
                              });
                          }
                      }
                      return result;
                  };
                  
                  // Spacer for top spacing
                  blocks.push({
                      object: 'block',
                      type: 'paragraph',
                      paragraph: { rich_text: [{ type: 'text', text: { content: '\u00A0' } }] }
                  });

                  Array.from(temp.childNodes).forEach(node => {
                      blocks.push(...nodeToBlocks(node));
                  });
              }
              // Add Branding
              blocks.push({
                  object: 'block',
                  type: 'paragraph',
                  paragraph: {
                      rich_text: [
                          { type: 'text', text: { content: '\nGenerated by ' }, annotations: { color: 'gray' } },
                          { type: 'text', text: { content: 'FlowSpace', link: { url: 'https://flowspace.app' } }, annotations: { bold: true, color: 'blue' } },
                          { type: 'text', text: { content: ' - Visual Workspace for ChatGPT' }, annotations: { color: 'gray' } }
                      ]
                  }
              });
              return blocks;
          }

         const selectedSections = sections.filter(s => selectedSectionIds.has(s.id));
         
         // Map canvas colors to Notion colors
         const getNotionColor = (color) => {
             if (!color) return 'gray_background';
             // Visual canvas colors: yellow, blue, green, pink, purple, gray
             if (color.includes('yellow')) return 'yellow_background';
             if (color.includes('blue')) return 'blue_background';
             if (color.includes('green')) return 'green_background';
             if (color.includes('pink') || color.includes('red')) return 'pink_background';
             if (color.includes('purple')) return 'purple_background';
             return 'gray_background';
         };

          const hasManualSelection = typeof selectedManualIds !== 'undefined' && selectedManualIds.size > 0;

          if (hasManualSelection) {
               // 0. Export ONLY selected cards (Ungrouped)
               const cardsToExport = manualCards.filter(c => selectedManualIds.has(c.id));
               cardsToExport.sort((a, b) => (a.y - b.y) || (a.x - b.x));

               cardsToExport.forEach(card => {
                   // Spacer for spacing
                   blocks.push({
                       object: 'block',
                       type: 'paragraph',
                       paragraph: { rich_text: [{ type: 'text', text: { content: '\u00A0' } }] }
                   });
                   blocks.push({
                       object: 'block',
                       type: 'callout',
                       callout: {
                           rich_text: [{ type: 'text', text: { content: (card.text || '').replace(/<br\s*\/?>/gi, '\n') } }],
                           color: getNotionColor(card.bg)
                       }
                   });
               });

          } else if (selectedSections.length > 0) {
               // 1. Export grouped by section
              const processedCardIds = new Set();

              selectedSections.forEach(section => {
                   // Find cards in this section
                   const cardsInSection = manualCards.filter(data => {
                       const sX = section.x; const sY = section.y; const sW = section.width; const sH = section.height;
                       const cx = data.x + 120; // approx center
                       const cy = data.y + 120;
                       return cx >= sX && cx <= (sX + sW) && cy >= sY && cy <= (sY + sH);
                   });
                   
                   if (cardsInSection.length > 0) {
                       // Add Section Header
                       blocks.push({
                           object: 'block',
                           type: 'heading_3',
                           heading_3: {
                               rich_text: [{ type: 'text', text: { content: section.title || 'Untitled Section' } }]
                           }
                       });
                       
                       // Sort and Add Cards
                       cardsInSection.sort((a, b) => (a.y - b.y) || (a.x - b.x));
                       cardsInSection.forEach(card => {
                           // Spacer for spacing
                           blocks.push({
                               object: 'block',
                               type: 'paragraph',
                               paragraph: { rich_text: [{ type: 'text', text: { content: '\u00A0' } }] }
                           });
                           blocks.push({
                               object: 'block',
                               type: 'callout',
                               callout: {
                                   rich_text: [{ type: 'text', text: { content: (card.text || '').replace(/<br\s*\/?>/gi, '\n') } }],
                                   color: getNotionColor(card.bg)
                               }
                           });
                           processedCardIds.add(card.id);
                       });
                   }
              });

         } else {
             // 2. No sections selected - Export ALL cards without section headers
             if (manualCards.length === 0) {
                 blocks.push({
                     object: 'block',
                     type: 'paragraph',
                     paragraph: {
                         rich_text: [{ type: 'text', text: { content: 'No sticky notes found.' } }]
                     }
                 });
                 return blocks;
             }
             
             manualCards.sort((a, b) => (a.y - b.y) || (a.x - b.x));
             manualCards.forEach(card => {
                 // Spacer for spacing
                 blocks.push({
                     object: 'block',
                     type: 'paragraph',
                     paragraph: { rich_text: [{ type: 'text', text: { content: '\u00A0' } }] }
                 });
                 blocks.push({
                     object: 'block',
                     type: 'callout',
                     callout: {
                         rich_text: [{ type: 'text', text: { content: (card.text || '').replace(/<br\s*\/?>/gi, '\n') } }],
                         color: getNotionColor(card.bg) 
                     }
                 });
             });
         }

         // Branding Footer
         blocks.push({
             object: 'block',
             type: 'paragraph',
             paragraph: {
                 rich_text: [
                     { type: 'text', text: { content: '\nGenerated by ' }, annotations: { color: 'gray' } },
                     { type: 'text', text: { content: 'FlowSpace', link: { url: 'https://flowspace.app' } }, annotations: { bold: true, color: 'blue' } },
                     { type: 'text', text: { content: ' - Visual Workspace for ChatGPT' }, annotations: { color: 'gray' } }
                 ]
             }
         });

         
         return blocks;
    };

      if (exportBtn) {
          exportBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              const isVisible = exportMenu.style.display === 'flex';
              exportMenu.style.display = isVisible ? 'none' : 'flex';
          });
      }
      
      if (exportMenu) {
          // Format buttons
          const btns = exportMenu.querySelectorAll('button');
          btns.forEach(btn => {
              btn.addEventListener('mouseenter', () => btn.style.background = isDark ? '#3e3f42' : '#f0f0f0');
              btn.addEventListener('mouseleave', () => btn.style.background = 'none');
              btn.addEventListener('click', (e) => {
                  e.stopPropagation();
                  handleExport(btn.getAttribute('data-fmt'));
              });
          });
          
          // Close on clicking outside (handled by overlay click maybe?)
          // We can add a document listener
          document.addEventListener('click', (e) => {
              if (exportMenu.style.display === 'flex' && !exportMenu.contains(e.target) && e.target !== exportBtn) {
                  closeExportMenu();
              }
          });
      }

      // Mode flags - declare before button listeners
      let isCommentMode = false;
      let isSectionMode = false;
      let isStickyMode = false;
      let isTextMode = false;

      // Helper to swap btn styles
      const activateBtn = (btn) => {
          if(btn) {
              btn.style.color = '#3b82f6';
              btn.style.background = isDark ? '#3e3f42' : '#e0e0e0';
          }
      };
      const resetBtn = (btn) => {
          if(btn) {
              btn.style.color = 'inherit';
              btn.style.background = 'none';
          }
      };

      // Get all button references first
      const commentBtn = overlay.querySelector('#cgpt-v-add-comment');
      const sectionBtn = overlay.querySelector('#cgpt-v-add-section');
      const stickyBtn = overlay.querySelector('#cgpt-v-add-sticky');
      const textBtn = overlay.querySelector('#cgpt-v-add-text');
      const assistantEditBtn = overlay.querySelector('#cgpt-assistant-sidebar-edit');
      const assistantCloseBtn = overlay.querySelector('#cgpt-assistant-sidebar-close');
      console.log('[NavGPT] Button refs:', { commentBtn: !!commentBtn, sectionBtn: !!sectionBtn, stickyBtn: !!stickyBtn, textBtn: !!textBtn });

      // Comment Button Listener
      if (commentBtn) {
          commentBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              console.log('[NavGPT] Comment button clicked, current mode:', isCommentMode);
              
              isCommentMode = !isCommentMode;
              console.log('[NavGPT] New comment mode:', isCommentMode);
              
              if(isCommentMode) { 
                  isSectionMode = false; 
                  isStickyMode = false;
                  isTextMode = false;
                  if(sectionBtn) resetBtn(sectionBtn);
                  if(stickyBtn) resetBtn(stickyBtn);
                  if(textBtn) resetBtn(textBtn);
                  
                  activateBtn(commentBtn);
                  if(viewport) {
                      viewport.style.cursor = 'crosshair';
                      console.log('[NavGPT] Comment mode cursor set to crosshair');
                  }
              } else {
                  resetBtn(commentBtn);
                  if(viewport) viewport.style.cursor = 'grab';
              }
          });
      } else {
          console.error('[NavGPT] Comment button not found!');
      }

       // Section Button Listener
       if (sectionBtn) {
           sectionBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               console.log('[NavGPT] Section button clicked, current mode:', isSectionMode);
               
               isSectionMode = !isSectionMode;
               console.log('[NavGPT] New section mode:', isSectionMode);
               
               // Turn off others
               if(isSectionMode) {
                   isCommentMode = false;
                   isStickyMode = false;
                   isTextMode = false;
                   if(commentBtn) resetBtn(commentBtn);
                   if(stickyBtn) resetBtn(stickyBtn);
                   if(textBtn) resetBtn(textBtn);
                   
                   activateBtn(sectionBtn);
                   if(viewport) {
                       viewport.style.cursor = 'crosshair';
                       console.log('[NavGPT] Section mode cursor set to crosshair');
                   }
               } else {
                   resetBtn(sectionBtn);
                   if(viewport) viewport.style.cursor = 'grab';
               }
           });
       } else {
           console.error('[NavGPT] Section button not found!');
       }

       // Sticky Button Listener
       if (stickyBtn) {
           stickyBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               console.log('[NavGPT] Sticky button clicked, current mode:', isStickyMode);
               
               isStickyMode = !isStickyMode;
               console.log('[NavGPT] New sticky mode:', isStickyMode);
               
               if(isStickyMode) {
                   isCommentMode = false;
                   isSectionMode = false;
                   isTextMode = false;
                   if(commentBtn) resetBtn(commentBtn);
                   if(sectionBtn) resetBtn(sectionBtn);
                   if(textBtn) resetBtn(textBtn);
                   
                   activateBtn(stickyBtn);
                   if(viewport) {
                       viewport.style.cursor = 'crosshair';
                       console.log('[NavGPT] Cursor set to crosshair');
                   } else {
                       console.error('[NavGPT] Viewport not found!');
                   }
               } else {
                   resetBtn(stickyBtn);
                   if(viewport) viewport.style.cursor = 'grab';
               }
           });
       } else {
           console.error('[NavGPT] Sticky button not found!');
       }

       // Text Button Listener
       if (textBtn) {
           textBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               console.log('[NavGPT] Text button clicked, current mode:', isTextMode);
               
               isTextMode = !isTextMode;
               console.log('[NavGPT] New text mode:', isTextMode);
               
               if(isTextMode) {
                   isCommentMode = false;
                   isSectionMode = false;
                   isStickyMode = false;
                   if(commentBtn) resetBtn(commentBtn);
                   if(sectionBtn) resetBtn(sectionBtn);
                   if(stickyBtn) resetBtn(stickyBtn);
                   
                   activateBtn(textBtn);
                   if(viewport) {
                       viewport.style.cursor = 'crosshair';
                       console.log('[NavGPT] Text mode cursor set to crosshair');
                   }
               } else {
                   resetBtn(textBtn);
                   if(viewport) viewport.style.cursor = 'grab';
               }
           });
       } else {
           console.error('[NavGPT] Text button not found!');
       }

       // Assistant Sidebar Edit Button
       if (assistantEditBtn) {
           assistantEditBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
               const content = overlay.querySelector('#cgpt-assistant-sidebar-content');
               
               if (!sidebar || !content) return;
               
               const isEditing = content.contentEditable === 'true';
               
               if (isEditing) {
                   // Save Mode
                   content.contentEditable = 'false';
                   content.style.outline = 'none';
                   // Revert icon to Edit
                   assistantEditBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>';
                   assistantEditBtn.title = 'Edit Message';
                   
                   const msgId = sidebar.getAttribute('data-msg-id');
                   if (msgId) {
                       const newContent = content.innerHTML;
                       editedCards[msgId] = newContent;
                       saveState();
                       
                       // Update Title to show Edited status
                       const sidebarTitle = overlay.querySelector('#cgpt-sidebar-title');
                       if (sidebarTitle && !sidebarTitle.innerText.includes('(Edited)')) {
                            sidebarTitle.innerText += ' (Edited)';
                       }
                       
                       if (typeof showToast === 'function') showToast('Message saved');
                   }
               } else {
                   // Edit Mode
                   content.contentEditable = 'true';
                   content.style.outline = '2px solid #10a37f';
                   content.focus();
                   
                   // Initialize Slash Menu if not already valid
                   if (!content.dataset.slashMenuInitialized) {
                       this.setupSlashMenu(content);
                       content.dataset.slashMenuInitialized = 'true';
                   }
                   
                   // Change icon to Save (Checkmark)
                   assistantEditBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
                   assistantEditBtn.title = 'Save Message';
               }
           });
       }

       // Assistant Sidebar Close Button
       if (assistantCloseBtn) {
           assistantCloseBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
               if (sidebar) sidebar.style.display = 'none';
           });
       }


       
       if (closeBtn) {
           closeBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               overlay.style.display = 'none';
               // Maybe reset active state on sidebar?
               // this.markActive(null); // 'this' might be accessible if arrow function?
               // Actually 'this' is the class instance because showVisualOverlay is a method.
               // But inside event listener, we should use arrow function to preserve 'this'.
               // However, showVisualOverlay is likely called with 'this' context.
               // Let's just hide it for now, user didn't ask for full state teardown.
           });
       }

       // General Viewport Click for Deselection
       viewport.addEventListener('mousedown', (e) => {
           if (isSectionMode || isCommentMode || isStickyMode || isTextMode) return;
           if (e.target.closest('.cgpt-v-section') || e.target.closest('.cgpt-v-card') || e.target.closest('button')) return;
           
           if (selectedSectionId) {
               selectedSectionId = null;
               renderSections();
           }
       });
       // Section Drawing Logic
       let isDrawingSection = false;
       let sectionStart = {x:0, y:0};
       let tempSectionEl = null;

       viewport.addEventListener('mousedown', (e) => {
           if (!isSectionMode) return;
           // Only left click
           if (e.button !== 0) return;
           if (e.target.closest('.cgpt-v-card') || e.target.closest('.cgpt-v-section') || e.target.closest('button')) return;
           
           e.stopPropagation();
           e.preventDefault(); 

           // One click create
           const vRect = viewport.getBoundingClientRect();
           const x = (e.clientX - vRect.left - state.panX) / state.scale;
           const y = (e.clientY - vRect.top - state.panY) / state.scale;

           const newSection = {
               id: Date.now().toString(),
               title: 'New Section',
               x: x,
               y: y,
               width: 300,
               height: 300
           };
           sections.push(newSection);
           saveState();
           renderSections();
           
           // Turn off mode
           isSectionMode = false;
           const btn = overlay.querySelector('#cgpt-v-add-section');
           if(btn) {
               btn.style.color = 'inherit';
               btn.style.background = 'none';
           }
           viewport.style.cursor = 'grab';
       });
       
       // Canvas Click Listener for Comment Mode
      viewport.addEventListener('click', (e) => {
          if (!isCommentMode) return;
          if (e.target.closest('.cgpt-v-card') || e.target.closest('button')) return;
          
          e.stopPropagation();
          
          const vRect = viewport.getBoundingClientRect();
          const x = (e.clientX - vRect.left - state.panX) / state.scale;
          const y = (e.clientY - vRect.top - state.panY) / state.scale;
          
          const newCard = {
               id: Date.now().toString(),
               text: "",
               x: x, 
               y: y
          };
          manualCards.push(newCard);
          saveState();
          renderManualCards();
          
          // Reset Mode
          isCommentMode = false;
          commentBtn.style.color = 'inherit';
          commentBtn.style.background = 'none';
          viewport.style.cursor = 'grab';
          
          // Focus new card
          setTimeout(() => {
              const cardEl = content.querySelector(`[data-manual-id="${newCard.id}"] .cgpt-v-body`);
              if (cardEl) {
                  cardEl.contentEditable = "true";
                  cardEl.style.cursor = "text";
                  cardEl.focus();

              }
          }, 100);
      });

      // Canvas Click Handler for Sticky Mode - shared function
      const handleStickyClick = (e) => {
           console.log('[NavGPT] Canvas clicked, isStickyMode:', isStickyMode, 'target:', e.target.tagName, e.target.id || e.target.className);
           if (!isStickyMode) return;
           if (e.target.closest('.cgpt-v-card') || e.target.closest('button') || e.target.closest('.cgpt-v-section')) {
               console.log('[NavGPT] Clicked on card/button/section, ignoring');
               return;
           }
           
           e.stopPropagation();
           e.preventDefault();
           console.log('[NavGPT] Creating sticky note...');
           
           const vRect = viewport.getBoundingClientRect();
           const x = (e.clientX - vRect.left - state.panX) / state.scale;
           const y = (e.clientY - vRect.top - state.panY) / state.scale;
           
           const newCard = {
                id: Date.now().toString(),
                text: "",
                type: 'sticky',
                x: x, 
                y: y
           };
           manualCards.push(newCard);
           saveState();
           renderManualCards();
           console.log('[NavGPT] Sticky note created at', x, y);
           
           // Reset Mode
           isStickyMode = false;
           resetBtn(stickyBtn);
           viewport.style.cursor = 'grab';
           
           // Focus new card and enable editing immediately
           setTimeout(() => {
               const cardEl = content.querySelector(`[data-manual-id="${newCard.id}"] .cgpt-v-body`);
               if (cardEl) {
                   cardEl.contentEditable = "true";
                   cardEl.style.cursor = "text";
                   cardEl.focus();
               }
           }, 100);
      };
      
      // Attach to both viewport and content to ensure clicks are captured
      viewport.addEventListener('click', handleStickyClick);
      content.addEventListener('click', handleStickyClick);

      // Listen for create sticky from text selection
      document.addEventListener('cgpt-create-sticky', (e) => {
          const { text, x, y } = e.detail || {};
          if (!text) return;
          
          // Format/clean the text for sticky note
          const formattedText = text
              .replace(/\r\n/g, '\n')           // Normalize line breaks
              .replace(/\r/g, '\n')             // Handle old Mac line breaks
              .replace(/\n{3,}/g, '\n\n')       // Collapse 3+ newlines to 2
              .replace(/[ \t]+/g, ' ')          // Collapse multiple spaces/tabs to single
              .replace(/^\s+|\s+$/gm, '')       // Trim each line
              .replace(/&nbsp;/gi, ' ')         // Convert HTML non-breaking space
              .replace(/&amp;/gi, '&')          // Decode HTML entities
              .replace(/&lt;/gi, '<')
              .replace(/&gt;/gi, '>')
              .replace(/&quot;/gi, '"')
              .replace(/&#39;/gi, "'")
              .trim();                          // Final trim
          

          // Use shared smart placement
          if (finalX === undefined || finalY === undefined) {
              const viewportEl = document.querySelector('#cgpt-visual-viewport');
              const viewportRect = viewportEl ? viewportEl.getBoundingClientRect() : { width: window.innerWidth, height: window.innerHeight };
              const centerX = (viewportRect.width / 2 - state.panX) / state.scale - 114;
              const centerY = (viewportRect.height / 2 - state.panY) / state.scale - 114;
              
              const smartPos = findSmartPosition(centerX, centerY);
              finalX = smartPos.x;
              finalY = smartPos.y;
          }

          const newCard = {
              id: Date.now().toString(),
              text: formattedText,
              type: 'sticky',
              x: finalX,
              y: finalY
          };
          manualCards.push(newCard);
          saveState();
          renderManualCards();
          console.log('[NavGPT] Sticky created from selection:', formattedText.substring(0, 30) + '...');
          
          // Show toast notification
          const toast = document.createElement('div');
          toast.textContent = '✓ Sticky note created';
          toast.style.cssText = `
              position: fixed;
              bottom: 20px;
              left: 50%;
              transform: translateX(-50%);
              background: ${isDark ? '#10a37f' : '#059669'};
              color: white;
              padding: 12px 24px;
              border-radius: 8px;
              z-index: 2147483647;
              font-size: 14px;
              font-weight: 500;
              box-shadow: 0 4px 12px rgba(0,0,0,0.2);
              animation: fadeInUp 0.3s ease;
          `;
          document.body.appendChild(toast);
          setTimeout(() => toast.remove(), 2000);
      });


      const promptListContainer = overlay.querySelector('#cgpt-v-prompt-list');
      const promptListItems = overlay.querySelector('#cgpt-v-prompt-items');
      const promptHeader = overlay.querySelector('.cgpt-v-prompt-header');

      let isPromptListExpanded = false;

      // Function to set state
      const setPromptListState = (expand) => {
          if (expand === isPromptListExpanded) return;
          
          isPromptListExpanded = expand;
          
          // If expanding, close other sidebars
          if (isPromptListExpanded) {
              const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
              if (sidebar) sidebar.style.display = 'none';
          }

          if (isPromptListExpanded) {
              promptListContainer.style.width = '300px';
              promptListContainer.style.height = 'auto'; 
              promptListContainer.style.maxHeight = 'var(--prompt-max-height, calc(100vh - 100px))';
              promptListContainer.querySelector('.cgpt-v-prompt-header').style.justifyContent = 'flex-start';
              promptListContainer.querySelector('.cgpt-v-prompt-header').style.padding = '10px'; 
              promptListContainer.querySelector('.cgpt-v-prompt-header').style.borderBottom = `1px solid ${isDark ? '#444' : '#eee'}`;
              promptListContainer.querySelector('.cgpt-v-prompt-header span').style.display = 'block';
              promptListContainer.querySelector('.cgpt-v-prompt-header span').style.opacity = '1';
              promptListItems.style.display = 'flex';
              setTimeout(() => promptListItems.style.opacity = '1', 50);
          } else {
              promptListContainer.style.width = '32px';
              promptListContainer.style.height = '32px'; 
              promptListContainer.style.maxHeight = 'none'; 
              promptListContainer.querySelector('.cgpt-v-prompt-header').style.justifyContent = 'center'; 
              promptListContainer.querySelector('.cgpt-v-prompt-header').style.padding = '0';
              promptListContainer.querySelector('.cgpt-v-prompt-header').style.borderBottom = 'none'; 
              promptListContainer.querySelector('.cgpt-v-prompt-header span').style.display = 'none'; 
              promptListContainer.querySelector('.cgpt-v-prompt-header span').style.opacity = '0';
              promptListItems.style.opacity = '0';
              promptListItems.style.display = 'none';
          }
          updateLayout();
      };

      // Click to Toggle (Close if open, Open if closed)
      promptHeader.addEventListener('click', (e) => {
          e.stopPropagation(); 
          setPromptListState(!isPromptListExpanded);
      });
      
      // Hover to Open
      promptListContainer.addEventListener('mouseenter', () => {
          if (!isPromptListExpanded) {
              setPromptListState(true);
          }
      });

      // Hover Out to Close
      promptListContainer.addEventListener('mouseleave', () => {
          if (isPromptListExpanded) {
              setPromptListState(false);
          }
      });
       
       const stopProp = (e) => {
           // If we are in any placement mode, allow event to propagate inside viewport but NOT to outside (chat input)
           // But actually 'click' and 'mousedown' on viewport are handled. 
           // The issue: "text written on canvas going to chatgpt chat input".
           // This means focus is NOT trapped in the card, or key events bubble up.
           
           if(isCommentMode || isStickyMode || isSectionMode || isTextMode) {
               e.stopPropagation();
               
               // Handle sticky note creation here since this capture handler blocks bubble phase
               if (isStickyMode && e.type === 'click') {
                   console.log('[NavGPT] Capture phase - handling sticky click, target:', e.target.tagName);
                   
                   // Ignore clicks on cards, buttons, sections
                   if (e.target.closest('.cgpt-v-card') || e.target.closest('button') || e.target.closest('.cgpt-v-section')) {
                       console.log('[NavGPT] Clicked on card/button/section, ignoring');
                       return;
                   }
                   
                   e.preventDefault();
                   console.log('[NavGPT] Creating sticky note from capture handler...');
                   
                   const vRect = viewport.getBoundingClientRect();
                   const x = (e.clientX - vRect.left - state.panX) / state.scale;
                   const y = (e.clientY - vRect.top - state.panY) / state.scale;
                   
                   const newCard = {
                        id: Date.now().toString(),
                        text: "",
                        type: 'sticky',
                        x: x, 
                        y: y
                   };
                   manualCards.push(newCard);
                   saveState();
                   renderManualCards();
                   console.log('[NavGPT] Sticky note created at', x, y);
                   
                   // Reset Mode
                   isStickyMode = false;
                   resetBtn(stickyBtn);
                   viewport.style.cursor = 'grab';
                   
                   // Focus new card and enable editing immediately
                   setTimeout(() => {
                       const cardEl = content.querySelector(`[data-manual-id="${newCard.id}"] .cgpt-v-body`);
                       if (cardEl) {
                           cardEl.contentEditable = "true";
                           cardEl.style.cursor = "text";
                           cardEl.focus();
                       }
                   }, 100);
               }
               
               // Handle comment card creation
               if (isCommentMode && e.type === 'click') {
                   console.log('[NavGPT] Capture phase - handling comment click, target:', e.target.tagName);
                   
                   // Ignore clicks on cards, buttons, sections
                   if (e.target.closest('.cgpt-v-card') || e.target.closest('button') || e.target.closest('.cgpt-v-section')) {
                       console.log('[NavGPT] Clicked on card/button/section, ignoring');
                       return;
                   }
                   
                   e.preventDefault();
                   console.log('[NavGPT] Creating comment card from capture handler...');
                   
                   const vRect = viewport.getBoundingClientRect();
                   const x = (e.clientX - vRect.left - state.panX) / state.scale;
                   const y = (e.clientY - vRect.top - state.panY) / state.scale;
                   
                   const newCard = {
                        id: Date.now().toString(),
                        text: "",
                        type: 'comment',
                        x: x, 
                        y: y
                   };
                   manualCards.push(newCard);
                   saveState();
                   renderManualCards();
                   console.log('[NavGPT] Comment card created at', x, y);
                   
                   // Reset Mode
                   isCommentMode = false;
                   resetBtn(commentBtn);
                   viewport.style.cursor = 'grab';
                   
                   // Focus new card and enable editing immediately
                   setTimeout(() => {
                       const cardEl = content.querySelector(`[data-manual-id="${newCard.id}"] .cgpt-v-body`);
                       if (cardEl) {
                           cardEl.contentEditable = "true";
                           cardEl.style.cursor = "text";
                           cardEl.focus();
                       }
                   }, 100);
               }
               
               // Handle section creation
               if (isSectionMode && e.type === 'click') {
                   console.log('[NavGPT] Capture phase - handling section click, target:', e.target.tagName);
                   
                   // Ignore clicks on cards, buttons, existing sections
                   if (e.target.closest('.cgpt-v-card') || e.target.closest('button') || e.target.closest('.cgpt-v-section')) {
                       console.log('[NavGPT] Clicked on card/button/section, ignoring');
                       return;
                   }
                   
                   e.preventDefault();
                   console.log('[NavGPT] Creating section from capture handler...');
                   
                   const vRect = viewport.getBoundingClientRect();
                   const x = (e.clientX - vRect.left - state.panX) / state.scale;
                   const y = (e.clientY - vRect.top - state.panY) / state.scale;
                   
                   const newSection = {
                       id: Date.now().toString(),
                       title: 'New Section',
                       x: x,
                       y: y,
                       width: 400,
                       height: 300
                   };
                   sections.push(newSection);
                   saveState();
                   renderSections();
                   console.log('[NavGPT] Section created at', x, y);
                   
                   // Reset Mode
                   isSectionMode = false;
                   resetBtn(sectionBtn);
                   viewport.style.cursor = 'grab';
                   
                   // Focus section title for immediate renaming
                   setTimeout(() => {
                       const sectionEl = content.querySelector(`[data-section-id="${newSection.id}"]`);
                       if (sectionEl) {
                           const header = sectionEl.querySelector('div[contenteditable="true"]');
                           if (header) {
                               header.focus();
                               // Select all text for easy replacement
                               const range = document.createRange();
                               range.selectNodeContents(header);
                               const sel = window.getSelection();
                               sel.removeAllRanges();
                               sel.addRange(range);
                           }
                       }
                   }, 100);
               }
               
               // Handle text (markdown) card creation
               if (isTextMode && e.type === 'click') {
                   console.log('[NavGPT] Capture phase - handling text click, target:', e.target.tagName);
                   
                   // Ignore clicks on cards, buttons, sections
                   if (e.target.closest('.cgpt-v-card') || e.target.closest('button') || e.target.closest('.cgpt-v-section')) {
                       console.log('[NavGPT] Clicked on card/button/section, ignoring');
                       return;
                   }
                   
                   e.preventDefault();
                   console.log('[NavGPT] Creating text card from capture handler...');
                   
                   const vRect = viewport.getBoundingClientRect();
                   const x = (e.clientX - vRect.left - state.panX) / state.scale;
                   const y = (e.clientY - vRect.top - state.panY) / state.scale;
                   
                   // Placeholder text with formatting instructions - REMOVED
                   const placeholderText = "";
                   
                   const newCard = {
                        id: Date.now().toString(),
                        text: placeholderText,
                        type: 'comment',
                        x: x, 
                        y: y
                   };
                   manualCards.push(newCard);
                   saveState();
                   renderManualCards();
                   console.log('[NavGPT] Text card created at', x, y);
                   
                   // Reset Mode
                   isTextMode = false;
                   resetBtn(textBtn);
                   viewport.style.cursor = 'grab';
                   
                   // Focus new card and enable editing immediately
                   setTimeout(() => {
                       const cardEl = content.querySelector(`[data-manual-id="${newCard.id}"] .cgpt-v-body`);
                       if (cardEl) {
                           cardEl.contentEditable = "true";
                           cardEl.style.cursor = "text";
                           cardEl.focus();
                           // Select all text for easy replacement
                           const range = document.createRange();
                           range.selectNodeContents(cardEl);
                           const sel = window.getSelection();
                           sel.removeAllRanges();
                           sel.addRange(range);
                       }
                   }, 100);
               }
           }
       };
       // Capture phase to stop it early
       viewport.addEventListener('mousedown', stopProp, true);
       viewport.addEventListener('click', stopProp, true);

       // Must stop keydown from reaching chat input if valid key
       window.addEventListener('keydown', (e) => {
           // If we are editing a card, stop propagation so it doesn't go to chat input
           if (document.activeElement && document.activeElement.classList.contains('cgpt-v-body')) {
               e.stopPropagation();
               return;
           }
           
           // If we are in text mode and user types, maybe we should auto-start a text card?
           // For now, just fix the focus bleed.
       }, true);
       // Capture phase to stop it early
       viewport.addEventListener('mousedown', stopProp, true);
       viewport.addEventListener('click', stopProp, true);

      // State
      let state = { scale: 0.5, panX: 0, panY: 0 }; 

      let currentCards = []; 
      let manualCards = []; 
      
      // Helper: Smart Placement to avoid stacking 
      function findSmartPosition(startX, startY) {
           const W = 400; 
           // Actually sticky notes are variable. Default width CSS?
           // Let's assume a safe box of 250x250 for sticky notes to be sure.
           const BOX_W = 260; 
           const BOX_H = 260; 
           
           let attempts = 0;
           let cx = startX;
           let cy = startY;
           
           // Existing positions
           const existing = manualCards.filter(c => c && c.x != null && c.y != null).map(c => ({x: parseFloat(c.x), y: parseFloat(c.y)}));
           
           // Check center first
           const isClear = (tx, ty) => !existing.some(p => Math.abs(p.x - tx) < BOX_W && Math.abs(p.y - ty) < BOX_H);
           
           if (isClear(cx, cy)) {
               return { x: cx, y: cy };
           }
           
           // Spiral Search
           while (attempts < 50) {
               // Try offsets in expanding rings
               // Ring 1: 1*BOX_W, Ring 2: 2*BOX_W...
               // For simplicity, just random nearby slots in a grid? 
               // Deterministic Spiral is better UX.
               
               // Layer 1: 8 neighbors
               // Layer 2: 16 neighbors...
               // Let's implement a simple expanding grid search
               
               // Simplified: Try random slots in expanding radius to be fast
               const radius = Math.floor(attempts / 8) + 1;
               const angle = (attempts % 8) * (Math.PI / 4);
               const dist = radius * 260;
               
               const tx = startX + Math.cos(angle) * dist;
               const ty = startY + Math.sin(angle) * dist;
               
               if (isClear(tx, ty)) return { x: tx, y: ty };
               
               attempts++;
           }
           
           // Fallback
           return { x: startX + Math.random() * 50, y: startY + Math.random() * 50 };
      }
      
      let selectedManualIds = new Set(); 
      let manualConnections = []; // [{id, fromId, toId, type}]
      let sections = [];

      let editedCards = {}; // Map<messageId, content> 

      let activeAssistantId = null; 
      let lastMessageCount = 0;
      let observer = null; 
      let selectedSectionIds = new Set(); // Track selected sections (multi-select)
      let hasAutoOpenedLatest = false; // Track if we've auto-opened the latest prompt ON LOAD
      let shouldAutoOpenLatest = false; // Track if we should auto-open for NEW messages

      let isConnecting = false;
      let connectionStart = null;
      let tempConnectionLine = null;
      
      let lastRenderedPromptCount = 0; // Optimization state

      // Drop Listener for Notes (Canvas)
      let dropIndicator = null;
      
      overlay.addEventListener('dragenter', (e) => {
          e.preventDefault();
          if (!dropIndicator) {
              dropIndicator = document.createElement('div');
              dropIndicator.id = 'cgpt-drop-indicator';
              dropIndicator.style.cssText = `
                  position: fixed;
                  top: 4px; left: 4px; right: 4px; bottom: 4px;
                  pointer-events: none;
                  z-index: 9999;
                  border: 2px dashed #10a37f;
                  border-radius: 8px;
              `;
              overlay.appendChild(dropIndicator);
          }
      });
      
      overlay.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
      });
      
      overlay.addEventListener('dragleave', (e) => {
          // Only remove if leaving the overlay entirely
          if (e.relatedTarget === null || !overlay.contains(e.relatedTarget)) {
              if (dropIndicator) {
                  dropIndicator.remove();
                  dropIndicator = null;
              }
          }
      });
      
      overlay.addEventListener('drop', (e) => {
          e.preventDefault();
          
          // Remove drop indicator
          if (dropIndicator) {
              dropIndicator.remove();
              dropIndicator = null;
          }
          
          const noteText = e.dataTransfer.getData('text/plain');
          if (noteText) {
              const r = overlay.getBoundingClientRect();
              const clientX = e.clientX;
              const clientY = e.clientY;
              const vRect = overlay.querySelector('#cgpt-visual-viewport').getBoundingClientRect();
              
              const x = (clientX - vRect.left - state.panX) / state.scale;
              const y = (clientY - vRect.top - state.panY) / state.scale;
              
              // Safe text
              const safeText = noteText.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;").replace(/\n/g, '<br>');

              const newCard = {
                  id: Date.now().toString(),
                  text: safeText,
                  type: 'sticky',
                  x: x, 
                  y: y
              };
              manualCards.push(newCard);
              saveState();
              renderManualCards();
              
              // Close Notes Overlay on successful drop
              const notesOverlay = document.getElementById('cgpt-notes-overlay');
              if (notesOverlay) {
                  notesOverlay.style.display = 'none';
              }
          }
      });
      
      // Sidebar Logic
      const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
      const sidebarContent = overlay.querySelector('#cgpt-assistant-sidebar-content');
      const sidebarClose = overlay.querySelector('#cgpt-assistant-sidebar-close');
      const viewportElement = overlay.querySelector('#cgpt-visual-viewport');

      if (sidebarClose) {
          sidebarClose.addEventListener('click', () => {
              sidebar.style.display = 'none';
          });
      }

       const sidebarEdit = overlay.querySelector('#cgpt-assistant-sidebar-edit');
       if (sidebarEdit && sidebarContent) {
           sidebarEdit.addEventListener('click', () => {
               sidebarContent.contentEditable = "true";
               sidebarContent.focus();
               // Set caret to end
                const range = document.createRange();
                range.selectNodeContents(sidebarContent);
                range.collapse(false);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
           });

           sidebarContent.addEventListener('keydown', (e) => {
               if (e.key === 'Enter' && !e.shiftKey) {
                   e.preventDefault();
                   sidebarContent.contentEditable = "false";
                   
                   const msgId = sidebar.getAttribute('data-msg-id');
                   if (msgId) {
                       const newContent = sidebarContent.innerHTML;
                       editedCards[msgId] = newContent;
                       saveState();
                       
                       // Set header to (Edited)
                       const title = sidebar.querySelector('#cgpt-sidebar-title');
                       if (title && !title.innerText.includes('(Edited)')) {
                           title.innerText += ' (Edited)';
                       }
                   }
               }
           });
           
           // Enable native drag and drop for selected text
           sidebarContent.addEventListener('dragstart', (e) => {
               const sel = window.getSelection();
               const selectedText = sel.toString().trim();
               if (selectedText) {
                   e.dataTransfer.setData('text/plain', selectedText);
                   e.dataTransfer.effectAllowed = 'copy';
               }
           });

           // --- Selection Action Menu for Sidebar Content ---
           sidebarContent.addEventListener('mouseup', (e) => {
               const selection = window.getSelection();
               const text = selection.toString().trim();
               
               // Remove existing menu
               let menu = document.getElementById('cgpt-sidebar-selection-menu');
               if (!text || text.length === 0) {
                   if (menu) menu.style.display = 'none';
                   return;
               }
               
               // Create menu if doesn't exist
               if (!menu) {
                   menu = document.createElement('div');
                   menu.id = 'cgpt-sidebar-selection-menu';
                   menu.style.cssText = `
                       position: fixed;
                       display: flex;
                       align-items: center;
                       gap: 4px;
                       background: ${isDark ? '#2d2d2d' : '#fff'};
                       border: 1px solid ${isDark ? '#555' : '#ddd'};
                       border-radius: 8px;
                       padding: 4px 6px;
                       box-shadow: 0 4px 12px rgba(0,0,0,0.2);
                       z-index: 999999;
                   `;
                   
                   // Send to Chat
                   const sendBtn = document.createElement('button');
                   sendBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>`;
                   sendBtn.title = 'Send to Chat';
                   sendBtn.style.cssText = `display:flex; align-items:center; justify-content:center; width:32px; height:32px; border:none; border-radius:6px; background:transparent; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;`;
                   sendBtn.onmouseenter = () => { sendBtn.style.background = isDark ? '#444' : '#f0f0f0'; sendBtn.style.color = isDark ? '#fff' : '#333'; };
                   sendBtn.onmouseleave = () => { sendBtn.style.background = 'transparent'; sendBtn.style.color = isDark ? '#aaa' : '#666'; };
                   
                   // Save to Notes
                   const saveBtn = document.createElement('button');
                   saveBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`;
                   saveBtn.title = 'Save to Notes';
                   saveBtn.style.cssText = `display:flex; align-items:center; justify-content:center; width:32px; height:32px; border:none; border-radius:6px; background:transparent; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;`;
                   saveBtn.onmouseenter = () => { saveBtn.style.background = isDark ? '#444' : '#f0f0f0'; saveBtn.style.color = isDark ? '#fff' : '#333'; };
                   saveBtn.onmouseleave = () => { saveBtn.style.background = 'transparent'; saveBtn.style.color = isDark ? '#aaa' : '#666'; };
                   
                   // Create Sticky
                   const stickyBtn = document.createElement('button');
                   stickyBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"></path><path d="M14 2v6h6"></path><line x1="12" y1="18" x2="12" y2="12"></line><line x1="9" y1="15" x2="15" y2="15"></line></svg>`;
                   stickyBtn.title = 'Create Sticky Note';
                   stickyBtn.style.cssText = `display:flex; align-items:center; justify-content:center; width:32px; height:32px; border:none; border-radius:6px; background:transparent; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;`;
                   stickyBtn.onmouseenter = () => { stickyBtn.style.background = isDark ? '#444' : '#f0f0f0'; stickyBtn.style.color = isDark ? '#fff' : '#333'; };
                   stickyBtn.onmouseleave = () => { stickyBtn.style.background = 'transparent'; stickyBtn.style.color = isDark ? '#aaa' : '#666'; };
                   
                   menu.appendChild(sendBtn);
                   menu.appendChild(saveBtn);
                   menu.appendChild(stickyBtn);
                   document.body.appendChild(menu);
                   
                   // Button actions
                   sendBtn.onclick = () => {
                       // --- Interceptor Setup (Mirrored from Sticky Note Logic) ---
                       const ensureInterceptors = () => {
                           if (!window._cgptInterceptorsSet) {
                               window._cgptCombineAndSend = () => {
                                   const contexts = window._cgptContextTexts || [];
                                   if (contexts.length === 0) return false;
                                   const pArea = document.querySelector('#prompt-textarea');
                                   const uText = (pArea.innerText || pArea.textContent || '').trim();
                                   if (!uText) return false;
                                   
                                   let combinedText = '';
                                   if (contexts.length === 1) {
                                       combinedText = `Context:\n${contexts[0].text}\n\n---\n\nUser question: ${uText}`;
                                   } else {
                                       combinedText = 'Contexts:\n';
                                       contexts.forEach((ctx, i) => combinedText += `${i + 1}. ${ctx.text}\n`);
                                       combinedText += `\n---\n\nUser question: ${uText}`;
                                   }
                                   
                                   pArea.textContent = combinedText;
                                   pArea.innerText = combinedText;
                                   pArea.dispatchEvent(new Event('input', { bubbles: true }));
                                   
                                   const f = document.querySelector('form');
                                   if(f && f.querySelector('.cgpt-pills-container')) f.querySelector('.cgpt-pills-container').remove();
                                   window._cgptContextTexts = [];
                                   return true;
                               };

                               const addListener = (type, handler) => document.addEventListener(type, handler, true);
                               
                               addListener('keydown', (ev) => {
                                   if (ev.key === 'Enter' && !ev.shiftKey) {
                                       const ctx = window._cgptContextTexts || [];
                                       if (ctx.length > 0 && window._cgptCombineAndSend) {
                                           const t = ev.target;
                                           if (t && (t.id === 'prompt-textarea' || t.closest('#prompt-textarea'))) {
                                               ev.preventDefault();
                                               ev.stopPropagation();
                                               ev.stopImmediatePropagation();
                                               if (window._cgptCombineAndSend()) {
                                                   setTimeout(() => {
                                                       const ne = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
                                                       t.dispatchEvent(ne);
                                                   }, 50);
                                               }
                                           }
                                       }
                                   }
                               });
                               
                               addListener('submit', (ev) => {
                                   const ctx = window._cgptContextTexts || [];
                                   if (ctx.length > 0 && window._cgptCombineAndSend) {
                                       ev.preventDefault();
                                       if (window._cgptCombineAndSend()) setTimeout(() => ev.target.submit(), 50);
                                   }
                               });
                               
                               addListener('click', (ev) => {
                                   const ctx = window._cgptContextTexts || [];
                                   if (ctx.length > 0 && window._cgptCombineAndSend) {
                                       const btn = ev.target.closest('button[data-testid="send-button"]') || ev.target.closest('button[type="submit"]');
                                       if (btn) {
                                           ev.preventDefault();
                                           ev.stopPropagation();
                                           ev.stopImmediatePropagation();
                                           if (window._cgptCombineAndSend()) setTimeout(() => btn.click(), 50);
                                       }
                                   }
                               });
                               
                               window._cgptInterceptorsSet = true;
                               console.log('[NavGPT] Interceptors initialized via sidebar');
                           }
                       };
                       ensureInterceptors();
                       const selText = window.getSelection().toString().trim();
                       if (!selText) return;
                       const noteId = 'sel-' + Date.now();
                       const promptArea = document.querySelector('#prompt-textarea');
                       const form = document.querySelector('form');
                       if (promptArea && form) {
                           if (!window._cgptContextTexts) window._cgptContextTexts = [];
                           window._cgptContextTexts.push({ id: noteId, text: selText });
                           
                           let pillsContainer = form.querySelector('.cgpt-pills-container');
                           if (!pillsContainer) {
                               pillsContainer = document.createElement('div');
                               pillsContainer.className = 'cgpt-pills-container';
                               pillsContainer.style.cssText = 'display:flex; flex-wrap:wrap; padding:4px 8px;';
                               form.insertBefore(pillsContainer, form.firstChild);
                           }
                           const pill = document.createElement('div');
                           pill.className = 'cgpt-note-pill';
                           pill.dataset.noteId = noteId;
                           pill.style.cssText = `display:inline-flex; align-items:center; gap:6px; background:${isDark ? '#2d2d2d' : '#e8e8e8'}; border:1px solid ${isDark ? '#555' : '#ccc'}; border-radius:16px; padding:4px 8px 4px 10px; margin:4px; max-width:200px; font-size:12px;`;
                           
                           pill.innerHTML = `
                               <span>📋</span>
                               <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:120px;">${selText.substring(0, 25)}${selText.length > 25 ? '...' : ''}</span>
                               <span class="cgpt-pill-remove" style="cursor:pointer; display:flex; align-items:center; justify-content:center; width:16px; height:16px; border-radius:50%; margin-left:2px; opacity:0.6; transition:opacity 0.2s;">
                                   <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                               </span>
                           `;
                           
                           // Remove logic
                           const removeBtn = pill.querySelector('.cgpt-pill-remove');
                           removeBtn.onmouseenter = () => removeBtn.style.opacity = '1';
                           removeBtn.onmouseleave = () => removeBtn.style.opacity = '0.6';
                           removeBtn.onclick = (e) => {
                               e.stopPropagation();
                               pill.remove();
                               window._cgptContextTexts = window._cgptContextTexts.filter(item => item.id !== noteId);
                               // Remove container if empty
                               const container = form.querySelector('.cgpt-pills-container');
                               if (container && container.children.length === 0) container.remove();
                           };

                           pillsContainer.appendChild(pill);
                           promptArea.focus();
                       }
                       menu.style.display = 'none';
                       window.getSelection().removeAllRanges();
                   };
                   
                   saveBtn.onclick = () => {
                       const selText = window.getSelection().toString().trim();
                       if (!selText) return;
                       const note = {
                           text: selText,
                           url: window.location.href,
                           chatName: document.title.replace(' | ChatGPT', '').trim(),
                           timestamp: Date.now(),
                           pinned: false, labels: [], comments: []
                       };
                       chrome.storage.local.get({ saved_notes: [] }, (result) => {
                           result.saved_notes.push(note);
                           chrome.storage.local.set({ saved_notes: result.saved_notes }, () => {
                               // Show toast
                               const toast = document.createElement('div');
                               toast.textContent = '✓ Saved to notes';
                               toast.style.cssText = `position:fixed; bottom:20px; left:50%; transform:translateX(-50%); background:#10a37f; color:white; padding:12px 24px; border-radius:8px; z-index:2147483647; font-size:14px; font-weight:500; box-shadow:0 4px 12px rgba(0,0,0,0.2);`;
                               document.body.appendChild(toast);
                               setTimeout(() => toast.remove(), 2000);
                           });
                       });
                       menu.style.display = 'none';
                       window.getSelection().removeAllRanges();
                   };
                   
                   stickyBtn.onclick = () => {
                       const selText = window.getSelection().toString().trim();
                       if (!selText) return;
                       const event = new CustomEvent('cgpt-create-sticky', { detail: { text: selText, x: window.innerWidth / 2 - 100, y: window.innerHeight / 2 - 100 } });
                       document.dispatchEvent(event);
                       menu.style.display = 'none';
                       window.getSelection().removeAllRanges();
                   };
               }
               
               // Position and show menu
               const range = selection.getRangeAt(0);
               const rect = range.getBoundingClientRect();
               let left = rect.left + rect.width / 2 - 60;
               let top = rect.top - 50;
               left = Math.max(10, Math.min(left, window.innerWidth - 130));
               if (top < 10) top = rect.bottom + 10;
               
               menu.style.display = 'flex';
               menu.style.left = `${left}px`;
               menu.style.top = `${top}px`;
               
               console.log('[NavGPT] Sidebar selection menu shown for:', text.substring(0, 30));
           });
           
           // Hide menu on click outside
           document.addEventListener('mousedown', (e) => {
               const menu = document.getElementById('cgpt-sidebar-selection-menu');
               if (menu && !menu.contains(e.target) && !sidebarContent.contains(e.target)) {
                   menu.style.display = 'none';
               }
           });
       }
 

      // Storage Helpers
      const getConversationId = () => {
         const match = window.location.href.match(/\/c\/([a-z0-9-]+)/);
         return match ? match[1] : 'default-chat';
      };

      const saveState = () => {
         const cid = getConversationId();
         const data = {
             manualCards,
             sections,
             manualConnections,
             editedCards
         };
         chrome.storage.local.set({ [`cgpt-visual-${cid}`]: data });
      };

      const loadState = (cb) => {
         const cid = getConversationId();
         
         // Reset internal state for freshness
         manualCards = [];
         manualConnections = [];
         sections = [];
          editedCards = {};
          hasAutoOpenedLatest = false;
         shouldAutoOpenLatest = false;
         
         chrome.storage.local.get([`cgpt-visual-${cid}`], (res) => {
             const data = res[`cgpt-visual-${cid}`];
             if (data) {
                 if (data.manualCards) manualCards = data.manualCards;
                 if (data.manualConnections) manualConnections = data.manualConnections;
                 if (data.sections) sections = data.sections;
                  if (data.editedCards) editedCards = data.editedCards;
             }
             if (cb) cb();
         });
      };

      document.addEventListener('cgpt-visual-update-request', (e) => {
         const cid = getConversationId();
         if (cid && e.detail.cid === cid) {
             loadState(() => {
                 if (typeof renderManualCards === 'function') {
                    renderManualCards();
                 }
             });
         }
      });

      // Initial Load
      loadState(() => {
          renderSections();
          renderManualCards();
          renderConversation();
          
          // Hide Loading Bar when content is ready
          const loader = overlay.querySelector('#cgpt-v-loading');
          if(loader) loader.style.display = 'none';
      }); 


      // Render Content
      // Render Content
       // Render Content
       const renderConversation = () => {
          const messages = document.querySelectorAll('[data-message-author-role]');
          const container = content;
          
          // Get all existing non-manual cards to potentially reuse or remove
          const existingCards = Array.from(container.querySelectorAll('.cgpt-v-card:not(.manual)'));
          
          let cards = [];
          let lastUserCardItem = null;
          let stateChanged = false;

          messages.forEach((msgNode, index) => {
              const role = msgNode.getAttribute('data-message-author-role');
              const isUser = role === 'user';
              
              const msgId = msgNode.getAttribute('data-message-id') || `idx-${index}`;

              // Extract content
              let contentHTML = '';
              let contentText = '';

              if (isUser) {
                  contentText = msgNode.innerText;
              } else {
                  // Assistant Content Extraction
                  const md = msgNode.querySelector('.markdown') || msgNode.querySelector('.prose') || msgNode;
                  contentHTML = md.innerHTML;
              }
              
              // Check for overrides (edits)
              const isEdited = editedCards.hasOwnProperty(msgId);
              if (isEdited) {
                  if (isUser) contentText = editedCards[msgId];
                  else contentHTML = editedCards[msgId];
              }

              if (isUser) {
                  // --- Create/ Update User Card ---
                  
                  // Try to find existing card by ID
                  let card = existingCards.find(c => c.getAttribute('data-card-msg-id') === msgId);
                  
                  if (!card) {
                      card = document.createElement('div');
                      card.className = `cgpt-v-card user`;
                      card.setAttribute('data-card-msg-id', msgId);
                      
                      const bgColor = isDark ? '#343541' : '#fff'; 
                      const borderColor = isEdited ? (isDark ? '#e0a100' : '#f5c022') : (isDark ? '#565869' : '#d9d9e3');

                      card.style.cssText = `
                        position: absolute;
                        left: 0px; top: 0px;
                        width: max-content;
                        min-width: 400px; max-width: 800px;
                        background: ${bgColor};
                        border: 1px solid ${borderColor};
                        border-radius: 12px; padding: 24px;
                        z-index: 1; display: none; /* Hidden by default */
                      `;
                      
                      container.appendChild(card);
                  }
                  
                  // Update Content (only text for user)
                  // Update Content (only text for user)
                  

                  let body = card.querySelector('.cgpt-v-body');
                  if (!body) {
                       body = document.createElement('div');
                       body.className = 'cgpt-v-body';
                       body.style.whiteSpace = 'pre-wrap';
                       card.appendChild(body);
                  }
                  if (body.innerText !== contentText) {
                       body.innerText = contentText;
                  }

                  const cardItem = { 
                      element: card, 
                      collapsed: false,
                      msgId: msgId,
                      msgId: msgId,
                      assistantData: null
                  };
                  cards.push(cardItem);
                  lastUserCardItem = cardItem;

              } else {
                  // --- Assistant ---
                  
                  // 1. Streaming Sync (Sidebar)
                  const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
                  const sidebarContent = overlay.querySelector('#cgpt-assistant-sidebar-content');
                  const isLastMessage = index === messages.length - 1;
                  
                  if (sidebar && sidebar.style.display !== 'none') {
                      const sidebarMsgId = sidebar.getAttribute('data-msg-id');
                      // Skeleton check: No text content but has HTML (divs)
                      const isSkeleton = sidebarContent.innerText.trim().length === 0;
                      
                      // Match ID OR adopt if (no ID and latest) OR (showing skeleton and latest)
                      if (sidebarMsgId === msgId || (isLastMessage && (!sidebarMsgId || isSkeleton))) {
                          // Always update ID to claim ownership if we are taking over
                          sidebar.setAttribute('data-msg-id', msgId);
                          
                          if (sidebarContent && sidebarContent.contentEditable !== "true") {
                               // Show Skeleton if empty/generating
                               if (!contentHTML || contentHTML.trim() === '' || contentHTML === '<p></p>') {
                                    // Keep existing skeleton or set it if needed
                                    if (sidebarContent.innerHTML.trim() === '') {
                                        sidebarContent.innerHTML = `
                                       <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; margin-bottom:8px; animation: pulse 1.5s infinite;"></div>
                                       <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; margin-bottom:8px; width:80%; animation: pulse 1.5s infinite;"></div>
                                       <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; width:60%; animation: pulse 1.5s infinite;"></div>
                                    `;
                                        if (!document.getElementById('cgpt-pulse-style')) {
                                            const style = document.createElement('style');
                                            style.id = 'cgpt-pulse-style';
                                            style.innerHTML = `@keyframes pulse { 0% { opacity: 0.6; } 50% { opacity: 1; } 100% { opacity: 0.6; } }`;
                                            document.head.appendChild(style);
                                        }
                                    }
                               } else {
                                    // Optimization: Only write if changed
                                    if (sidebarContent.innerHTML !== contentHTML) {
                                        sidebarContent.innerHTML = contentHTML;
                                    }
                               }
                          }
                      }
                  }
                  
                  // 2. Attach Data to Prompt
                  if (lastUserCardItem) {
                      lastUserCardItem.assistantData = {
                          id: msgId,
                          html: contentHTML,
                          isEdited: isEdited
                      };
                  }
                  
                  // 3. Remove this assistant card from DOM if it exists (cleanup)
                  // Use a lenient check since ID implementation might have changed
                  const oldCard = existingCards.find(c => c.getAttribute('data-card-msg-id') === msgId || (!c.classList.contains('user') && !c.classList.contains('manual'))); 
                  // Actually strict ID check is better, but older versions used idx-
                  // Rely on ID.
                  const targetCard = existingCards.find(c => c.getAttribute('data-card-msg-id') === msgId);
                  if (targetCard) targetCard.remove();
              }
          });

          // Cleanup: Remove cards that are no longer in our list (stale user cards)
          const newCardElements = new Set(cards.map(c => c.element));
          existingCards.forEach(c => {
              if (!newCardElements.has(c)) c.remove();
          });

          currentCards = cards; 
          if (stateChanged) saveState(); 
          
          // Render Layouts
          // We can skip autoLayout/drawConnections for chat cards since they are hidden
          // But manual cards still need managing. 
          // Let's call them anyway for consistency, or skip.
          // autoLayout(currentCards);
          // drawConnections(currentCards); 
          
          // renderSections();
          // renderManualCards(); 
          
          // Optimization: Only re-render prompt list if user card count changes
          const userCards = cards.filter(c => c.element.classList.contains('user'));
          if (userCards.length !== lastRenderedPromptCount) {
               renderPromptList(cards);
               lastRenderedPromptCount = userCards.length;
          }
       };

      const renderPromptList = (cards) => {
          promptListItems.innerHTML = '';
          const userCards = cards.filter(c => c.element.classList.contains('user')).reverse();
          
          userCards.forEach((item, idx) => {
              const card = item.element;
              const text = card.querySelector('.cgpt-v-body').innerText;
              
              const btn = document.createElement('div');
              btn.style.cssText = `
                  padding: 10px 14px;
                  background: ${isDark ? '#40414f' : '#f0f0f0'};
                  border-radius: 0px 12px 12px 12px;
                  font-size: 13px;
                  cursor: pointer;
                  white-space: pre-wrap;
                  word-break: break-word;
                  flex-shrink: 0;
                  border: 1px solid transparent;
                  transition: all 0.2s;
                  color: inherit;
                  max-height: 100px;
                  overflow-y: auto;
                  margin-bottom: 4px;
              `;
              // Content
              btn.innerHTML = '';
              const txtDiv = document.createElement('div');
              txtDiv.innerText = text || 'Empty Prompt';
              txtDiv.style.marginBottom = '0px';
              btn.appendChild(txtDiv);

        
              // Tooltip: Show Assistant Excerpt if available
              let tooltipText = '';
              if (item.assistantData && item.assistantData.html) {
                   const tempDiv = document.createElement('div');
                   tempDiv.innerHTML = item.assistantData.html;
                   const assistantText = tempDiv.innerText.trim();
                   if (assistantText) {
                       tooltipText = assistantText.length > 300 ? assistantText.substring(0, 300) + '...' : assistantText;
                   }
              }
              btn.title = tooltipText;
              
              // Hover effect
              btn.addEventListener('mouseenter', () => {
                  btn.style.background = isDark ? '#50515f' : '#e0e0e0';
              });
              btn.addEventListener('mouseleave', () => {
                  btn.style.background = isDark ? '#40414f' : '#f0f0f0';
              });
                            // Click to scroll
               const openSidebarForThis = () => {
                   // Hide the prompt list (collapse it) effectively showing the canvas
                   // Only click if it is expanded (OPEN), so we close it.
                   // If it is closed, do nothing (keep it closed or let user open it manually if desired)
                   // But user request implies "on load open", which usually means sidebar open.
                   // The prompt list is closed by default.
                   if (isPromptListExpanded) promptHeader.click();
                   
                   const originalIndex = cards.indexOf(item);
                   let contentHTML = ''; // Default to empty to trigger skeleton if no data
                   
                   // Logic to populate sidebar and show it
                   let msgId = null;
                   
                   if (item.assistantData) {
                       contentHTML = item.assistantData.html || contentHTML;
                       msgId = item.assistantData.id;
                   }
                   
                   // Populate and Show Sidebar
                   const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
                   const sidebarContent = overlay.querySelector('#cgpt-assistant-sidebar-content');
                   const viewportElement = overlay.querySelector('#cgpt-visual-viewport');

                   if (sidebar && sidebarContent && viewportElement) {
                       // Store Msg ID for editing
                       if (msgId) sidebar.setAttribute('data-msg-id', msgId);
                       else sidebar.removeAttribute('data-msg-id');

                       // Skeleton Logic for Initial Open
                       if (!contentHTML || contentHTML.trim() === '' || contentHTML === '<p></p>') {
                            sidebarContent.innerHTML = `
                               <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; margin-bottom:8px; animation: pulse 1.5s infinite;"></div>
                               <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; margin-bottom:8px; width:80%; animation: pulse 1.5s infinite;"></div>
                               <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; width:60%; animation: pulse 1.5s infinite;"></div>
                            `;
                            // Add pulse keyframes if not exists
                            if (!document.getElementById('cgpt-pulse-style')) {
                                const style = document.createElement('style');
                                style.id = 'cgpt-pulse-style';
                                style.innerHTML = `@keyframes pulse { 0% { opacity: 0.6; } 50% { opacity: 1; } 100% { opacity: 0.6; } }`;
                                document.head.appendChild(style);
                            }
                       } else {
                           sidebarContent.innerHTML = contentHTML;
                       }
                       
                       // Set Sidebar Header to Prompt Text
                       const sidebarTitle = overlay.querySelector('#cgpt-sidebar-title');
                       if (sidebarTitle) {
                           let titleText = text || 'Assistant Message';
                           if (msgId && editedCards[msgId]) {
                               titleText += ' (Edited)';
                           }
                           sidebarTitle.innerText = titleText;
                           sidebarTitle.title = text; // Tooltip for full text
                       }

                       sidebar.style.display = 'flex';
                       
                       // Hide assistant card in canvas (user request: "not part of infinite canvas")
                       activeAssistantId = null;
                      //  renderConversation();
                   }
               };
               
               btn.addEventListener('click', openSidebarForThis);
               
               // Auto-open latest if prompted
               if (idx === 0) {
                   // Logic for ON LOAD auto-open
                   if (!hasAutoOpenedLatest) {
                      hasAutoOpenedLatest = true;
                      setTimeout(openSidebarForThis, 10);
                   }
                   // Logic for NEW MESSAGE auto-open
                   if (shouldAutoOpenLatest) {
                       shouldAutoOpenLatest = false;
                       setTimeout(openSidebarForThis, 10);
                   }
               }
               
               promptListItems.appendChild(btn);
          });
      };

      const renderSections = () => {
         const container = content;
         const existing = container.querySelectorAll('.cgpt-v-section');
         existing.forEach(el => el.remove());

         sections.forEach(data => {
             const section = document.createElement('div');
             section.className = 'cgpt-v-section';
             section.setAttribute('data-section-id', data.id);
             
             // Styling similar to FigJam section
             const isSelected = selectedSectionIds.has(data.id);
             const borderColor = isSelected ? '#10a37f' : (isDark ? '#555' : '#ddd');
             const borderWidth = isSelected ? '2px' : '2px';
             
             // Use saved background color or default
             const bgColor = data.bgColor || (isDark ? 'rgba(255,255,255,0.05)' : '#f7f7f8');
             
             section.style.cssText = `
                position: absolute;
                left: ${data.x}px;
                top: ${data.y}px;
                width: ${data.width}px;
                height: ${data.height}px;
                background: ${bgColor};
                border: ${borderWidth} dashed ${borderColor};
                border-radius: 8px;
                z-index: 0; /* Behind cards */
                pointer-events: auto;
             `;
             
             // Header Container (holds title + action icons)
             const headerContainer = document.createElement('div');
             headerContainer.style.cssText = `
                position: absolute;
                top: -34px;
                left: 0;
                display: flex;
                align-items: center;
                gap: 6px;
             `;
             
             // Title
             const header = document.createElement('div');
             header.className = 'section-title';
             header.style.cssText = `
                background: ${isDark ? '#333' : '#eee'};
                padding: 4px 10px;
                border-radius: 4px;
                font-size: 14px;
                font-weight: 600;
                color: ${isDark ? '#eee' : '#444'};
                cursor: text;
                white-space: nowrap;
             `;
             header.innerText = data.title || 'Section';
             header.contentEditable = "true";
             
             // Rename Listener
             header.addEventListener('input', () => {
                 data.title = header.innerText;
                 saveState();
             });
             header.addEventListener('mousedown', (e) => e.stopPropagation()); // Allow focus

             // Action Icons Container (hidden by default, shown on hover)
             const actionsContainer = document.createElement('div');
             actionsContainer.className = 'section-actions';
             actionsContainer.style.cssText = `
                display: none;
                align-items: center;
                gap: 4px;
                background: ${isDark ? '#333' : '#eee'};
                padding: 4px 6px;
                border-radius: 4px;
             `;
             
             // Select Icon
             const selectBtn = document.createElement('button');
             selectBtn.title = isSelected ? "Deselect Section" : "Select Section";
             selectBtn.style.cssText = `
                background: ${isSelected ? '#10a37f' : 'none'}; border: none; cursor: pointer; 
                color: ${isSelected ? '#fff' : (isDark ? '#aaa' : '#666')};
                padding: 2px; display: flex; align-items: center; justify-content: center;
                border-radius: 3px; transition: background 0.15s;
             `;
             selectBtn.innerHTML = isSelected 
                 ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>'
                 : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"></path><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path></svg>';
             selectBtn.addEventListener('mouseenter', () => { if(!isSelected) selectBtn.style.background = isDark ? '#444' : '#ddd'; });
             selectBtn.addEventListener('mouseleave', () => { if(!isSelected) selectBtn.style.background = 'none'; });
             selectBtn.onclick = (e) => {
                 e.stopPropagation();
                 // Toggle selection in Set
                 if (selectedSectionIds.has(data.id)) {
                     selectedSectionIds.delete(data.id);
                 } else {
                     selectedSectionIds.add(data.id);
                 }
                 renderSections();
             };
             
             // Color Icon
             const colorBtn = document.createElement('button');
             colorBtn.title = "Change Background Color";
             colorBtn.style.cssText = `
                background: none; border: none; cursor: pointer; color: ${isDark ? '#aaa' : '#666'};
                padding: 2px; display: flex; align-items: center; justify-content: center;
                border-radius: 3px; transition: background 0.15s; position: relative;
             `;
             colorBtn.innerHTML = '<div style="width:14px; height:14px; border-radius:50%; background:linear-gradient(135deg, #FF9D9D, #FFF59D, #9DFFB3); border: 1px solid ' + (isDark ? '#555' : '#ccc') + ';"></div>';
             colorBtn.addEventListener('mouseenter', () => colorBtn.style.background = isDark ? '#444' : '#ddd');
             colorBtn.addEventListener('mouseleave', () => colorBtn.style.background = 'none');
             
             // Color Palette Menu
             const colorMenu = document.createElement('div');
             colorMenu.className = 'section-color-menu';
             colorMenu.style.cssText = `
                position: absolute;
                top: 28px;
                left: 0;
                background: ${isDark ? '#333' : '#fff'};
                border: 1px solid ${isDark ? '#555' : '#ccc'};
                border-radius: 8px;
                padding: 6px;
                display: none;
                flex-direction: row;
                gap: 4px;
                box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                z-index: 100;
             `;
             
             // Color options (FigJam-style subtle pastels)
             const colors = [
                 { light: '#F5F5F5', dark: 'rgba(255,255,255,0.05)' },  // Gray (Default)
                 { light: '#FFF9C4', dark: 'rgba(255,245,157,0.1)' },   // Soft Yellow
                 { light: '#E8F5E9', dark: 'rgba(165,214,167,0.1)' },   // Soft Green
                 { light: '#E1F5FE', dark: 'rgba(129,212,250,0.1)' },   // Soft Blue
                 { light: '#F3E5F5', dark: 'rgba(206,147,216,0.1)' },   // Soft Purple
                 { light: '#FCE4EC', dark: 'rgba(244,143,177,0.1)' },   // Soft Pink
                 { light: '#FFF3E0', dark: 'rgba(255,183,77,0.1)' },    // Soft Orange
                 { light: '#FFEBEE', dark: 'rgba(239,154,154,0.1)' },   // Soft Red
             ];
             
             colors.forEach(c => {
                 const colorOption = document.createElement('div');
                 const optionColor = isDark ? c.dark : c.light;
                 colorOption.style.cssText = `
                    width: 20px; height: 20px; border-radius: 50%; 
                    background: ${optionColor}; cursor: pointer; 
                    border: 1px solid ${isDark ? '#555' : '#ddd'};
                    transition: transform 0.1s;
                 `;
                 colorOption.addEventListener('mouseenter', () => colorOption.style.transform = 'scale(1.15)');
                 colorOption.addEventListener('mouseleave', () => colorOption.style.transform = 'scale(1)');
                 colorOption.onclick = (e) => {
                     e.stopPropagation();
                     data.bgColor = optionColor;
                     saveState();
                     renderSections();
                 };
                 colorMenu.appendChild(colorOption);
             });
             
             colorBtn.onclick = (e) => {
                 e.stopPropagation();
                 colorMenu.style.display = colorMenu.style.display === 'none' ? 'flex' : 'none';
             };
             colorBtn.appendChild(colorMenu);
             
             // Delete Icon
             const deleteBtn = document.createElement('button');
             deleteBtn.title = "Delete Section";
             deleteBtn.style.cssText = `
                background: none; border: none; cursor: pointer; color: ${isDark ? '#ff6b6b' : '#dc2626'};
                padding: 2px; display: flex; align-items: center; justify-content: center;
                border-radius: 3px; transition: background 0.15s;
             `;
             deleteBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>';
             deleteBtn.addEventListener('mouseenter', () => deleteBtn.style.background = isDark ? '#442' : '#fee');
             deleteBtn.addEventListener('mouseleave', () => deleteBtn.style.background = 'none');
             deleteBtn.onclick = (e) => {
                 e.stopPropagation();
                 
                 // Find and delete all cards inside this section
                 const sectionBounds = {
                     left: data.x,
                     top: data.y,
                     right: data.x + data.width,
                     bottom: data.y + data.height
                 };
                 
                 // Filter out cards that are inside this section
                 const cardsToDelete = manualCards.filter(card => {
                     return card.x >= sectionBounds.left && 
                            card.x <= sectionBounds.right &&
                            card.y >= sectionBounds.top &&
                            card.y <= sectionBounds.bottom;
                 });
                 
                 // Remove child cards
                 manualCards = manualCards.filter(card => !cardsToDelete.includes(card));
                 
                 // Remove the section
                 sections = sections.filter(s => s.id !== data.id);
                 
                 saveState();
                 renderSections();
                 renderManualCards();
                 console.log('[NavGPT] Section deleted with', cardsToDelete.length, 'child cards');
             };
             
             // Duplicate Icon
             const duplicateBtn = document.createElement('button');
             duplicateBtn.title = "Duplicate Section";
             duplicateBtn.style.cssText = `
                background: none; border: none; cursor: pointer; color: ${isDark ? '#aaa' : '#666'};
                padding: 2px; display: flex; align-items: center; justify-content: center;
                border-radius: 3px; transition: background 0.15s;
             `;
             duplicateBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
             duplicateBtn.addEventListener('mouseenter', () => duplicateBtn.style.background = isDark ? '#444' : '#ddd');
             duplicateBtn.addEventListener('mouseleave', () => duplicateBtn.style.background = 'none');
             duplicateBtn.onclick = (e) => {
                 e.stopPropagation();
                 
                 // Place duplicate to the right of original section (FigJam style)
                 const gap = 40; // Gap between original and duplicate
                 const offsetX = data.width + gap; // Move to the right
                 const offsetY = 0; // Same vertical position
                 
                 // Create new section as a copy
                 const newSection = {
                     id: Date.now().toString(),
                     title: data.title + ' (Copy)',
                     x: data.x + offsetX,
                     y: data.y + offsetY,
                     width: data.width,
                     height: data.height,
                     bgColor: data.bgColor
                 };
                 sections.push(newSection);
                 
                 // Find all cards inside this section and duplicate them
                 const sectionBounds = {
                     left: data.x,
                     top: data.y,
                     right: data.x + data.width,
                     bottom: data.y + data.height
                 };
                 
                 const cardsInSection = manualCards.filter(card => {
                     return card.x >= sectionBounds.left && 
                            card.x <= sectionBounds.right &&
                            card.y >= sectionBounds.top &&
                            card.y <= sectionBounds.bottom;
                 });
                 
                 cardsInSection.forEach(card => {
                     const newCard = {
                         id: (Date.now() + Math.random() * 1000).toString(),
                         text: card.text,
                         type: card.type,
                         x: card.x + offsetX,
                         y: card.y + offsetY,
                         color: card.color
                     };
                     manualCards.push(newCard);
                 });
                 
                 saveState();
                 renderSections();
                 renderManualCards();
                 console.log('[NavGPT] Section duplicated with', cardsInSection.length, 'child cards');
             };
             
             actionsContainer.appendChild(selectBtn);
             actionsContainer.appendChild(duplicateBtn);
             actionsContainer.appendChild(colorBtn);
             actionsContainer.appendChild(deleteBtn);
             
             headerContainer.appendChild(header);
             headerContainer.appendChild(actionsContainer);
             
             // Show/hide actions on hover
             section.addEventListener('mouseenter', () => {
                 actionsContainer.style.display = 'flex';
             });
             section.addEventListener('mouseleave', () => {
                 actionsContainer.style.display = 'none';
                 colorMenu.style.display = 'none'; // Hide color menu when leaving section
             });

             section.appendChild(headerContainer);
             
             // Resize Handle
             const resizer = document.createElement('div');
             resizer.style.cssText = `
                position: absolute; right: 0; bottom: 0;
                width: 16px; height: 16px;
                cursor: se-resize;
                z-index: 10;
             `;
             section.appendChild(resizer);

             // Resize Logic
             resizer.addEventListener('mousedown', (e) => {
                 e.stopPropagation(); // prevent drag
                 const startX = e.clientX;
                 const startY = e.clientY;
                 const startW = data.width;
                 const startH = data.height;

                 const onResize = (ev) => {
                     const newW = Math.max(100, startW + (ev.clientX - startX) / state.scale);
                     const newH = Math.max(100, startH + (ev.clientY - startY) / state.scale);
                     
                     section.style.width = newW + 'px';
                     section.style.height = newH + 'px';
                     data.width = newW;
                     data.height = newH;
                 };

                 const onStopResize = () => {
                     window.removeEventListener('mousemove', onResize);
                     window.removeEventListener('mouseup', onStopResize);
                     saveState();
                 };

                 window.addEventListener('mousemove', onResize);
                 window.addEventListener('mouseup', onStopResize);
             });
             
             // Allow dragging section? usually hitting the border moves the section
             // For now, complex interaction (moving section moves children) might be too much.
             // Let's just allow moving the section itself.
             // We can target the border or specific area? 
             // Simplest: Click+Drag on body moves it.
             // Child Moving Logic
             let grabbedCards = [];

             makeDraggable(section, () => {
                 // On Tap - Select Section
                 selectedSectionId = data.id;
                 renderSections();
             }, () => {
                 // On Drag End
                 data.x = parseInt(section.style.left);
                 data.y = parseInt(section.style.top);
                 saveState();
             }, (dx, dy) => {
                 // On Drag Move
                 grabbedCards.forEach(cData => {
                     cData.x += dx;
                     cData.y += dy;
                     
                     // Visual update
                     const cardEl = container.querySelector(`[data-manual-id="${cData.id}"]`);
                     if (cardEl) {
                         cardEl.style.left = cData.x + 'px';
                         cardEl.style.top = cData.y + 'px';
                     }
                 });
             }, () => {
                 // On Drag Start
                 grabbedCards = [];
                 
                 // Current Section Bounds
                 // Note: we use data.x/y because they are sync'd. But dragging updates style first?
                 // makeDraggable updates style. At start, style matches data usually.
                 // We need strict current position.
                 const sX = parseInt(section.style.left || 0);
                 const sY = parseInt(section.style.top || 0);
                 const sW = data.width;
                 const sH = data.height;
                 
                 manualCards.forEach(cData => {
                     // Check Center Point Containment
                     const cardEl = container.querySelector(`[data-manual-id="${cData.id}"]`);
                     const cW = cardEl ? cardEl.offsetWidth : 240;
                     const cH = cardEl ? cardEl.offsetHeight : 150;
                     const cx = cData.x + cW / 2;
                     const cy = cData.y + cH / 2;
                     
                     if (cx >= sX && cx <= (sX + sW) && cy >= sY && cy <= (sY + sH)) {
                         grabbedCards.push(cData);
                     }
                 });
             });

             container.insertBefore(section, container.firstChild); // Insert early
         });
      };
      
      const renderManualCards = () => {
         const container = content;
         
         // Clear existing manual cards first to remove ones from other chats or deleted ones
         const existingManuals = container.querySelectorAll('.cgpt-v-card.manual');
         existingManuals.forEach(el => el.remove());

         manualCards.forEach(data => {
            let card = container.querySelector(`[data-manual-id="${data.id}"]`);
            if (!card) {
               card = document.createElement('div');
               card.className = 'cgpt-v-card manual';
               card.setAttribute('data-manual-id', data.id);
               

         let cssText = '';

         if (data.type === 'sticky') {
              // FigJam-style Sticky Note
              const defaultBg = isDark ? '#f9cb28' : '#fff176';
              const bg = data.color || defaultBg; 
              cssText = `
                 position: absolute;
                 left: ${data.x}px; 
                 top: ${data.y}px;
                 width: 228px;
                 min-height: 228px; 
                 background: ${bg};
                 border: none;
                 border-radius: 3px;
                 padding: 16px;
                 box-shadow: 0 1px 4px rgba(0,0,0,0.15), 0 4px 8px rgba(0,0,0,0.08);
                 z-index: 2;
                 color: #1e1e1e;
                 font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                 font-size: 15px;
                 font-weight: 500;
                 line-height: 1.4;
                 text-align: left;
                 display: flex;
                 flex-direction: column;
                 justify-content: flex-start;
                 align-items: flex-start;
                 transition: transform 0.15s, box-shadow 0.15s;
                 user-select: none;
                 /* overflow: hidden; */
              `;
          } else if (data.type === 'text') {
              // FigJam-style Text Input (Minimal)
              const textCol = isDark ? '#ffffff' : '#000000';
              const width = data.width || 300;
              const height = data.height || 'auto'; // Auto allows fitting content? Or fixed default?
              // Using fixed height with scroll is safer for the existing resize logic, but auto is better for "text on canvas".
              // Existing resize logic handles fixed px. Let's keep height numeric if set, else auto?
              // data.height usually set.
              
              cssText = `
                 position: absolute;
                 left: ${data.x}px; 
                 top: ${data.y}px;
                 width: ${width}px;
                 height: auto;
                 min-width: 50px;
                 min-height: ${data.height || 150}px;
                 background: transparent;
                 border: 2px solid transparent; 
                 border-radius: 4px;
                 padding: 8px;
                 z-index: 2;
                 color: ${textCol};
                 caret-color: ${textCol}; /* Ensure blinking cursor is visible */
                 font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                 font-size: 16px; 
                 line-height: 1.5;
                 cursor: text;
                 white-space: pre-wrap;
                 overflow: visible; /* Grow with content, no scrollbar */
                 user-select: none;
                 outline: none;
              `;
         } else {
             // FigJam Comment Styling
             const bg = isDark ? '#1e1e1e' : '#ffffff'; 
             const borderCol = isDark ? '#444' : '#e6e6e6';
             const textCol = isDark ? '#ececf1' : '#333';
             
             cssText = `
                position: absolute;
                left: ${data.x}px; 
                top: ${data.y}px;
                min-width: 200px;
                width: auto;
                max-width: 320px;
                background: ${bg};
                border: 1px solid ${borderCol};
                border-radius: 20px;
                border-bottom-left-radius: 4px; /* Speech bubble tail effect */
                padding: 12px 16px;
                box-shadow: 0 8px 16px rgba(0,0,0,0.1), 0 2px 4px rgba(0,0,0,0.05);
                z-index: 2;
                color: ${textCol};
                font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                font-size: 14px;
                line-height: 1.4;
                transition: transform 0.2s, box-shadow 0.2s;
             `;
         }
         
         card.style.cssText = cssText;

               // Add hover listener for delete button visibility
               // Add hover listener for buttons visibility
               card.onmouseenter = () => {
                   const btn = card.querySelector('.remove-card');
                   if(btn) btn.style.opacity = '1';
                   const dup = card.querySelector('.duplicate-card');
                   if(dup) dup.style.opacity = '1';
                   const pal = card.querySelector('.color-palette-btn');
                   if(pal) pal.style.opacity = '1';
                   const sendBtn = card.querySelector('.send-to-chat-btn');
                   if(sendBtn) sendBtn.style.opacity = '1';
                   const docBtn = card.querySelector('.send-to-doc-btn');
                   if(docBtn) docBtn.style.opacity = '1';
                   const saveNoteBtn = card.querySelector('.save-note-btn');
                   if(saveNoteBtn) saveNoteBtn.style.opacity = '1';
                   const selBtn = card.querySelector('.card-select-btn');
                   if(selBtn && !selectedManualIds.has(data.id)) selBtn.style.opacity = '1';
                   
                   // Text Tool Hover Border
                   if (data.type === 'text') card.style.borderColor = isDark ? '#555' : '#ccc';
               };
               card.onmouseleave = () => {
                   const btn = card.querySelector('.remove-card');
                   if(btn) btn.style.opacity = '0';
                   const dup = card.querySelector('.duplicate-card');
                   if(dup) dup.style.opacity = '0';
                   const pal = card.querySelector('.color-palette-btn');
                   if(pal) pal.style.opacity = '0';
                   const sendBtn = card.querySelector('.send-to-chat-btn');
                   if(sendBtn) sendBtn.style.opacity = '0';
                   const docBtn = card.querySelector('.send-to-doc-btn');
                   if(docBtn) docBtn.style.opacity = '0';
                   const saveNoteBtn = card.querySelector('.save-note-btn');
                   if(saveNoteBtn) saveNoteBtn.style.opacity = '0';
                   const selBtn = card.querySelector('.card-select-btn');
                   if(selBtn && !selectedManualIds.has(data.id)) selBtn.style.opacity = '0';
                   
                   // Text Tool Hover Border Reset
                   if (data.type === 'text') card.style.borderColor = 'transparent';
                   
                   const menu = card.querySelector('.color-palette-menu');
                   if(menu) menu.style.display = 'none'; // Close menu on leave
               };


               // Select Button Logic (Top Left)
               const isSelected = selectedManualIds.has(data.id);
               if (isSelected) {
                   card.style.outline = '2px solid #3b82f6';
               }

               card.innerHTML = `
                  <!-- Select Checkbox -->
                  <div class="card-select-btn" style="
                      position: absolute;
                      top: 4px;
                      left: 4px;
                      width: 16px;
                      height: 16px;
                      border: 1px solid ${isDark ? '#666' : '#999'};
                      border-radius: 4px;
                      background: ${isSelected ? '#3b82f6' : 'rgba(255,255,255,0.5)'};
                      cursor: pointer;
                      opacity: ${isSelected ? '1' : '0'};
                      transition: opacity 0.2s;
                      display: flex;
                      align-items: center;
                      justify-content: center;
                      z-index: 10;
                  ">
                      ${isSelected ? '<svg viewBox="0 0 24 24" width="12" height="12" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
                  </div>

                  <button class="remove-card" title="Delete Note" style="
                      position: absolute; 
                      top: 4px; 
                      right: 4px; 
                      background: rgba(0,0,0,0.1); 
                      border: none; 
                      cursor: pointer; 
                      color: #444; 
                      border-radius: 50%; 
                      width: 24px; 
                      height: 24px; 
                      display: flex; 
                      align-items: center; 
                      justify-content: center;
                      opacity: 0;
                      transition: opacity 0.2s;
                  ">
                      <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="3 6 5 6 21 6"></polyline>
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                      </svg>
                  </button>
                  
                  <!-- Duplicate Button (Sticky Only) -->
                  ${data.type === 'sticky' ? `
                  <button class="duplicate-card" title="Duplicate Note" style="
                      position: absolute; 
                      top: 4px; 
                      right: 32px; 
                      background: rgba(0,0,0,0.1); 
                      border: none; 
                      cursor: pointer; 
                      color: #444; 
                      border-radius: 50%; 
                      width: 24px; 
                      height: 24px; 
                      display: flex; 
                      align-items: center; 
                      justify-content: center;
                      opacity: 0;
                      transition: opacity 0.2s;
                  ">
                      <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                      </svg>
                  </button>
                  
                  <!-- Color Palette Button (Sticky Only) -->
                  <button class="color-palette-btn" title="Change Color" style="
                      position: absolute; 
                      top: 4px; 
                      right: 60px; 
                      background: rgba(0,0,0,0.1); 
                      border: none; 
                      cursor: pointer; 
                      color: #444; 
                      border-radius: 50%; 
                      width: 24px; 
                      height: 24px; 
                      display: flex; 
                      align-items: center; 
                      justify-content: center;
                      opacity: 0;
                      transition: opacity 0.2s;
                  ">
                      <div style="width:14px; height:14px; border-radius:50%; background:linear-gradient(135deg, #FF9D9D, #FFF59D, #9DFFB3);"></div>
                  </button>
                  
                  <!-- Send to Flow Doc Button (Sticky Only) -->
                  <button class="send-to-doc-btn" title="Send to Flow Doc" style="
                      position: absolute; 
                      top: 4px; 
                      right: 88px; 
                      background: rgba(0,0,0,0.1); 
                      border: none; 
                      cursor: pointer; 
                      color: #444; 
                      border-radius: 50%; 
                      width: 24px; 
                      height: 24px; 
                      display: flex; 
                      align-items: center; 
                      justify-content: center;
                      opacity: 0;
                      transition: opacity 0.2s;
                  ">
                      <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                        <line x1="16" y1="13" x2="8" y2="13"></line>
                        <line x1="16" y1="17" x2="8" y2="17"></line>
                        <polyline points="10 9 9 9 8 9"></polyline>
                      </svg>
                  </button>

                  <!-- Send to Chat Button (Sticky Only) -->
                  <button class="send-to-chat-btn" title="Send to Chat" style="
                      position: absolute; 
                      top: 4px; 
                      right: 144px; 
                      background: rgba(0,0,0,0.1); 
                      border: none; 
                      cursor: pointer; 
                      color: #444; 
                      border-radius: 50%; 
                      width: 24px; 
                      height: 24px; 
                      display: flex; 
                      align-items: center; 
                      justify-content: center;
                      opacity: 0;
                      transition: opacity 0.2s;
                  ">
                      <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="22" y1="2" x2="11" y2="13"></line>
                        <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                      </svg>
                  </button>

                  <!-- Save Note Button (Sticky Only) -->
                  <button class="save-note-btn" title="Save to Notes" style="
                      position: absolute; 
                      top: 4px; 
                      right: 116px; 
                      background: rgba(0,0,0,0.1); 
                      border: none; 
                      cursor: pointer; 
                      color: #444; 
                      border-radius: 50%; 
                      width: 24px; 
                      height: 24px; 
                      display: flex; 
                      align-items: center; 
                      justify-content: center;
                      opacity: 0;
                      transition: opacity 0.2s;
                  ">
                      <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
                      </svg>
                  </button>
                  
                  <!-- Color Palette Menu (Hidden) -->
                  <div class="color-palette-menu" style="
                      position: absolute;
                      top: 32px;
                      right: 60px;
                      background: ${isDark ? '#333' : '#fff'};
                      border: 1px solid ${isDark ? '#555' : '#ccc'};
                      border-radius: 8px;
                      padding: 6px;
                      display: none;
                      flex-direction: row;
                      gap: 4px;
                      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                      z-index: 10;
                  ">
                      <!-- FigJam-style colors -->
                      <div class="color-option" data-color="#fff176" style="width:20px; height:20px; border-radius:50%; background:#fff176; cursor:pointer; border:1px solid #e0e0e0;" title="Yellow"></div>
                      <div class="color-option" data-color="#ffcc80" style="width:20px; height:20px; border-radius:50%; background:#ffcc80; cursor:pointer; border:1px solid #e0e0e0;" title="Orange"></div>
                      <div class="color-option" data-color="#a5d6a7" style="width:20px; height:20px; border-radius:50%; background:#a5d6a7; cursor:pointer; border:1px solid #e0e0e0;" title="Green"></div>
                      <div class="color-option" data-color="#81d4fa" style="width:20px; height:20px; border-radius:50%; background:#81d4fa; cursor:pointer; border:1px solid #e0e0e0;" title="Blue"></div>
                      <div class="color-option" data-color="#f48fb1" style="width:20px; height:20px; border-radius:50%; background:#f48fb1; cursor:pointer; border:1px solid #e0e0e0;" title="Pink"></div>
                      <div class="color-option" data-color="#ce93d8" style="width:20px; height:20px; border-radius:50%; background:#ce93d8; cursor:pointer; border:1px solid #e0e0e0;" title="Purple"></div>
                  </div>
                  ` : ''}
                  <div class="cgpt-v-body" contenteditable="false" style="
                    outline: none; 
                    min-height: 20px; 
                    ${data.type === 'sticky' ? `
                      text-align: left;
                      word-wrap: break-word;
                      overflow-wrap: break-word;
                      flex: 1;
                      width: 100%;
                    ` : `
                      white-space: pre-wrap;
                    `}
                  ">
                    ${(data.text || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')}
                  </div>
                  
                  <!-- Connection Handles (Only if Sticky) -->
                  ${data.type === 'sticky' ? `
                  <div class="cgpt-v-handle" data-side="top" style="position:absolute; top:-6px; left:50%; transform:translateX(-50%); width:12px; height:12px; background:#fff; border:2px solid #10a37f; border-radius:50%; cursor:crosshair; opacity:0; transition:opacity 0.2s;"></div>
                  <div class="cgpt-v-handle" data-side="right" style="position:absolute; top:50%; right:-6px; transform:translateY(-50%); width:12px; height:12px; background:#fff; border:2px solid #10a37f; border-radius:50%; cursor:crosshair; opacity:0; transition:opacity 0.2s;"></div>
                  <div class="cgpt-v-handle" data-side="bottom" style="position:absolute; bottom:-6px; left:50%; transform:translateX(-50%); width:12px; height:12px; background:#fff; border:2px solid #10a37f; border-radius:50%; cursor:crosshair; opacity:0; transition:opacity 0.2s;"></div>
                  <div class="cgpt-v-handle" data-side="left" style="position:absolute; top:50%; left:-6px; transform:translateY(-50%); width:12px; height:12px; background:#fff; border:2px solid #10a37f; border-radius:50%; cursor:crosshair; opacity:0; transition:opacity 0.2s;"></div>
                  ` : ''}
                  
                  <!-- Resize Handle (Text Type Only) -->
                  ${data.type === 'text' ? `
                  <div class="text-resize-handle" style="
                      position: absolute;
                      right: 0;
                      bottom: 0;
                      width: 16px;
                      height: 16px;
                      cursor: se-resize;
                      background: linear-gradient(135deg, transparent 50%, rgba(255,255,255,0.3) 50%);
                      border-radius: 0 0 8px 0;
                  "></div>
                  ` : ''}
               `;
               
               container.appendChild(card);

               // Handle Hover Visibility
               card.addEventListener('mouseenter', () => {
                   card.querySelectorAll('.cgpt-v-handle').forEach(h => h.style.opacity = '1');
               });
               card.addEventListener('mouseleave', () => {
                   card.querySelectorAll('.cgpt-v-handle').forEach(h => h.style.opacity = '0');
               });
               
               // Connection Drag Logic
               card.querySelectorAll('.cgpt-v-handle').forEach(handle => {
                   handle.addEventListener('mousedown', (e) => {
                       e.stopPropagation();
                       
                       const startId = data.id;
                       const side = handle.getAttribute('data-side');
                       
                       // Start Drawing
                       isConnecting = true;
                       connectionStart = { id: startId, side: side, x: e.clientX, y: e.clientY };
                       
                       // Temp Line
                       tempConnectionLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                       tempConnectionLine.setAttribute('stroke', isDark ? '#fff' : '#333');
                       tempConnectionLine.setAttribute('stroke-width', '2');
                       tempConnectionLine.setAttribute('stroke-dasharray', '5,5');
                       connectionsSvg.appendChild(tempConnectionLine);
                       
                       const rect = handle.getBoundingClientRect();
                       const vRect = viewport.getBoundingClientRect();
                       const startX = (rect.left + rect.width/2 - vRect.left - state.panX) / state.scale;
                       const startY = (rect.top + rect.height/2 - vRect.top - state.panY) / state.scale;
                       
                       const onMove = (ev) => {
                           const currX = (ev.clientX - vRect.left - state.panX) / state.scale;
                           const currY = (ev.clientY - vRect.top - state.panY) / state.scale;
                           
                           tempConnectionLine.setAttribute('x1', startX);
                           tempConnectionLine.setAttribute('y1', startY);
                           tempConnectionLine.setAttribute('x2', currX);
                           tempConnectionLine.setAttribute('y2', currY);
                       };
                       
                       const onUp = (ev) => {
                           window.removeEventListener('mousemove', onMove);
                           window.removeEventListener('mouseup', onUp);
                           
                           if(tempConnectionLine) tempConnectionLine.remove();
                           isConnecting = false;
                           
                           // Check drop target
                           const targetEl = document.elementFromPoint(ev.clientX, ev.clientY);
                           const targetCard = targetEl ? targetEl.closest('.cgpt-v-card') : null;
                           
                           if (targetCard && targetCard.getAttribute('data-manual-id') && targetCard.getAttribute('data-manual-id') !== startId) {
                               const endId = targetCard.getAttribute('data-manual-id');
                               
                               // Create Connection
                               manualConnections.push({
                                   id: Date.now().toString(),
                                   from: startId,
                                   to: endId
                               });
                               saveState();
                               drawConnections();
                           }
                       };
                       
                       window.addEventListener('mousemove', onMove);
                       window.addEventListener('mouseup', onUp);
                   });
               });
                              // Selection Logic
                const selBtn = card.querySelector('.card-select-btn');
                if (selBtn) {
                    selBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (selectedManualIds.has(data.id)) {
                            selectedManualIds.delete(data.id);
                        } else {
                            selectedManualIds.add(data.id);
                        }
                        renderManualCards();
                    });
                }
                
                // Duplicate Logic
                const dupBtn = card.querySelector('.duplicate-card');
               if (dupBtn) {
                   dupBtn.addEventListener('click', (e) => {
                       e.stopPropagation();
                       
                       // Clone data
                       const clone = { ...data };
                       clone.id = Date.now().toString();
                       clone.x += 20; // Offset slightly
                       clone.y += 20;
                       
                       manualCards.push(clone);
                       saveState();
                       renderManualCards();
                   });
               }
               
               // Send to Flow Doc Logic
               const sendDocBtn = card.querySelector('.send-to-doc-btn');
               if (sendDocBtn) {
                   sendDocBtn.addEventListener('click', (e) => {
                       e.stopPropagation();
                       const noteText = (data.text || '').replace(/<br\s*\/?>/gi, '\n');
                       document.dispatchEvent(new CustomEvent('cgpt-send-to-flow-doc', { 
                           detail: { text: noteText, html: data.text }
                       }));
                       showToast('Sent to Flow Doc');
                   });
               }

               // Send to Chat Logic
               const sendChatBtn = card.querySelector('.send-to-chat-btn');
               if (sendChatBtn) {
                   sendChatBtn.addEventListener('click', (e) => {
                       e.stopPropagation();
                       
                       // Find ChatGPT input field and form
                       const promptArea = document.querySelector('#prompt-textarea');
                       const form = document.querySelector('form');
                       
                       if (promptArea && form) {
                           // Get sticky note text
                            const noteText = (data.text || '').replace(/<br\s*\/?>/gi, '\n');
                           const noteId = data.id || Date.now().toString();
                           
                           console.log('[NavGPT] Adding context pill for:', noteText.substring(0, 30) + '...');
                           
                           // Initialize array storage if not exists
                           if (!window._cgptContextTexts) {
                               window._cgptContextTexts = [];
                           }
                           
                           // Check if this note is already added (avoid duplicates)
                           const existingIndex = window._cgptContextTexts.findIndex(c => c.id === noteId);
                           if (existingIndex >= 0) {
                               console.log('[NavGPT] Context already exists, skipping');
                               return;
                           }
                           
                           // Add to array
                           window._cgptContextTexts.push({ id: noteId, text: noteText });
                           
                           // Create pill container
                           const pill = document.createElement('div');
                           pill.className = 'cgpt-note-pill';
                           pill.setAttribute('data-pill-id', noteId);
                           pill.style.cssText = `
                               display: inline-flex;
                               align-items: center;
                               gap: 6px;
                               background: ${isDark ? '#2d2d2d' : '#e8e8e8'};
                               border: 1px solid ${isDark ? '#555' : '#ccc'};
                               border-radius: 16px;
                               padding: 4px 10px;
                               margin: 4px;
                               max-width: 200px;
                               font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                               font-size: 12px;
                               color: ${isDark ? '#e5e5e5' : '#333'};
                               box-shadow: 0 1px 2px rgba(0,0,0,0.1);
                           `;
                           
                           // Context icon
                           const iconSpan = document.createElement('span');
                           iconSpan.textContent = '📎';
                           iconSpan.style.fontSize = '11px';
                           
                           // Truncated text
                           const textSpan = document.createElement('span');
                           textSpan.style.cssText = `
                               white-space: nowrap;
                               overflow: hidden;
                               text-overflow: ellipsis;
                               flex: 1;
                               color: ${isDark ? '#aaa' : '#555'};
                           `;
                           textSpan.textContent = noteText.length > 25 ? noteText.substring(0, 25) + '...' : noteText;
                           textSpan.title = noteText;
                           
                           // Remove button (X)
                           const removeBtn = document.createElement('button');
                           removeBtn.style.cssText = `
                               background: none;
                               border: none;
                               cursor: pointer;
                               color: ${isDark ? '#888' : '#666'};
                               padding: 0;
                               display: flex;
                               align-items: center;
                               justify-content: center;
                               border-radius: 50%;
                               transition: all 0.15s;
                               margin-left: 2px;
                               width: 16px;
                               height: 16px;
                           `;
                           removeBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
                           removeBtn.title = 'Remove this context';
                           removeBtn.onmouseenter = () => removeBtn.style.color = isDark ? '#fff' : '#333';
                           removeBtn.onmouseleave = () => removeBtn.style.color = isDark ? '#888' : '#666';
                           removeBtn.onclick = (ev) => {
                               ev.stopPropagation();
                               ev.preventDefault();
                               pill.remove();
                               // Remove from array
                               window._cgptContextTexts = window._cgptContextTexts.filter(c => c.id !== noteId);
                               console.log('[NavGPT] Context removed, remaining:', window._cgptContextTexts.length);
                           };
                           
                           pill.appendChild(iconSpan);
                           pill.appendChild(textSpan);
                           pill.appendChild(removeBtn);
                           
                           // Find or create pills container
                           let pillsContainer = form.querySelector('.cgpt-pills-container');
                           if (!pillsContainer) {
                               pillsContainer = document.createElement('div');
                               pillsContainer.className = 'cgpt-pills-container';
                               pillsContainer.style.cssText = `
                                   display: flex;
                                   flex-wrap: wrap;
                                   align-items: center;
                                   padding: 4px 8px;
                                   gap: 0;
                               `;
                               form.insertBefore(pillsContainer, form.firstChild);
                           }
                           
                           // Add pill to container
                           pillsContainer.appendChild(pill);
                           
                           // Function to combine contexts with user input
                           const combineAndSend = () => {
                               const contexts = window._cgptContextTexts || [];
                               if (contexts.length === 0) return false;
                               
                               const userText = (promptArea.innerText || promptArea.textContent || '').trim();
                               if (!userText) return false;
                               
                               // Combine all contexts + user text
                               let combinedText = '';
                               if (contexts.length === 1) {
                                   combinedText = `Context:\n${contexts[0].text}\n\n---\n\nUser question: ${userText}`;
                               } else {
                                   combinedText = 'Contexts:\n';
                                   contexts.forEach((ctx, i) => {
                                       combinedText += `${i + 1}. ${ctx.text}\n`;
                                   });
                                   combinedText += `\n---\n\nUser question: ${userText}`;
                               }
                               
                               // Update input
                               promptArea.textContent = combinedText;
                               promptArea.innerText = combinedText;
                               promptArea.dispatchEvent(new Event('input', { bubbles: true }));
                               
                               console.log('[NavGPT] Combined', contexts.length, 'contexts. Final text:', combinedText.substring(0, 80) + '...');
                               
                               // Clean up all pills
                               const container = form.querySelector('.cgpt-pills-container');
                               if (container) container.remove();
                               window._cgptContextTexts = [];
                               
                               return true;
                           };
                           
                           // Store the combine function globally
                           window._cgptCombineAndSend = combineAndSend;
                           
                           // Set up interceptors (only once per page)
                           if (!window._cgptInterceptorsSet) {
                               window._cgptInterceptorsSet = true;
                               
                               // Intercept Enter key on the textarea
                               document.addEventListener('keydown', (ev) => {
                                   if (ev.key === 'Enter' && !ev.shiftKey) {
                                       const contexts = window._cgptContextTexts || [];
                                       if (contexts.length > 0 && window._cgptCombineAndSend) {
                                           const target = ev.target;
                                           if (target && (target.id === 'prompt-textarea' || target.closest('#prompt-textarea'))) {
                                               ev.preventDefault();
                                               ev.stopPropagation();
                                               ev.stopImmediatePropagation();
                                               
                                               if (window._cgptCombineAndSend()) {
                                                   // Now trigger send by pressing Enter again
                                                   setTimeout(() => {
                                                       const newEvent = new KeyboardEvent('keydown', {
                                                           key: 'Enter',
                                                           code: 'Enter',
                                                           bubbles: true,
                                                           cancelable: true
                                                       });
                                                       target.dispatchEvent(newEvent);
                                                   }, 50);
                                               }
                                           }
                                       }
                                   }
                               }, true); // Capture phase
                               
                               // Also intercept form submit
                               document.addEventListener('submit', (ev) => {
                                   const contexts = window._cgptContextTexts || [];
                                   if (contexts.length > 0 && window._cgptCombineAndSend) {
                                       ev.preventDefault();
                                       if (window._cgptCombineAndSend()) {
                                           setTimeout(() => ev.target.submit(), 50);
                                       }
                                   }
                               }, true);
                               
                               // Intercept clicks on any send button
                               document.addEventListener('click', (ev) => {
                                   const contexts = window._cgptContextTexts || [];
                                   if (contexts.length > 0 && window._cgptCombineAndSend) {
                                       const btn = ev.target.closest('button[data-testid="send-button"]') || 
                                                   ev.target.closest('button[type="submit"]');
                                       if (btn) {
                                           ev.preventDefault();
                                           ev.stopPropagation();
                                           ev.stopImmediatePropagation();
                                           
                                           if (window._cgptCombineAndSend()) {
                                               setTimeout(() => btn.click(), 50);
                                           }
                                       }
                                   }
                               }, true);
                               
                               console.log('[NavGPT] Global send interceptors set up');
                           }
                           
                           promptArea.focus();
                           console.log('[NavGPT] Context pill added. Total contexts:', window._cgptContextTexts.length);
                       } else {
                           console.warn('[NavGPT] Could not find ChatGPT input field or form');
                       }
                   });
               }

                // Save Note Logic
                const saveNoteBtn = card.querySelector('.save-note-btn');
                if (saveNoteBtn) {
                    saveNoteBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        // Get text
                        const noteText = (data.text || '').replace(/<br\s*\/?>/gi, '\n');
                        if (!noteText) return;
                        
                        const newNote = {
                             id: Date.now().toString(),
                             text: noteText,
                             chatName: (document.title || 'Canvas Note').replace(' - ChatGPT', ''),
                             url: window.location.href,
                             timestamp: new Date().toISOString(),
                             labels: [], pinned: false, comments: []
                        };
                        
                        chrome.storage.local.get({ saved_notes: [] }, (res) => {
                            const notes = res.saved_notes;
                            notes.unshift(newNote);
                            chrome.storage.local.set({ saved_notes: notes }, () => {
                                if (typeof showToast === 'function') showToast('Saved to notes');
                            });
                        });
                    });
                }

               // Remove Logic
               card.querySelector('.remove-card').addEventListener('click', (e) => {
                  e.stopPropagation();
                  card.remove();
                  manualCards = manualCards.filter(c => c.id !== data.id);
                  // Remove connections
                  manualConnections = manualConnections.filter(c => c.from !== data.id && c.to !== data.id);
                  
                  saveState();
                  drawConnections();
               });

               // Color Palette Logic
               const palBtn = card.querySelector('.color-palette-btn');
               const palMenu = card.querySelector('.color-palette-menu');
               
               if (palBtn && palMenu) {
                   palBtn.addEventListener('click', (e) => {
                       e.stopPropagation();
                       const isVisible = palMenu.style.display === 'flex';
                       palMenu.style.display = isVisible ? 'none' : 'flex';
                   });
                   
                   palMenu.addEventListener('mouseleave', () => {
                       palMenu.style.display = 'none';
                   });
                   
                   const options = palMenu.querySelectorAll('.color-option');
                   options.forEach(opt => {
                       opt.addEventListener('click', (e) => {
                           e.stopPropagation();
                           const col = opt.getAttribute('data-color');
                           data.color = col;
                           
                           // Close menu
                           palMenu.style.display = 'none';
                           
                           saveState();
                           renderManualCards();
                       });
                   });
               }
               
               // Resize Handle Logic (Text Type Only)
               const resizeHandle = card.querySelector('.text-resize-handle');
               if (resizeHandle && data.type === 'text') {
                   resizeHandle.addEventListener('mousedown', (e) => {
                       e.stopPropagation();
                       e.preventDefault();
                       
                       const startX = e.clientX;
                       const startY = e.clientY;
                       const startW = data.width || 300;
                       const startH = data.height || 150;
                       
                       const onResize = (ev) => {
                           const newW = Math.max(150, startW + (ev.clientX - startX) / state.scale);
                           const newH = Math.max(50, startH + (ev.clientY - startY) / state.scale);
                           
                           card.style.width = newW + 'px';
                           card.style.minHeight = newH + 'px'; // Update min-height for auto-grow
                           
                           data.width = newW;
                           data.height = newH;
                       };
                       
                       const onStopResize = () => {
                           window.removeEventListener('mousemove', onResize);
                           window.removeEventListener('mouseup', onStopResize);
                           saveState();
                       };
                       
                       window.addEventListener('mousemove', onResize);
                       window.addEventListener('mouseup', onStopResize);
                   });
               }

               // Input Logic
               const body = card.querySelector('.cgpt-v-body');
               
               // Lose focus -> Stop Editing
               body.addEventListener('blur', () => {
                   body.contentEditable = "false";
                   body.style.cursor = data.type === 'text' ? "text" : "inherit";
                   body.style.userSelect = "none"; // Disable selection after editing
                   data.text = body.innerText;
                   saveState();
               });
               
               body.addEventListener('input', () => {
                   data.text = body.innerText;
                   saveState(); 
                    if(typeof drawConnections === "function") drawConnections(currentCards);
               });
               
               // Draggable
               makeDraggable(card, () => {
                   // On Tap: Enable Editing
                   body.contentEditable = "true";
                   body.style.cursor = "text";
                   body.style.userSelect = "text"; // Enable selection for editing
                   
                   // Use RAF to ensure render/focus timing is correct
                   requestAnimationFrame(() => {
                       body.focus();
                   });
               }, () => {
                   // On Drag End, update position in data
                   data.x = parseInt(card.style.left || 0);
                   data.y = parseInt(card.style.top || 0);
                   saveState();
               });
            }
         });
      };

       const drawConnections = () => {
          // Ensure arrowhead marker exists (create once)
          if (!connectionsSvg.querySelector('#arrowhead')) {
              const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
              const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
              marker.id = 'arrowhead';
              marker.setAttribute('markerWidth', '10');
              marker.setAttribute('markerHeight', '7');
              marker.setAttribute('refX', '10');
              marker.setAttribute('refY', '3.5');
              marker.setAttribute('orient', 'auto');
              const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
              polygon.setAttribute('points', '0 0, 10 3.5, 0 7');
              polygon.setAttribute('fill', isDark ? '#888' : '#ccc');
              marker.appendChild(polygon);
              defs.appendChild(marker);
              connectionsSvg.prepend(defs); // Add to the beginning of SVG
          }

          // Optimized: Only update attributes, don't rebuild DOM
          // 1. Build Map of Elements for fast lookup (avoid querySelector in loop)
          const elMap = new Map();
          const allCards = [];

          // Manual Cards
          manualCards.forEach(d => {
              const el = content.querySelector(`[data-manual-id="${d.id}"]`);
              if (el) {
                  elMap.set(String(d.id), el);
                  allCards.push({ id: d.id, x: parseInt(el.style.left), y: parseInt(el.style.top), w: el.offsetWidth, h: el.offsetHeight, element: el });
              } else {
                  // Fallback if not rendered yet (shouldn't happen often)
                  allCards.push(d); 
              }
          });

          // Chat Cards
          currentCards.forEach(c => {
               const id = c.element.getAttribute('data-card-msg-id');
               // Use a prefix for chat IDs to avoid collision if needed, but they are usually strings
               // For manual connections, we currently only support manual-to-manual. 
               // usage in autoLayout might use this array.
               allCards.push({ id: id, x: parseInt(c.element.style.left), y: parseInt(c.element.style.top), w: c.element.offsetWidth, h: c.element.offsetHeight, element: c.element });
          });
          
          let maxX = 0;
          let maxY = 0;
          
          allCards.forEach(c => {
             const cx = c.element ? parseInt(c.element.style.left) : c.x;
             const cy = c.element ? parseInt(c.element.style.top) : c.y;
             const cw = c.element ? c.element.offsetWidth : (c.w || 200);
             const ch = c.element ? c.element.offsetHeight : (c.h || 100);
             
             if (cx + cw > maxX) maxX = cx + cw;
             if (cy + ch > maxY) maxY = cy + ch;
          });

           const clipLine = (x1, y1, x2, y2, w, h) => {
                // Ray from x1,y1 to x2,y2. Find intersection with box centered at x2,y2 w/h
                const dx = x1 - x2; 
                const dy = y1 - y2;
                
                if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return {x: x2, y: y2};
                
                const halfW = w / 2;
                const halfH = h / 2;
                
                const scaleX = halfW / (Math.abs(dx) || 0.0001);
                const scaleY = halfH / (Math.abs(dy) || 0.0001);
                const scale = Math.min(scaleX, scaleY);
                
                return {
                    x: x2 + dx * scale,
                    y: y2 + dy * scale
                };
           };
           
           // Track active paths to clean up unused ones
           const activePathIds = new Set();

           manualConnections.forEach(conn => {
               const fromEl = elMap.get(String(conn.from));
               const toEl = elMap.get(String(conn.to));
               
               if (fromEl && toEl) {
                   const fRect = fromEl.getBoundingClientRect();
                   const tRect = toEl.getBoundingClientRect();
                   const vRect = viewport.getBoundingClientRect();
                   
                   // Center Points in Canvas Space
                   const cx1 = (fRect.left + fRect.width/2 - vRect.left - state.panX) / state.scale;
                   const cy1 = (fRect.top + fRect.height/2 - vRect.top - state.panY) / state.scale;
                   const cx2 = (tRect.left + tRect.width/2 - vRect.left - state.panX) / state.scale;
                   const cy2 = (tRect.top + tRect.height/2 - vRect.top - state.panY) / state.scale;
                   
                   // Dimensions (Canvas Space)
                   const w1 = fromEl.offsetWidth;
                   const h1 = fromEl.offsetHeight;
                   const w2 = toEl.offsetWidth;
                   const h2 = toEl.offsetHeight;
                   
                   // Clip Start (Tail)
                   const start = clipLine(cx2, cy2, cx1, cy1, w1, h1);
                   // Clip End (Head)
                   const end = clipLine(cx1, cy1, cx2, cy2, w2, h2);
                   
                   // Calculate flexible curved path (like FigJam)
                   const dx = end.x - start.x;
                   const dy = end.y - start.y;
                   const distance = Math.sqrt(dx * dx + dy * dy);
                   
                   // Determine curve direction based on orientation
                   let cp1x, cp1y, cp2x, cp2y;
                   
                   if (Math.abs(dx) > Math.abs(dy)) {
                       // Horizontal connection - curve vertically
                       cp1x = start.x + dx * 0.3;
                       cp1y = start.y;
                       cp2x = end.x - dx * 0.3;
                       cp2y = end.y;
                   } else {
                       // Vertical connection - curve horizontally
                       cp1x = start.x;
                       cp1y = start.y + dy * 0.3;
                       cp2x = end.x;
                       cp2y = end.y - dy * 0.3;
                   }
                   
                   const dPath = `M ${start.x} ${start.y} C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${end.x} ${end.y}`;
                   const connId = `conn-${conn.from}-${conn.to}`;
                   activePathIds.add(connId);

                   let path = connectionsSvg.querySelector(`#${connId}`);
                   if (!path) {
                       path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                       path.id = connId;
                       path.setAttribute('fill', 'none');
                       path.setAttribute('stroke', isDark ? '#888' : '#666');
                       path.setAttribute('stroke-width', '2');
                       path.setAttribute('marker-end', 'url(#arrowhead)');
                       connectionsSvg.appendChild(path);
                   }
                   // Optimized: Only set attribute
                   path.setAttribute('d', dPath);
               }
           });
           
           // Cleanup unused paths (garbage collection)
           const existingPaths = connectionsSvg.querySelectorAll('path');
           existingPaths.forEach(p => {
               if (p.id && !activePathIds.has(p.id)) { // Only remove paths with IDs managed by this function
                   p.remove();
               }
           });
           
           content.style.width = (maxX + 500) + 'px';
           content.style.height = (maxY + 500) + 'px';
       };

      const autoLayout = (cards) => {
          let x = 50;
          const cardY = 50;
          
          cards.forEach(item => {
              const card = item.element;
              card.style.left = x + 'px';
              card.style.top = cardY + 'px';
              
              // Handle initial collapsed state height
              if (!item.element.classList.contains('user') && item.collapsed) {
                  card.style.height = '580px';
              } else {
                  card.style.height = 'auto';
              }
              
              // Use actual width instead of fixed width
              x += card.offsetWidth + gap;
          });
      };
      
      const makeDraggable = (card, onTap, onDragEnd, onDragMove, onDragStart) => {
          card.style.cursor = 'grab';
          
          card.addEventListener('mousedown', (e) => {
              // Prevent drag ONLY if the element itself is editable (i.e. we are editing)
              // OR if we are inside an editable element that is currently active/editable.
              if (e.target.isContentEditable) return;

              // Allow interactive elements to work without triggering drag
              if (e.target.tagName === 'BUTTON' || e.target.closest('button') || 
                  e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' ||
                  e.target.tagName === 'A' || e.target.getAttribute('contenteditable') === 'true') {
                  return;
              }
              
              e.stopPropagation(); // Stop viewport pan
              
              const startX = e.clientX;
              const startY = e.clientY;
              const startLeft = parseInt(card.style.left || 0);
              const startTop = parseInt(card.style.top || 0);
              let hasMoved = false;

              // Visual feedback
              card.style.cursor = 'grabbing';
              document.body.style.userSelect = 'none';
              card.style.zIndex = 100; // Bring to front while dragging
              
              let lastDx = 0;
              let lastDy = 0;

              if (onDragStart) onDragStart();
              
              const onMove = (mv) => {
                  mv.preventDefault();
                  
                  // Check if moved significantly
                  if (!hasMoved && (Math.abs(mv.clientX - startX) > 3 || Math.abs(mv.clientY - startY) > 3)) {
                      hasMoved = true;
                  }

                  const currentDx = (mv.clientX - startX) / state.scale;
                  const currentDy = (mv.clientY - startY) / state.scale;
                  
                  const stepDx = currentDx - lastDx;
                  const stepDy = currentDy - lastDy;
                  
                  lastDx = currentDx;
                  lastDy = currentDy;
                  
                  card.style.left = (startLeft + currentDx) + 'px';
                  card.style.top = (startTop + currentDy) + 'px';
                  
                  if (onDragMove && hasMoved) {
                    if (onDragMove) onDragMove(stepDx, stepDy);
                  }
                  // Check if hovering over Chat Input (Bottom Screen Area)
                  const winH = window.innerHeight;
                  if (mv.clientY > winH - 100) {
                      // Visual Feedback for Drop?
                      document.body.style.cursor = 'copy';
                  } else {
                      document.body.style.cursor = 'grabbing';
                  }
                  
                  drawConnections(currentCards);
              };
              
              const onUp = (e) => {
                  window.removeEventListener('mousemove', onMove);
                  window.removeEventListener('mouseup', onUp);
                  card.style.cursor = 'grab';
                  card.style.zIndex = '';
                  document.body.style.cursor = '';
                  document.body.style.userSelect = '';
                  
                  // Check Drop on Chat Input
                  const winH = window.innerHeight;
                  if (e.clientY > winH - 100) {
                      // Get all selected notes
                      let notesToDrop = [];
                      if (selectedManualIds.size > 0 && selectedManualIds.has(card.getAttribute('data-manual-id'))) {
                           // If dragging a selected card, drop all selected
                           notesToDrop = manualCards.filter(c => selectedManualIds.has(c.id));
                      } else {
                           // Just the dragged card
                           const cId = card.getAttribute('data-manual-id');
                           if(cId) {
                               const cData = manualCards.find(c => c.id === cId);
                               if(cData) notesToDrop = [cData];
                           }
                      }
                      
                      if (notesToDrop.length > 0) {
                          // Handle Drop Action
                          console.log("Dropping notes:", notesToDrop);
                          
                          // 1. Find Chat Input (Prompt Textarea)
                          const promptArea = document.querySelector('#prompt-textarea');
                          if (promptArea) {
                              // Insert Text
                              const textToInsert = notesToDrop.map(n => n.text).join('\n\n');
                              const startPos = promptArea.selectionStart;
                              const endPos = promptArea.selectionEnd;
                              const oldVal = promptArea.value;
                              
                              promptArea.value = oldVal.substring(0, startPos) + textToInsert + oldVal.substring(endPos);
                              
                              // Trigger input event for React/whatever to pick up change
                              const event = new Event('input', { bubbles: true });
                              promptArea.dispatchEvent(event);
                              
                              // 2. Show "Truncated Note Card" Staging UI above input
                              let stagingContainer = document.querySelector('#cgpt-note-staging');
                              if (!stagingContainer) {
                                  stagingContainer = document.createElement('div');
                                  stagingContainer.id = 'cgpt-note-staging';
                                  stagingContainer.style.cssText = `
                                      position: fixed;
                                      bottom: 80px;
                                      left: 50%;
                                      transform: translateX(-50%);
                                      background: ${isDark ? '#2d2d30' : '#fff'};
                                      border: 1px solid ${isDark ? '#444' : '#ccc'};
                                      border-radius: 8px;
                                      padding: 12px;
                                      box-shadow: 0 4px 12px rgba(0,0,0,0.2);
                                      z-index: 10001; /* Above visual overlay? */
                                      display: flex;
                                      gap: 8px;
                                      max-width: 80vw;
                                      overflow-x: auto;
                                      animation: slideUp 0.3s ease-out;
                                  `;
                                  // Add CSS animation style if needed or inline it
                                  
                                  document.body.appendChild(stagingContainer);
                              }
                              
                              // Clear old
                              stagingContainer.innerHTML = '';
                              
                              // Add truncated cards
                              notesToDrop.forEach(n => {
                                  const thumb = document.createElement('div');
                                  const truncText = n.text.length > 50 ? n.text.substring(0, 50) + '...' : n.text;
                                  thumb.style.cssText = `
                                      min-width: 120px;
                                      max-width: 120px;
                                      height: 80px;
                                      background: ${n.color || (isDark ? '#e6c200' : '#fff9c4')};
                                      color: #222;
                                      padding: 8px;
                                      font-size: 10px;
                                      border-radius: 4px;
                                      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
                                      overflow: hidden;
                                      border: 1px solid rgba(0,0,0,0.1);
                                  `;
                                  thumb.innerText = truncText;
                                  stagingContainer.appendChild(thumb);
                              });
                              
                              // Add Close Button to Staging
                              const closeStaging = document.createElement('button');
                              closeStaging.innerHTML = '&times;';
                              closeStaging.style.cssText = `
                                  position: absolute;
                                  top: -8px;
                                  right: -8px;
                                  width: 20px;
                                  height: 20px;
                                  background: #ff5f56;
                                  color: white;
                                  border: none;
                                  border-radius: 50%;
                                  cursor: pointer;
                                  display: flex;
                                  align-items: center;
                                  justify-content: center;
                                  font-weight: bold;
                              `;
                              closeStaging.onclick = () => stagingContainer.remove();
                              stagingContainer.appendChild(closeStaging);
                              
                              // Snap back the card?
                              // Actually makeDraggable updates .style.left/top.
                              // If we drop, we might want to revert the position to where it started dragging?
                              // Or just leave it at the bottom.
                              // User probably wants to "copy" to input, not move card physically into the input box.
                              // So let's snap back.
                              card.style.left = startLeft + 'px';
                              card.style.top = startTop + 'px';
                              // Redraw lines
                              if (onDragMove) onDragMove(0, 0); // Reset callback?
                              // Actually makeDraggable doesn't have a callback for reset.
                              // We modified position manually above.
                              drawConnections(currentCards);
                          }
                      }
                  }
                  
                  // Trigger tap if no significant move
                  if (!hasMoved && onTap) {
                      onTap();
                  }
                  
                  if (hasMoved && onDragEnd) {
                      onDragEnd();
                  }
              };
              
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
          });
      };

      // renderConversation(); // Initial render (will be updated by loadState)

      // renderConversation();

      // Zoom Transform
      const zoomLabel = overlay.querySelector('#cgpt-v-zoom-label');
      
      const updateTransform = () => {
         content.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.scale})`;
         
         // Update background to match pan/zoom
         viewport.style.backgroundPosition = `${state.panX}px ${state.panY}px`;
         viewport.style.backgroundSize = `${20 * state.scale}px ${20 * state.scale}px`;

         if (zoomLabel) zoomLabel.innerText = `${Math.round(state.scale * 100)}%`;
      };
      
      // Zoom Controls Listeners
      const zoomInBtn = overlay.querySelector('#cgpt-v-zoom-in');
      const zoomOutBtn = overlay.querySelector('#cgpt-v-zoom-out');
      
      if(zoomInBtn) {
          zoomInBtn.addEventListener('click', () => {
              const newScale = Math.min(5, state.scale + 0.25);
              // Zoom towards center of viewport
              const rect = viewport.getBoundingClientRect();
              const centerX = rect.width / 2;
              const centerY = rect.height / 2;
              
              const xs = (centerX - state.panX) / state.scale;
              const ys = (centerY - state.panY) / state.scale;
              
              state.panX = centerX - xs * newScale;
              state.panY = centerY - ys * newScale;
              state.scale = newScale;
              updateTransform();
          });
      }
      
      if(zoomOutBtn) {
          zoomOutBtn.addEventListener('click', () => {
              const newScale = Math.max(0.1, state.scale - 0.25);
              const rect = viewport.getBoundingClientRect();
              const centerX = rect.width / 2;
              const centerY = rect.height / 2;
              
              const xs = (centerX - state.panX) / state.scale;
              const ys = (centerY - state.panY) / state.scale;
              
              state.panX = centerX - xs * newScale;
              state.panY = centerY - ys * newScale;
              state.scale = newScale;
              updateTransform();
          });
      }
      
      if(zoomLabel) {
          zoomLabel.addEventListener('click', () => {
              // Reset to 100%
              const rect = viewport.getBoundingClientRect();
              const centerX = rect.width / 2;
              const centerY = rect.height / 2;
              
              const xs = (centerX - state.panX) / state.scale;
              const ys = (centerY - state.panY) / state.scale;
              
              const newScale = 1;
              state.panX = centerX - xs * newScale;
              state.panY = centerY - ys * newScale;
              state.scale = newScale;
              updateTransform();
          });
      }

       let wheelRaf = null;
       viewport.addEventListener('wheel', (e) => {
          e.preventDefault();
          
          if (e.ctrlKey) { // Zoom
              // Zoom to cursor
              const rect = viewport.getBoundingClientRect();
              const mouseX = e.clientX - rect.left;
              const mouseY = e.clientY - rect.top;
              
              // Point in canvas space before zoom
              const xs = (mouseX - state.panX) / state.scale;
              const ys = (mouseY - state.panY) / state.scale;
              
              const delta = -Math.sign(e.deltaY) * 0.1;
              const newScale = Math.max(0.1, Math.min(5, state.scale + delta));
              
              state.panX = mouseX - xs * newScale;
              state.panY = mouseY - ys * newScale;
              state.scale = newScale;
              
          } else {
              // Pan
              state.panX -= e.deltaX;
              state.panY -= e.deltaY;
          }

          if (!wheelRaf) {
              wheelRaf = requestAnimationFrame(() => {
                  updateTransform();
                  wheelRaf = null;
              });
          }
       }, { passive: false });

      // --- Drag to Pan Logic ---
      let isDown = false;
      let startX;
      let startY;
      let startPanX;
      let startPanY;

      viewport.addEventListener('mousedown', (e) => {
        if (e.target.closest('.cgpt-v-card') || e.target.closest('button')) return;
        return; // Disable drag-to-pan as per user request
        
        isDown = true;
        viewport.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none'; // Prevent text selection
        startX = e.clientX;
        startY = e.clientY;
        startPanX = state.panX;
        startPanY = state.panY;
      });

      const stopDrag = () => {
        isDown = false;
        viewport.style.cursor = 'default';
        document.body.style.userSelect = ''; // Restore text selection
      };

      viewport.addEventListener('mouseleave', stopDrag);
      viewport.addEventListener('mouseup', stopDrag);

      viewport.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        
        const currentX = e.clientX;
        const currentY = e.clientY;
        
        const diffX = currentX - startX;
        const diffY = currentY - startY;
        
        state.panX = startPanX + diffX;
        state.panY = startPanY + diffY;
        updateTransform();
      });
      
      // Initialize Transform
      updateTransform();
      
      // Assign reload method to overlay for subsequent opens
      overlay.reloadContent = () => {
          // Initialize message count for proper new message detection
          const messages = document.querySelectorAll('[data-message-author-role]');
          lastMessageCount = messages.length;
          
          // Set the last assistant message as active if there is one
          // DISABLED: User requested to not show assistant message on load (Step 1024)
          /*
          if (messages.length > 0) {
              const lastMsg = messages[messages.length - 1];
              const role = lastMsg.getAttribute('data-message-author-role');
              if (role === 'assistant') {
                  const msgId = lastMsg.getAttribute('data-message-id') || `idx-${messages.length - 1}`;
                  activeAssistantId = msgId;
              }
          }
          */
          activeAssistantId = null;
          
          // loadState(() => {
          //     renderConversation();
          // });
      };

      // --- Live Updates via MutationObserver ---
      const setupObserver = () => {
          if (observer) observer.disconnect();
    
    // Immediate Sidebar Open on User Input
    const promptArea = document.querySelector('#prompt-textarea');
    if (promptArea && !promptArea._cgptHasImmediateListener) {
        promptArea._cgptHasImmediateListener = true;
        promptArea.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                shouldAutoOpenLatest = true;
                
                // Pre-open sidebar
                const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
                const sidebarContent = overlay.querySelector('#cgpt-assistant-sidebar-content');
                const sidebarTitle = overlay.querySelector('#cgpt-sidebar-title');
                
                if (sidebar && sidebarContent) {
                    sidebar.removeAttribute('data-msg-id');
                    sidebar.style.display = 'flex';
                    sidebarContent.innerHTML = `
                         <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; margin-bottom:8px; animation: pulse 1.5s infinite;"></div>
                         <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; margin-bottom:8px; width:80%; animation: pulse 1.5s infinite;"></div>
                         <div style="height:14px; background:${isDark?'#444':'#eee'}; border-radius:4px; width:60%; animation: pulse 1.5s infinite;"></div>
                    `;
                    // Ensure pulse animation exists
                    if (!document.getElementById('cgpt-pulse-style')) {
                        const style = document.createElement('style');
                        style.id = 'cgpt-pulse-style';
                        style.innerHTML = `@keyframes pulse { 0% { opacity: 0.6; } 50% { opacity: 1; } 100% { opacity: 0.6; } }`;
                        document.head.appendChild(style);
                    }
                    
                    if (sidebarTitle) sidebarTitle.innerText = 'New User Prompt...';
                    
                    // Collapse prompt list if needed/expanded?
                    // Optional: if user wants full screen canvas for generation
                    // if (isPromptListExpanded && promptHeader) promptHeader.click();
                }
            }
        });
    }
    
    let debounceTimer = null;
          let pollingInterval = null;
          
          // Polling fallback to catch updates the observer might miss
          const startPolling = () => {
              if (pollingInterval) clearInterval(pollingInterval);
              pollingInterval = setInterval(() => {
                  if (overlay.style.display === 'none') return;
                  
                  const messages = document.querySelectorAll('[data-message-author-role]');
                  const currentCount = messages.length;
                  
                  // Check if we have a new message or if last assistant has content
                  // Check if we have a new message
                  if (currentCount > lastMessageCount) {
                      lastMessageCount = currentCount;
                      const lastMsg = messages[currentCount - 1];
                      const role = lastMsg.getAttribute('data-message-author-role');
                      if (role === 'assistant') {
                          const msgId = lastMsg.getAttribute('data-message-id') || `idx-${currentCount - 1}`;
                          activeAssistantId = msgId;
                      }
                      
                      // New message detected (either user prompt or assistant response started)
                      // We want to auto-open the latest prompt in the list.
                      shouldAutoOpenLatest = true;
                      
                      renderConversation();
                  } else {
                        // Check if sidebar is active/open, if so we must render to stream updates
                        const sidebar = overlay.querySelector('#cgpt-assistant-sidebar');
                        if (activeAssistantId || (sidebar && sidebar.style.display !== 'none' && sidebar.getAttribute('data-msg-id'))) {
                             renderConversation(); 
                        }
                  }
              }, 500); // Poll every 500ms
          };
          
          startPolling();
          
          observer = new MutationObserver((mutations) => {
              // Only skip if ALL mutations are inside our overlay
              const allInternal = mutations.every(m => {
                  return m.target && (m.target === overlay || overlay.contains(m.target));
              });
              if (allInternal) return;

              // We want to react to new messages or streaming text updates
              const messages = document.querySelectorAll('[data-message-author-role]');
              const currentCount = messages.length;
              
              const hasNewMessage = currentCount > lastMessageCount;
              
              // If we have a new message:
              if (hasNewMessage) {
                  lastMessageCount = currentCount;
                  
                  const lastMsg = messages[currentCount - 1];
                  const role = lastMsg.getAttribute('data-message-author-role');
                  
                  // If it's an assistant message, we want to show it immediately
                  if (role === 'assistant') {
                      const msgId = lastMsg.getAttribute('data-message-id') || `idx-${currentCount - 1}`;
                      activeAssistantId = msgId;
                  }
                  
                  // Render immediately for new message structure
                  renderConversation();
                  return; 
              }
              
              // If count hasn't changed, but maybe text updated (Stream)
              // Debounce render for streaming content
              if (debounceTimer) clearTimeout(debounceTimer);
              debounceTimer = setTimeout(() => {
                  renderConversation();
              }, 20); // 20ms throttle for faster content updates
          });
          
          // Use 'main' if available, as that's where chat content lives.
          const targetNode = document.querySelector('main') || document.body;
          
          observer.observe(targetNode, {
              childList: true,
              subtree: true,
              characterData: true
          });
      };

      
      setupObserver();
      // Duplicate observer removed
      /*
       const chatMain = document.querySelector('main');
       if (chatMain) { ... }
      */

      overlay.querySelector('#cgpt-v-add-card').addEventListener('click', () => {
         const centerX = (-state.panX + (window.innerWidth / 2)) / state.scale;
         const centerY = (-state.panY + (window.innerHeight / 2)) / state.scale;
         
         manualCards.push({
             id: Date.now(),
             text: 'New Card',
             x: centerX - 150, // Center the 300px card
             y: centerY - 100
         });
         saveState();
         renderManualCards();
      });

      closeBtn.addEventListener('click', () => {
         overlay.style.display = 'none';
         overlay.style.clipPath = 'none';
         if (this._formObserver) this._formObserver.disconnect();
         if (this._msgObserver) this._msgObserver.disconnect(); // Stop watching when closed
         window.removeEventListener('resize', updateLayout);
         this.markActive(null);
      });
      overlay.reloadContent = () => {
          // Reset Modes
          isCommentMode = false;
          isStickyMode = false;
          isSectionMode = false;
          isTextMode = false;
          if(commentBtn) resetBtn(commentBtn);
          if(stickyBtn) resetBtn(stickyBtn);
          if(sectionBtn) resetBtn(sectionBtn);
          if(textBtn) resetBtn(textBtn);
          viewport.style.cursor = 'grab';

          if (this.selectedIndices) this.selectedIndices.clear();
          if (selectedManualIds) selectedManualIds.clear();

          loadState(() => {
              renderManualCards();
              renderSections();
              renderConversation(); 
          });
      };

      updateLayout();
      updateTransform();
      setTimeout(updateLayout, 100);
      window.addEventListener('resize', updateLayout);
    }

    showNotesOverlay() {
      if (this.selectedIndices) this.selectedIndices.clear();
      const OVERLAY_ID = 'cgpt-notes-overlay';
      let overlay = document.getElementById(OVERLAY_ID);
      
      if (overlay) {
        overlay.style.display = 'flex';
        // Reset animation state
        requestAnimationFrame(() => {
          overlay.style.opacity = '1';
          overlay.style.pointerEvents = 'auto';
          const content = overlay.querySelector('.cgpt-notes-modal');
          if (content) content.style.transform = 'scale(1)';
        });
        this.loadNotesIntoOverlay(overlay);
        return;
      }

      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: var(--navgpt-overlay-bg); z-index: 25000;
        display: flex; justify-content: center; align-items: center;
        backdrop-filter: blur(2px); opacity: 0; transition: opacity 0.2s;
      `;

      const content = document.createElement('div');
      content.className = 'cgpt-notes-modal';
      content.style.cssText = `
        width: 95vw; max-width: 1800px; max-height: 90vh;
        background: var(--navgpt-bg);
        color: var(--navgpt-fg);
        border-radius: 12px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.3);
        display: flex; flex-direction: row; 
        overflow: hidden; transform: scale(0.95); transition: transform 0.2s;
        border: 1px solid var(--navgpt-border);
      `;

      // Sidebar
      const sidebar = document.createElement('div');
      sidebar.className = 'cgpt-notes-sidebar';
      sidebar.style.cssText = `
        border-right: 1px solid var(--navgpt-border);
        display: flex; flex-direction: column; padding: 16px 0; background: rgba(0,0,0,0.02);
        overflow-y: auto; overflow-x: hidden;
      `;
      
      // Sidebar Content
      sidebar.innerHTML = `
        <div class="cgpt-sidebar-item active" data-type="notes">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
          <span>Notes</span>
        </div>
        <div class="cgpt-sidebar-label-header">LABELS</div>
        <div class="cgpt-sidebar-labels-list"></div>
        <div class="cgpt-sidebar-item create-label-btn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span>Create new label</span>
        </div>
        <div class="cgpt-sidebar-create-input" style="display:none; padding: 0 16px;">
          <input type="text" placeholder="Enter label name" style="width: 100%; padding: 8px; border-radius: 4px; border: 1px solid var(--navgpt-border); background: transparent; color: inherit;">
          <div style="display:flex; justify-content:flex-end; margin-top:8px; gap:8px;">
             <button class="cancel-label" style="background:none; border:none; cursor:pointer; font-size:12px; opacity:0.7;">Cancel</button>
             <button class="save-label" style="background:none; border:none; cursor:pointer; font-size:12px; font-weight:600;">Create</button>
          </div>
        </div>
      `;

      // Main Content Area
      const mainContent = document.createElement('div');
      mainContent.className = 'cgpt-notes-main';
      mainContent.style.cssText = `
        flex: 1; display: flex; flex-direction: column; overflow: hidden;
      `;

      // Header
      const header = document.createElement('div');
      header.style.cssText = `
        padding: 12px 24px; border-bottom: 1px solid var(--navgpt-border);
        display: grid; grid-template-columns: 1fr minmax(auto, 700px) 1fr; align-items: center; gap: 16px;
      `;
      header.innerHTML = `
        <div style="display:flex; align-items:center; gap:16px; min-width: 0;">
           <h2 style="margin:0; font-size:18px; font-weight:600; white-space:nowrap; color: var(--navgpt-text-primary);">Saved Notes</h2>
        </div>
        <div class="cgpt-notes-search">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
           <input type="text" placeholder="Search">
        </div>
        <div style="display:flex; justify-content:flex-end;">
            <button class="close-btn" style="background:none; border:none; cursor:pointer; font-size:24px; color:var(--navgpt-text-primary); padding:0 8px;">&times;</button>
        </div>
      `;

      // Search Listener
      const searchInput = header.querySelector('input');
      let debounceTimer;
      searchInput.addEventListener('input', (e) => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, e.target.value);
        }, 50);
      });

      // List Wrapper (to contain absolute Select All button)
      const listWrapper = document.createElement('div');
      listWrapper.style.cssText = `flex: 1; position: relative; overflow: hidden; display: flex; flex-direction: column;`;

      // Select All Button
      const selectAllBtn = document.createElement('button');
      selectAllBtn.className = 'cgpt-select-all-btn';
      selectAllBtn.style.cssText = `
        position: absolute; top: 12px; right: 26px; z-index: 100;
        padding: 8px 16px; background: transparent; border: none;
        border-radius: 10px; cursor: pointer; font-size: 12px; color: #888;
        font-weight: 600; transition: all 0.2s ease; white-space: nowrap;
        display: flex; align-items: center; gap: 8px; line-height: 1;
        text-transform: uppercase; letter-spacing: 0.5px;
      `;
      selectAllBtn.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="width:14px; height:14px; flex-shrink:0;">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        <span>Select All</span>
      `;

      selectAllBtn.addEventListener('click', () => {
        chrome.storage.local.get(['saved_notes'], (result) => {
          let notes = result.saved_notes || [];
          
          // Filter notes by current label/search
          if (this.currentLabelFilter) {
            notes = notes.filter(n => n.labels && n.labels.includes(this.currentLabelFilter));
          }
          if (this.currentSearchQuery) {
            const q = this.currentSearchQuery.toLowerCase();
            notes = notes.filter(n => n.text && n.text.toLowerCase().includes(q));
          }
          
          // Get all indices of filtered notes from the original array
          const allNotes = result.saved_notes || [];
          const allIndices = new Set();
          notes.forEach(note => {
            const idx = allNotes.indexOf(note);
            if (idx !== -1) allIndices.add(idx);
          });
          
          // Toggle: if all are selected, deselect all; otherwise select all
          const allSelected = allIndices.size > 0 && Array.from(allIndices).every(idx => this.selectedIndices.has(idx));
          
          if (allSelected) {
            // Deselect all
            allIndices.forEach(idx => this.selectedIndices.delete(idx));
            selectAllBtn.innerHTML = `
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="width:14px; height:14px; flex-shrink:0;">
                <polyline points="20 6 9 17 4 12"></polyline>
              </svg>
              <span>Select All</span>
            `;
          } else {
            // Select all
            allIndices.forEach(idx => this.selectedIndices.add(idx));
            selectAllBtn.innerHTML = `
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" style="width:14px; height:14px; flex-shrink:0;">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                <polyline points="9 11 12 14 22 4"></polyline>
              </svg>
              <span>Deselect All</span>
            `;
          }
          
          // Reload to show selection
          this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
        });
      });

      // List Container
      const listContainer = document.createElement('div');
      listContainer.className = 'cgpt-notes-list-container';
      listContainer.style.cssText = `
        padding: 24px; overflow-y: auto; flex: 1;
      `;

      listWrapper.appendChild(selectAllBtn);
      listWrapper.appendChild(listContainer);

      mainContent.appendChild(header);
      mainContent.appendChild(listWrapper);
      
      content.appendChild(sidebar);
      content.appendChild(mainContent);
      overlay.appendChild(content);
      document.body.appendChild(overlay);

      // --- Sidebar Logic ---
      const labelsList = sidebar.querySelector('.cgpt-sidebar-labels-list');
      const createBtn = sidebar.querySelector('.create-label-btn');
      const createInputDiv = sidebar.querySelector('.cgpt-sidebar-create-input');
      const input = createInputDiv.querySelector('input');
      const saveBtn = createInputDiv.querySelector('.save-label');
      const cancelBtn = createInputDiv.querySelector('.cancel-label');

      // Notes item click
      sidebar.querySelector('.cgpt-sidebar-item[data-type="notes"]').addEventListener('click', () => {
        this.loadNotesIntoOverlay(overlay, null);
      });

      // Dialog Helper
      const showCustomDialog = (opts) => {
        const dialog = document.createElement('div');
        dialog.className = 'cgpt-confirm-dialog-overlay';
        dialog.style.cssText = 'z-index: 26000 !important; position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.5); display: flex; justify-content: center; align-items: center;';
        const isPrompt = opts.type === 'prompt';
        
        dialog.innerHTML = `
          <div class="cgpt-confirm-dialog">
            <h3>${opts.title}</h3>
            ${opts.message ? `<p style="margin-bottom:16px;">${opts.message}</p>` : ''}
            ${isPrompt ? `<input type="text" class="cgpt-dialog-input" value="${this.escapeHtml(opts.value || '')}" style="width:100%; padding:10px; margin-bottom:20px; border:1px solid #ccc; border-radius:6px; font-size:14px; background:var(--navgpt-background, #fff); color:var(--navgpt-text-primary, #333); border-color:var(--navgpt-border, #ccc);">` : ''}
            <div class="cgpt-confirm-actions">
              <button class="cgpt-confirm-btn cgpt-confirm-cancel">Cancel</button>
              <button class="cgpt-confirm-btn cgpt-confirm-primary" style="${opts.confirmColor ? 'background:'+opts.confirmColor : 'background:#10a37f; color:white;'}">${opts.confirmText || 'Confirm'}</button>
            </div>
          </div>
        `;
        
        document.body.appendChild(dialog);
        
        const input = dialog.querySelector('input');
        if (input) {
            input.focus();
            input.select();
            input.addEventListener('keydown', (e) => {
               if (e.key === 'Enter') {
                   opts.onConfirm(input.value);
                   dialog.remove();
               }
               if (e.key === 'Escape') dialog.remove();
            });
        }
        
        dialog.querySelector('.cgpt-confirm-cancel').addEventListener('click', () => dialog.remove());
        dialog.querySelector('.cgpt-confirm-primary').addEventListener('click', () => {
            if (isPrompt) opts.onConfirm(input.value);
            else opts.onConfirm();
            dialog.remove();
        });
        
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) dialog.remove();
        });
      };


      const loadLabels = () => {
        chrome.storage.local.get(['saved_labels'], (res) => {
          const labels = res.saved_labels || [];
          labelsList.innerHTML = '';
          labels.forEach(label => {
            const div = document.createElement('div');
            div.className = 'cgpt-sidebar-item';
            div.setAttribute('data-label', label);
            div.innerHTML = `
              <div style="display:flex; align-items:center; flex:1; min-width:0;">
                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="min-width:20px;"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
                 <span class="label-name" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-left:0;">${this.escapeHtml(label)}</span>
              </div>
              <div class="cgpt-sidebar-actions">
                 <button class="cgpt-sidebar-action-btn edit-label" title="Rename Label">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                 </button>
                 <button class="cgpt-sidebar-action-btn delete-label" title="Delete Label">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                 </button>
              </div>
            `;
            
            div.addEventListener('click', (e) => {
              // Don't trigger load if action buttons clicked
              if (e.target.closest('.cgpt-sidebar-actions')) return;
              this.loadNotesIntoOverlay(overlay, label);
            });

            // Edit Handler
            div.querySelector('.edit-label').addEventListener('click', (e) => {
               e.stopPropagation();
               showCustomDialog({
                 type: 'prompt',
                 title: 'Rename Label',
                 value: label,
                 confirmText: 'Save',
                 onConfirm: (newName) => {
                   if (newName && newName.trim() && newName.trim() !== label) {
                      chrome.storage.local.get(['saved_labels', 'saved_notes'], (store) => {
                         let sl = store.saved_labels || [];
                         let sn = store.saved_notes || [];
                         
                         if (sl.includes(newName.trim())) {
                            alert('Label already exists.');
                            return;
                         }

                         // Update Label List
                         const idx = sl.indexOf(label);
                         if (idx !== -1) sl[idx] = newName.trim();

                         // Update Notes
                         sn = sn.map(note => {
                            if (note.labels && note.labels.includes(label)) {
                               note.labels = note.labels.map(l => l === label ? newName.trim() : l);
                            }
                            return note;
                         });

                         chrome.storage.local.set({ saved_labels: sl, saved_notes: sn }, () => {
                            if (this.currentLabelFilter === label) {
                               this.currentLabelFilter = newName.trim(); 
                            }
                            loadLabels();
                            // Reload notes if currently viewing this label
                            if (this.currentLabelFilter === newName.trim()) {
                               this.loadNotesIntoOverlay(overlay, newName.trim(), this.currentSearchQuery);
                            }
                         });
                      });
                   }
                 }
               });
            });

            // Delete Handler
            div.querySelector('.delete-label').addEventListener('click', (e) => {
               e.stopPropagation();
               showCustomDialog({
                 title: 'Delete Label?',
                 message: `Are you sure you want to delete "${label}"? This will remove the label from all notes.`,
                 confirmText: 'Delete',
                 confirmColor: '#ef4444',
                 onConfirm: () => {
                    chrome.storage.local.get(['saved_labels', 'saved_notes'], (store) => {
                       let sl = store.saved_labels || [];
                       let sn = store.saved_notes || [];
                       
                       // Remove from list
                       sl = sl.filter(l => l !== label);

                       // Remove from notes
                       sn = sn.map(note => {
                          if (note.labels && note.labels.includes(label)) {
                             note.labels = note.labels.filter(l => l !== label);
                          }
                          return note;
                       });

                       chrome.storage.local.set({ saved_labels: sl, saved_notes: sn }, () => {
                          // If we were viewing this label, go back to All Notes
                          if (this.currentLabelFilter === label) {
                             this.loadNotesIntoOverlay(overlay, null, this.currentSearchQuery);
                          }
                          loadLabels();
                       });
                    });
                 }
               });
            });

            labelsList.appendChild(div);
          });
          
          // Re-apply active state
          if (this.currentLabelFilter) {
             const activeItem = labelsList.querySelector(`.cgpt-sidebar-item[data-label="${this.currentLabelFilter}"]`);
             if (activeItem) activeItem.classList.add('active');
          }
        });
      };
      loadLabels();

      createBtn.addEventListener('click', () => {
        createBtn.style.display = 'none';
        createInputDiv.style.display = 'block';
        sidebar.classList.add('expanded-lock');
        input.focus();
      });

      const saveLabel = () => {
        const name = input.value.trim();
        if (name) {
          chrome.storage.local.get(['saved_labels'], (res) => {
            const labels = res.saved_labels || [];
            if (!labels.includes(name)) {
              labels.push(name);
              chrome.storage.local.set({ saved_labels: labels }, () => {
                loadLabels();
                resetInput();
                // Reload notes to update the "Add Label" dropdowns on existing notes
                this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
              });
            } else {
              resetInput();
            }
          });
        } else {
          resetInput();
        }
      };

      const resetInput = () => {
        input.value = '';
        createInputDiv.style.display = 'none';
        createBtn.style.display = 'flex';
        sidebar.classList.remove('expanded-lock');
      };

      saveBtn.addEventListener('click', saveLabel);
      cancelBtn.addEventListener('click', resetInput);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveLabel();
        if (e.key === 'Escape') resetInput();
      });

      // --- End Sidebar Logic ---

      // Close handlers
      const close = () => {
        overlay.style.opacity = '0';
        content.style.transform = 'scale(0.95)';
        setTimeout(() => overlay.style.display = 'none', 200);
        this.markActive(null); // Deselect button
      };
      header.querySelector('.close-btn').addEventListener('click', close);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
      });

      // Animation
      requestAnimationFrame(() => {
        overlay.style.opacity = '1';
        content.style.transform = 'scale(1)';
      });

      // Inject styles for dark mode support if not present
      if (!document.getElementById('cgpt-notes-styles')) {
        const style = document.createElement('style');
        style.id = 'cgpt-notes-styles';
        style.textContent = `
          #cgpt-notes-overlay { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
          .cgpt-notes-list-container {
            display: block; 
          }
          .cgpt-notes-grid {
            column-width: 300px;
            column-gap: 20px;
            margin-bottom: 32px;
          }
          .cgpt-notes-section-title {
            font-size: 12px; font-weight: 600; color: #888; margin: 0 0 12px 4px; 
            text-transform: uppercase; letter-spacing: 0.5px;
          }
          .cgpt-note-item { 
            background: rgba(0,0,0,0.03); border: 1px solid rgba(0,0,0,0.08); 
            border-radius: 12px; padding: 20px; padding-bottom: 50px; position: relative;
            display: flex; flex-direction: column; height: auto; min-height: 120px;
            transition: transform 0.2s, box-shadow 0.2s;
            break-inside: avoid; margin-bottom: 20px;
          }
          .cgpt-note-item:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 12px rgba(0,0,0,0.08);
          }
          .cgpt-note-text { 
            white-space: pre-wrap; margin-bottom: 12px; line-height: 1.5; flex: 1;
            font-size: 14px; overflow-wrap: break-word;
            display: -webkit-box;
            -webkit-line-clamp: 6;
            -webkit-box-orient: vertical;
            overflow: hidden;
            text-overflow: ellipsis;
            cursor: pointer;
            transition: max-height 0.3s ease;
          }
          .cgpt-note-text.expanded {
            -webkit-line-clamp: unset;
            display: block;
            overflow: visible;
          }
          .cgpt-note-meta { 
            display: flex; justify-content: space-between; align-items: center;
            font-size: 12px; color: #888;
          }
          .cgpt-note-actions {
            position: absolute; bottom: 12px; right: 12px;
            display: flex; gap: 8px; opacity: 0; transition: opacity 0.2s;
            background: var(--navgpt-background, #ffffff);
            padding: 4px; border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            z-index: 2;
          }
          .cgpt-note-item:hover .cgpt-note-actions { opacity: 1; }
          .cgpt-note-actions button { 
            background: none; border: none; cursor: pointer; 
            padding: 6px; border-radius: 4px; display: flex; align-items: center; justify-content: center;
            color: #666; transition: background 0.1s, color 0.1s;
          }
          .cgpt-note-actions button:hover { background: rgba(0,0,0,0.05); color: #333; }
          .cgpt-note-actions button.delete:hover { background: rgba(239, 68, 68, 0.1); color: #ef4444; }
          .cgpt-note-actions button svg { width: 16px; height: 16px; }
          
          .cgpt-note-pin-indicator {
            position: absolute; top: 12px; right: 12px; color: #666; width: 16px; height: 16px;
            pointer-events: none;
          }

          /* Sidebar Styles */
          .cgpt-notes-sidebar {
            width: 70px; transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            z-index: 10;
          }
          .cgpt-notes-sidebar:hover, .cgpt-notes-sidebar.expanded-lock {
            width: 260px;
            box-shadow: 4px 0 24px rgba(0,0,0,0.05);
          }
          .cgpt-sidebar-item {
            display: flex; align-items: center; padding: 12px 24px; cursor: pointer;
            color: inherit; transition: background 0.1s; border-radius: 0 25px 25px 0;
            margin-right: 12px; font-size: 14px; font-weight: 500;
            white-space: nowrap; overflow: hidden;
          }
          .cgpt-sidebar-item:hover { background: rgba(0,0,0,0.05); }
          .cgpt-sidebar-item.active { background: rgba(0,0,0,0.1); color: var(--navgpt-primary, #10a37f); }
          .cgpt-sidebar-item svg { width: 20px; height: 20px; margin-right: 12px; opacity: 0.7; min-width: 20px; }
          
          .cgpt-sidebar-item span { opacity: 0; transition: opacity 0.2s; }
          .cgpt-notes-sidebar:hover .cgpt-sidebar-item span,
          .cgpt-notes-sidebar.expanded-lock .cgpt-sidebar-item span { opacity: 1; transition-delay: 0.1s; }

          .cgpt-sidebar-label-header {
            padding: 16px 24px 8px; font-size: 11px; font-weight: 600; color: #888; letter-spacing: 0.5px;
            white-space: nowrap; overflow: hidden; opacity: 0; transition: opacity 0.2s;
          }
          .cgpt-notes-sidebar:hover .cgpt-sidebar-label-header,
          .cgpt-notes-sidebar.expanded-lock .cgpt-sidebar-label-header { opacity: 1; transition-delay: 0.1s; }

          /* Sidebar Item Actions */
          .cgpt-sidebar-actions {
             margin-left: auto; display: none; align-items: center; gap: 4px;
             animation: fadeIn 0.2s;
          }
          .cgpt-sidebar-item:hover .cgpt-sidebar-actions { display: flex; }
          .cgpt-sidebar-action-btn {
             background: none; border: none; cursor: pointer; color: inherit; padding: 4px; border-radius: 4px;
             display: flex; align-items: center; justify-content: center; opacity: 0.6;
             transition: background 0.1s, opacity 0.1s;
          }
          .cgpt-sidebar-action-btn:hover { background: rgba(0,0,0,0.1); opacity: 1; }
          .cgpt-sidebar-action-btn svg { width: 14px; height: 14px; margin: 0; min-width: 14px; }
          .dark .cgpt-sidebar-action-btn:hover, .dark-mode .cgpt-sidebar-action-btn:hover { background: rgba(255,255,255,0.1); }
          
          
          @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }

          /* Label Popup & Chips */
          .cgpt-label-popup {
            position: absolute; background: var(--navgpt-background, #fff);
            border: 1px solid var(--navgpt-border, rgba(0,0,0,0.1));
            border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            padding: 8px 0; z-index: 10005; min-width: 180px;
            max-height: 200px; overflow-y: auto;
          }
          .cgpt-label-popup-item {
            padding: 8px 16px; display: flex; align-items: center; cursor: pointer; font-size: 13px;
          }
          .cgpt-label-popup-item:hover { background: rgba(0,0,0,0.05); }
          .cgpt-label-popup-item svg { width: 14px; height: 14px; margin-right: 8px; opacity: 0; transition: opacity 0.1s; }
          .cgpt-label-popup-item.selected svg { opacity: 1; color: var(--navgpt-primary, #10a37f); }
          
          .cgpt-note-labels { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
          .cgpt-note-label-chip {
            background: rgba(0,0,0,0.05); border-radius: 12px; padding: 2px 8px; font-size: 11px; color: #666;
            display: flex; align-items: center; font-weight: 500;
          }

          @media (prefers-color-scheme: dark) {
            .cgpt-notes-modal { background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; }
            .cgpt-notes-modal h2 { color: #ececf1 !important; }
            .cgpt-note-item { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
            .cgpt-note-item:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.3); background: rgba(255,255,255,0.08); }
            .cgpt-note-meta { border-top-color: rgba(255,255,255,0.1); }
            .cgpt-note-actions { background: #2d2d30; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
            .cgpt-note-actions button { color: #aaa; }
            .cgpt-note-actions button:hover { background: rgba(255,255,255,0.1); color: #fff; }
            .cgpt-notes-section-title { color: #aaa; }
            .cgpt-note-pin-indicator { color: #ececf1; }
            
            .cgpt-sidebar-item:hover { background: rgba(255,255,255,0.1); }
            .cgpt-sidebar-item.active { background: rgba(255,255,255,0.15); color: #10a37f; }
            
            .cgpt-label-popup { background: #2d2d30; border-color: rgba(255,255,255,0.1); }
            .cgpt-label-popup-item:hover { background: rgba(255,255,255,0.1); }
            .cgpt-note-label-chip { background: rgba(255,255,255,0.1); color: #ccc; }
            
            .cgpt-notes-search input { background: rgba(255,255,255,0.1); }
            .cgpt-notes-search input:focus { background: rgba(255,255,255,0.15); box-shadow: none; }
            
            .close-btn { color: #ececf1 !important; }

            /* Border overrides */
            .cgpt-notes-sidebar { border-right-color: #444 !important; }
            .cgpt-notes-main > div:first-child { border-bottom-color: #444 !important; }
          }
          .dark .cgpt-notes-modal, .dark-mode .cgpt-notes-modal { 
            background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; 
          }
          .dark .close-btn, .dark-mode .close-btn { color: #ececf1 !important; }
          .dark .cgpt-note-item, .dark-mode .cgpt-note-item { 
            background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); 
          }
          .dark .cgpt-note-item:hover, .dark-mode .cgpt-note-item:hover {
             box-shadow: 0 4px 12px rgba(0,0,0,0.3); background: rgba(255,255,255,0.08);
          }
          .dark .cgpt-note-actions, .dark-mode .cgpt-note-actions {
             background: #2d2d30; box-shadow: 0 2px 8px rgba(0,0,0,0.3);
          }
          .dark .cgpt-notes-section-title, .dark-mode .cgpt-notes-section-title { color: #aaa; }
          .dark .cgpt-note-pin-indicator, .dark-mode .cgpt-note-pin-indicator { color: #ececf1; }
          
          .dark .cgpt-sidebar-item:hover, .dark-mode .cgpt-sidebar-item:hover { background: rgba(255,255,255,0.1); }
          .dark .cgpt-sidebar-item.active, .dark-mode .cgpt-sidebar-item.active { background: rgba(255,255,255,0.15); color: #10a37f; }
          
          .dark .cgpt-label-popup, .dark-mode .cgpt-label-popup { background: #2d2d30; border-color: rgba(255,255,255,0.1); }
          .dark .cgpt-label-popup-item:hover, .dark-mode .cgpt-label-popup-item:hover { background: rgba(255,255,255,0.1); }
          .dark .cgpt-note-label-chip, .dark-mode .cgpt-note-label-chip { background: rgba(255,255,255,0.1); color: #ccc; }
          
          .cgpt-notes-search {
            width: 100%; position: relative;
          }
          .cgpt-notes-search input {
            width: 100%; padding: 12px 16px 12px 48px;
            border-radius: 8px; border: none;
            background: rgba(0,0,0,0.05);
            font-size: 16px; color: inherit;
            outline: none; transition: background 0.2s, box-shadow 0.2s;
          }
          .cgpt-notes-search input:focus { background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
          .cgpt-notes-search svg {
            position: absolute; left: 16px; top: 50%; transform: translateY(-50%);
            width: 20px; height: 20px; opacity: 0.5; pointer-events: none;
          }
          .dark .cgpt-notes-search input { background: rgba(255,255,255,0.1); }
          .dark .cgpt-notes-search input:focus { background: rgba(255,255,255,0.15); box-shadow: none; }

          .dark .cgpt-notes-sidebar, .dark-mode .cgpt-notes-sidebar { border-right-color: #444 !important; }
          .dark .cgpt-notes-main > div:first-child, .dark-mode .cgpt-notes-main > div:first-child { border-bottom-color: #444 !important; }

          /* Delete Confirmation Dialog */
          .cgpt-confirm-dialog-overlay {
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.5); z-index: 10010;
            display: flex; align-items: center; justify-content: center;
          }
          .cgpt-confirm-dialog {
            background: #fff; padding: 24px; border-radius: 8px;
            width: 320px; box-shadow: 0 4px 12px rgba(0,0,0,0.2);
            text-align: center;
          }
          .cgpt-confirm-dialog h3 { margin: 0 0 12px; font-size: 18px; font-weight: 600; color: inherit; }
          .cgpt-confirm-dialog p { margin: 0 0 24px; color: #666; font-size: 14px; }
          .cgpt-confirm-actions { display: flex; justify-content: flex-end; gap: 12px; }
          .cgpt-confirm-btn {
            padding: 8px 16px; border-radius: 4px; border: none; cursor: pointer; font-size: 14px; font-weight: 500;
          }
          .cgpt-confirm-cancel { background: transparent; color: #666; }
          .cgpt-confirm-cancel:hover { background: rgba(0,0,0,0.05); }
          .cgpt-confirm-delete { background: #ef4444; color: #fff; }
          .cgpt-confirm-delete:hover { background: #dc2626; }
          
          .dark .cgpt-confirm-dialog, .dark-mode .cgpt-confirm-dialog { background: #2d2d30; color: #ececf1; }
          .dark .cgpt-confirm-dialog p, .dark-mode .cgpt-confirm-dialog p { color: #aaa; }
          .dark .cgpt-confirm-cancel, .dark-mode .cgpt-confirm-cancel { color: #aaa; }
          .dark .cgpt-confirm-cancel:hover, .dark-mode .cgpt-confirm-cancel:hover { background: rgba(255,255,255,0.1); }

          /* Export Menu */
          .cgpt-export-menu {
            position: absolute; bottom: 80px; left: 50%; transform: translateX(-50%);
            background: var(--navgpt-background, #fff);
            border: 1px solid var(--navgpt-border, rgba(0,0,0,0.1));
            border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.2);
            padding: 8px 0; z-index: 10025; min-width: 200px;
            display: none; flex-direction: column; overflow: hidden;
          }
          .cgpt-export-menu.visible { display: flex; animation: fadeUp 0.2s ease-out; }
          .cgpt-export-item {
            padding: 10px 20px; display: flex; align-items: center; cursor: pointer;
            font-size: 14px; color: var(--navgpt-text-primary, #333);
            transition: background 0.1s;
          }
          .cgpt-export-item:hover { background: rgba(0,0,0,0.05); }
          .cgpt-export-item svg { width: 18px; height: 18px; margin-right: 12px; opacity: 0.7; }
          .dark .cgpt-export-menu, .dark-mode .cgpt-export-menu {
             background: #2d2d30; border-color: rgba(255,255,255,0.1); color: #ececf1;
          }
          .dark .cgpt-export-item, .dark-mode .cgpt-export-item { color: #ececf1; }
          .dark .cgpt-export-item:hover, .dark-mode .cgpt-export-item:hover { background: rgba(255,255,255,0.1); }
          
          @keyframes fadeUp {
            from { opacity: 0; transform: translateX(-50%) translateY(10px); }
            to { opacity: 1; transform: translateX(-50%) translateY(0); }
          }

          /* Comments */
          .cgpt-note-comments { margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--navgpt-border, rgba(0,0,0,0.1)); }
          .cgpt-note-comment { font-size: 14px; font-weight: 600; color: var(--navgpt-text-primary, #333); padding: 4px 0; }
          .dark .cgpt-note-comments, .dark-mode .cgpt-note-comments { border-bottom-color: rgba(255,255,255,0.1); }
          .dark .cgpt-note-comment, .dark-mode .cgpt-note-comment { color: #ececf1; }

          /* Selection Checkbox */
          .cgpt-note-select {
            position: absolute; top: 12px; left: 12px;
            width: 20px; height: 20px; border-radius: 50%;
            border: 2px solid #ccc; background: rgba(255,255,255,0.9);
            cursor: pointer; z-index: 5;
            display: flex; align-items: center; justify-content: center;
            opacity: 0; transition: opacity 0.2s, background 0.2s, border-color 0.2s;
          }
          .cgpt-note-item:hover .cgpt-note-select,
          .cgpt-note-item.selected .cgpt-note-select { opacity: 1; }
          .cgpt-note-item.selected .cgpt-note-select {
            background: var(--navgpt-primary, #10a37f); border-color: var(--navgpt-primary, #10a37f);
          }
          .cgpt-note-select svg { width: 14px; height: 14px; color: #fff; display: none; stroke-width: 3; }
          .cgpt-note-item.selected .cgpt-note-select svg { display: block; }
          .cgpt-note-item.selected {
            border-color: var(--navgpt-primary, #10a37f);
            background: rgba(16, 163, 127, 0.05);
          }
          .dark .cgpt-note-item.selected, .dark-mode .cgpt-note-item.selected {
            background: rgba(16, 163, 127, 0.1);
          }
          .dark .cgpt-note-select, .dark-mode .cgpt-note-select {
             background: rgba(45, 45, 48, 0.9); border-color: #666;
          }
          .dark .cgpt-note-item.selected .cgpt-note-select, .dark-mode .cgpt-note-item.selected .cgpt-note-select {
             border-color: #10a37f; background: #10a37f;
          }

          /* Floating Action Bar Container */
          .cgpt-notes-actions-bar {
            position: absolute; bottom: 32px; left: 50%; transform: translateX(-50%) translateY(100px);
            display: flex; align-items: center; gap: 12px;
            z-index: 10020; opacity: 0; pointer-events: none;
            transition: transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s;
          }
          .cgpt-notes-actions-bar.visible { transform: translateX(-50%) translateY(0); opacity: 1; pointer-events: auto; }

          /* Action Buttons */
          .cgpt-notes-action-btn {
            background: var(--navgpt-primary, #10a37f); color: #fff;
            padding: 10px 20px; border-radius: 25px;
            box-shadow: 0 4px 15px rgba(0,0,0,0.2);
            display: flex; align-items: center; gap: 8px;
            cursor: pointer; font-weight: 600; font-size: 14px;
            transition: background 0.2s, transform 0.2s;
            border: none;
          }
          .cgpt-notes-action-btn:hover { background: #0e906f; transform: translateY(-2px); }
          .cgpt-notes-action-btn:active { transform: translateY(0); }
          .cgpt-notes-action-btn svg { width: 18px; height: 18px; }

          .cgpt-notes-action-btn.send-chat-btn {
            background: #3b82f6; /* Blue for Send to Chat */
          }
          .cgpt-notes-action-btn.send-chat-btn:hover { background: #2563eb; }
        `;
        document.head.appendChild(style);
      }

      this.loadNotesIntoOverlay(overlay);
    }

    simpleMarkdownToHtml(text) {
         if (!text) return '';
         return text
             .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
             .replace(/```([\s\S]*?)```/g, '<pre style="background:#f5f5f5;padding:10px;border-radius:4px;white-space:pre-wrap;">$1</pre>')
             .replace(/`([^`]+)`/g, '<code style="background:#f5f5f5;padding:2px 4px;border-radius:3px;font-family:monospace;">$1</code>')
             .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
             .replace(/\*([^*]+)\*/g, '<i>$1</i>')
             .replace(/^### (.*$)/gm, '<h3>$1</h3>')
             .replace(/^## (.*$)/gm, '<h2>$1</h2>')
             .replace(/^# (.*$)/gm, '<h1>$1</h1>')
             .replace(/^\s*-\s+(.*$)/gm, '<li>$1</li>')
             .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
             .replace(/\n/g, '<br>');
    }

    showGoogleDocsExportDialog(token, notes, defaultTitle, onSuccess) {
         const isDark = document.documentElement.classList.contains('dark');
         const dialog = document.createElement('div');
         dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:2147483647; width:400px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; display:flex; flex-direction:column; max-height:80vh; color:${isDark ? '#eee' : '#333'};`;
         
         const name = defaultTitle || ('Export - ' + new Date().toLocaleDateString());
         
         dialog.innerHTML = `
            <div style="font-size:16px; font-weight:600; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span>Export to Google Docs</span>
                    <button id="cgpt-gd-reconnect" style="font-size:11px; padding:2px 6px; border:1px solid ${isDark ? '#555' : '#ddd'}; background:none; border-radius:4px; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Reconnect</button>
                </div>
                <button id="cgpt-gd-close" style="background:none; border:none; cursor:pointer; color:inherit; font-size:20px;">&times;</button>
            </div>
            
            <input type="text" id="cgpt-gd-name" value="${name}" placeholder="Document Title" style="width:100%; padding:8px; border-radius:6px; border:1px solid ${isDark ? '#444' : '#ddd'}; background:${isDark ? '#3a3a3a' : '#f5f5f5'}; color:inherit; font-size:13px; margin-bottom:12px;">

            <p style="font-size:12px; color:${isDark ? '#aaa' : '#666'}; margin-bottom:12px;">Select a <b>Folder</b> to create inside, or a <b>Document</b> to append. <br>Or just click <b>Create New Doc</b> to save in root.</p>
            
            <div id="cgpt-gd-list" style="flex:1; overflow-y:auto; min-height:200px; display:flex; flex-direction:column; gap:4px; margin-bottom:16px;">
                <div style="padding:10px; text-align:center;">Loading...</div>
            </div>
            
            <div style="display:flex; justify-content:flex-end; gap:10px;">
                <button id="cgpt-gd-create" style="padding:8px 16px; background:#10a37f; color:#fff; border:none; border-radius:6px; font-weight:500; cursor:pointer;">Create New Doc</button>
                <button id="cgpt-gd-append" disabled style="padding:8px 16px; background:${isDark ? '#444' : '#eee'}; color:${isDark ? '#aaa' : '#888'}; border:none; border-radius:6px; font-weight:500; cursor:not-allowed;">Append to Doc</button>
            </div>
         `;
         document.body.appendChild(dialog);
         
         const btnClose = dialog.querySelector('#cgpt-gd-close');
         const btnCreate = dialog.querySelector('#cgpt-gd-create');
         const btnAppend = dialog.querySelector('#cgpt-gd-append');
         const btnReconnect = dialog.querySelector('#cgpt-gd-reconnect');
         const inputName = dialog.querySelector('#cgpt-gd-name');
         const list = dialog.querySelector('#cgpt-gd-list');
         
         btnClose.onclick = () => dialog.remove();
         
         btnReconnect.onclick = () => {
             chrome.storage.local.remove(['navgpt_google_token'], () => {
                 dialog.remove();
                 this.showGoogleConnect((newToken) => {
                      this.showGoogleDocsExportDialog(newToken, notes, defaultTitle, onSuccess);
                 });
             });
         };
         
         // Helpers
          const buildHTML = () => {
             let html = `<h1>${inputName.value}</h1>`;
             notes.forEach(n => {
                 html += `<hr>`;
                 // Use html property if available (for formatted content), otherwise convert text
                 if (n.html) {
                     html += `<br><div style="margin-top:15px; padding-top:15px; margin-bottom:20px;">${n.html}</div>`;
                 } else {
                     html += `<br><div style="margin-top:15px; padding-top:15px; margin-bottom:20px;">${this.simpleMarkdownToHtml(n.text)}</div>`;
                 }
                 if (n.comments && n.comments.length > 0) {
                     html += `<div style="background:#f9f9f9; padding:10px; border-left:3px solid #ccc; margin-top:10px;"><b>Comments:</b><ul>`;
                     n.comments.forEach(c => html += `<li>${(c || '').replace(/</g, "&lt;")}</li>`);
                     html += `</ul></div>`;
                 }
             });
             html += `<br><br><hr><p style="text-align:center; color:#888; font-size:10px; margin-top:20px;">Generated by <b>FlowSpace</b> - Visual Workspace for ChatGPT</p>`;
             return html;
          };
         
         const buildPlainText = () => {
            let txt = '';
            notes.forEach(n => {
                txt += `\n\n-------------------\n\n`;
                txt += n.text + '\n';
                if (n.comments && n.comments.length > 0) {
                    txt += '\nComments:\n' + n.comments.map(c => '- ' + c).join('\n');
                }
            });
            txt += '\n\n-------------------\nGenerated by FlowSpace - Visual Workspace for ChatGPT';
            return txt;
         };
         
         // Load Files
         chrome.runtime.sendMessage({ action: 'google_search', token }, (res) => {
             if (res && res.success && res.data) {
                 const files = res.data;
                 list.innerHTML = '';
                 if (files.length === 0) {
                     list.innerHTML = `<div style="padding:20px; text-align:center; color:${isDark ? '#aaa' : '#666'}; font-size:13px;">No recent files found.<br>Click <b>Create New Doc</b> to start.</div>`;
                 }
                 files.forEach(f => {
                     const item = document.createElement('div');
                     item.style.cssText = 'padding:10px; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:10px; font-size:13px; border:1px solid transparent;';
                     const isFolder = f.mimeType.includes('folder');
                     item.innerHTML = `<span>${isFolder ? '📁' : '📄'}</span> <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${f.name}</span>`;
                     item.onclick = () => {
                         Array.from(list.children).forEach(c => c.style.background = 'none');
                         item.style.background = isDark ? '#3b82f6' : '#bfdbfe';
                         if (isFolder) {
                             btnCreate.innerHTML = 'Create in Folder';
                             btnCreate.onclick = () => createDoc(f.id);
                             btnAppend.disabled = true;
                             btnAppend.style.background = isDark ? '#444' : '#eee';
                             btnAppend.style.color = isDark ? '#aaa' : '#888';
                             btnAppend.style.cursor = 'not-allowed';
                         } else {
                             btnCreate.innerHTML = 'Create New Doc';
                             btnCreate.onclick = () => createDoc(null);
                             btnAppend.disabled = false;
                             btnAppend.style.background = isDark ? '#444' : '#333';
                             btnAppend.style.color = '#fff';
                             btnAppend.style.cursor = 'pointer';
                             btnAppend.onclick = () => appendDoc(f.id);
                         }
                     };
                     list.appendChild(item);
                 });
             } else {
                 list.innerHTML = '<div style="padding:10px; text-align:center; color:red;">Error loading files</div>';
             }
         });
         
         const createDoc = (parentId) => {
             btnCreate.innerText = 'Creating...';
             chrome.runtime.sendMessage({ 
                 action: 'google_create', token, name: inputName.value, htmlContent: `<html><body>${buildHTML()}</body></html>`, parentId
             }, (res) => {
                 if (res && res.success) {
                     dialog.remove();
                     this.showToast('Document created successfully!');
                     if (onSuccess) onSuccess();
                 } else {
                     btnCreate.innerText = 'Create New Doc';
                     alert('Error: ' + (res?.error || 'Unknown'));
                 }
             });
         };
         
          const appendDoc = (docId) => {
              btnAppend.innerText = 'Appending...';
              chrome.runtime.sendMessage({
                  action: 'google_append', token, docId, htmlContent: buildHTML()
              }, (res) => {
                  if (res && res.success) {
                      dialog.remove();
                      this.showToast('Appended successfully!');
                      if (onSuccess) onSuccess();
                  } else {
                      btnAppend.innerText = 'Append';
                      alert('Error: ' + (res?.error || 'Unknown'));
                  }
              });
          };
         
         btnCreate.onclick = () => createDoc(null);
    }

    showGoogleConnect(onSuccess) {
        const isDark = document.documentElement.classList.contains('dark');
        const dialog = document.createElement('div');
        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:2147483647; width:300px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; text-align:center; color:${isDark ? '#eee' : '#333'};`;
        dialog.innerHTML = `
            <div style="font-size:18px; font-weight:600; margin-bottom:12px;">Google Docs</div>
            <p style="font-size:14px; opacity:0.8; margin-bottom:24px;">Connect your Google account to export notes.</p>
            <button id="cgpt-gd-auth" style="width:100%; padding:10px; background:#10a37f; color:#fff; border:none; border-radius:6px; font-weight:600; cursor:pointer; margin-bottom:12px;">Connect Google</button>
            <button id="cgpt-gd-cancel" style="width:100%; padding:8px; background:none; border:none; color:inherit; opacity:0.6; cursor:pointer;">Cancel</button>
        `;
        document.body.appendChild(dialog);
        dialog.querySelector('#cgpt-gd-cancel').onclick = () => dialog.remove();
        dialog.querySelector('#cgpt-gd-auth').onclick = () => {
            const btn = dialog.querySelector('#cgpt-gd-auth');
            btn.innerText = 'Connecting...';
            chrome.runtime.sendMessage({ action: 'google_auth' }, (res) => {
                if (res && res.success && res.token) {
                    chrome.storage.local.set({ navgpt_google_token: res.token }, () => {
                        dialog.remove();
                        if (onSuccess) onSuccess(res.token);
                    });
                } else {
                    btn.innerText = 'Connect Google';
                    alert('Auth failed: ' + (res?.error || 'Unknown'));
                }
            });
        };
    }

    loadNotesIntoOverlay(overlay, filterLabel = null, searchQuery = '') {
      // Initialize selection if not present
      if (!this.selectedIndices) this.selectedIndices = new Set();
      
      this.currentLabelFilter = filterLabel;
      this.currentSearchQuery = searchQuery;
      const container = overlay.querySelector('.cgpt-notes-list-container');
      const headerTitle = overlay.querySelector('h2');

      const showDeleteConfirmation = (onConfirm) => {
        const dialogOverlay = document.createElement('div');
        dialogOverlay.className = 'cgpt-confirm-dialog-overlay';
        dialogOverlay.style.zIndex = '2147483647';
        dialogOverlay.innerHTML = `
          <div class="cgpt-confirm-dialog">
            <h3>Delete Note?</h3>
            <p>This action cannot be undone.</p>
            <div class="cgpt-confirm-actions">
              <button class="cgpt-confirm-btn cgpt-confirm-cancel">Cancel</button>
              <button class="cgpt-confirm-btn cgpt-confirm-delete">Delete</button>
            </div>
          </div>
        `;
        
        dialogOverlay.querySelector('.cgpt-confirm-cancel').addEventListener('click', () => {
          dialogOverlay.remove();
        });
        
        dialogOverlay.querySelector('.cgpt-confirm-delete').addEventListener('click', () => {
          onConfirm();
          dialogOverlay.remove();
        });
        
        dialogOverlay.addEventListener('click', (e) => {
          if (e.target === dialogOverlay) dialogOverlay.remove();
        });
        
        document.body.appendChild(dialogOverlay);
      };
      
      // Update Sidebar Active State
      const sidebarItems = overlay.querySelectorAll('.cgpt-sidebar-item');
      sidebarItems.forEach(item => item.classList.remove('active'));
      
      if (!filterLabel) {
        const notesItem = overlay.querySelector('.cgpt-sidebar-item[data-type="notes"]');
        if (notesItem) notesItem.classList.add('active');
        if (headerTitle) headerTitle.textContent = 'Saved Notes';
      } else {
        const labelItem = overlay.querySelector(`.cgpt-sidebar-item[data-label="${filterLabel}"]`);
        if (labelItem) labelItem.classList.add('active');
        if (headerTitle) headerTitle.textContent = filterLabel;
      }

      if (!container.hasChildNodes()) {
        container.innerHTML = '<div style="text-align:center; padding:20px; color:#888;">Loading...</div>';
      }

      chrome.storage.local.get(['saved_notes', 'saved_labels'], (result) => {
        let notes = result.saved_notes || [];
        const labels = result.saved_labels || [];
        
        // Filter notes by Label
        if (filterLabel) {
          notes = notes.filter(n => n.labels && n.labels.includes(filterLabel));
        }

        // Filter notes by Search Query
        if (searchQuery) {
          const q = searchQuery.toLowerCase();
          notes = notes.filter(n => n.text && n.text.toLowerCase().includes(q));
        }

        container.innerHTML = '';
        
        if (notes.length === 0) {
          const msg = searchQuery ? 'No notes match your search.' : (filterLabel ? 'No notes found for this label.' : 'No saved notes yet.<br><small>Select text in chat to save.</small>');
          container.innerHTML = `<div style="text-align:center; padding:40px; color:#888;">${msg}</div>`;
          return;
        }

        const currentUrl = window.location.href;
        
        const pinnedNotes = notes.filter(n => n.pinned);
        const currentChatNotes = notes.filter(n => !n.pinned && n.url === currentUrl);
        const otherNotes = notes.filter(n => !n.pinned && n.url !== currentUrl);

        const renderNotes = (noteList, targetContainer) => {
          noteList.forEach((note) => {
            // Find original index in the FULL list for updates
            const originalIndex = (result.saved_notes || []).indexOf(note);
            
            const item = document.createElement('div');
            item.className = 'cgpt-note-item';
            
            // Drag and Drop
            item.setAttribute('draggable', 'true');
            item.addEventListener('dragstart', (e) => {
                e.dataTransfer.setData('text/plain', note.text);
                e.dataTransfer.effectAllowed = 'copy';
                
                // Hide Notes Overlay
                const notesOverlay = document.getElementById('cgpt-notes-overlay');
                if (notesOverlay) {
                    // Use a slight delay to ensure the drag operation starts visually
                    requestAnimationFrame(() => {
                        notesOverlay.style.opacity = '0';
                        notesOverlay.style.pointerEvents = 'none';
                        this.showVisualOverlay();
                    });
                }
            });
            item.addEventListener('dragend', (e) => {
                // Restore Notes Overlay if still there
                const notesOverlay = document.getElementById('cgpt-notes-overlay');
                if (notesOverlay && notesOverlay.style.display !== 'none') {
                    notesOverlay.style.opacity = '1';
                    notesOverlay.style.pointerEvents = 'auto';
                }
            });
            // Check selection
            if (this.selectedIndices.has(originalIndex)) {
              item.classList.add('selected');
            }
            // Add cursor pointer if URL exists
            if (note.url) item.style.cursor = 'pointer';
            
            // NAVIGATION: Click to go to chat and scroll to message
            item.onclick = (e) => {
                 // Ignore if clicking action buttons or checkbox
                 if (e.target.closest('button') || e.target.closest('.cgpt-note-select') || e.target.closest('input')) return;
                 
                 if (note.url) {
                       const curUrl = window.location.href.split('#')[0];
                       const noteUrl = note.url.split('#')[0];
                       
                       if (curUrl === noteUrl || curUrl.includes(noteUrl) || noteUrl.includes(curUrl)) {
                             // Already on page, try to scroll
                             if (note.messageId) {
                                  const el = document.querySelector(`[data-message-id="${note.messageId}"]`);
                                  if (el) {
                                       el.scrollIntoView({behavior: 'smooth', block: 'center'});
                                       el.style.transition = 'background 0.5s';
                                       const oldBg = el.style.background;
                                       el.style.background = 'rgba(16, 163, 127, 0.1)';
                                       setTimeout(() => el.style.background = oldBg, 2000);
                                  } else {
                                      this.showToast('Message not found in current view');
                                  }
                             }
                             // Hide overlay
                             const overlay = document.getElementById('cgpt-notes-overlay');
                             if(overlay) {
                                 overlay.style.opacity = '0';
                                 setTimeout(() => overlay.style.display = 'none', 300);
                             }
                       } else {
                             // Navigate
                             if (note.messageId) {
                                  chrome.storage.local.set({ 'cgpt_pending_scroll': note.messageId }, () => {
                                      window.location.href = note.url;
                                  });
                             } else {
                                 window.location.href = note.url;
                             }
                       }
                 }
            };
            
            const pinIcon = note.pinned 
              ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="17" x2="12" y2="22"></line><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17z"></path></svg>` 
              : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="17" x2="12" y2="22"></line><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17z"></path></svg>`;

            const pinIndicator = note.pinned ? `<div class="cgpt-note-pin-indicator"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="17" x2="12" y2="22"></line><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17z"></path></svg></div>` : '';

            // Labels chips
            let labelsHtml = '';
            if (note.labels && note.labels.length > 0) {
              labelsHtml = `<div class="cgpt-note-labels">` + 
                note.labels.map(l => `<span class="cgpt-note-label-chip">${this.escapeHtml(l)}</span>`).join('') + 
                `</div>`;
            }

            // Comments
            let commentsHtml = '';
            if (note.comments && note.comments.length > 0) {
              commentsHtml = `<div class="cgpt-note-comments">` + 
                note.comments.map(c => `<div class="cgpt-note-comment">${this.escapeHtml(c)}</div>`).join('') + 
                `</div>`;
            }

            item.innerHTML = `
              <div class="cgpt-note-select" title="Select Note">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><polyline points="20 6 9 17 4 12"></polyline></svg>
              </div>
              <div class="cgpt-note-meta" style="margin-bottom:8px; font-size:11px; color:var(--navgpt-text-secondary); opacity:0.7;">
                  <span title="From: ${this.escapeHtml(note.chatName || 'Unknown')}" style="display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                      From: ${this.escapeHtml(note.chatName || 'Unknown')}
                  </span>
              </div>
              ${commentsHtml}
              <div class="cgpt-note-text" title="Click to expand/collapse">${this.escapeHtml(note.text)}</div>
              ${labelsHtml}
              <div class="cgpt-note-comment-input" style="display:none;">
                 <input type="text" placeholder="Write a comment..." style="width:100%; padding:8px; border:1px solid var(--navgpt-border, #ccc); border-radius:4px; background:transparent; color:inherit; margin-top:8px; font-size:13px;">
              </div>
              <div class="cgpt-note-actions">
                <button class="edit-note" title="Edit Note">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                  </svg>
                </button>
                <button class="add-label" title="Add Label">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>
                    <line x1="7" y1="7" x2="7.01" y2="7"></line>
                  </svg>
                </button>
                <button class="add-comment" title="Add Comment">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>
                </button>
                <button class="pin" title="${note.pinned ? 'Unpin Note' : 'Pin Note'}">
                  ${pinIcon}
                </button>
                <button class="delete" title="Delete">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="3 6 5 6 21 6"></polyline>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                  </svg>
                </button>
                <button class="send-to-chat" title="Send to Chat">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="22" y1="2" x2="11" y2="13"></line>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                  </svg>
                </button>
              </div>
            `;
            
             // Navigate on click
            item.addEventListener('click', (e) => {
               // Handle text expansion
               if (e.target.classList.contains('cgpt-note-text')) {
                   e.target.classList.toggle('expanded');
                   return;
               }

               // Ignore if clicking actions or input or select
               if (e.target.closest('.cgpt-note-actions') || e.target.closest('.cgpt-label-popup') || e.target.closest('.cgpt-note-comment-input') || e.target.closest('.cgpt-note-select')) return;
               
               if (note.url) {
                 overlay.remove();
                 document.body.style.overflow = '';
                 window.location.href = note.url;
               }
            });

            // Selection Logic
            const selectBtn = item.querySelector('.cgpt-note-select');
            selectBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              const isSelected = this.selectedIndices.has(originalIndex);
              if (isSelected) {
                this.selectedIndices.delete(originalIndex);
                item.classList.remove('selected');
              } else {
                this.selectedIndices.add(originalIndex);
                item.classList.add('selected');
              }
              updateFab();
            });

            // Comment Action
            const commentBtn = item.querySelector('.add-comment');
            const commentInputDiv = item.querySelector('.cgpt-note-comment-input');
            const commentInput = commentInputDiv.querySelector('input');

            commentBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              commentInputDiv.style.display = commentInputDiv.style.display === 'none' ? 'block' : 'none';
              if (commentInputDiv.style.display === 'block') commentInput.focus();
            });
            
            commentInput.addEventListener('click', (e) => e.stopPropagation());
            commentInput.addEventListener('keydown', (e) => {
               if (e.key === 'Enter' && commentInput.value.trim()) {
                 if (!note.comments) note.comments = [];
                 note.comments.push(commentInput.value.trim());
                 result.saved_notes[originalIndex] = note;
                 chrome.storage.local.set({ saved_notes: result.saved_notes }, () => {
                   this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                 });
               }
            });

            // Edit Logic
            const editBtn = item.querySelector('.edit-note');
            editBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               const textDiv = item.querySelector('.cgpt-note-text');
               
               // Check if already editing
               if (item.classList.contains('editing')) return;
               item.classList.add('editing');

               const originalText = note.text;
               
               const textarea = document.createElement('textarea');
               textarea.className = 'cgpt-edit-textarea';
               textarea.value = originalText;
               textarea.style.cssText = `
                 width: 100%; min-height: 100px; padding: 8px; border-radius: 6px;
                 border: 1px solid var(--navgpt-primary, #10a37f);
                 background: rgba(255,255,255,0.05); color: inherit; font-size: 14px;
                 line-height: 1.5; resize: vertical; margin-bottom: 8px; font-family: inherit;
               `;
               
               const buttonRow = document.createElement('div');
               buttonRow.style.cssText = 'display:flex; justify-content:flex-end; gap:8px; margin-bottom:8px;';
               buttonRow.innerHTML = `
                 <button class="cgpt-edit-cancel" style="padding:4px 12px; border-radius:4px; border:1px solid #ccc; background:transparent; cursor:pointer; color:inherit;">Cancel</button>
                 <button class="cgpt-edit-save" style="padding:4px 12px; border-radius:4px; border:none; background:var(--navgpt-primary, #10a37f); color:white; cursor:pointer;">Save</button>
               `;

               // Hide original text, insert textarea
               textDiv.style.display = 'none';
               item.insertBefore(textarea, textDiv.nextSibling); // Insert after textDiv
               item.insertBefore(buttonRow, textarea.nextSibling);

               // Resize textarea to fit content
               textarea.style.height = (textarea.scrollHeight + 10) + 'px';
               textarea.focus();

               // Handlers
               const cleanup = () => {
                  textarea.remove();
                  buttonRow.remove();
                  textDiv.style.display = 'block';
                  item.classList.remove('editing');
               };
               
               buttonRow.querySelector('.cgpt-edit-cancel').addEventListener('click', (ev) => {
                  ev.stopPropagation();
                  cleanup();
               });

               buttonRow.querySelector('.cgpt-edit-save').addEventListener('click', (ev) => {
                  ev.stopPropagation();
                  const newText = textarea.value.trim();
                  if (newText && newText !== originalText) {
                     note.text = newText;
                     result.saved_notes[originalIndex] = note;
                     chrome.storage.local.set({ saved_notes: result.saved_notes }, () => {
                        this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                     });
                  } else {
                     cleanup();
                  }
               });
               
               // Stop propagation on textarea click so it doesn't navigate
               textarea.addEventListener('click', (ev) => ev.stopPropagation());
            });

            // Actions
            const addLabelBtn = item.querySelector('.add-label');
            addLabelBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              // Show popup
              const rect = addLabelBtn.getBoundingClientRect();
              const popup = document.createElement('div');
              popup.className = 'cgpt-label-popup';
              popup.style.top = (rect.bottom + 4) + 'px';
              popup.style.left = rect.left + 'px';
              popup.style.zIndex = '2147483647';
              document.body.appendChild(popup);
              
              const noteLabels = note.labels || [];
              
              if (labels.length === 0) {
                 popup.innerHTML = '<div style="padding:8px 16px; font-size:12px; color:#888;">No labels created</div>';
              } else {
                labels.forEach(lbl => {
                   const div = document.createElement('div');
                   div.className = 'cgpt-label-popup-item' + (noteLabels.includes(lbl) ? ' selected' : '');
                   div.innerHTML = `
                     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>
                     <span>${this.escapeHtml(lbl)}</span>
                   `;
                   div.addEventListener('click', (ev) => {
                     ev.stopPropagation();
                     // Toggle label
                     if (noteLabels.includes(lbl)) {
                       note.labels = noteLabels.filter(l => l !== lbl);
                     } else {
                       if (!note.labels) note.labels = [];
                       note.labels.push(lbl);
                     }
                     // Save
                     result.saved_notes[originalIndex] = note;
                     chrome.storage.local.set({ saved_notes: result.saved_notes }, () => {
                       this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                     });
                     popup.remove();
                   });
                   popup.appendChild(div);
                });
              }
              
              // Attached earlier
              
              // Close on outside click
              const closePopup = (ev) => {
                if (!popup.contains(ev.target) && ev.target !== addLabelBtn) {
                  popup.remove();
                  document.removeEventListener('click', closePopup);
                }
              };
              setTimeout(() => document.addEventListener('click', closePopup), 0);
            });

            item.querySelector('.pin').addEventListener('click', (e) => {
               e.stopPropagation();
               note.pinned = !note.pinned;
               result.saved_notes[originalIndex] = note;
               chrome.storage.local.set({ saved_notes: result.saved_notes }, () => {
                 this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
               });
            });

            item.querySelector('.delete').addEventListener('click', (e) => {
              e.stopPropagation();
              showDeleteConfirmation(() => {
                result.saved_notes.splice(originalIndex, 1);
                chrome.storage.local.set({ saved_notes: result.saved_notes }, () => {
                  this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                });
              });
            });

            // Send to Chat Logic
            item.querySelector('.send-to-chat').addEventListener('click', (e) => {
              e.stopPropagation();
              this.addNoteToChatContext(note.text, 'saved-note-' + (note.id || originalIndex));
              
              // Close notes overlay
              overlay.style.opacity = '0';
              overlay.style.pointerEvents = 'none';
              setTimeout(() => {
                overlay.style.display = 'none';
                document.body.style.overflow = '';
              }, 300);
            });

            targetContainer.appendChild(item);
          });
        };

        if (pinnedNotes.length > 0) {
          const pinnedTitle = document.createElement('h3');
          pinnedTitle.className = 'cgpt-notes-section-title';
          pinnedTitle.textContent = 'Pinned';
          container.appendChild(pinnedTitle);

          const pinnedGrid = document.createElement('div');
          pinnedGrid.className = 'cgpt-notes-grid';
          container.appendChild(pinnedGrid);
          renderNotes(pinnedNotes, pinnedGrid);
        }

        if (currentChatNotes.length > 0) {
          const currentTitle = document.createElement('h3');
          currentTitle.className = 'cgpt-notes-section-title';
          currentTitle.style.cssText = 'display:flex; align-items:center; gap:8px; cursor:pointer; user-select:none;';
          
          // Create custom circular checkbox (matching note card style)
          const checkbox = document.createElement('div');
          checkbox.className = 'cgpt-section-checkbox';
          const isDark = document.documentElement.classList.contains('dark') || document.documentElement.classList.contains('dark-mode');
          checkbox.style.cssText = `
            width: 16px; 
            height: 16px; 
            border-radius: 50%;
            border: 2px solid ${isDark ? '#666' : '#ccc'}; 
            background: ${isDark ? 'rgba(45, 45, 48, 0.9)' : 'rgba(255,255,255,0.9)'};
            cursor: pointer;
            display: flex; 
            align-items: center; 
            justify-content: center;
            transition: background 0.2s, border-color 0.2s;
            flex-shrink: 0;
          `;
          
          // Checkmark SVG (hidden by default)
          checkbox.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" style="width:14px; height:14px; color:#fff; display:none; stroke-width:3;">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          `;
          
          const label = document.createElement('span');
          label.textContent = 'Current Chat';
          label.style.cursor = 'pointer';
          
          currentTitle.appendChild(checkbox);
          currentTitle.appendChild(label);
          container.appendChild(currentTitle);

          // Get indices of current chat notes
          const getCurrentChatIndices = () => {
            const allNotes = result.saved_notes || [];
            const indices = new Set();
            currentChatNotes.forEach(note => {
              const idx = allNotes.indexOf(note);
              if (idx !== -1) indices.add(idx);
            });
            return indices;
          };

          // Update checkbox state based on selection
          const updateCheckboxState = () => {
            const currentIndices = getCurrentChatIndices();
            const allSelected = currentIndices.size > 0 && Array.from(currentIndices).every(idx => this.selectedIndices.has(idx));
            const someSelected = Array.from(currentIndices).some(idx => this.selectedIndices.has(idx));
            
            const svg = checkbox.querySelector('svg');
            if (allSelected) {
              // Fully selected
              checkbox.style.background = 'var(--navgpt-primary, #10a37f)';
              checkbox.style.borderColor = 'var(--navgpt-primary, #10a37f)';
              svg.style.display = 'block';
            } else if (someSelected) {
              // Partially selected (indeterminate)
              checkbox.style.background = 'var(--navgpt-primary, #10a37f)';
              checkbox.style.borderColor = 'var(--navgpt-primary, #10a37f)';
              checkbox.style.opacity = '0.5';
              svg.style.display = 'block';
            } else {
              // Not selected
              checkbox.style.background = isDark ? 'rgba(45, 45, 48, 0.9)' : 'rgba(255,255,255,0.9)';
              checkbox.style.borderColor = isDark ? '#666' : '#ccc';
              checkbox.style.opacity = '1';
              svg.style.display = 'none';
            }
          };

          // Checkbox click handler
          const toggleCurrentChat = (e) => {
            e.stopPropagation();
            const currentIndices = getCurrentChatIndices();
            const allSelected = Array.from(currentIndices).every(idx => this.selectedIndices.has(idx));
            
            if (allSelected) {
              // Deselect all current chat notes
              currentIndices.forEach(idx => this.selectedIndices.delete(idx));
            } else {
              // Select all current chat notes
              currentIndices.forEach(idx => this.selectedIndices.add(idx));
            }
            
            updateCheckboxState();
            this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
          };

          checkbox.addEventListener('click', toggleCurrentChat);
          currentTitle.addEventListener('click', (e) => {
            if (e.target !== checkbox && !checkbox.contains(e.target)) {
              toggleCurrentChat(e);
            }
          });

          // Initial state
          updateCheckboxState();

          const currentGrid = document.createElement('div');
          currentGrid.className = 'cgpt-notes-grid';
          container.appendChild(currentGrid);
          renderNotes(currentChatNotes, currentGrid);
        }

        if (otherNotes.length > 0) {
           const otherTitle = document.createElement('h3');
           otherTitle.className = 'cgpt-notes-section-title';
           otherTitle.textContent = 'Others';
           container.appendChild(otherTitle);

           const otherGrid = document.createElement('div');
           otherGrid.className = 'cgpt-notes-grid';
           container.appendChild(otherGrid);
           renderNotes(otherNotes, otherGrid);
        }

        // Actions Bar Logic
        let actionsBar = overlay.querySelector('.cgpt-notes-actions-bar');
        if (!actionsBar) {
          actionsBar = document.createElement('div');
          actionsBar.className = 'cgpt-notes-actions-bar';
          
          // Add to Button
          const addToBtn = document.createElement('button');
          addToBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            Add to
          `;
          addToBtn.className = 'cgpt-notes-action-btn';
          // Using secondary style (White/Border) to match Export
          addToBtn.style.cssText = `
             display: flex; align-items: center; gap: 8px;
             padding: 8px 16px; border-radius: 6px;
             background: var(--navgpt-background, #fff); color: var(--navgpt-text-primary);
             border: 1px solid var(--navgpt-border); font-size: 14px; font-weight: 500; cursor: pointer;
             transition: background 0.2s; position: relative;
          `;

          const exportBtn = document.createElement('button');
          exportBtn.className = 'cgpt-notes-action-btn export-btn';
          exportBtn.innerHTML = `
            <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
              <polyline points="16 6 12 2 8 6"></polyline>
              <line x1="12" y1="2" x2="12" y2="15"></line>
            </svg>
            <span class="fab-text">Export 0 notes</span>
          `;
          // Restore Export Button Style
          exportBtn.style.cssText = `
             display: flex; align-items: center; gap: 8px;
             padding: 8px 16px; border-radius: 6px;
             background: var(--navgpt-background, #fff); color: var(--navgpt-text-primary);
             border: 1px solid var(--navgpt-border); font-size: 14px; font-weight: 500; cursor: pointer;
          `;
          
          actionsBar.appendChild(addToBtn);
          actionsBar.appendChild(exportBtn);
          overlay.appendChild(actionsBar); 

           // Add to Menu
          const addToMenu = document.createElement('div');
          addToMenu.className = 'cgpt-export-menu'; 
          addToMenu.innerHTML = `
            <div class="cgpt-export-item" data-action="flow-doc">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
              Flow Doc
            </div>
            <div class="cgpt-export-item" data-action="chat">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
               Chat Context
            </div>
          `;
          overlay.appendChild(addToMenu);

          // Add To Button Click
          // Add To Button Click
          addToBtn.addEventListener('click', (e) => {
             e.stopPropagation();
             // Close Export Menu if open
             exportMenu.classList.remove('visible');
             
             if (addToMenu.classList.contains('visible')) {
               addToMenu.classList.remove('visible');
             } else {
               // Position
               const addRect = addToBtn.getBoundingClientRect();
               const expRect = exportBtn.getBoundingClientRect();
               
               // To measure width/height
               addToMenu.style.visibility = 'hidden';
               addToMenu.classList.add('visible');
               const menuHeight = addToMenu.offsetHeight;
               const menuWidth = addToMenu.offsetWidth;
               addToMenu.classList.remove('visible');
               addToMenu.style.visibility = '';

               // Center of the combined two buttons
               const startX = addRect.left;
               const endX = expRect.right;
               const centerOfButtons = startX + (endX - startX) / 2;
               
               const centerX = centerOfButtons - (menuWidth / 2);

               addToMenu.style.top = (addRect.top - menuHeight - 8) + 'px';
               addToMenu.style.left = centerX + 'px'; 
               
               addToMenu.classList.add('visible');
             }
          });
          
          // Handle Add To Actions
          addToMenu.querySelectorAll('.cgpt-export-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                const action = item.getAttribute('data-action');
                addToMenu.classList.remove('visible');
                
                chrome.storage.local.get(['saved_notes'], (res) => {
                    const freshNotes = res.saved_notes || [];
                    const selectedNotes = [];
                    this.selectedIndices.forEach(idx => {
                      if (freshNotes[idx]) selectedNotes.push(freshNotes[idx]);
                    });
                    
                    if (selectedNotes.length === 0) return;
                    
                    // Helper to format content
                    const formatNote = (n) => {
                      let txt = n.text;
                      if (n.comments && n.comments.length > 0) {
                         txt += '\n\n' + n.comments.map(c => `> Comment: ${c}`).join('\n');
                      }
                      return txt;
                    };

                    if (action === 'chat') {
                        // Add each selected note to chat context
                        selectedNotes.forEach((note, i) => {
                           const noteText = note.text || ''; 
                           const noteId = 'saved-note-' + (note.id || i + '-' + Date.now());
                           this.addNoteToChatContext(noteText, noteId); 
                        });
                        
                        // Close notes overlay and show toast
                        overlay.style.opacity = '0';
                        overlay.style.pointerEvents = 'none';
                        setTimeout(() => {
                           overlay.style.display = 'none';
                           document.body.style.overflow = '';
                        }, 300);
                        this.selectedIndices.clear();
                        this.showToast('Added to Chat');

                    } else if (action === 'flow-doc') {
                        // Append to Writing Doc
                         const m = window.location.href.match(/\/c\/([a-z0-9-]{36})/);
                         const cid = m ? m[1] : 'default-chat';
                        const storageKey = `cgpt-writing-${cid}`;
                        
                        chrome.storage.local.get([storageKey], (wRes) => {
                           const data = wRes[storageKey] || {};
                           let content = data.content || '';
                           
                           // Clean default
                           const cleanContent = content.replace(/<p style="color:#aaa;">Press "\/ \+ format" then "Space" to format text, ex: write "\/h2" then press "space" for Heading 2<\/p>/g, '')
                                                       .replace(/<p>Press 'space' to ask AI, or just start writing...<\/p>/g, '');
                           
                           let textToAppend = '';
                           selectedNotes.forEach(n => {
                               textToAppend += (textToAppend ? '\n\n' : '') + formatNote(n);
                           });
                           
                           content = cleanContent + (cleanContent ? '\n\n' : '') + textToAppend;
                           const newData = { ...data, content };
                           
                           chrome.storage.local.set({ [storageKey]: newData }, () => {
                               this.writingContent = content; // Update local state if valid
                               // Update if open
                               const panel = document.getElementById('cgpt-writing-panel');
                               if (panel) {
                                   const editor = panel.querySelector('[contenteditable="true"]:not([placeholder="Untitled"])');
                                   if (editor) editor.innerHTML = content; 
                               }
                               this.showToast('Added to Flow Doc');
                                this.selectedIndices.clear();
                                this.updateFab(); 
                                // Reset selection visuals
                                const items = overlay.querySelectorAll('.cgpt-note-item.selected');
                                items.forEach(el => el.classList.remove('selected'));
                                
                                // Update current checkboxes too
                                const chk = overlay.querySelector('.cgpt-section-checkbox');
                                if (chk) { // Trigger update
                                    // Manually clear indices and update state visuals if needed, or rely on updateFab
                                }
                           });
                        });
                    }
                });
            });
          });

          // Export Menu
          const exportMenu = document.createElement('div');
          exportMenu.className = 'cgpt-export-menu';
          exportMenu.innerHTML = `
            <div class="cgpt-export-item" data-type="notion">
              <svg viewBox="0 0 24 24" style="width:20px; height:20px;" fill="currentColor"><path d="M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047.28.047.606v14.178c0 1.492 0 3.451-2.988 3.358-.746.046-1.026-.047-2.196-.466L3.292 20.065c-.28 0-.513-.746-.513-1.026V4.442c0-.327.28-.653 1.68-.234zm2.848 10.352L14.722 6.54v8.16l-7.415 8.02V14.56zm10.729 4.57V8.59l-2.614 2.146v8.438l2.614-1.26v.933z"/></svg>
              Notion
            </div>
            <div class="cgpt-export-item" data-type="gdocs">
              <svg viewBox="0 0 24 24" fill="currentColor" style="width:20px; height:20px;"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.8 0-8.6-3.893-8.6-8.72s3.8-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .533 5.333.533 12S5.867 24 12.48 24c3.44 0 6.013-1.133 8.053-3.24 2.08-2.08 2.76-5.013 2.76-7.44 0-.733-.053-1.44-.16-2.133h-10.653z"/></svg>
              Google Docs
            </div>
            <div class="cgpt-export-item" data-type="pdf">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
              PDF Document
            </div>
            <div class="cgpt-export-item" data-type="markdown">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>
              Markdown (.md)
            </div>
            <div class="cgpt-export-item" data-type="text">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
              Text File (.txt)
            </div>
          `;
          overlay.appendChild(exportMenu);
 
           // Export Button Click
           exportBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              // Close Add To Menu if open
              addToMenu.classList.remove('visible');
              
              if (exportMenu.classList.contains('visible')) {
                exportMenu.classList.remove('visible');
              } else {
                exportMenu.classList.add('visible');
              }
           });
           
           // Close menu on outside click
           document.addEventListener('click', (e) => {
             if (!actionsBar.contains(e.target) && !exportMenu.contains(e.target) && !addToMenu.contains(e.target)) {
                exportMenu.classList.remove('visible');
                addToMenu.classList.remove('visible');
             }
           });

          // Handle Exports
          exportMenu.querySelectorAll('.cgpt-export-item').forEach(item => {
            item.addEventListener('click', () => {
              const type = item.getAttribute('data-type');
              exportMenu.classList.remove('visible'); // Close menu
              
              chrome.storage.local.get(['saved_notes'], (res) => {
                const freshNotes = res.saved_notes || [];
                const selectedNotes = [];
                this.selectedIndices.forEach(idx => {
                  if (freshNotes[idx]) selectedNotes.push(freshNotes[idx]);
                });
                
                if (selectedNotes.length === 0) return;

                // Helper to format content with comments
                const formatNote = (n) => {
                  let txt = n.text;
                  if (n.comments && n.comments.length > 0) {
                     txt += '\n\n' + n.comments.map(c => `> Comment: ${c}`).join('\n');
                  }
                  return txt;
                };

                if (type === 'notion') {
                    // Build Notion blocks for saved notes
                    const buildSavedNotesBlocks = () => {
                       const blocks = [];
                       const title = "FlowSpace Export";
                       blocks.push({
                         object: 'block', type: 'heading_2', 
                         heading_2: { rich_text: [{ type: 'text', text: { content: title } }] }
                       });

                       selectedNotes.forEach(n => {
                            blocks.push({
                                object: 'block', type: 'paragraph',
                                paragraph: {
                                    rich_text: [{ type: 'text', text: { content: n.text || 'Empty Note' } }]
                                }
                            });
                            const meta = `From: ${n.chatName || 'Unknown'} | ${new Date(n.timestamp).toLocaleString()}`;
                            blocks.push({
                                object: 'block', type: 'paragraph',
                                paragraph: {
                                    rich_text: [{ type: 'text', text: { content: meta }, annotations: { color: 'gray' } }]
                                }
                            });
                            if(n.comments && n.comments.length > 0) {
                                 blocks.push({
                                    object: 'block', type: 'heading_3',
                                    heading_3: { rich_text: [{ type: 'text', text: { content: 'Comments' } }] }
                                 });
                                 n.comments.forEach(c => {
                                     blocks.push({
                                         object: 'block', type: 'bulleted_list_item',
                                         bulleted_list_item: { rich_text: [{ type: 'text', text: { content: c } }] }
                                     });
                                 });
                            }
                       });
                       return blocks;
                    };

                    // Separate Notion dialog for saved notes (reuses UI, different logic)
                    const showSavedNotesNotionDialog = (token, workspaceName) => {
                        const isDark = document.documentElement.classList.contains('dark');
                        const dialog = document.createElement('div');
                        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:25010; width:400px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; display:flex; flex-direction:column; max-height:80vh; color:${isDark ? '#eee' : '#333'};`;
                        dialog.innerHTML = `
                            <div style="font-size:16px; font-weight:600; margin-bottom:16px; display:flex; justify-content:space-between; align-items:center;">
                                <div style="display:flex; align-items:center; gap:8px;">
                                    <span>Export to ${workspaceName || 'Notion'}</span>
                                    <button id="cgpt-sn-reconnect" style="font-size:11px; padding:2px 6px; border:1px solid ${isDark ? '#555' : '#ddd'}; background:none; border-radius:4px; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Update access</button>
                                </div>
                                <button id="cgpt-sn-close" style="background:none; border:none; cursor:pointer; color:inherit; font-size:20px;">&times;</button>
                            </div>
                            <input type="text" id="cgpt-sn-search" placeholder="Search pages..." style="padding:10px; border-radius:6px; border:1px solid ${isDark ? '#444' : '#ddd'}; background:${isDark ? '#3a3a3a' : '#f5f5f5'}; color:inherit; margin-bottom:12px; outline:none;">
                            <div id="cgpt-sn-list" style="flex:1; overflow-y:auto; min-height:200px; display:flex; flex-direction:column; gap:4px; margin-bottom:16px;">
                                <div style="padding:20px; text-align:center; color:#888;">Type to search...</div>
                            </div>
                            <div style="display:flex; justify-content:flex-end; gap:10px;">
                                <button id="cgpt-sn-export" disabled style="padding:8px 16px; background:#eee; color:#888; border:none; border-radius:6px; font-weight:500; cursor:not-allowed; opacity:0.5;">Export</button>
                            </div>
                        `;
                        document.body.appendChild(dialog);
                        
                        const list = dialog.querySelector('#cgpt-sn-list');
                        const searchInput = dialog.querySelector('#cgpt-sn-search');
                        const btnExport = dialog.querySelector('#cgpt-sn-export');
                        const btnReconnect = dialog.querySelector('#cgpt-sn-reconnect');
                        
                        dialog.querySelector('#cgpt-sn-close').onclick = () => dialog.remove();
                        
                        // Reconnect handler
                        btnReconnect.onclick = () => {
                            chrome.storage.local.remove(['navgpt_notion_token', 'navgpt_notion_workspace'], () => {
                                dialog.remove();
                                showSavedNotesNotionConnect();
                            });
                        };
                        
                        let selectedPageId = null;
                        let pages = [];
                        
                        const loadPages = (query = '') => {
                            list.innerHTML = '<div style="padding:20px; text-align:center;">Searching...</div>';
                            
                            chrome.runtime.sendMessage({ action: 'notion_search', token, query }, (res) => {
                                if (res && res.success && res.data && res.data.results) {
                                    pages = res.data.results;
                                    renderList();
                                } else {
                                    list.innerHTML = '<div style="padding:20px; text-align:center; color:red;">Error searching</div>';
                                }
                            });
                        };
                        
                        const renderList = () => {
                            list.innerHTML = '';
                            if (pages.length === 0) {
                                list.innerHTML = `
                                    <div style="padding:24px; text-align:center; color:${isDark ? '#aaa' : '#666'}; font-size:13px; line-height:1.6;">
                                        <div style="font-weight:600; margin-bottom:8px;">No pages found</div>
                                        <div style="margin-bottom:16px;">
                                            Make sure you have granted access to the specific pages you want to export to.
                                            <br>Go to the page in Notion > <b>...</b> > <b>Connections</b> > Add <b>FlowSpace</b>.
                                        </div>
                                        <button id="cgpt-sn-reconnect2" style="padding:8px 12px; background:${isDark ? '#444' : '#eee'}; border:none; border-radius:6px; cursor:pointer; color:inherit; font-size:12px;">
                                            Reconnect & Update Access
                                        </button>
                                    </div>
                                `;
                                const reconnectBtn2 = list.querySelector('#cgpt-sn-reconnect2');
                                if(reconnectBtn2) {
                                    reconnectBtn2.onclick = () => {
                                        chrome.storage.local.remove(['navgpt_notion_token', 'navgpt_notion_workspace'], () => {
                                            dialog.remove();
                                            showSavedNotesNotionConnect();
                                        });
                                    };
                                }
                                return;
                            }
                            
                            pages.forEach(p => {
                                const title = (p.properties?.title?.title?.[0]?.plain_text) || (p.properties?.Name?.title?.[0]?.plain_text) || 'Untitled';
                                const icon = p.icon?.emoji || (p.object === 'database' ? '🗄️' : '📄');
                                const item = document.createElement('div');
                                item.style.cssText = `padding:10px; border-radius:6px; cursor:pointer; display:flex; align-items:center; gap:10px; font-size:13px; border:1px solid transparent;`;
                                item.innerHTML = `<span>${icon}</span> <span style="flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${title}</span>`;
                                item.onclick = () => {
                                    selectedPageId = p.id;
                                    Array.from(list.children).forEach(c => c.style.background = 'none');
                                    item.style.background = isDark ? '#3b82f6' : '#bfdbfe';
                                    btnExport.disabled = false;
                                    btnExport.style.opacity = '1';
                                    btnExport.style.background = isDark ? '#444' : '#000';
                                    btnExport.style.color = '#fff';
                                    btnExport.style.cursor = 'pointer';
                                };
                                list.appendChild(item);
                            });
                        };
                        
                        // Load pages on dialog open
                        loadPages();
                        
                        let timer;
                        searchInput.oninput = (e) => {
                            clearTimeout(timer);
                            timer = setTimeout(() => loadPages(e.target.value), 500);
                        };
                        
                        // Export handler - SAVED NOTES SPECIFIC
                        btnExport.onclick = () => {
                            if (!selectedPageId) return;
                            btnExport.innerHTML = 'Exporting...';
                            const blocks = buildSavedNotesBlocks();
                            
                            chrome.runtime.sendMessage({ action: 'notion_append', token, blockId: selectedPageId, children: blocks }, (res) => {
                                if (res && res.success) {
                                    dialog.remove();
                                    
                                    // Show toast notification
                                    const toast = document.createElement('div');
                                    toast.style.cssText = `
                                        position: fixed; top: 30px; left: 50%; transform: translateX(-50%);
                                        background: #333; color: white; padding: 12px 24px; border-radius: 8px;
                                        font-size: 14px; font-weight: 500; box-shadow: 0 4px 12px rgba(0,0,0,0.3);
                                        z-index: 2147483647; opacity: 0; transition: opacity 0.3s ease;
                                        font-family: -apple-system, sans-serif;
                                    `;
                                    toast.textContent = 'Exported successfully!';
                                    document.body.appendChild(toast);
                                    requestAnimationFrame(() => {
                                        toast.style.opacity = '1';
                                        setTimeout(() => {
                                            toast.style.opacity = '0';
                                            setTimeout(() => toast.remove(), 300);
                                        }, 3000);
                                    });
                                    
                                    // Clear selection
                                    this.selectedIndices.clear();
                                    
                                    // Hide FAB
                                    const fab = overlay.querySelector('.cgpt-notes-fab');
                                    if (fab) fab.classList.remove('visible');
                                    
                                    // Reload notes to update UI
                                    this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                                } else {
                                    btnExport.innerHTML = 'Export';
                                    alert('Export failed: ' + (res ? res.error : 'Unknown'));
                                }
                            });
                        };
                    };

                    const showSavedNotesNotionConnect = () => {
                        const isDark = document.documentElement.classList.contains('dark');
                        const dialog = document.createElement('div');
                        dialog.style.cssText = `position:fixed; top:50%; left:50%; transform:translate(-50%, -50%); background:${isDark ? '#2d2d30' : '#fff'}; padding:24px; border-radius:12px; box-shadow:0 10px 40px rgba(0,0,0,0.4); z-index:25010; width:320px; border:1px solid ${isDark ? '#444' : '#ddd'}; font-family:-apple-system, sans-serif; text-align:center;`;
                        dialog.innerHTML = `
                            <div style="font-size:18px; font-weight:600; margin-bottom:12px;">Notion</div>
                            <p style="font-size:14px; color:${isDark ? '#aaa' : '#666'}; margin-bottom:24px;">Connect your Notion workspace.</p>
                            <button id="cgpt-sn-auth" style="width:100%; padding:10px; background:#000; color:#fff; border:none; border-radius:6px; font-weight:600; cursor:pointer; margin-bottom:12px;">Connect Notion</button>
                            <button id="cgpt-sn-cancel" style="width:100%; padding:8px; background:none; border:none; color:${isDark ? '#aaa' : '#666'}; cursor:pointer;">Cancel</button>
                        `;
                        document.body.appendChild(dialog);
                        
                        dialog.querySelector('#cgpt-sn-cancel').onclick = () => dialog.remove();
                        dialog.querySelector('#cgpt-sn-auth').onclick = () => {
                            const btn = dialog.querySelector('#cgpt-sn-auth');
                            btn.innerHTML = 'Connecting...';
                            chrome.runtime.sendMessage({ action: 'notion_auth' }, (response) => {
                                if (response && response.success) {
                                    chrome.storage.local.set({
                                        navgpt_notion_token: response.token,
                                        navgpt_notion_workspace: response.workspaceName
                                    }, () => {
                                        dialog.remove();
                                        showSavedNotesNotionDialog(response.token, response.workspaceName);
                                    });
                                } else {
                                    alert('Connection failed: ' + (response ? response.error : 'Unknown'));
                                    btn.innerHTML = 'Connect Notion';
                                }
                            });
                        };
                    };

                    // Check auth and show appropriate dialog
                    chrome.storage.local.get(['navgpt_notion_token', 'navgpt_notion_workspace'], (notionRes) => {
                        if(notionRes.navgpt_notion_token) {
                            showSavedNotesNotionDialog(notionRes.navgpt_notion_token, notionRes.navgpt_notion_workspace);
                        } else {
                            showSavedNotesNotionConnect();
                        }
                    });
                } else if (type === 'gdocs') {
                    const onSuccess = () => {
                        this.selectedIndices.clear();
                        this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                    };
                    
                    chrome.storage.local.get(['navgpt_google_token'], (res) => {
                        if (res.navgpt_google_token) {
                            this.showGoogleDocsExportDialog(res.navgpt_google_token, selectedNotes, 'Saved Notes - ' + new Date().toLocaleDateString(), onSuccess);
                        } else {
                            this.showGoogleConnect((token) => {
                                this.showGoogleDocsExportDialog(token, selectedNotes, 'Saved Notes - ' + new Date().toLocaleDateString(), onSuccess);
                            });
                        }
                    });
                } else if (type === 'text') {                   const content = selectedNotes.map(formatNote).join('\n\n----------------------------------------\n\n');
                   this.downloadFile(content, 'saved_notes.txt', 'text/plain');
                   this.selectedIndices.clear();
                   this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                } else if (type === 'markdown') {
                   const content = selectedNotes.map(n => {
                     let txt = `### Note (${new Date(n.timestamp).toLocaleDateString()})\n\n${n.text}`;
                     if (n.comments && n.comments.length > 0) {
                        txt += '\n\n**Comments:**\n' + n.comments.map(c => `- ${c}`).join('\n');
                     }
                     return txt;
                   }).join('\n\n---\n\n');
                   this.downloadFile(content, 'saved_notes.md', 'text/markdown');
                   this.selectedIndices.clear();
                   this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                } else if (type === 'pdf') {
                   // PDF via Print
                   const printWindow = window.open('', '', 'height=600,width=800');
                   if (printWindow) {
                     let html = `
                       <html><head><title>Saved Notes</title>
                       <style>
                         body { font-family: sans-serif; padding: 40px; line-height: 1.6; color: #333; }
                         .note { border-bottom: 1px solid #ccc; padding-bottom: 20px; margin-bottom: 30px; page-break-inside: avoid; }
                         .meta { font-size: 12px; color: #888; margin-bottom: 8px; }
                         .comments { margin-top: 16px; background: #f5f5f5; padding: 12px; border-radius: 8px; }
                         .comment { font-size: 13px; margin-bottom: 4px; border-left: 3px solid #ccc; padding-left: 8px; }
                       </style>
                       </head><body>
                         <h1>FlowSpace Export</h1>
                     `;
                     selectedNotes.forEach(n => {
                        html += `<div class="note">
                          <div class="meta">${new Date(n.timestamp).toLocaleString()}</div>
                           <div class="text" style="white-space: pre-wrap;">${n.text}</div>
                        `;
                        if (n.comments && n.comments.length > 0) {
                          html += `<div class="comments"><b>Comments:</b><br>`;
                          n.comments.forEach(c => html += `<div class="comment">${c}</div>`);
                          html += `</div>`;
                        }
                        html += `</div>`;
                     });
                     html += `</body></html>`;
                     
                     printWindow.document.write(html);
                     printWindow.document.close();
                     printWindow.focus();
                     // Wait for images etc (none here really) but good practice
                     setTimeout(() => {
                       printWindow.print();
                       printWindow.close();
                     }, 500);
                     
                     this.selectedIndices.clear();
                     this.loadNotesIntoOverlay(overlay, this.currentLabelFilter, this.currentSearchQuery);
                   }
                }
              });
            });
          });
        }
        
        const updateFab = () => {
          const count = this.selectedIndices.size;
          if (count > 0) {
            const fabText = actionsBar.querySelector('.fab-text');
            if (fabText) fabText.textContent = `Export ${count} note${count > 1 ? 's' : ''}`;
            actionsBar.classList.add('visible');
          } else {
            actionsBar.classList.remove('visible');
            const menu = overlay.querySelector('.cgpt-export-menu');
            if (menu) menu.classList.remove('visible');
          }
        };
        
        // Initial FAB state check in case of re-render
        updateFab();

      });
    }

    downloadFile(content, filename, mimeType) {
      const blob = new Blob([content], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
      }, 0);
    }

    showToast(message, duration = 3000) {
      const toast = document.createElement('div');
      const isDark = document.documentElement.classList.contains('dark') || document.documentElement.classList.contains('dark-mode');
      toast.style.cssText = `
        position: fixed; top: 30px; left: 50%; transform: translateX(-50%);
        background: ${isDark ? '#333' : '#10a37f'}; 
        color: white; padding: 12px 24px; border-radius: 8px;
        font-size: 14px; font-weight: 500; box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        z-index: 2147483647; opacity: 0; transition: opacity 0.3s ease; pointer-events: none;
        font-family: -apple-system, sans-serif;
      `;
      toast.textContent = message;
      document.body.appendChild(toast);
      void toast.offsetHeight;
      toast.style.opacity = '1';
      setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
      }, duration);
    }

    addNoteToChatContext(noteText, noteId) {
      if (!noteText) return;
      
      const isDark = document.documentElement.classList.contains('dark') || document.documentElement.classList.contains('dark-mode');
      
      // Find ChatGPT input
      const promptArea = document.querySelector('#prompt-textarea');
      const form = document.querySelector('form');
      
      if (promptArea && form) {
        // Initialize array if needed
        if (!window._cgptContextTexts) window._cgptContextTexts = [];
        
        // Avoid duplicates
        if (window._cgptContextTexts.find(c => c.id === noteId)) {
          console.log('[NavGPT] Note already added as context');
          return;
        }
        
        // Add to contexts
        window._cgptContextTexts.push({ id: noteId, text: noteText });
        
        // Create pill
        const pill = document.createElement('div');
        pill.className = 'cgpt-note-pill';
        pill.setAttribute('data-pill-id', noteId);
        pill.style.cssText = `
          display: inline-flex;
          align-items: center;
          gap: 6px;
          background: ${isDark ? '#2d2d2d' : '#e8e8e8'};
          border: 1px solid ${isDark ? '#555' : '#ccc'};
          border-radius: 16px;
          padding: 4px 10px;
          margin: 4px;
          max-width: 200px;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 12px;
          color: ${isDark ? '#e5e5e5' : '#333'};
          box-shadow: 0 1px 2px rgba(0,0,0,0.1);
        `;
        
        const iconSpan = document.createElement('span');
        iconSpan.textContent = '📝';
        iconSpan.style.fontSize = '11px';
        
        const textSpan = document.createElement('span');
        textSpan.style.cssText = `
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          flex: 1;
          color: ${isDark ? '#aaa' : '#555'};
        `;
        textSpan.textContent = noteText.length > 25 ? noteText.substring(0, 25) + '...' : noteText;
        textSpan.title = noteText;
        
        const removeBtn = document.createElement('button');
        removeBtn.style.cssText = `
          background: none;
          border: none;
          cursor: pointer;
          color: ${isDark ? '#888' : '#666'};
          padding: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 50%;
          transition: all 0.15s;
          width: 16px;
          height: 16px;
        `;
        removeBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
        removeBtn.onclick = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          pill.remove();
          window._cgptContextTexts = window._cgptContextTexts.filter(c => c.id !== noteId);
          
          // Check if it was the last pill
          const container = form.querySelector('.cgpt-pills-container');
          if (container && container.children.length === 0) {
            container.remove();
          }
        };
        
        pill.appendChild(iconSpan);
        pill.appendChild(textSpan);
        pill.appendChild(removeBtn);
        
        // Find or create pills container
        let pillsContainer = form.querySelector('.cgpt-pills-container');
        if (!pillsContainer) {
          pillsContainer = document.createElement('div');
          pillsContainer.className = 'cgpt-pills-container';
          pillsContainer.style.cssText = `
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            padding: 4px 8px;
            gap: 0;
          `;
          form.insertBefore(pillsContainer, form.firstChild);
        }
        
        pillsContainer.appendChild(pill);
        promptArea.focus();
        
        // Setup interceptors if not already set
        this.ensureContextInterceptors();
        
        this.showToast('Added to Chat Context');
        console.log('[NavGPT] Note added as context. Total:', window._cgptContextTexts.length);
      }
    }

    ensureContextInterceptors() {
      if (window._cgptInterceptorsSet) return;

      window._cgptCombineAndSend = () => {
        const contexts = window._cgptContextTexts || [];
        if (contexts.length === 0) return false;
        const pArea = document.querySelector('#prompt-textarea');
        const uText = (pArea.innerText || pArea.textContent || '').trim();
        if (!uText) return false;
        
        let combinedText = '';
        if (contexts.length === 1) {
            combinedText = `Context:\n${contexts[0].text}\n\n---\n\nUser question: ${uText}`;
        } else {
            combinedText = 'Contexts:\n';
            contexts.forEach((ctx, i) => combinedText += `${i + 1}. ${ctx.text}\n`);
            combinedText += `\n---\n\nUser question: ${uText}`;
        }
        
        pArea.textContent = combinedText;
        pArea.innerText = combinedText;
        pArea.dispatchEvent(new Event('input', { bubbles: true }));
        
        const f = document.querySelector('form');
        if(f && f.querySelector('.cgpt-pills-container')) f.querySelector('.cgpt-pills-container').remove();
        window._cgptContextTexts = [];
        return true;
      };

      const addListener = (type, handler) => document.addEventListener(type, handler, true);
      
      addListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey) {
            const ctx = window._cgptContextTexts || [];
            if (ctx.length > 0 && window._cgptCombineAndSend) {
                const t = ev.target;
                if (t && (t.id === 'prompt-textarea' || t.closest('#prompt-textarea'))) {
                    ev.preventDefault();
                    ev.stopPropagation();
                    ev.stopImmediatePropagation();
                    if (window._cgptCombineAndSend()) {
                        setTimeout(() => {
                            const ne = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
                            t.dispatchEvent(ne);
                        }, 50);
                    }
                }
            }
        }
      });
      
      addListener('submit', (ev) => {
        const ctx = window._cgptContextTexts || [];
            if (ctx.length > 0 && window._cgptCombineAndSend) {
            ev.preventDefault();
            if (window._cgptCombineAndSend()) setTimeout(() => ev.target.submit(), 50);
        }
      });
      
      addListener('click', (ev) => {
        const ctx = window._cgptContextTexts || [];
        if (ctx.length > 0 && window._cgptCombineAndSend) {
            const btn = ev.target.closest('button[data-testid="send-button"]') || ev.target.closest('button[type="submit"]');
            if (btn) {
                ev.preventDefault();
                ev.stopPropagation();
                ev.stopImmediatePropagation();
                if (window._cgptCombineAndSend()) setTimeout(() => btn.click(), 50);
            }
        }
      });
      
      window._cgptInterceptorsSet = true;
      console.log('[NavGPT] Interceptors initialized');
    }

    showPinsOverlay() {
      const OVERLAY_ID = 'cgpt-pins-overlay';
      let overlay = document.getElementById(OVERLAY_ID);
      
      if (overlay) {
        overlay.style.display = 'flex';
        requestAnimationFrame(() => {
          overlay.style.opacity = '1';
          const content = overlay.querySelector('.cgpt-pins-modal');
          if (content) content.style.transform = 'scale(1)';
        });
        this.loadPinsIntoOverlay(overlay);
        return;
      }

      // Independent CSS for Pins to avoid conflicts
      if (!document.getElementById('cgpt-pins-styles')) {
        const style = document.createElement('style');
        style.id = 'cgpt-pins-styles';
        style.textContent = `
          #cgpt-pins-overlay { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
          .cgpt-pins-list-container { display: block; }
          .cgpt-pins-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 20px; margin-bottom: 32px; }
          .cgpt-pins-section-title { font-size: 12px; font-weight: 600; color: #888; margin: 0 0 12px 4px; text-transform: uppercase; letter-spacing: 0.5px; }
          .cgpt-pin-item { background: rgba(0,0,0,0.03); border: 1px solid rgba(0,0,0,0.08); border-radius: 12px; padding: 20px; padding-bottom: 50px; position: relative; display: flex; flex-direction: column; height: 100%; min-height: 160px; transition: transform 0.2s, box-shadow 0.2s; }
          .cgpt-pin-item:hover { transform: translateY(-2px); box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
          .cgpt-pin-text { white-space: pre-wrap; margin-bottom: 12px; line-height: 1.5; flex: 1; font-size: 14px; overflow-wrap: break-word; }
          .cgpt-pin-meta { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #888; border-top: 1px solid rgba(0,0,0,0.05); padding-top: 12px; margin-top: auto; }
          .cgpt-pin-actions { position: absolute; bottom: 12px; right: 12px; display: flex; gap: 8px; opacity: 0; transition: opacity 0.2s; background: var(--navgpt-background, #ffffff); padding: 4px; border-radius: 8px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); z-index: 2; }
          .cgpt-pin-item:hover .cgpt-pin-actions { opacity: 1; }
          .cgpt-pin-actions button { background: none; border: none; cursor: pointer; padding: 6px; border-radius: 4px; display: flex; align-items: center; justify-content: center; color: #666; transition: background 0.1s, color 0.1s; }
          .cgpt-pin-actions button:hover { background: rgba(0,0,0,0.05); color: #333; }
          .cgpt-pin-actions button.delete:hover { background: rgba(239, 68, 68, 0.1); color: #ef4444; }
          .cgpt-pin-actions button svg { width: 16px; height: 16px; }
          
          .cgpt-pins-sidebar { width: 70px; transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1); z-index: 10; border-right: 1px solid var(--navgpt-border); display: flex; flex-direction: column; padding: 16px 0; background: rgba(0,0,0,0.02); overflow-y: auto; overflow-x: hidden; }
          .cgpt-pins-sidebar:hover, .cgpt-pins-sidebar.expanded-lock { width: 260px; box-shadow: 4px 0 24px rgba(0,0,0,0.05); }
          .cgpt-pins-sidebar-item { display: flex; align-items: center; padding: 12px 24px; cursor: pointer; color: inherit; transition: background 0.1s; border-radius: 0 25px 25px 0; margin-right: 12px; font-size: 14px; font-weight: 500; white-space: nowrap; overflow: hidden; }
          .cgpt-pins-sidebar-item:hover { background: rgba(0,0,0,0.05); }
          .cgpt-pins-sidebar-item.active { background: rgba(0,0,0,0.1); color: var(--navgpt-primary, #10a37f); }
          .cgpt-pins-sidebar-item svg { width: 20px; height: 20px; margin-right: 12px; opacity: 0.7; min-width: 20px; }
          .cgpt-pins-sidebar-item span { opacity: 0; transition: opacity 0.2s; }
          .cgpt-pins-sidebar:hover .cgpt-pins-sidebar-item span, .cgpt-pins-sidebar.expanded-lock .cgpt-pins-sidebar-item span { opacity: 1; transition-delay: 0.1s; }
          .cgpt-pins-sidebar-item.new-label { border-top: 1px solid var(--navgpt-border); margin-top: auto; color: var(--navgpt-primary, #10a37f); }

          .cgpt-pins-search { width: 100%; position: relative; }
            .cgpt-pins-search input { width: 100%; padding: 12px 16px 12px 48px; border-radius: 8px; border: none; background: rgba(0,0,0,0.05); font-size: 16px; color: inherit; outline: none; transition: background 0.2s, box-shadow 0.2s; }
            .cgpt-pins-search input:focus { background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
            .cgpt-pins-search svg { position: absolute; left: 16px; top: 50%; transform: translateY(-50%); width: 20px; height: 20px; opacity: 0.5; pointer-events: none; }
            
            .cgpt-pin-item { cursor: pointer; } 
            .cgpt-pin-text {
                display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden;
                white-space: pre-wrap; margin-bottom: 12px; line-height: 1.5; flex: 1; font-size: 14px; overflow-wrap: break-word;
            }
            .cgpt-pin-text.expanded { -webkit-line-clamp: unset; overflow: visible; display: block; }

            .cgpt-pins-confirm-dialog-overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.5); z-index: 10010; display: flex; align-items: center; justify-content: center; }
          .cgpt-pins-confirm-dialog { background: #fff; padding: 24px; border-radius: 8px; width: 320px; box-shadow: 0 4px 12px rgba(0,0,0,0.2); text-align: center; }
          .cgpt-pins-confirm-dialog h3 { margin: 0 0 12px; font-size: 18px; font-weight: 600; color: inherit; }
          .cgpt-pins-confirm-dialog p { margin: 0 0 24px; color: #666; font-size: 14px; }
          .cgpt-pins-confirm-actions { display: flex; justify-content: flex-end; gap: 12px; }
          .cgpt-pins-confirm-btn { padding: 8px 16px; border-radius: 4px; border: none; cursor: pointer; font-size: 14px; font-weight: 500; }
          .cgpt-pins-confirm-cancel { background: transparent; color: #666; }
          .cgpt-pins-confirm-cancel:hover { background: rgba(0,0,0,0.05); }
          .cgpt-pins-confirm-delete { background: #ef4444; color: #fff; }
          .cgpt-pins-confirm-delete:hover { background: #dc2626; }
          
          .cgpt-pin-labels { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 4px; }
          .cgpt-pin-label-chip { background: rgba(0,0,0,0.05); color: #666; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 500; display: inline-flex; align-items: center; }
          
          .cgpt-pins-label-popup { position: fixed; background: #fff; border: 1px solid #e5e5e5; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); padding: 8px 0; z-index: 10005; min-width: 180px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
          .cgpt-pins-label-popup-item { padding: 8px 16px; display: flex; align-items: center; cursor: pointer; font-size: 13px; color: #333; }
          .cgpt-pins-label-popup-item:hover { background: rgba(0,0,0,0.05); }
          .cgpt-pins-label-popup-item.selected svg { opacity: 1; }
          .cgpt-pins-label-popup-item svg { width: 14px; height: 14px; margin-right: 8px; opacity: 0; color: var(--navgpt-primary, #10a37f); transition: opacity 0.2s; }

          @media (prefers-color-scheme: dark) {
            .cgpt-pins-modal { background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; }
            .cgpt-pin-item { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
            .cgpt-pin-item:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.3); background: rgba(255,255,255,0.08); }
            .cgpt-pin-actions { background: #2d2d30; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
            .cgpt-pin-actions button { color: #aaa; }
            .cgpt-pin-actions button:hover { background: rgba(255,255,255,0.1); color: #fff; }
            .cgpt-pins-sidebar-item:hover { background: rgba(255,255,255,0.1); }
            .cgpt-pins-sidebar-item.active { background: rgba(255,255,255,0.15); color: #10a37f; }
            .cgpt-pins-search input { background: rgba(255,255,255,0.1); }
            .cgpt-pins-search input:focus { background: rgba(255,255,255,0.15); box-shadow: none; }
            .close-btn { color: #ececf1 !important; }
            .cgpt-pins-confirm-dialog { background: #2d2d30; color: #ececf1; }
            .cgpt-pins-confirm-dialog p { color: #aaa; }
            .cgpt-pins-confirm-cancel { color: #aaa; }
            .cgpt-pins-confirm-cancel:hover { background: rgba(255,255,255,0.1); }
            .cgpt-pin-label-chip { background: rgba(255,255,255,0.1); color: #ccc; }
            .cgpt-pins-label-popup { background: #2d2d30; border-color: rgba(255,255,255,0.1); }
            .cgpt-pins-label-popup-item { color: #ececf1; }
            .cgpt-pins-label-popup-item:hover { background: rgba(255,255,255,0.1); }
          }
          .dark .cgpt-pins-modal { background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; }
          .dark .cgpt-pin-item { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
          .dark .cgpt-pin-item:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.3); background: rgba(255,255,255,0.08); }
          .dark .cgpt-pin-actions { background: #2d2d30; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
          .dark .cgpt-pins-sidebar-item:hover { background: rgba(255,255,255,0.1); }
          .dark .cgpt-pins-sidebar-item.active { background: rgba(255,255,255,0.15); color: #10a37f; }
          .dark .cgpt-pins-search input { background: rgba(255,255,255,0.1); }
          .dark .cgpt-pins-search input:focus { background: rgba(255,255,255,0.15); box-shadow: none; }
          .dark .cgpt-pins-confirm-dialog { background: #2d2d30; color: #ececf1; }
          .dark .cgpt-pins-confirm-dialog p { color: #aaa; }
          .dark .cgpt-pins-confirm-cancel { color: #aaa; }
          .dark .cgpt-pins-confirm-cancel:hover { background: rgba(255,255,255,0.1); }
          .dark .cgpt-pin-label-chip { background: rgba(255,255,255,0.1); color: #ccc; }
          .dark .cgpt-pins-label-popup { background: #2d2d30; border-color: rgba(255,255,255,0.1); }
          .dark .cgpt-pins-label-popup-item { color: #ececf1; }
          .dark .cgpt-pins-label-popup-item:hover { background: rgba(255,255,255,0.1); }
          .dark .close-btn { color: #ececf1 !important; }
        `;
        document.head.appendChild(style);
      }

      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: var(--navgpt-overlay-bg, rgba(0,0,0,0.5)); z-index: 10000;
        display: flex; justify-content: center; align-items: center;
        backdrop-filter: blur(2px); opacity: 0; transition: opacity 0.2s;
      `;

      const content = document.createElement('div');
      content.className = 'cgpt-pins-modal'; // New Class
      content.style.cssText = `
        width: 95vw; max-width: 1800px; max-height: 90vh;
        background: var(--navgpt-bg, #fff);
        color: var(--navgpt-fg, #333);
        border-radius: 12px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.3);
        display: flex; flex-direction: row; 
        overflow: hidden; transform: scale(0.95); transition: transform 0.2s;
        border: 1px solid var(--navgpt-border, #e5e5e5);
      `;

      // Sidebar
      const sidebar = document.createElement('div');
      sidebar.className = 'cgpt-pins-sidebar'; // New Class
      sidebar.innerHTML = `
        <div class="cgpt-pins-sidebar-item active" data-type="pins">
          <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M16 12V4H8v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"></path></svg>
          <span style="flex:1;">All Pins</span>
        </div>
        <div class="cgpt-pins-labels-header" style="padding:16px 24px 8px; font-size:12px; font-weight:600; color:#888; text-transform:uppercase; letter-spacing:0.5px;">Labels</div>
        <div class="cgpt-pins-labels-list" style="flex:1; overflow-y:auto; overflow-x:hidden;"></div>
        
        <div class="cgpt-pins-create-input" style="display:none; padding:8px 16px; border-top:1px solid rgba(0,0,0,0.1);">
           <input type="text" placeholder="Label Name" style="width:100%; padding:8px; border-radius:4px; border:1px solid #ccc; font-size:13px; margin-bottom:8px;">
           <div style="display:flex; gap:8px;">
              <button class="save-label" style="flex:1; background:var(--navgpt-primary, #10a37f); color:white; border:none; border-radius:4px; padding:4px; font-size:12px; cursor:pointer;">Save</button>
              <button class="cancel-label" style="flex:1; background:transparent; border:1px solid #ccc; border-radius:4px; padding:4px; font-size:12px; cursor:pointer;">Cancel</button>
           </div>
        </div>

        <div class="cgpt-pins-sidebar-item create-label-btn" style="border-top:1px solid var(--navgpt-border); margin-top:auto;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span>New Label</span>
        </div>
      `;

      // Main Content
      const mainContent = document.createElement('div');
      mainContent.className = 'cgpt-pins-main'; // New Class, reuse if just generic div but better specific
      mainContent.style.cssText = `flex: 1; display: flex; flex-direction: column; overflow: hidden;`;

      // Header
      const header = document.createElement('div');
      header.style.cssText = `
        padding: 12px 24px; border-bottom: 1px solid var(--navgpt-border, #e5e5e5);
        display: grid; grid-template-columns: 1fr minmax(auto, 700px) 1fr; align-items: center; gap: 16px;
      `;
      header.innerHTML = `
        <div style="display:flex; align-items:center;">
           <h2 style="margin:0; font-size:18px; font-weight:600; white-space:nowrap; color: var(--navgpt-fg);">Pinned Messages</h2>
        </div>
        <div class="cgpt-pins-search">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
           <input type="text" placeholder="Search saved pins...">
        </div>
        <div style="display:flex; justify-content:flex-end;">
            <button class="close-btn" style="background:none; border:none; cursor:pointer; font-size:24px; color:inherit; padding:0 8px;">&times;</button>
        </div>
      `;

      // List Container
      const listContainer = document.createElement('div');
      listContainer.className = 'cgpt-pins-list-container'; // New Class
      listContainer.style.cssText = `padding: 24px; overflow-y: auto; flex: 1;`;

      mainContent.appendChild(header);
      mainContent.appendChild(listContainer);
      content.appendChild(sidebar);
      content.appendChild(mainContent);
      overlay.appendChild(content);
      document.body.appendChild(overlay);

      // Search Listener
      const searchInput = header.querySelector('input');
      let debounceTimer;
      searchInput.addEventListener('input', (e) => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          this.loadPinsIntoOverlay(overlay, this.currentPinLabelFilter, e.target.value);
        }, 50);
      });

      // Close handlers
      const close = () => {
        overlay.style.opacity = '0';
        content.style.transform = 'scale(0.95)';
        setTimeout(() => overlay.style.display = 'none', 200);
        this.markActive(null);
      };
      header.querySelector('.close-btn').addEventListener('click', close);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
      });

      // Show
      requestAnimationFrame(() => {
        overlay.style.opacity = '1';
        content.style.transform = 'scale(1)';
      });

      this.currentPinLabelFilter = null;
      this.loadPinsIntoOverlay(overlay);
    }

    loadPinsIntoOverlay(overlay, filterLabel = null, searchQuery = '') {
      this.currentPinLabelFilter = filterLabel;
      const container = overlay.querySelector('.cgpt-pins-list-container');
      const sidebar = overlay.querySelector('.cgpt-pins-sidebar');
      const headerTitle = overlay.querySelector('h2');

      if (!container.hasChildNodes()) {
        container.innerHTML = '<div style="text-align:center; padding:20px; color:#888;">Loading pins...</div>';
      }

      // Update Header
      if (headerTitle) {
          headerTitle.textContent = filterLabel ? filterLabel : 'Pinned Messages';
      }

      chrome.storage.sync.get({ pinned: [], pinned_labels: [] }, (data) => {
        let pins = data.pinned || [];
        const labels = data.pinned_labels || [];
        
        // --- Sidebar Logic (Replica of Saved Notes) ---
        if (sidebar) {
            const labelsList = sidebar.querySelector('.cgpt-pins-labels-list');
            const createBtn = sidebar.querySelector('.create-label-btn');
            const createInputDiv = sidebar.querySelector('.cgpt-pins-create-input');
            const input = createInputDiv.querySelector('input');
            const saveBtn = createInputDiv.querySelector('.save-label');
            const cancelBtn = createInputDiv.querySelector('.cancel-label');

            // --- Sidebar Render Function ---
            const renderSidebarLabels = () => {
                labelsList.innerHTML = '';
                labels.forEach(lbl => {
                    const div = document.createElement('div');
                    div.className = `cgpt-pins-sidebar-item ${filterLabel === lbl ? 'active' : ''}`;
                    div.setAttribute('data-label', lbl);
                    div.innerHTML = `
                      <div style="display:flex; align-items:center; flex:1; min-width:0;">
                         <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="min-width:20px;"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
                         <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${this.escapeHtml(lbl)}</span>
                      </div>
                      <div class="cgpt-sidebar-actions" style="margin-left:auto; display:flex; gap:4px; opacity:0; transition:opacity 0.2s;">
                         <button class="edit-label" style="background:none; border:none; padding:4px; cursor:pointer; color:inherit; opacity:0.6;"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg></button>
                         <button class="delete-label" style="background:none; border:none; padding:4px; cursor:pointer; color:inherit; opacity:0.6;"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg></button>
                      </div>
                    `;
                    
                    // Hover effect for actions
                    div.addEventListener('mouseenter', () => div.querySelector('.cgpt-sidebar-actions').style.opacity = '1');
                    div.addEventListener('mouseleave', () => div.querySelector('.cgpt-sidebar-actions').style.opacity = '0');

                    // Click to Filter
                    div.addEventListener('click', (e) => {
                        if (e.target.closest('.cgpt-sidebar-actions')) return;
                        this.loadPinsIntoOverlay(overlay, lbl, searchQuery);
                    });

                    // Edit
                    div.querySelector('.edit-label').addEventListener('click', (e) => {
                        e.stopPropagation();
                        // Edit Dialog
                        const name = prompt('Rename Label:', lbl);
                        if (name && name.trim() && name.trim() !== lbl) {
                            const newName = name.trim();
                            if (labels.includes(newName)) { alert('Label already exists'); return; }
                            
                            // Update list
                            const idx = labels.indexOf(lbl);
                            labels[idx] = newName;
                            // Update items
                            pins.forEach(p => {
                                if (p.labels && p.labels.includes(lbl)) {
                                    p.labels = p.labels.map(l => l === lbl ? newName : l);
                                }
                            });
                            
                            // Save
                            chrome.storage.sync.set({ pinned: pins, pinned_labels: labels }, () => {
                                chrome.runtime.sendMessage({ action: "pins_updated" }); // Broadast
                                // If current filter was this label, update it
                                if (filterLabel === lbl) this.loadPinsIntoOverlay(overlay, newName, searchQuery);
                                else this.loadPinsIntoOverlay(overlay, filterLabel, searchQuery);
                            });
                        }
                    });

                    // Delete
                    div.querySelector('.delete-label').addEventListener('click', (e) => {
                        e.stopPropagation();
                        if (confirm(`Delete label "${lbl}"?`)) {
                             const idx = labels.indexOf(lbl);
                             labels.splice(idx, 1);
                             // Remove from pins
                             pins.forEach(p => {
                                 if (p.labels) p.labels = p.labels.filter(l => l !== lbl);
                             });
                             chrome.storage.sync.set({ pinned: pins, pinned_labels: labels }, () => {
                                chrome.runtime.sendMessage({ action: "pins_updated" });
                                // If filter was this, clear filter
                                if (filterLabel === lbl) this.loadPinsIntoOverlay(overlay, null, searchQuery);
                                else this.loadPinsIntoOverlay(overlay, filterLabel, searchQuery);
                             });
                        }
                    });

                    labelsList.appendChild(div);
                });
                
                // Active state for 'All Pins'
                const allPinsBtn = sidebar.querySelector('[data-type="pins"]');
                if (filterLabel) {
                    allPinsBtn.classList.remove('active');
                } else {
                    allPinsBtn.classList.add('active');
                }
            };
            
            // Initial Render of Sidebar
            renderSidebarLabels();

            // All Pins Click
            sidebar.querySelector('[data-type="pins"]').onclick = () => {
                this.loadPinsIntoOverlay(overlay, null, searchQuery);
            };

            // Create Label Handlers
            // Remove old listeners by recreating nodes (simple reset)
            const newCreateBtn = createBtn.cloneNode(true);
            createBtn.parentNode.replaceChild(newCreateBtn, createBtn);
            
            const newSaveBtn = saveBtn.cloneNode(true);
            saveBtn.parentNode.replaceChild(newSaveBtn, saveBtn);
            
            const newCancelBtn = cancelBtn.cloneNode(true);
            cancelBtn.parentNode.replaceChild(newCancelBtn, cancelBtn);

            const resetInput = () => {
                input.value = '';
                createInputDiv.style.display = 'none';
                newCreateBtn.style.display = 'flex';
                sidebar.classList.remove('expanded-lock');
            };

            const saveLabel = () => {
                const name = input.value.trim();
                if (name) {
                    if (labels.includes(name)) {
                        alert('Label already exists');
                        return;
                    }
                    labels.push(name);
                    chrome.storage.sync.set({ pinned_labels: labels }, () => {
                        renderSidebarLabels();
                        resetInput();
                    });
                } else {
                    resetInput();
                }
            };

            newCreateBtn.addEventListener('click', () => {
                newCreateBtn.style.display = 'none';
                createInputDiv.style.display = 'block';
                sidebar.classList.add('expanded-lock');
                input.focus();
            });

            newCancelBtn.addEventListener('click', resetInput);
            newSaveBtn.addEventListener('click', saveLabel);
            
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') saveLabel();
                if (e.key === 'Escape') resetInput();
            });
        }
        
        // --- End Sidebar Logic ---

        // Filter by Label
        let displayPins = pins;
        if (filterLabel) {
             displayPins = displayPins.filter(p => p.labels && p.labels.includes(filterLabel));
        }
        
        if (searchQuery) {
          const q = searchQuery.toLowerCase();
          displayPins = displayPins.filter(p => {
             const prompt = (p.promptSnippet || '').toLowerCase();
             const content = (p.contentText || '').toLowerCase();
             return prompt.includes(q) || content.includes(q);
          });
        }
        
        // Sort by newest first
        displayPins = displayPins.slice().reverse();

        container.innerHTML = '';
        
        if (displayPins.length === 0) {
          const msg = searchQuery ? 'No pins match your search.' : (filterLabel ? 'No pins with this label.' : 'No pinned messages yet.<br><small>Pin messages from the chat to see them here.</small>');
          container.innerHTML = `<div style="text-align:center; padding:40px; color:#888;">${msg}</div>`;
          return;
        }

        const grid = document.createElement('div');
        grid.className = 'cgpt-pins-grid';
        container.appendChild(grid);

        displayPins.forEach((pin, displayIndex) => {
            // Find original index in source array for deletion
            const originalIndex = data.pinned.indexOf(pin);

            const item = document.createElement('div');
            item.className = 'cgpt-pin-item'; // New Class
            
            const promptText = pin.promptSnippet || '(No prompt)';
            const contentText = pin.contentText || '';
            const dateStr = pin.timestamp ? new Date(pin.timestamp).toLocaleString() : '';
            
            // Labels HTML
            let labelsHtml = '';
            if (pin.labels && pin.labels.length > 0) {
                labelsHtml = `<div class="cgpt-pin-labels">` + 
                  pin.labels.map(l => `<span class="cgpt-pin-label-chip">${this.escapeHtml(l)}</span>`).join('') +
                  `</div>`;
            }

            item.innerHTML = `
               <div style="font-weight:600; font-size:13px; margin-bottom:8px; display:flex; align-items:center; gap:6px;">
                 <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                 ${this.escapeHtml(promptText)}
               </div>
               <div class="cgpt-pin-text" style="font-size:13px; color:inherit; opacity:0.9;">${this.escapeHtml(contentText)}</div>
               ${labelsHtml}
               <div class="cgpt-pin-meta">
                  <span title="${this.escapeHtml(pin.chatTitle)}">From: ${this.escapeHtml(pin.chatTitle || 'Unknown Chat')}</span>
                  <span>${dateStr}</span>
               </div>
               <div class="cgpt-pin-actions">
                  <button class="open" title="Open in Chat">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="13" x2="18" y2="23"></line><path d="M5 11h14"></path><path d="M5 11a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"></path></svg>
                  </button>
                  <button class="copy" title="Copy Content">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                  </button>
                  <button class="label" title="Add Label">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
                  </button>
                  <button class="delete" title="Unpin">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                  </button>
               </div>
            `;
            
            // Toggle Expand/Collapse on card click
            item.addEventListener('click', (e) => {
                // Don't toggle if selecting text OR interacting with action buttons
                if (window.getSelection().toString().length > 0 || e.target.closest('button')) return;
                const txt = item.querySelector('.cgpt-pin-text');
                txt.classList.toggle('expanded');
            });
            
            // Actions
            item.querySelector('.open').addEventListener('click', (e) => {
               e.stopPropagation();
               if (pin.chatUrl) {
                  let url = pin.chatUrl;
                  if (pin.messageId) url += `#msg-${pin.messageId}`;
                  window.location.href = url;
               }
            });

            item.querySelector('.copy').addEventListener('click', (e) => {
               e.stopPropagation();
               navigator.clipboard.writeText(contentText);
               const btn = e.currentTarget;
               const original = btn.innerHTML;
               btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
               setTimeout(() => btn.innerHTML = original, 1000);
            });
            
            // LABEL ACTION
            item.querySelector('.label').addEventListener('click', (e) => {
                e.stopPropagation();
                
                const btn = e.currentTarget;
                const rect = btn.getBoundingClientRect();
                
                // Remove existing popup if any
                const existing = document.querySelector('.cgpt-pins-label-popup');
                if (existing) existing.remove();

                const popup = document.createElement('div');
                popup.className = 'cgpt-pins-label-popup';
                popup.style.top = (rect.bottom + 4) + 'px';
                popup.style.left = (rect.left - 50) + 'px'; 
                
                const currentLabels = pin.labels || [];
                
                if (labels.length === 0) {
                     popup.innerHTML = '<div style="padding:8px 16px; font-size:12px; color:#888;">No labels created</div>';
                } else {
                    labels.forEach(lbl => {
                        const div = document.createElement('div');
                        const isSel = currentLabels.includes(lbl);
                        div.className = 'cgpt-pins-label-popup-item' + (isSel ? ' selected' : '');
                        div.innerHTML = `
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg>
                            <span>${this.escapeHtml(lbl)}</span>
                        `;
                        div.addEventListener('click', (ev) => {
                             ev.stopPropagation();
                             if (currentLabels.includes(lbl)) {
                                 pin.labels = currentLabels.filter(x => x !== lbl);
                             } else {
                                 if (!pin.labels) pin.labels = [];
                                 pin.labels.push(lbl);
                             }
                             // Update Storage
                             data.pinned[originalIndex] = pin;
                             chrome.storage.sync.set({ pinned: data.pinned }, () => {
                                 chrome.runtime.sendMessage({ action: "pins_updated" });
                                 this.loadPinsIntoOverlay(overlay, filterLabel, searchQuery);
                             });
                             popup.remove();
                        });
                        popup.appendChild(div);
                    });
                }
                
                document.body.appendChild(popup);
                
                const closePopup = (ev) => {
                    if (!popup.contains(ev.target) && ev.target !== btn && !btn.contains(ev.target)) {
                        popup.remove();
                        document.removeEventListener('click', closePopup);
                    }
                };
                setTimeout(() => document.addEventListener('click', closePopup), 0);
            });

            item.querySelector('.delete').addEventListener('click', (e) => {
               e.stopPropagation();
               const showDialog = () => {
                  const dObj = document.createElement('div');
                  dObj.className = 'cgpt-pins-confirm-dialog-overlay';
                  dObj.style.zIndex = '2147483647';
                  dObj.innerHTML = `
                    <div class="cgpt-pins-confirm-dialog">
                      <h3>Unpin Message?</h3>
                      <p>This will remove it from your pinned list.</p>
                      <div class="cgpt-pins-confirm-actions">
                        <button class="cgpt-pins-confirm-btn cgpt-pins-confirm-cancel">Cancel</button>
                        <button class="cgpt-pins-confirm-btn cgpt-pins-confirm-delete">Unpin</button>
                      </div>
                    </div>
                  `;
                  document.body.appendChild(dObj);
                  dObj.querySelector('.cgpt-pins-confirm-cancel').addEventListener('click', () => dObj.remove());
                  dObj.querySelector('.cgpt-pins-confirm-delete').addEventListener('click', () => {
                     // Delete
                     data.pinned.splice(originalIndex, 1);
                     chrome.storage.sync.set({ pinned: data.pinned }, () => {
                        chrome.runtime.sendMessage({ action: "pins_updated" });
                        this.loadPinsIntoOverlay(overlay, filterLabel, searchQuery);
                     });
                     dObj.remove();
                  });
                  dObj.addEventListener('click', (ev) => { if(ev.target === dObj) dObj.remove(); });
               };
               showDialog();
            });

            grid.appendChild(item);
        });
      });
    }

    escapeHtml(text) {
      if (!text) return '';
      return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
    }

    hide() {
      this.isHidden = true;
      // Ensure root exists
      if (!this.root) this.ensureHost();
      let floatbar = this.root && this.root.getElementById("cgpt-floatbar");
      if (!floatbar) {
        this.createUIInShadow();
        floatbar = this.root && this.root.getElementById("cgpt-floatbar");
      }
      if (floatbar) floatbar.style.display = "none";
    }

    show() {
      this.isHidden = false;
      // Ensure root exists
      if (!this.root) this.ensureHost();
      let floatbar = this.root && this.root.getElementById("cgpt-floatbar");
      if (!floatbar) {
        this.createUIInShadow();
        floatbar = this.root && this.root.getElementById("cgpt-floatbar");
      }
      if (floatbar) floatbar.style.display = "flex";
    }

    markActive(id) {
      this.root
        .querySelectorAll(".btn")
        .forEach((b) => b.classList.remove("active"));
      const el = this.root.getElementById(`cgpt-btn-${id}`);
      el && el.classList.add("active");
    }

    // Open TOC using NavGPT app when available; fallback to DOM methods
    openTOC(retryCount = 0) {
      console.log("[Floating Menu] openTOC called, retry count:", retryCount);
      // Preferred: use the app controller if exposed
      if (window.NavGPTApp && window.NavGPTApp.sidebarManager && typeof window.NavGPTApp.sidebarManager.open === "function") {
        console.log("[Floating Menu] Using NavGPTApp.sidebarManager.open() to show TOC");
        try {
          window.NavGPTApp.sidebarManager.open();
          // Focus close button for a11y
          const closeBtn = document.getElementById("toc-close");
          if (closeBtn) setTimeout(() => closeBtn.focus(), 50);
          return;
        } catch (e) {
          console.warn("[Floating Menu] NavGPTApp.sidebarManager.open() failed, falling back", e);
        }
      }

      const sidebar = document.getElementById("chatgpt-toc-sidebar");
      
      // If sidebar doesn't exist, wait and retry (max 30 times = 3 seconds)
      if (!sidebar && retryCount < 30) {
        console.log("[Floating Menu] Sidebar not found, retrying...", retryCount);
        setTimeout(() => this.openTOC(retryCount + 1), 100);
        return;
      }
      
      // If still not found after retries
      if (!sidebar) {
        console.error("[Floating Menu] ❌ Sidebar not found after retries. URL:", window.location.href);
        console.log("[Floating Menu] Available elements with IDs:", Array.from(document.querySelectorAll('[id]')).map(el => el.id));
        return;
      }
      
      console.log("[Floating Menu] ✓ Sidebar found!", sidebar);
      console.log("[Floating Menu] Sidebar computed styles:", window.getComputedStyle(sidebar).transform);
      console.log("[Floating Menu] Sidebar inline styles:", sidebar.style.cssText);
      
      // Check if sidebar is already visible
      const transform = sidebar.style.transform;
      const isVisible = transform === "translateX(0)";
      
      console.log("[Floating Menu] Sidebar state - transform:", transform, "isVisible:", isVisible);
      
      // If already visible, do nothing
      if (isVisible) {
        console.log("[Floating Menu] Sidebar already visible, doing nothing");
        return;
      }

      // Try to use the close button to toggle (it will open if closed)
      const closeButton = document.getElementById("toc-close");
      if (closeButton) {
        console.log("[Floating Menu] Found close button, triggering click to toggle sidebar");
        closeButton.click();
        return;
      }
      
      // Fallback: Directly manipulate the sidebar to open it with all necessary properties
      console.log("[Floating Menu] No close button found, directly manipulating sidebar");
      sidebar.style.transform = "translateX(0)";
      sidebar.style.transition = "transform 0.3s ease";
      sidebar.style.display = "flex";
      sidebar.style.visibility = "visible";
      sidebar.style.opacity = "1";
      sidebar.style.pointerEvents = "auto";
      
      console.log("[Floating Menu] ✓ Sidebar styles applied:", sidebar.style.cssText);
      
      // Verify after a moment
      setTimeout(() => {
        console.log("[Floating Menu] Verification - transform:", sidebar.style.transform);
        console.log("[Floating Menu] Verification - computed:", window.getComputedStyle(sidebar).transform);
        console.log("[Floating Menu] Verification - display:", window.getComputedStyle(sidebar).display);
        console.log("[Floating Menu] Verification - bounding rect:", sidebar.getBoundingClientRect());
      }, 100);
    }

    // Check initial TOC state and show menu if TOC is closed
    checkInitialState() {
      setTimeout(() => {
        const appVisible = (window.NavGPTApp && window.NavGPTApp.sidebarManager)
          ? !!window.NavGPTApp.sidebarManager.isVisible
          : null;
        let isVisible = appVisible;
        if (isVisible === null) {
          const sidebar = document.getElementById("chatgpt-toc-sidebar");
          if (sidebar) {
            const transform = sidebar.style.transform;
            const computedTransform = window.getComputedStyle(sidebar).transform;
            isVisible = transform === "translateX(0)" ||
              (transform === "" && computedTransform && computedTransform !== "none" && !computedTransform.includes("100%"));
          } else {
            isVisible = false;
          }
        }

        if (isVisible) {
          console.log("[Floating Menu] TOC is open on load, hiding menu");
          this.hide();
        } else {
          console.log("[Floating Menu] TOC is closed on load, ensuring menu is visible");
          this.show();
        }
      }, 500);
    }

    // Listen for TOC close button clicks
    listenForTOCClose() {
      const checkTOCState = () => {
        let isVisible = null;
        if (window.NavGPTApp && window.NavGPTApp.sidebarManager) {
          isVisible = !!window.NavGPTApp.sidebarManager.isVisible;
        } else {
          const sidebar = document.getElementById("chatgpt-toc-sidebar");
          if (sidebar) {
            const transform = sidebar.style.transform;
            const computedTransform = window.getComputedStyle(sidebar).transform;
            isVisible = transform === "translateX(0)" ||
              (transform === "" && computedTransform && computedTransform !== "none" && !computedTransform.includes("100%"));
          }
        }

        if (isVisible === null) return;

        // Hide floating menu when TOC is open
        if (isVisible) {
          console.log("[Floating Menu] TOC opened, hiding floating menu");
          this.hide();
          // Once we have seen it open, allow showing later when it closes
          this.suppressShow = false;
        }
        
        // Show floating menu when TOC is closed
        if (!isVisible) {
          // Only show if not suppressed (i.e., after we've observed it open at least once)
          if (!this.suppressShow && this.isHidden) {
            console.log("[Floating Menu] TOC closed, showing floating menu");
            this.show();
          }
        }
      };

      // Check periodically for TOC state changes
      setInterval(checkTOCState, 100);

      // Also listen for clicks on the TOC close button
      document.addEventListener("click", (e) => {
        const closeBtn = e.target.closest("#toc-close");
        if (closeBtn) {
          console.log("[Floating Menu] TOC close button clicked");
          // Ensure sidebar actually closes via app controller if available
          try {
            if (
              window.NavGPTApp &&
              window.NavGPTApp.sidebarManager &&
              typeof window.NavGPTApp.sidebarManager.close === "function"
            ) {
              window.NavGPTApp.sidebarManager.close();
            }
          } catch (err) {
            console.warn("[Floating Menu] sidebarManager.close() failed", err);
          }
          // Wait a bit for the animation to start
          setTimeout(() => {
            if (this.isHidden) {
              console.log("[Floating Menu] Showing floating menu after close");
              this.show();
            }
          }, 300);
        }
      });
    }

    // React to explicit TOC open/close events from NavGPT
    listenForTOCEvents() {
      document.addEventListener("navgpt:sidebar-opened", () => {
        this.suppressShow = false;
        this.hide();
        
        // Resize main chat window to 80%
        const main = document.querySelector('main');
        if (main) {
            // Check if we need to adjust parent wrapper for centering or just main
            main.style.transition = 'max-width 0.3s ease';
            main.style.maxWidth = '80%';
            // main.style.margin = '0 auto'; // Optional: Center it? User said "resize to 80%" - implies shrinking to make room.
            // Assuming TOC is on the right, we want space on the right. 
            // Default alignment is usually left or stretch. Max-width 80% leaves space.
        }
      });
      document.addEventListener("navgpt:sidebar-closed", () => {
        this.suppressShow = false;
        console.log("[Floating Menu] Received navgpt:sidebar-closed -> showing menu");
        this.show();
        // Retry shortly in case closing animation reflows affect our bar
        setTimeout(() => this.show(), 80);
        
        // Reset main chat window
        const main = document.querySelector('main');
        if (main) {
            main.style.maxWidth = '';
        }
      });
    }

    // ---------- Keep alive across re-renders ----------
    observeForRemoval() {
      const ensure = () => {
        const host = document.getElementById(this.hostId);
        if (
          !host ||
          !host.isConnected ||
          !host.shadowRoot ||
          !host.shadowRoot.getElementById("cgpt-floatbar")
        ) {
          this.createUIInShadow();
          this.applyTheme(this.detectDarkMode());
        }
      };
      if (!this._removalObserver) {
        this._removalObserver = new MutationObserver(() => ensure());
        this._removalObserver.observe(document.documentElement, {
          childList: true,
          subtree: true,
        });
      }
      clearInterval(this._heartbeat);
      this._heartbeat = setInterval(ensure, 1500);
    }

    // ---------- Theme handling ----------
    detectDarkMode() {
      try {
        // Prefer NavGPT ThemeManager, then document hints, then media query
        if (window.NavGPTApp && window.NavGPTApp.themeManager && typeof window.NavGPTApp.themeManager.isDarkMode === "boolean") {
          return !!window.NavGPTApp.themeManager.isDarkMode;
        }
        // Document-level hints
        const attrTheme = document.documentElement.getAttribute("data-theme");
        if (attrTheme === "dark") return true;
        if (attrTheme === "light") return false;
        if (document.documentElement.classList.contains("dark")) return true;
        return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
      } catch {
        return false;
      }
    }

    applyTheme(isDark) {
      if (!this.root || !this.root.host) this.ensureHost();
      const host = this.root && this.root.host;
      if (!host) return;

      if (isDark) {
        host.style.colorScheme = "dark";
        host.style.setProperty("--bar-bg", "rgba(32,33,36,0.98)");
        host.style.setProperty("--icon", "#e5e7eb");
        host.style.setProperty("--icon-dim", "#c7c9cc");
        host.style.setProperty("--icon-accent", "#19c37d");
        host.style.setProperty("--bar-border", "rgba(255,255,255,0.08)");
        host.style.setProperty("--shadow", "0 10px 24px rgba(0,0,0,0.5)");
        host.style.setProperty("--btn-hover-bg", "rgba(255,255,255,0.08)");
        host.style.setProperty("--btn-active-bg", "rgba(25,195,125,0.18)");
        host.style.setProperty("--tip-bg", "#111216");
        host.style.setProperty("--tip-border", "rgba(255,255,255,0.12)");
        host.style.setProperty("--tip-shadow", "0 6px 16px rgba(0,0,0,0.45)");
      } else {
        host.style.colorScheme = "light";
        host.style.setProperty("--bar-bg", "rgba(250, 250, 250, 0.98)");
        host.style.setProperty("--icon", "#111");
        host.style.setProperty("--icon-dim", "#222");
        host.style.setProperty("--icon-accent", "#19c37d");
        host.style.setProperty("--bar-border", "rgba(0, 0, 0, 0.08)");
        host.style.setProperty("--shadow", "0 10px 24px rgba(0, 0, 0, 0.15)");
        host.style.setProperty("--btn-hover-bg", "rgba(0, 0, 0, 0.06)");
        host.style.setProperty("--btn-active-bg", "rgba(25, 195, 125, 0.12)");
        host.style.setProperty("--tip-bg", "#111216");
        host.style.setProperty("--tip-border", "rgba(0, 0, 0, 0.12)");
        host.style.setProperty("--tip-shadow", "0 6px 16px rgba(0, 0, 0, 0.25)");
      }
    }

    listenForTheme() {
      // Listen to ThemeManager's broadcast, fall back to media query changes
      document.addEventListener("themeChanged", (e) => {
        const isDark = (e && e.detail && typeof e.detail.isDarkMode === "boolean")
          ? e.detail.isDarkMode
          : this.detectDarkMode();
        this.applyTheme(isDark);
      });
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").addEventListener) {
        try {
          window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
            this.applyTheme(this.detectDarkMode());
          });
        } catch {}
      }
      // Observe <html> attribute/class flips (e.g., data-theme or .dark class changes)
      try {
        if (!this._themeAttrObserver) {
          this._themeAttrObserver = new MutationObserver(() => {
            this.applyTheme(this.detectDarkMode());
          });
          this._themeAttrObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["data-theme", "class"],
          });
        }
      } catch {}
    }

    listenForPinUpdates() {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes.pinned) {
           const overlay = document.getElementById('cgpt-pins-overlay');
           if (overlay && overlay.style.display !== 'none') {
              const searchInput = overlay.querySelector('.cgpt-pins-search input');
              this.loadPinsIntoOverlay(overlay, searchInput ? searchInput.value : '');
           }
        }
      });
      chrome.runtime.onMessage.addListener((msg) => {
          if (msg.action === 'pins_updated') {
             const overlay = document.getElementById('cgpt-pins-overlay');
             if (overlay && overlay.style.display !== 'none') {
                  const searchInput = overlay.querySelector('.cgpt-pins-search input');
                  this.loadPinsIntoOverlay(overlay, searchInput ? searchInput.value : '');
             }
          }
      });
    }

    // --- Text Selection Floating Menu ---
    setupTextSelectionMenu() {
      // Remove existing menu if any
      const existingMenu = document.getElementById('cgpt-selection-menu');
      if (existingMenu) existingMenu.remove();

      const isDark = () => document.documentElement.classList.contains('dark');

      // Create floating menu
      const menu = document.createElement('div');
      menu.id = 'cgpt-selection-menu';
      menu.style.cssText = `
        position: fixed;
        display: none;
        align-items: center;
        gap: 4px;
        background: ${isDark() ? '#2d2d2d' : '#ffffff'};
        border: 1px solid ${isDark() ? '#555' : '#ddd'};
        border-radius: 8px;
        padding: 4px 6px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        z-index: 2147483647;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      `;

      // Send to Chat button
      const sendBtn = document.createElement('button');
      sendBtn.className = 'cgpt-sel-btn';
      sendBtn.title = 'Send to Chat';
      sendBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>`;
      
      // Save to Note button
      const saveBtn = document.createElement('button');
      saveBtn.className = 'cgpt-sel-btn';
      saveBtn.title = 'Save to Notes';
      saveBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>`;
      
      // Create Sticky button
      const stickyBtn = document.createElement('button');
      stickyBtn.className = 'cgpt-sel-btn';
      stickyBtn.title = 'Create Sticky Note';
      stickyBtn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"></path><path d="M14 2v6h6"></path><line x1="12" y1="18" x2="12" y2="12"></line><line x1="9" y1="15" x2="15" y2="15"></line></svg>`;

      // Common button styles
      [sendBtn, saveBtn, stickyBtn].forEach(btn => {
        btn.style.cssText = `
          display: flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          padding: 0;
          border: none;
          border-radius: 6px;
          background: transparent;
          color: ${isDark() ? '#aaa' : '#666'};
          cursor: pointer;
          transition: all 0.15s;
        `;
        btn.onmouseenter = () => {
          btn.style.background = isDark() ? '#444' : '#f0f0f0';
          btn.style.color = isDark() ? '#fff' : '#333';
        };
        btn.onmouseleave = () => {
          btn.style.background = 'transparent';
          btn.style.color = isDark() ? '#aaa' : '#666';
        };
      });

      menu.appendChild(sendBtn);
      menu.appendChild(saveBtn);
      menu.appendChild(stickyBtn);
      document.body.appendChild(menu);

      let selectedText = '';

      // Show menu on text selection in prompt sidebar content ONLY
      document.addEventListener('mouseup', (e) => {
        const selection = window.getSelection();
        const text = selection.toString().trim();
        
        // Ignore if clicking on menu itself
        if (e.target.closest('#cgpt-selection-menu')) {
          return;
        }
        
        // Check if selection exists and has a range
        if (!text || selection.rangeCount === 0) {
          menu.style.display = 'none';
          return;
        }
        
        // Check if the selection anchor is inside the sidebar content
        const sidebarContent = document.getElementById('cgpt-assistant-sidebar-content');
        const anchorNode = selection.anchorNode;
        
        // Check if anchor node or its parent is inside sidebar content
        let isInsideSidebar = false;
        if (sidebarContent && anchorNode) {
          if (anchorNode.nodeType === Node.TEXT_NODE) {
            isInsideSidebar = sidebarContent.contains(anchorNode.parentNode);
          } else {
            isInsideSidebar = sidebarContent.contains(anchorNode);
          }
        }
        
        if (!isInsideSidebar) {
          menu.style.display = 'none';
          return;
        }
        
        console.log('[NavGPT] Selection in sidebar:', text.substring(0, 30) + '...');
        
        selectedText = text;
        
        // Position menu near selection
        const range = selection.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        
        // Calculate position - above the selection, centered
        let left = rect.left + rect.width / 2 - 60;
        let top = rect.top - 50;
        
        // Keep within viewport
        left = Math.max(10, Math.min(left, window.innerWidth - 130));
        if (top < 10) {
          top = rect.bottom + 10; // Show below if not enough space above
        }
        
        menu.style.display = 'flex';
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
        
        // Update colors on show
        menu.style.background = isDark() ? '#2d2d2d' : '#ffffff';
        menu.style.borderColor = isDark() ? '#555' : '#ddd';
        [sendBtn, saveBtn, stickyBtn].forEach(btn => {
          btn.style.color = isDark() ? '#aaa' : '#666';
        });
      });

      // Hide on click elsewhere
      document.addEventListener('mousedown', (e) => {
        if (!menu.contains(e.target)) {
          setTimeout(() => {
            const selection = window.getSelection();
            if (!selection.toString().trim()) {
              menu.style.display = 'none';
            }
          }, 100);
        }
      });

      // Send to Chat action
      sendBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!selectedText) return;
        
        const noteId = 'sel-' + Date.now();
        const promptArea = document.querySelector('#prompt-textarea');
        const form = document.querySelector('form');
        
        if (promptArea && form) {
          if (!window._cgptContextTexts) window._cgptContextTexts = [];
          window._cgptContextTexts.push({ id: noteId, text: selectedText });
          
          // Create pill
          const pill = document.createElement('div');
          pill.className = 'cgpt-note-pill';
          pill.setAttribute('data-pill-id', noteId);
          pill.style.cssText = `
            display: inline-flex;
            align-items: center;
            gap: 6px;
            background: ${isDark() ? '#2d2d2d' : '#e8e8e8'};
            border: 1px solid ${isDark() ? '#555' : '#ccc'};
            border-radius: 16px;
            padding: 4px 10px;
            margin: 4px;
            max-width: 200px;
            font-size: 12px;
            color: ${isDark() ? '#e5e5e5' : '#333'};
          `;
          pill.innerHTML = `
            <span style="font-size:11px;">📋</span>
            <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; flex:1; color:${isDark() ? '#aaa' : '#555'};">${selectedText.length > 25 ? selectedText.substring(0, 25) + '...' : selectedText}</span>
            <button style="background:none; border:none; cursor:pointer; color:${isDark() ? '#888' : '#666'}; padding:0; display:flex; width:16px; height:16px;" title="Remove">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          `;
          pill.querySelector('button').onclick = () => {
            pill.remove();
            window._cgptContextTexts = window._cgptContextTexts.filter(c => c.id !== noteId);
          };
          
          let pillsContainer = form.querySelector('.cgpt-pills-container');
          if (!pillsContainer) {
            pillsContainer = document.createElement('div');
            pillsContainer.className = 'cgpt-pills-container';
            pillsContainer.style.cssText = 'display:flex; flex-wrap:wrap; padding:4px 8px;';
            form.insertBefore(pillsContainer, form.firstChild);
          }
          pillsContainer.appendChild(pill);
          
          promptArea.focus();
        }
        
        menu.style.display = 'none';
        window.getSelection().removeAllRanges();
      });

      // Save to Notes action
      saveBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!selectedText) return;
        
        const note = {
          text: selectedText,
          url: window.location.href,
          chatName: document.title.replace(' | ChatGPT', '').trim(),
          timestamp: Date.now(),
          pinned: false,
          labels: [],
          comments: []
        };
        
        chrome.storage.local.get({ saved_notes: [] }, (result) => {
          result.saved_notes.push(note);
          chrome.storage.local.set({ saved_notes: result.saved_notes }, () => {
            console.log('[NavGPT] Note saved from selection');
            // Show quick feedback
            const feedback = document.createElement('div');
            feedback.textContent = '✓ Saved to Notes';
            feedback.style.cssText = `
              position: fixed;
              bottom: 20px;
              left: 50%;
              transform: translateX(-50%);
              background: ${isDark() ? '#10a37f' : '#059669'};
              color: white;
              padding: 10px 20px;
              border-radius: 8px;
              z-index: 2147483647;
              font-size: 14px;
              animation: fadeInUp 0.3s ease;
            `;
            document.body.appendChild(feedback);
            setTimeout(() => feedback.remove(), 2000);
          });
        });
        
        menu.style.display = 'none';
        window.getSelection().removeAllRanges();
      });

      // Create Sticky action
      stickyBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!selectedText) return;
        
        // Check if visual overlay is open, open it if not
        let overlay = document.getElementById('cgpt-visual-overlay');
        if (!overlay || overlay.style.display === 'none') {
          this.showVisualOverlay();
          // Wait for overlay to be ready
          setTimeout(() => {
            this.createStickyFromSelection(selectedText);
          }, 300);
        } else {
          this.createStickyFromSelection(selectedText);
        }
        
        menu.style.display = 'none';
        window.getSelection().removeAllRanges();
      });
    }

    // Helper to create sticky note from selection
    createStickyFromSelection(text) {
      const overlay = document.getElementById('cgpt-visual-overlay');
      if (!overlay) return;
      
      // Get center of viewport
      const centerX = window.innerWidth / 2 - 100;
      const centerY = window.innerHeight / 2 - 50;
      
      // Add to manualCards if available via custom event
      const event = new CustomEvent('cgpt-create-sticky', {
        detail: { text, x: centerX, y: centerY }
      });
      document.dispatchEvent(event);
      console.log('[NavGPT] Sticky note created from selection');
    }

    // --- Custom Folder Dialog (Google Drive style) ---
    showFolderDialog(options = {}) {
      const {
        title = 'New Folder',
        placeholder = 'Untitled folder',
        defaultValue = '',
        confirmText = 'Create',
        onConfirm = () => {},
        onCancel = () => {}
      } = options;

      // Remove existing dialog if any
      const existing = document.getElementById('cgpt-folder-dialog');
      if (existing) existing.remove();

      const dialog = document.createElement('div');
      dialog.id = 'cgpt-folder-dialog';
      dialog.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.6);
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
        transition: opacity 0.15s ease;
      `;

      const modal = document.createElement('div');
      modal.className = 'cgpt-folder-dialog-modal';
      modal.style.cssText = `
        background: var(--navgpt-bg, #fff);
        color: var(--navgpt-fg, #333);
        border-radius: 8px;
        box-shadow: 0 24px 38px 3px rgba(0,0,0,0.14), 0 9px 46px 8px rgba(0,0,0,0.12), 0 11px 15px -7px rgba(0,0,0,0.2);
        width: 100%;
        max-width: 360px;
        padding: 24px;
        transform: scale(0.95);
        transition: transform 0.15s ease;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      `;

      modal.innerHTML = `
        <h3 style="margin: 0 0 20px 0; font-size: 18px; font-weight: 500; color: inherit;">${title}</h3>
        <div style="position: relative; margin-bottom: 24px;">
          <input type="text" class="cgpt-folder-dialog-input" 
                 value="${this.escapeHtml(defaultValue)}" 
                 placeholder="${placeholder}"
                 style="
                   width: 100%;
                   padding: 14px 16px;
                   font-size: 15px;
                   border: 2px solid var(--navgpt-border, #e0e0e0);
                   border-radius: 6px;
                   background: transparent;
                   color: inherit;
                   outline: none;
                   box-sizing: border-box;
                   transition: border-color 0.15s ease;
                 ">
          <style>
            .cgpt-folder-dialog-input:focus {
              border-color: var(--navgpt-primary, #1a73e8) !important;
            }
            .dark .cgpt-folder-dialog-modal, .dark-mode .cgpt-folder-dialog-modal {
              background: #2d2d30 !important;
              color: #ececf1 !important;
            }
            .dark .cgpt-folder-dialog-input, .dark-mode .cgpt-folder-dialog-input {
              border-color: #555 !important;
            }
            .dark .cgpt-folder-dialog-input:focus, .dark-mode .cgpt-folder-dialog-input:focus {
              border-color: #10a37f !important;
            }
            @media (prefers-color-scheme: dark) {
              .cgpt-folder-dialog-modal {
                background: #2d2d30 !important;
                color: #ececf1 !important;
              }
              .cgpt-folder-dialog-input {
                border-color: #555 !important;
              }
              .cgpt-folder-dialog-input:focus {
                border-color: #10a37f !important;
              }
            }
          </style>
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 12px;">
          <button class="cgpt-folder-dialog-cancel" style="
            padding: 10px 20px;
            font-size: 14px;
            font-weight: 500;
            border: none;
            border-radius: 6px;
            background: transparent;
            color: var(--navgpt-primary, #1a73e8);
            cursor: pointer;
            transition: background 0.15s ease;
          ">Cancel</button>
          <button class="cgpt-folder-dialog-confirm" style="
            padding: 10px 20px;
            font-size: 14px;
            font-weight: 500;
            border: none;
            border-radius: 6px;
            background: var(--navgpt-primary, #10a37f);
            color: #fff;
            cursor: pointer;
            transition: background 0.15s ease, opacity 0.15s ease;
          ">${confirmText}</button>
        </div>
      `;

      dialog.appendChild(modal);
      document.body.appendChild(dialog);

      const input = modal.querySelector('.cgpt-folder-dialog-input');
      const cancelBtn = modal.querySelector('.cgpt-folder-dialog-cancel');
      const confirmBtn = modal.querySelector('.cgpt-folder-dialog-confirm');

      // Animation in
      requestAnimationFrame(() => {
        dialog.style.opacity = '1';
        modal.style.transform = 'scale(1)';
      });

      // Focus input and select text
      setTimeout(() => {
        input.focus();
        input.select();
      }, 100);

      // Update confirm button state
      const updateConfirmState = () => {
        const hasValue = input.value.trim().length > 0;
        confirmBtn.style.opacity = hasValue ? '1' : '0.5';
        confirmBtn.style.cursor = hasValue ? 'pointer' : 'not-allowed';
      };
      updateConfirmState();
      input.addEventListener('input', updateConfirmState);

      // Close dialog
      const closeDialog = (result = null) => {
        dialog.style.opacity = '0';
        modal.style.transform = 'scale(0.95)';
        setTimeout(() => {
          dialog.remove();
          if (result !== null) {
            onConfirm(result);
          } else {
            onCancel();
          }
        }, 150);
      };

      // Event handlers
      cancelBtn.addEventListener('click', () => closeDialog());
      
      cancelBtn.addEventListener('mouseenter', () => {
        cancelBtn.style.background = 'rgba(0,0,0,0.05)';
      });
      cancelBtn.addEventListener('mouseleave', () => {
        cancelBtn.style.background = 'transparent';
      });

      confirmBtn.addEventListener('click', () => {
        const value = input.value.trim();
        if (value) closeDialog(value);
      });

      confirmBtn.addEventListener('mouseenter', () => {
        if (input.value.trim()) {
          confirmBtn.style.background = '#0d8a6d';
        }
      });
      confirmBtn.addEventListener('mouseleave', () => {
        confirmBtn.style.background = 'var(--navgpt-primary, #10a37f)';
      });

      // Keyboard handlers
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value.trim()) {
          closeDialog(input.value.trim());
        }
        if (e.key === 'Escape') {
          closeDialog();
        }
      });

      // Close on backdrop click
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) closeDialog();
      });

      return { dialog, input, closeDialog };
    }

    // --- Custom Confirm Dialog (for delete operations) ---
    showConfirmDialog(options = {}) {
      const {
        title = 'Confirm',
        message = 'Are you sure?',
        confirmText = 'Delete',
        cancelText = 'Cancel',
        confirmColor = '#dc2626', // Red for delete
        onConfirm = () => {},
        onCancel = () => {}
      } = options;

      // Remove existing dialog if any
      const existing = document.getElementById('cgpt-confirm-dialog');
      if (existing) existing.remove();

      const dialog = document.createElement('div');
      dialog.id = 'cgpt-confirm-dialog';
      dialog.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.6);
        z-index: 2147483647;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
        transition: opacity 0.15s ease;
      `;

      const modal = document.createElement('div');
      modal.className = 'cgpt-confirm-dialog-modal';
      modal.style.cssText = `
        background: var(--navgpt-bg, #fff);
        color: var(--navgpt-fg, #333);
        border-radius: 12px;
        box-shadow: 0 24px 38px 3px rgba(0,0,0,0.14), 0 9px 46px 8px rgba(0,0,0,0.12), 0 11px 15px -7px rgba(0,0,0,0.2);
        width: 100%;
        max-width: 400px;
        padding: 24px;
        transform: scale(0.95);
        transition: transform 0.15s ease;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      `;

      modal.innerHTML = `
        <style>
          .dark .cgpt-confirm-dialog-modal, .dark-mode .cgpt-confirm-dialog-modal {
            background: #2d2d30 !important;
            color: #ececf1 !important;
          }
          @media (prefers-color-scheme: dark) {
            .cgpt-confirm-dialog-modal {
              background: #2d2d30 !important;
              color: #ececf1 !important;
            }
          }
        </style>
        <div style="display: flex; align-items: flex-start; gap: 16px; margin-bottom: 20px;">
          <div style="
            width: 44px;
            height: 44px;
            border-radius: 50%;
            background: rgba(220, 38, 38, 0.1);
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
          ">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#dc2626" stroke-width="2">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          </div>
          <div style="flex: 1;">
            <h3 style="margin: 0 0 8px 0; font-size: 18px; font-weight: 600; color: inherit;">${title}</h3>
            <p style="margin: 0; font-size: 14px; color: inherit; opacity: 0.8; line-height: 1.5;">${message}</p>
          </div>
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 12px;">
          <button class="cgpt-confirm-dialog-cancel" style="
            padding: 10px 20px;
            font-size: 14px;
            font-weight: 500;
            border: 1px solid var(--navgpt-border, #e0e0e0);
            border-radius: 8px;
            background: transparent;
            color: inherit;
            cursor: pointer;
            transition: background 0.15s ease;
          ">${cancelText}</button>
          <button class="cgpt-confirm-dialog-confirm" style="
            padding: 10px 20px;
            font-size: 14px;
            font-weight: 500;
            border: none;
            border-radius: 8px;
            background: ${confirmColor};
            color: #fff;
            cursor: pointer;
            transition: background 0.15s ease, transform 0.1s ease;
          ">${confirmText}</button>
        </div>
      `;

      dialog.appendChild(modal);
      document.body.appendChild(dialog);

      const cancelBtn = modal.querySelector('.cgpt-confirm-dialog-cancel');
      const confirmBtn = modal.querySelector('.cgpt-confirm-dialog-confirm');

      // Animation in
      requestAnimationFrame(() => {
        dialog.style.opacity = '1';
        modal.style.transform = 'scale(1)';
      });

      // Close dialog
      const closeDialog = (confirmed = false) => {
        dialog.style.opacity = '0';
        modal.style.transform = 'scale(0.95)';
        setTimeout(() => {
          dialog.remove();
          if (confirmed) {
            onConfirm();
          } else {
            onCancel();
          }
        }, 150);
      };

      // Event handlers
      cancelBtn.addEventListener('click', () => closeDialog(false));
      
      cancelBtn.addEventListener('mouseenter', () => {
        cancelBtn.style.background = 'rgba(0,0,0,0.05)';
      });
      cancelBtn.addEventListener('mouseleave', () => {
        cancelBtn.style.background = 'transparent';
      });

      confirmBtn.addEventListener('click', () => closeDialog(true));

      confirmBtn.addEventListener('mouseenter', () => {
        confirmBtn.style.background = '#b91c1c';
      });
      confirmBtn.addEventListener('mouseleave', () => {
        confirmBtn.style.background = confirmColor;
      });

      // Keyboard handlers
      document.addEventListener('keydown', function handleKey(e) {
        if (e.key === 'Escape') {
          closeDialog(false);
          document.removeEventListener('keydown', handleKey);
        }
        if (e.key === 'Enter') {
          closeDialog(true);
          document.removeEventListener('keydown', handleKey);
        }
      });

      // Close on backdrop click
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog) closeDialog(false);
      });

      return { dialog, closeDialog };
    }

    // --- Work Manager Overlay ---
    showWorkManagerOverlay() {
      const OVERLAY_ID = 'cgpt-work-manager-overlay';
      let overlay = document.getElementById(OVERLAY_ID);
      
      if (overlay) {
        overlay.style.display = 'flex';
        requestAnimationFrame(() => {
          overlay.style.opacity = '1';
          overlay.style.pointerEvents = 'auto';
          const content = overlay.querySelector('.cgpt-work-manager-modal');
          if (content) content.style.transform = 'scale(1)';
        });
        this.loadWorkManagerIntoOverlay(overlay);
        return;
      }

      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: var(--navgpt-overlay-bg); z-index: 25000;
        display: flex; justify-content: center; align-items: center;
        backdrop-filter: blur(2px); opacity: 0; transition: opacity 0.2s;
      `;

      const content = document.createElement('div');
      content.className = 'cgpt-work-manager-modal';
      content.style.cssText = `
        width: 95vw; max-width: 1800px; max-height: 90vh;
        background: var(--navgpt-bg);
        color: var(--navgpt-fg);
        border-radius: 12px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.3);
        display: flex; flex-direction: row; 
        overflow: hidden; transform: scale(0.95); transition: transform 0.2s;
        border: 1px solid var(--navgpt-border);
      `;

      // Sidebar
      const sidebar = document.createElement('div');
      sidebar.className = 'cgpt-work-manager-sidebar';
      sidebar.style.cssText = `
        border-right: 1px solid var(--navgpt-border);
        display: flex; flex-direction: column; padding: 16px 0; background: rgba(0,0,0,0.02);
        overflow-y: auto; overflow-x: hidden;
      `;
      
      // Sidebar Content
      sidebar.innerHTML = `
        <div class="cgpt-wm-sidebar-item active" data-type="folders">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
          <span>All Folders</span>
        </div>
        <div class="cgpt-wm-sidebar-label-header">FOLDERS</div>
        <div class="cgpt-wm-sidebar-folders-list"></div>
        <div class="cgpt-wm-sidebar-item create-folder-btn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span>Create new folder</span>
        </div>
        <div class="cgpt-wm-sidebar-create-input" style="display:none; padding: 0 16px;">
          <input type="text" placeholder="Enter folder name" style="width: 100%; padding: 8px; border-radius: 4px; border: 1px solid var(--navgpt-border); background: transparent; color: inherit;">
          <div style="display:flex; justify-content:flex-end; margin-top:8px; gap:8px;">
             <button class="cancel-folder" style="background:none; border:none; cursor:pointer; font-size:12px; opacity:0.7;">Cancel</button>
             <button class="save-folder" style="background:none; border:none; cursor:pointer; font-size:12px; font-weight:600;">Create</button>
          </div>
        </div>
      `;

      // Main Content Area
      const mainContent = document.createElement('div');
      mainContent.className = 'cgpt-work-manager-main';
      mainContent.style.cssText = `
        flex: 1; display: flex; flex-direction: column; overflow: hidden;
      `;

      // Header
      const header = document.createElement('div');
      header.style.cssText = `
        padding: 12px 24px; border-bottom: 1px solid var(--navgpt-border);
        display: grid; grid-template-columns: 1fr minmax(auto, 700px) 1fr; align-items: center; gap: 16px;
      `;
      header.innerHTML = `
        <div style="display:flex; align-items:center; min-width: 0;">
           <h2 style="margin:0; font-size:18px; font-weight:600; white-space:nowrap; color: var(--navgpt-fg);">Work Manager</h2>
        </div>
        <div class="cgpt-wm-search">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
           <input type="text" placeholder="Search folders and chats">
        </div>
        <div style="display:flex; justify-content:flex-end;">
            <button class="close-btn" style="background:none; border:none; cursor:pointer; font-size:24px; color:inherit; padding:0 8px;">&times;</button>
        </div>
      `;

      // Search Listener
      const searchInput = header.querySelector('input');
      let debounceTimer;
      searchInput.addEventListener('input', (e) => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          this.loadWorkManagerIntoOverlay(overlay, this.currentFolderFilter, e.target.value);
        }, 50);
      });

      // List Container
      const listContainer = document.createElement('div');
      listContainer.className = 'cgpt-wm-list-container';
      listContainer.style.cssText = `
        padding: 24px; overflow-y: auto; flex: 1;
      `;

      mainContent.appendChild(header);
      mainContent.appendChild(listContainer);
      
      content.appendChild(sidebar);
      content.appendChild(mainContent);
      overlay.appendChild(content);
      document.body.appendChild(overlay);

      // --- Sidebar Logic ---
      const foldersList = sidebar.querySelector('.cgpt-wm-sidebar-folders-list');
      const createBtn = sidebar.querySelector('.create-folder-btn');
      const createInputDiv = sidebar.querySelector('.cgpt-wm-sidebar-create-input');
      const input = createInputDiv.querySelector('input');
      const saveBtn = createInputDiv.querySelector('.save-folder');
      const cancelBtn = createInputDiv.querySelector('.cancel-folder');

      // All Folders item click
      sidebar.querySelector('.cgpt-wm-sidebar-item[data-type="folders"]').addEventListener('click', () => {
        this.loadWorkManagerIntoOverlay(overlay, null);
      });

      const loadFolders = () => {
        chrome.storage.local.get(['work_folders'], (res) => {
          const folders = res.work_folders || [];
          foldersList.innerHTML = '';
          
          // Build folder tree - get root folders (no parentId or null parentId)
          const rootFolders = folders.filter(f => !f.parentId);
          
          // Helper to get subfolders of a folder
          const getSubfolders = (parentId) => folders.filter(f => f.parentId === parentId);
          
          // Recursive function to render folder and its subfolders
          const renderFolder = (folder, depth = 0) => {
            const subfolders = getSubfolders(folder.id);
            const hasSubfolders = subfolders.length > 0;
            
            const div = document.createElement('div');
            div.className = 'cgpt-wm-sidebar-item';
            div.setAttribute('data-folder', folder.id);
            div.style.paddingLeft = `${24 + (depth * 16)}px`;
            
            const expandIcon = hasSubfolders ? `
              <button class="cgpt-wm-expand-btn" style="background:none; border:none; cursor:pointer; padding:2px; margin-right:4px; color:inherit; opacity:0.6; display:flex; align-items:center;">
                <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" class="expand-icon">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            ` : `<span style="width:20px; display:inline-block;"></span>`;
            
            div.innerHTML = `
              <div style="display:flex; align-items:center; flex:1; min-width:0;">
                 ${expandIcon}
                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="min-width:18px; width:18px; height:18px;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                 <span class="folder-name" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-left:8px;">${this.escapeHtml(folder.name)}</span>
              </div>
              <div class="cgpt-wm-sidebar-actions">
                 <button class="cgpt-wm-sidebar-action-btn add-subfolder" title="Add Subfolder">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path><line x1="12" y1="11" x2="12" y2="17"></line><line x1="9" y1="14" x2="15" y2="14"></line></svg>
                 </button>
                 <button class="cgpt-wm-sidebar-action-btn rename-folder" title="Rename">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                 </button>
                 <button class="cgpt-wm-sidebar-action-btn delete-folder" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                 </button>
              </div>
            `;
            
            // Create container for subfolders (hidden by default)
            const subfolderContainer = document.createElement('div');
            subfolderContainer.className = 'cgpt-wm-subfolder-container';
            subfolderContainer.style.display = 'none';
            subfolderContainer.setAttribute('data-parent', folder.id);
            
            // Click on folder to open it
            div.addEventListener('click', (e) => {
              if (!e.target.closest('.cgpt-wm-sidebar-actions') && !e.target.closest('.cgpt-wm-expand-btn')) {
                this.loadWorkManagerIntoOverlay(overlay, folder.id);
                sidebar.querySelectorAll('.cgpt-wm-sidebar-item').forEach(i => i.classList.remove('active'));
                div.classList.add('active');
              }
            });
            
            // Expand/Collapse button
            const expandBtn = div.querySelector('.cgpt-wm-expand-btn');
            if (expandBtn) {
              expandBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const isExpanded = subfolderContainer.style.display !== 'none';
                subfolderContainer.style.display = isExpanded ? 'none' : 'block';
                const icon = expandBtn.querySelector('.expand-icon');
                if (icon) {
                  icon.style.transform = isExpanded ? 'rotate(0deg)' : 'rotate(90deg)';
                }
              });
            }
            
            // Add subfolder button
            div.querySelector('.add-subfolder').addEventListener('click', (e) => {
              e.stopPropagation();
              this.showFolderDialog({
                title: 'New Subfolder',
                placeholder: 'Untitled folder',
                confirmText: 'Create',
                onConfirm: (subfolderName) => {
                  chrome.storage.local.get(['work_folders'], (res) => {
                    const folders = res.work_folders || [];
                    const existingInParent = folders.find(f => f.name === subfolderName && f.parentId === folder.id);
                    if (!existingInParent) {
                      folders.push({
                        id: Date.now().toString(),
                        name: subfolderName,
                        parentId: folder.id,
                        chats: [],
                        createdAt: Date.now()
                      });
                      chrome.storage.local.set({ work_folders: folders }, () => {
                        loadFolders();
                        // Refresh main view if currently viewing the parent folder
                        if (this.currentFolderFilter === folder.id) {
                          this.loadWorkManagerIntoOverlay(overlay, folder.id);
                        }
                        // Expand parent folder after adding subfolder
                        setTimeout(() => {
                          const parentContainer = foldersList.querySelector(`[data-parent="${folder.id}"]`);
                          if (parentContainer) {
                            parentContainer.style.display = 'block';
                            const parentItem = foldersList.querySelector(`[data-folder="${folder.id}"] .expand-icon`);
                            if (parentItem) parentItem.style.transform = 'rotate(90deg)';
                          }
                        }, 50);
                      });
                    } else {
                      // Show error - folder already exists
                      this.showFolderDialog({
                        title: 'Folder Exists',
                        placeholder: '',
                        defaultValue: subfolderName,
                        confirmText: 'Try Again',
                        onConfirm: () => {
                          // Re-trigger the click to try again
                          div.querySelector('.add-subfolder').click();
                        }
                      });
                    }
                  });
                }
              });
            });

            // Delete folder (and all its subfolders)
            div.querySelector('.delete-folder').addEventListener('click', (e) => {
              e.stopPropagation();
              const subfoldersCount = getSubfolders(folder.id).length;
              const title = 'Delete Folder';
              const message = subfoldersCount > 0 
                ? `Are you sure you want to delete "${folder.name}" and its ${subfoldersCount} subfolder(s)? This action cannot be undone.`
                : `Are you sure you want to delete "${folder.name}"? This action cannot be undone.`;
              
              this.showConfirmDialog({
                title: title,
                message: message,
                confirmText: 'Delete',
                onConfirm: () => {
                  chrome.storage.local.get(['work_folders'], (res) => {
                    // Recursively get all descendant folder IDs
                    const getAllDescendantIds = (parentId) => {
                      const children = (res.work_folders || []).filter(f => f.parentId === parentId);
                      let ids = [parentId];
                      children.forEach(child => {
                        ids = ids.concat(getAllDescendantIds(child.id));
                      });
                      return ids;
                    };
                    
                    const idsToDelete = getAllDescendantIds(folder.id);
                    const updatedFolders = (res.work_folders || []).filter(f => !idsToDelete.includes(f.id));
                    
                    chrome.storage.local.set({ work_folders: updatedFolders }, () => {
                      loadFolders();
                      if (idsToDelete.includes(this.currentFolderFilter)) {
                        this.loadWorkManagerIntoOverlay(overlay, null);
                      }
                    });
                  });
                }
              });
            });

            // Rename folder
            div.querySelector('.rename-folder').addEventListener('click', (e) => {
              e.stopPropagation();
              this.showFolderDialog({
                title: 'Rename',
                placeholder: 'New name',
                defaultValue: folder.name,
                confirmText: 'OK',
                onConfirm: (newName) => {
                  chrome.storage.local.get(['work_folders'], (res) => {
                    const folders = res.work_folders || [];
                    const idx = folders.findIndex(f => f.id === folder.id);
                    if (idx !== -1) {
                      folders[idx].name = newName;
                      chrome.storage.local.set({ work_folders: folders }, loadFolders);
                    }
                  });
                }
              });
            });

            foldersList.appendChild(div);
            
            // Render subfolders
            if (hasSubfolders) {
              subfolders.forEach(subfolder => {
                renderFolder(subfolder, depth + 1);
              });
              // Move rendered subfolders into container
              // Actually, we need a different approach - render directly
            }
            
            foldersList.appendChild(subfolderContainer);
            
            // Re-render subfolders into the container
            if (hasSubfolders) {
              subfolders.forEach(subfolder => {
                const subDiv = renderFolderItem(subfolder, depth + 1, subfolderContainer);
              });
            }
          };
          
          // Helper to render a folder item into a specific container
          const renderFolderItem = (folder, depth, container) => {
            const subfolders = getSubfolders(folder.id);
            const hasSubfolders = subfolders.length > 0;
            
            const div = document.createElement('div');
            div.className = 'cgpt-wm-sidebar-item';
            div.setAttribute('data-folder', folder.id);
            div.style.paddingLeft = `${24 + (depth * 16)}px`;
            
            const expandIcon = hasSubfolders ? `
              <button class="cgpt-wm-expand-btn" style="background:none; border:none; cursor:pointer; padding:2px; margin-right:4px; color:inherit; opacity:0.6; display:flex; align-items:center;">
                <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" class="expand-icon">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            ` : `<span style="width:20px; display:inline-block;"></span>`;
            
            div.innerHTML = `
              <div style="display:flex; align-items:center; flex:1; min-width:0;">
                 ${expandIcon}
                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="min-width:18px; width:18px; height:18px;"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                 <span class="folder-name" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-left:8px;">${this.escapeHtml(folder.name)}</span>
              </div>
              <div class="cgpt-wm-sidebar-actions">
                 <button class="cgpt-wm-sidebar-action-btn add-subfolder" title="Add Subfolder">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path><line x1="12" y1="11" x2="12" y2="17"></line><line x1="9" y1="14" x2="15" y2="14"></line></svg>
                 </button>
                 <button class="cgpt-wm-sidebar-action-btn rename-folder" title="Rename">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                 </button>
                 <button class="cgpt-wm-sidebar-action-btn delete-folder" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                 </button>
              </div>
            `;
            
            // Subfolder container
            const subfolderContainer = document.createElement('div');
            subfolderContainer.className = 'cgpt-wm-subfolder-container';
            subfolderContainer.style.display = 'none';
            subfolderContainer.setAttribute('data-parent', folder.id);
            
            // Click handler
            div.addEventListener('click', (e) => {
              if (!e.target.closest('.cgpt-wm-sidebar-actions') && !e.target.closest('.cgpt-wm-expand-btn')) {
                this.loadWorkManagerIntoOverlay(overlay, folder.id);
                sidebar.querySelectorAll('.cgpt-wm-sidebar-item').forEach(i => i.classList.remove('active'));
                div.classList.add('active');
              }
            });
            
            // Expand/Collapse
            const expandBtn = div.querySelector('.cgpt-wm-expand-btn');
            if (expandBtn) {
              expandBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const isExpanded = subfolderContainer.style.display !== 'none';
                subfolderContainer.style.display = isExpanded ? 'none' : 'block';
                const icon = expandBtn.querySelector('.expand-icon');
                if (icon) {
                  icon.style.transform = isExpanded ? 'rotate(0deg)' : 'rotate(90deg)';
                }
              });
            }
            
            // Add subfolder
            div.querySelector('.add-subfolder').addEventListener('click', (e) => {
              e.stopPropagation();
              this.showFolderDialog({
                title: 'New Subfolder',
                placeholder: 'Untitled folder',
                confirmText: 'Create',
                onConfirm: (subfolderName) => {
                  chrome.storage.local.get(['work_folders'], (res) => {
                    const folders = res.work_folders || [];
                    const existingInParent = folders.find(f => f.name === subfolderName && f.parentId === folder.id);
                    if (!existingInParent) {
                      folders.push({
                        id: Date.now().toString(),
                        name: subfolderName,
                        parentId: folder.id,
                        chats: [],
                        createdAt: Date.now()
                      });
                      chrome.storage.local.set({ work_folders: folders }, () => {
                        loadFolders();
                        // Refresh main view if currently viewing the parent folder
                        if (this.currentFolderFilter === folder.id) {
                          this.loadWorkManagerIntoOverlay(overlay, folder.id);
                        }
                      });
                    } else {
                      // Show error notification
                      this.showFolderDialog({
                        title: 'Folder Exists',
                        placeholder: '',
                        defaultValue: subfolderName,
                        confirmText: 'Try Again',
                        onConfirm: () => {
                          div.querySelector('.add-subfolder').click();
                        }
                      });
                    }
                  });
                }
              });
            });
            
            // Delete folder
            div.querySelector('.delete-folder').addEventListener('click', (e) => {
              e.stopPropagation();
              const subfoldersCount = getSubfolders(folder.id).length;
              const title = 'Delete Folder';
              const message = subfoldersCount > 0 
                ? `Are you sure you want to delete "${folder.name}" and its ${subfoldersCount} subfolder(s)? This action cannot be undone.`
                : `Are you sure you want to delete "${folder.name}"? This action cannot be undone.`;
              
              this.showConfirmDialog({
                title: title,
                message: message,
                confirmText: 'Delete',
                onConfirm: () => {
                  chrome.storage.local.get(['work_folders'], (res) => {
                    const getAllDescendantIds = (parentId) => {
                      const children = (res.work_folders || []).filter(f => f.parentId === parentId);
                      let ids = [parentId];
                      children.forEach(child => {
                        ids = ids.concat(getAllDescendantIds(child.id));
                      });
                      return ids;
                    };
                    
                    const idsToDelete = getAllDescendantIds(folder.id);
                    const updatedFolders = (res.work_folders || []).filter(f => !idsToDelete.includes(f.id));
                    
                    chrome.storage.local.set({ work_folders: updatedFolders }, () => {
                      loadFolders();
                      if (idsToDelete.includes(this.currentFolderFilter)) {
                        this.loadWorkManagerIntoOverlay(overlay, null);
                      }
                    });
                  });
                }
              });
            });
            
            // Rename folder
            div.querySelector('.rename-folder').addEventListener('click', (e) => {
              e.stopPropagation();
              this.showFolderDialog({
                title: 'Rename',
                placeholder: 'New name',
                defaultValue: folder.name,
                confirmText: 'OK',
                onConfirm: (newName) => {
                  chrome.storage.local.get(['work_folders'], (res) => {
                    const folders = res.work_folders || [];
                    const idx = folders.findIndex(f => f.id === folder.id);
                    if (idx !== -1) {
                      folders[idx].name = newName;
                      chrome.storage.local.set({ work_folders: folders }, loadFolders);
                    }
                  });
                }
              });
            });
            
            container.appendChild(div);
            container.appendChild(subfolderContainer);
            
            // Render nested subfolders
            if (hasSubfolders) {
              subfolders.forEach(subfolder => {
                renderFolderItem(subfolder, depth + 1, subfolderContainer);
              });
            }
          };
          
          // Render root folders
          rootFolders.forEach(folder => {
            renderFolderItem(folder, 0, foldersList);
          });
        });
      };

      const saveFolder = (parentId = null) => {
        const name = input.value.trim();
        if (name) {
          chrome.storage.local.get(['work_folders'], (res) => {
            const folders = res.work_folders || [];
            // Check if name already exists in same parent level
            const existingInParent = folders.find(f => f.name === name && f.parentId === parentId);
            if (!existingInParent) {
              const newFolderId = Date.now().toString();
              folders.push({
                id: newFolderId,
                name: name,
                parentId: parentId, // null for root folders, folderId for subfolders
                chats: [],
                createdAt: Date.now()
              });
              chrome.storage.local.set({ work_folders: folders }, () => {
                loadFolders();
                resetInput();
                // Refresh the main content view to show the new folder
                this.loadWorkManagerIntoOverlay(overlay, this.currentFolderFilter);
              });
            } else {
              resetInput();
            }
          });
        } else {
          resetInput();
        }
      };

      const resetInput = () => {
        input.value = '';
        createInputDiv.style.display = 'none';
        createBtn.style.display = 'flex';
        sidebar.style.width = '';
        sidebar.querySelectorAll('span, .cgpt-wm-sidebar-label-header').forEach(el => el.style.opacity = '');
      };

      createBtn.addEventListener('click', () => {
        createBtn.style.display = 'none';
        createInputDiv.style.display = 'block';
        sidebar.style.width = '260px';
        sidebar.classList.add('expanded-lock');
        sidebar.querySelectorAll('span, .cgpt-wm-sidebar-label-header').forEach(el => el.style.opacity = '1');
        input.focus();
      });
      cancelBtn.addEventListener('click', () => {
        resetInput();
        sidebar.classList.remove('expanded-lock');
      });
      saveBtn.addEventListener('click', saveFolder);
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveFolder();
        if (e.key === 'Escape') {
          resetInput();
          sidebar.classList.remove('expanded-lock');
        }
      });

      // --- End Sidebar Logic ---

      // Close handlers
      const close = () => {
        overlay.style.opacity = '0';
        content.style.transform = 'scale(0.95)';
        setTimeout(() => overlay.style.display = 'none', 200);
        this.markActive(null);
      };
      header.querySelector('.close-btn').addEventListener('click', close);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
      });

      // Animation
      requestAnimationFrame(() => {
        overlay.style.opacity = '1';
        content.style.transform = 'scale(1)';
      });

      // Inject styles
      if (!document.getElementById('cgpt-work-manager-styles')) {
        const style = document.createElement('style');
        style.id = 'cgpt-work-manager-styles';
        style.textContent = `
          #cgpt-work-manager-overlay { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
          .cgpt-wm-list-container {
            display: block; 
          }
          .cgpt-wm-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
            gap: 20px;
            margin-bottom: 32px;
          }
          .cgpt-wm-section-title {
            font-size: 12px; font-weight: 600; color: #888; margin: 0 0 12px 4px; 
            text-transform: uppercase; letter-spacing: 0.5px;
          }
          .cgpt-wm-folder-card { 
            background: rgba(0,0,0,0.03); border: 1px solid rgba(0,0,0,0.08); 
            border-radius: 12px; padding: 20px; position: relative;
            display: flex; flex-direction: column; min-height: 120px;
            transition: transform 0.2s, box-shadow 0.2s;
            cursor: pointer;
          }
          .cgpt-wm-folder-card:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 12px rgba(0,0,0,0.08);
          }
          .cgpt-wm-folder-header {
            display: flex; align-items: center; gap: 12px; margin-bottom: 12px;
          }
          .cgpt-wm-folder-icon {
            width: 40px; height: 40px; border-radius: 8px;
            background: linear-gradient(135deg, #10a37f 0%, #0d8a6d 100%);
            display: flex; align-items: center; justify-content: center;
            color: #fff;
          }
          .cgpt-wm-folder-icon svg { width: 20px; height: 20px; }
          .cgpt-wm-folder-name {
            font-size: 16px; font-weight: 600; color: var(--navgpt-fg);
          }
          .cgpt-wm-folder-meta { 
            font-size: 12px; color: #888; margin-top: auto;
          }
          .cgpt-wm-folder-actions {
            position: absolute; top: 12px; right: 12px;
            display: flex; gap: 8px; opacity: 0; transition: opacity 0.2s;
          }
          .cgpt-wm-folder-card:hover .cgpt-wm-folder-actions { opacity: 1; }
          .cgpt-wm-folder-actions button { 
            background: none; border: none; cursor: pointer; 
            padding: 6px; border-radius: 4px; display: flex; align-items: center; justify-content: center;
            color: #666; transition: background 0.1s, color 0.1s;
          }
          .cgpt-wm-folder-actions button:hover { background: rgba(0,0,0,0.05); color: #333; }
          .cgpt-wm-folder-actions button.delete:hover { background: rgba(239, 68, 68, 0.1); color: #ef4444; }
          .cgpt-wm-folder-actions button svg { width: 16px; height: 16px; }

          /* Sidebar Styles */
          .cgpt-work-manager-sidebar {
            width: 70px; transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            z-index: 10;
          }
          .cgpt-work-manager-sidebar:hover, .cgpt-work-manager-sidebar.expanded-lock {
            width: 260px;
            box-shadow: 4px 0 24px rgba(0,0,0,0.05);
          }
          .cgpt-wm-sidebar-item {
            display: flex; align-items: center; padding: 12px 24px; cursor: pointer;
            color: inherit; transition: background 0.1s; border-radius: 0 25px 25px 0;
            margin-right: 12px; font-size: 14px; font-weight: 500;
            white-space: nowrap; overflow: hidden;
          }
          .cgpt-wm-sidebar-item:hover { background: rgba(0,0,0,0.05); }
          .cgpt-wm-sidebar-item.active { background: rgba(0,0,0,0.1); color: var(--navgpt-primary, #10a37f); }
          .cgpt-wm-sidebar-item svg { width: 20px; height: 20px; margin-right: 12px; opacity: 0.7; min-width: 20px; }
          
          .cgpt-wm-sidebar-item span { opacity: 0; transition: opacity 0.2s; }
          .cgpt-work-manager-sidebar:hover .cgpt-wm-sidebar-item span,
          .cgpt-work-manager-sidebar.expanded-lock .cgpt-wm-sidebar-item span { opacity: 1; transition-delay: 0.1s; }

          .cgpt-wm-sidebar-label-header {
            padding: 16px 24px 8px; font-size: 11px; font-weight: 600; color: #888; letter-spacing: 0.5px;
            white-space: nowrap; overflow: hidden; opacity: 0; transition: opacity 0.2s;
          }
          .cgpt-work-manager-sidebar:hover .cgpt-wm-sidebar-label-header,
          .cgpt-work-manager-sidebar.expanded-lock .cgpt-wm-sidebar-label-header { opacity: 1; transition-delay: 0.1s; }

          /* Sidebar Item Actions */
          .cgpt-wm-sidebar-actions {
             margin-left: auto; display: none; align-items: center; gap: 4px;
          }
          .cgpt-wm-sidebar-item:hover .cgpt-wm-sidebar-actions { display: flex; }
          .cgpt-wm-sidebar-action-btn {
             background: none; border: none; cursor: pointer; color: inherit; padding: 4px; border-radius: 4px;
             display: flex; align-items: center; justify-content: center; opacity: 0.6;
             transition: background 0.1s, opacity 0.1s;
          }
          .cgpt-wm-sidebar-action-btn:hover { background: rgba(0,0,0,0.1); opacity: 1; }
          .cgpt-wm-sidebar-action-btn svg { width: 14px; height: 14px; margin: 0; min-width: 14px; }

          /* Expand/Collapse Icon */
          .cgpt-wm-expand-btn .expand-icon {
            transition: transform 0.2s ease;
          }
          
          /* Breadcrumb Styles */
          .cgpt-wm-breadcrumb-home:hover,
          .cgpt-wm-breadcrumb-item:hover {
            opacity: 1 !important;
            text-decoration: underline;
          }

          /* Search */
          .cgpt-wm-search {
            width: 100%; position: relative;
          }
          .cgpt-wm-search input {
            width: 100%; padding: 12px 16px 12px 48px;
            border-radius: 8px; border: none;
            background: rgba(0,0,0,0.05);
            font-size: 16px; color: inherit;
            outline: none; transition: background 0.2s, box-shadow 0.2s;
          }
          .cgpt-wm-search input:focus { background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
          .cgpt-wm-search svg {
            position: absolute; left: 16px; top: 50%; transform: translateY(-50%);
            width: 20px; height: 20px; opacity: 0.5; pointer-events: none;
          }

          /* Chat Item in folder - Grid Card Style */
          .cgpt-wm-chats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
            gap: 16px;
          }
          .cgpt-wm-chat-item {
            display: flex; flex-direction: column;
            padding: 16px 18px;
            background: rgba(0,0,0,0.03); border: 1px solid rgba(0,0,0,0.08);
            border-radius: 12px; cursor: pointer;
            transition: transform 0.2s, box-shadow 0.2s, background 0.2s;
            position: relative;
            min-height: 80px;
          }
          .cgpt-wm-chat-item:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 12px rgba(0,0,0,0.1);
            background: rgba(0,0,0,0.05);
          }
          .cgpt-wm-chat-icon {
            width: 36px; height: 36px; border-radius: 8px;
            background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%);
            display: flex; align-items: center; justify-content: center;
            color: #fff; margin-bottom: 12px; flex-shrink: 0;
          }
          .cgpt-wm-chat-icon svg { width: 18px; height: 18px; }
          .cgpt-wm-chat-title {
            font-size: 14px; font-weight: 600; line-height: 1.4;
            margin-bottom: 6px; color: inherit;
            display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
            overflow: hidden;
          }
          .cgpt-wm-chat-meta {
            font-size: 12px; color: #888; margin-top: auto;
          }
          .cgpt-wm-chat-actions { 
            position: absolute; top: 12px; right: 12px;
            display: flex; gap: 4px; opacity: 0; transition: opacity 0.2s;
            background: var(--navgpt-bg, #fff);
            padding: 4px; border-radius: 6px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            border: 1px solid var(--navgpt-border, rgba(0,0,0,0.1));
          }
          .cgpt-wm-chat-item:hover .cgpt-wm-chat-actions { opacity: 1; }
          .cgpt-wm-chat-actions button {
            background: none; border: none; cursor: pointer; padding: 6px;
            color: #666; border-radius: 4px; display: flex; align-items: center; justify-content: center;
            transition: background 0.1s, color 0.1s;
          }
          .cgpt-wm-chat-actions button:hover { background: rgba(0,0,0,0.08); color: #333; }
          .cgpt-wm-chat-actions button svg { width: 14px; height: 14px; }

          /* Empty State */
          .cgpt-wm-empty {
            text-align: center; padding: 60px 20px; color: #888;
          }
          .cgpt-wm-empty svg { width: 64px; height: 64px; margin-bottom: 16px; opacity: 0.5; }
          .cgpt-wm-empty-title { font-size: 18px; font-weight: 600; margin-bottom: 8px; color: var(--navgpt-fg); }
          .cgpt-wm-empty-desc { font-size: 14px; }

          /* Dark mode */
          @media (prefers-color-scheme: dark) {
            .cgpt-work-manager-modal { background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; }
            .close-btn { color: #ececf1 !important; }
            .cgpt-work-manager-modal h2 { color: #ececf1 !important; }
            .cgpt-wm-folder-card { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
            .cgpt-wm-folder-card:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.3); background: rgba(255,255,255,0.08); }
            .cgpt-wm-sidebar-item:hover { background: rgba(255,255,255,0.1); }
            .cgpt-wm-sidebar-item.active { background: rgba(255,255,255,0.15); color: #10a37f; }
            .cgpt-wm-search input { background: rgba(255,255,255,0.1); }
            .cgpt-wm-search input:focus { background: rgba(255,255,255,0.15); box-shadow: none; }
            .cgpt-work-manager-sidebar { border-right-color: #444 !important; }
            .cgpt-work-manager-main > div:first-child { border-bottom-color: #444 !important; }
            .cgpt-wm-chat-item { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
            .cgpt-wm-chat-item:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.3); background: rgba(255,255,255,0.08); }
            .cgpt-wm-chat-actions { background: #2d2d30; border-color: rgba(255,255,255,0.1); }
            .cgpt-wm-chat-actions button:hover { background: rgba(255,255,255,0.1); color: #fff; }
          }
          .dark .cgpt-work-manager-modal, .dark-mode .cgpt-work-manager-modal { 
            background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; 
          }
          .dark .close-btn, .dark-mode .close-btn { color: #ececf1 !important; }
          .dark .cgpt-wm-folder-card, .dark-mode .cgpt-wm-folder-card { 
            background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); 
          }
          .dark .cgpt-wm-folder-card:hover, .dark-mode .cgpt-wm-folder-card:hover {
             box-shadow: 0 4px 12px rgba(0,0,0,0.3); background: rgba(255,255,255,0.08);
          }
          .dark .cgpt-wm-sidebar-item:hover, .dark-mode .cgpt-wm-sidebar-item:hover { background: rgba(255,255,255,0.1); }
          .dark .cgpt-wm-sidebar-item.active, .dark-mode .cgpt-wm-sidebar-item.active { background: rgba(255,255,255,0.15); color: #10a37f; }
          .dark .cgpt-wm-search input, .dark-mode .cgpt-wm-search input { background: rgba(255,255,255,0.1); }
          .dark .cgpt-wm-search input:focus, .dark-mode .cgpt-wm-search input:focus { background: rgba(255,255,255,0.15); box-shadow: none; }
          .dark .cgpt-work-manager-sidebar, .dark-mode .cgpt-work-manager-sidebar { border-right-color: #444 !important; }
          .dark .cgpt-wm-sidebar-action-btn:hover, .dark-mode .cgpt-wm-sidebar-action-btn:hover { background: rgba(255,255,255,0.1); }
        `;
        document.head.appendChild(style);
      }

      loadFolders();
      this.loadWorkManagerIntoOverlay(overlay);
    }

    loadWorkManagerIntoOverlay(overlay, filterFolder = null, searchQuery = '') {
      this.currentFolderFilter = filterFolder;
      const container = overlay.querySelector('.cgpt-wm-list-container');
      const headerTitle = overlay.querySelector('h2');

      chrome.storage.local.get(['work_folders'], (res) => {
        const folders = res.work_folders || [];
        container.innerHTML = '';
        
        // Helper to get subfolders of a folder
        const getSubfolders = (parentId) => folders.filter(f => f.parentId === parentId);
        
        // Helper to get folder path (for breadcrumb)
        const getFolderPath = (folderId) => {
          const path = [];
          let currentId = folderId;
          while (currentId) {
            const folder = folders.find(f => f.id === currentId);
            if (folder) {
              path.unshift({ id: folder.id, name: folder.name });
              currentId = folder.parentId;
            } else {
              break;
            }
          }
          return path;
        };

        if (filterFolder) {
          // Show specific folder content
          const folder = folders.find(f => f.id === filterFolder);
          if (folder) {
            // Build breadcrumb
            const folderPath = getFolderPath(folder.id);
            const breadcrumbHTML = folderPath.map((f, idx) => {
              if (idx === folderPath.length - 1) {
                return `<span style="font-weight:600;">${this.escapeHtml(f.name)}</span>`;
              }
              return `<span class="cgpt-wm-breadcrumb-item" data-folder-id="${f.id}" style="cursor:pointer; opacity:0.7;">${this.escapeHtml(f.name)}</span>`;
            }).join('<span style="margin:0 8px; opacity:0.5;">/</span>');
            
            headerTitle.innerHTML = `
              <span class="cgpt-wm-breadcrumb-home" style="cursor:pointer; opacity:0.7;">Work Manager</span>
              <span style="margin:0 8px; opacity:0.5;">/</span>
              ${breadcrumbHTML}
            `;
            
            // Add breadcrumb click handlers
            headerTitle.querySelector('.cgpt-wm-breadcrumb-home').addEventListener('click', () => {
              this.loadWorkManagerIntoOverlay(overlay, null);
              overlay.querySelector('.cgpt-work-manager-sidebar').querySelectorAll('.cgpt-wm-sidebar-item').forEach(i => i.classList.remove('active'));
              overlay.querySelector('.cgpt-wm-sidebar-item[data-type="folders"]').classList.add('active');
            });
            
            headerTitle.querySelectorAll('.cgpt-wm-breadcrumb-item').forEach(item => {
              item.addEventListener('click', () => {
                const folderId = item.getAttribute('data-folder-id');
                this.loadWorkManagerIntoOverlay(overlay, folderId);
              });
            });
            
            const subfolders = getSubfolders(folder.id);
            const chats = folder.chats || [];
            const filteredSubfolders = searchQuery 
              ? subfolders.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase()))
              : subfolders;
            const filteredChats = searchQuery 
              ? chats.filter(c => c.title.toLowerCase().includes(searchQuery.toLowerCase()))
              : chats;

            // Create header with action buttons
            const actionsBar = document.createElement('div');
            actionsBar.style.cssText = 'display:flex; justify-content:flex-end; margin-bottom:16px; gap:8px;';
            actionsBar.innerHTML = `
              <button class="cgpt-wm-add-subfolder-btn" style="display:flex; align-items:center; gap:6px; padding:8px 14px; border-radius:8px; border:1px solid var(--navgpt-border, rgba(0,0,0,0.1)); background:transparent; color:inherit; cursor:pointer; font-size:13px; font-weight:500;">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path><line x1="12" y1="11" x2="12" y2="17"></line><line x1="9" y1="14" x2="15" y2="14"></line></svg>
                Add Subfolder
              </button>
            `;
            
            actionsBar.querySelector('.cgpt-wm-add-subfolder-btn').addEventListener('click', () => {
              this.showFolderDialog({
                title: 'New Subfolder',
                placeholder: 'Untitled folder',
                confirmText: 'Create',
                onConfirm: (subfolderName) => {
                  chrome.storage.local.get(['work_folders'], (res) => {
                    const folders = res.work_folders || [];
                    const existingInParent = folders.find(f => f.name === subfolderName && f.parentId === folder.id);
                    if (!existingInParent) {
                      folders.push({
                        id: Date.now().toString(),
                        name: subfolderName,
                        parentId: folder.id,
                        chats: [],
                        createdAt: Date.now()
                      });
                      chrome.storage.local.set({ work_folders: folders }, () => {
                        this.loadWorkManagerIntoOverlay(overlay, filterFolder, searchQuery);
                        // Reload sidebar
                        const loadFoldersBtn = overlay._loadFolders;
                        if (loadFoldersBtn) loadFoldersBtn();
                      });
                    } else {
                      // Show error notification
                      this.showFolderDialog({
                        title: 'Folder Exists',
                        placeholder: '',
                        defaultValue: subfolderName,
                        confirmText: 'Try Again',
                        onConfirm: () => {
                          actionsBar.querySelector('.cgpt-wm-add-subfolder-btn').click();
                        }
                      });
                    }
                  });
                }
              });
            });
            
            container.appendChild(actionsBar);

            // Show subfolders if any
            if (filteredSubfolders.length > 0) {
              const subfoldersSection = document.createElement('div');
              subfoldersSection.style.marginBottom = '24px';
              
              const sectionTitle = document.createElement('div');
              sectionTitle.className = 'cgpt-wm-section-title';
              sectionTitle.textContent = 'SUBFOLDERS';
              subfoldersSection.appendChild(sectionTitle);
              
              const subfoldersGrid = document.createElement('div');
              subfoldersGrid.className = 'cgpt-wm-grid';
              
              filteredSubfolders.forEach(subfolder => {
                const subfolderCount = getSubfolders(subfolder.id).length;
                const chatCount = (subfolder.chats || []).length;
                
                const card = document.createElement('div');
                card.className = 'cgpt-wm-folder-card';
                card.innerHTML = `
                  <div class="cgpt-wm-folder-header">
                    <div class="cgpt-wm-folder-icon" style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%);">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                    </div>
                    <div>
                      <div class="cgpt-wm-folder-name">${this.escapeHtml(subfolder.name)}</div>
                      <div class="cgpt-wm-folder-meta">${chatCount} chats${subfolderCount > 0 ? `, ${subfolderCount} subfolders` : ''}</div>
                    </div>
                  </div>
                  <div class="cgpt-wm-folder-actions">
                    <button class="rename" title="Rename">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                    </button>
                    <button class="delete" title="Delete">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                    </button>
                  </div>
                `;

                card.addEventListener('click', (e) => {
                  if (!e.target.closest('.cgpt-wm-folder-actions')) {
                    this.loadWorkManagerIntoOverlay(overlay, subfolder.id);
                  }
                });

                card.querySelector('.rename').addEventListener('click', (e) => {
                  e.stopPropagation();
                  this.showFolderDialog({
                    title: 'Rename',
                    placeholder: 'New name',
                    defaultValue: subfolder.name,
                    confirmText: 'OK',
                    onConfirm: (newName) => {
                      chrome.storage.local.get(['work_folders'], (res) => {
                        const folders = res.work_folders || [];
                        const idx = folders.findIndex(f => f.id === subfolder.id);
                        if (idx !== -1) {
                          folders[idx].name = newName;
                          chrome.storage.local.set({ work_folders: folders }, () => {
                            this.loadWorkManagerIntoOverlay(overlay, filterFolder, searchQuery);
                          });
                        }
                      });
                    }
                  });
                });

                card.querySelector('.delete').addEventListener('click', (e) => {
                  e.stopPropagation();
                  const descendantCount = getSubfolders(subfolder.id).length;
                  const title = 'Delete Folder';
                  const message = descendantCount > 0 
                    ? `Are you sure you want to delete "${subfolder.name}" and its ${descendantCount} subfolder(s)? This action cannot be undone.`
                    : `Are you sure you want to delete "${subfolder.name}"? This action cannot be undone.`;
                  
                  this.showConfirmDialog({
                    title: title,
                    message: message,
                    confirmText: 'Delete',
                    onConfirm: () => {
                      chrome.storage.local.get(['work_folders'], (res) => {
                        const getAllDescendantIds = (parentId) => {
                          const children = (res.work_folders || []).filter(f => f.parentId === parentId);
                          let ids = [parentId];
                          children.forEach(child => {
                            ids = ids.concat(getAllDescendantIds(child.id));
                          });
                          return ids;
                        };
                        
                        const idsToDelete = getAllDescendantIds(subfolder.id);
                        const updatedFolders = (res.work_folders || []).filter(f => !idsToDelete.includes(f.id));
                        
                        chrome.storage.local.set({ work_folders: updatedFolders }, () => {
                          this.loadWorkManagerIntoOverlay(overlay, filterFolder, searchQuery);
                        });
                      });
                    }
                  });
                });

                subfoldersGrid.appendChild(card);
              });
              
              subfoldersSection.appendChild(subfoldersGrid);
              container.appendChild(subfoldersSection);
            }

            // Show chats section
            if (filteredChats.length > 0) {
              const chatsSection = document.createElement('div');
              
              const sectionTitle = document.createElement('div');
              sectionTitle.className = 'cgpt-wm-section-title';
              sectionTitle.textContent = 'CHATS';
              chatsSection.appendChild(sectionTitle);
              
              const chatsGrid = document.createElement('div');
              chatsGrid.className = 'cgpt-wm-chats-grid';
              
              filteredChats.forEach((chat, idx) => {
                const chatDiv = document.createElement('div');
                chatDiv.className = 'cgpt-wm-chat-item';
                
                // Format added date if available
                const addedDate = chat.addedAt ? new Date(chat.addedAt).toLocaleDateString() : '';
                
                chatDiv.innerHTML = `
                  <div class="cgpt-wm-chat-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                    </svg>
                  </div>
                  <div class="cgpt-wm-chat-title">${this.escapeHtml(chat.title)}</div>
                  ${addedDate ? `<div class="cgpt-wm-chat-meta">Added ${addedDate}</div>` : ''}
                  <div class="cgpt-wm-chat-actions">
                    <button class="open-chat" title="Open in new tab">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                    </button>
                    <button class="remove-chat" title="Remove from folder">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                    </button>
                  </div>
                `;

                chatDiv.querySelector('.open-chat').addEventListener('click', (e) => {
                  e.stopPropagation();
                  if (chat.url) window.open(chat.url, '_blank');
                });

                chatDiv.querySelector('.remove-chat').addEventListener('click', (e) => {
                  e.stopPropagation();
                  chrome.storage.local.get(['work_folders'], (res) => {
                    const folders = res.work_folders || [];
                    const folderIdx = folders.findIndex(f => f.id === filterFolder);
                    if (folderIdx !== -1) {
                      folders[folderIdx].chats = folders[folderIdx].chats.filter((_, i) => i !== idx);
                      chrome.storage.local.set({ work_folders: folders }, () => {
                        this.loadWorkManagerIntoOverlay(overlay, filterFolder, searchQuery);
                      });
                    }
                  });
                });

                chatDiv.addEventListener('click', () => {
                  if (chat.url) window.location.href = chat.url;
                });

                chatsGrid.appendChild(chatDiv);
              });
              
              chatsSection.appendChild(chatsGrid);
              container.appendChild(chatsSection);
            }
            
            // Show empty state if no content
            if (filteredSubfolders.length === 0 && filteredChats.length === 0) {
              const empty = document.createElement('div');
              empty.className = 'cgpt-wm-empty';
              empty.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                  <path d="M19 11H5m14 0a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2m14 0V9a2 2 0 0 0-2-2M5 11V9a2 2 0 0 1 2-2m0 0V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2M7 7h10"></path>
                </svg>
                <div class="cgpt-wm-empty-title">This folder is empty</div>
                <div class="cgpt-wm-empty-desc">Add subfolders or <a href="#" class="cgpt-wm-open-chats-link" style="color: var(--navgpt-primary, #10a37f); text-decoration: underline; cursor: pointer;">chats</a> to organize your work</div>
              `;
              
              // Add click handler for the chats link
              empty.querySelector('.cgpt-wm-open-chats-link').addEventListener('click', (e) => {
                e.preventDefault();
                // Close Work Manager overlay
                const wmOverlay = document.getElementById('cgpt-work-manager-overlay');
                if (wmOverlay) {
                  wmOverlay.style.opacity = '0';
                  setTimeout(() => {
                    wmOverlay.style.display = 'none';
                  }, 200);
                }
                // Open All Chats overlay
                this.showAllChatsOverlay();
              });
              
              container.appendChild(empty);
            }
          }
        } else {
          // Show all folders (only root-level folders)
          headerTitle.textContent = 'Work Manager';
          
          // Get only root folders (no parentId)
          const rootFolders = folders.filter(f => !f.parentId);
          const filteredFolders = searchQuery 
            ? rootFolders.filter(f => f.name.toLowerCase().includes(searchQuery.toLowerCase()))
            : rootFolders;

          // Also search for chats across ALL folders when there's a search query
          let matchingChats = [];
          if (searchQuery) {
            const q = searchQuery.toLowerCase();
            folders.forEach(folder => {
              const folderChats = folder.chats || [];
              folderChats.forEach(chat => {
                if (chat.title && chat.title.toLowerCase().includes(q)) {
                  matchingChats.push({
                    ...chat,
                    folderId: folder.id,
                    folderName: folder.name
                  });
                }
              });
            });
          }

          if (filteredFolders.length === 0 && matchingChats.length === 0) {
            const emptyMsg = searchQuery 
              ? 'No folders or chats match your search.'
              : 'No folders yet';
            const emptyDesc = searchQuery
              ? 'Try a different search term.'
              : 'Create a folder to organize your chats';
            container.innerHTML = `
              <div class="cgpt-wm-empty">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                </svg>
                <div class="cgpt-wm-empty-title">${emptyMsg}</div>
                <div class="cgpt-wm-empty-desc">${emptyDesc}</div>
              </div>
            `;
          } else {
            const grid = document.createElement('div');
            grid.className = 'cgpt-wm-grid';

            filteredFolders.forEach(folder => {
              const subfolderCount = getSubfolders(folder.id).length;
              const chatCount = (folder.chats || []).length;
              
              const card = document.createElement('div');
              card.className = 'cgpt-wm-folder-card';
              card.innerHTML = `
                <div class="cgpt-wm-folder-header">
                  <div class="cgpt-wm-folder-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                  </div>
                  <div>
                    <div class="cgpt-wm-folder-name">${this.escapeHtml(folder.name)}</div>
                    <div class="cgpt-wm-folder-meta">${chatCount} chats${subfolderCount > 0 ? `, ${subfolderCount} subfolders` : ''}</div>
                  </div>
                </div>
                <div class="cgpt-wm-folder-actions">
                  <button class="rename" title="Rename">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                  </button>
                  <button class="delete" title="Delete">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                  </button>
                </div>
              `;

              card.addEventListener('click', (e) => {
                if (!e.target.closest('.cgpt-wm-folder-actions')) {
                  this.loadWorkManagerIntoOverlay(overlay, folder.id);
                  // Update sidebar active state
                  const sidebar = overlay.querySelector('.cgpt-work-manager-sidebar');
                  sidebar.querySelectorAll('.cgpt-wm-sidebar-item').forEach(i => i.classList.remove('active'));
                  const folderItem = sidebar.querySelector(`[data-folder="${folder.id}"]`);
                  if (folderItem) folderItem.classList.add('active');
                }
              });

              card.querySelector('.rename').addEventListener('click', (e) => {
                e.stopPropagation();
                this.showFolderDialog({
                  title: 'Rename',
                  placeholder: 'New name',
                  defaultValue: folder.name,
                  confirmText: 'OK',
                  onConfirm: (newName) => {
                    chrome.storage.local.get(['work_folders'], (res) => {
                      const folders = res.work_folders || [];
                      const idx = folders.findIndex(f => f.id === folder.id);
                      if (idx !== -1) {
                        folders[idx].name = newName;
                        chrome.storage.local.set({ work_folders: folders }, () => {
                          this.loadWorkManagerIntoOverlay(overlay, null, searchQuery);
                          // Reload sidebar folders
                          const loadFolders = overlay._loadFolders;
                          if (loadFolders) loadFolders();
                        });
                      }
                    });
                  }
                });
              });

              card.querySelector('.delete').addEventListener('click', (e) => {
                e.stopPropagation();
                const title = 'Delete Folder';
                const message = subfolderCount > 0 
                  ? `Are you sure you want to delete "${folder.name}" and its ${subfolderCount} subfolder(s)? This action cannot be undone.`
                  : `Are you sure you want to delete "${folder.name}"? This action cannot be undone.`;
                
                this.showConfirmDialog({
                  title: title,
                  message: message,
                  confirmText: 'Delete',
                  onConfirm: () => {
                    chrome.storage.local.get(['work_folders'], (res) => {
                      // Recursively get all descendant folder IDs
                      const getAllDescendantIds = (parentId) => {
                        const children = (res.work_folders || []).filter(f => f.parentId === parentId);
                        let ids = [parentId];
                        children.forEach(child => {
                          ids = ids.concat(getAllDescendantIds(child.id));
                        });
                        return ids;
                      };
                      
                      const idsToDelete = getAllDescendantIds(folder.id);
                      const updatedFolders = (res.work_folders || []).filter(f => !idsToDelete.includes(f.id));
                      
                      chrome.storage.local.set({ work_folders: updatedFolders }, () => {
                        this.loadWorkManagerIntoOverlay(overlay, null, searchQuery);
                        // Reload sidebar folders
                        const loadFolders = overlay._loadFolders;
                        if (loadFolders) loadFolders();
                      });
                    });
                  }
                });
              });

              grid.appendChild(card);
            });

            if (filteredFolders.length > 0) {
              container.appendChild(grid);
            }

            // Display matching chats when searching
            if (matchingChats.length > 0) {
              const chatsSection = document.createElement('div');
              chatsSection.style.marginTop = filteredFolders.length > 0 ? '24px' : '0';
              
              const sectionTitle = document.createElement('div');
              sectionTitle.className = 'cgpt-wm-section-title';
              sectionTitle.textContent = 'CHATS';
              chatsSection.appendChild(sectionTitle);
              
              const chatsGrid = document.createElement('div');
              chatsGrid.className = 'cgpt-wm-chats-grid';
              
              matchingChats.forEach((chat) => {
                const chatDiv = document.createElement('div');
                chatDiv.className = 'cgpt-wm-chat-item';
                
                chatDiv.innerHTML = `
                  <div class="cgpt-wm-chat-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                    </svg>
                  </div>
                  <div class="cgpt-wm-chat-title">${this.escapeHtml(chat.title)}</div>
                  <div class="cgpt-wm-chat-meta">In: ${this.escapeHtml(chat.folderName)}</div>
                  <div class="cgpt-wm-chat-actions">
                    <button class="open-chat" title="Open in new tab">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                    </button>
                    <button class="go-to-folder" title="Go to folder">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                    </button>
                  </div>
                `;

                chatDiv.querySelector('.open-chat').addEventListener('click', (e) => {
                  e.stopPropagation();
                  if (chat.url) window.open(chat.url, '_blank');
                });

                chatDiv.querySelector('.go-to-folder').addEventListener('click', (e) => {
                  e.stopPropagation();
                  this.loadWorkManagerIntoOverlay(overlay, chat.folderId);
                  // Update sidebar selection
                  const sidebar = overlay.querySelector('.cgpt-work-manager-sidebar');
                  sidebar.querySelectorAll('.cgpt-wm-sidebar-item').forEach(i => i.classList.remove('active'));
                  const folderItem = sidebar.querySelector(`[data-folder="${chat.folderId}"]`);
                  if (folderItem) folderItem.classList.add('active');
                });

                chatDiv.addEventListener('click', () => {
                  if (chat.url) window.location.href = chat.url;
                });

                chatsGrid.appendChild(chatDiv);
              });
              
              chatsSection.appendChild(chatsGrid);
              container.appendChild(chatsSection);
            }
          }
        }
      });
    }

    // --- All Chats Overlay ---
    showAllChatsOverlay() {
      // Independent styles for All Chats to avoid conflicts
      if (!document.getElementById('cgpt-chats-styles')) {
        const style = document.createElement('style');
        style.id = 'cgpt-chats-styles';
        style.textContent = `
          :root {
            --navgpt-bg: #ffffff;
            --navgpt-fg: #000000;
            --navgpt-border: #e5e5e5;
            --navgpt-surface: rgba(0,0,0,0.03);
            --navgpt-surface-hover: rgba(0,0,0,0.06);
            --navgpt-text-secondary: #888;
            --navgpt-primary: #10a37f;
            --navgpt-overlay-bg: rgba(0,0,0,0.5);
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --navgpt-bg: #202123;
              --navgpt-fg: #ececf1;
              --navgpt-border: rgba(255,255,255,0.1);
              --navgpt-surface: rgba(255,255,255,0.05);
              --navgpt-surface-hover: rgba(255,255,255,0.08);
              --navgpt-text-secondary: #acacbe;
            }
          }
          .dark, .dark-mode {
              --navgpt-bg: #202123;
              --navgpt-fg: #ececf1;
              --navgpt-border: rgba(255,255,255,0.1);
              --navgpt-surface: rgba(255,255,255,0.05);
              --navgpt-surface-hover: rgba(255,255,255,0.08);
              --navgpt-text-secondary: #acacbe;
          }

          #cgpt-all-chats-overlay { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
          
          .cgpt-chats-modal {
            background: var(--navgpt-bg) !important;
            color: var(--navgpt-fg) !important;
            border-color: var(--navgpt-border) !important;
          }
          
          .cgpt-chats-list-container { display: block; }
          .cgpt-chats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
            gap: 16px;
            align-items: start;
            margin-bottom: 32px;
          }
          .cgpt-chats-section-title {
            font-size: 12px; font-weight: 600; color: var(--navgpt-text-secondary); margin: 0 0 12px 4px; 
            text-transform: uppercase; letter-spacing: 0.5px;
            opacity: 0; transition: opacity 0.2s;
            white-space: nowrap; overflow: hidden;
          }
          .cgpt-chats-sidebar:hover .cgpt-chats-section-title {
             opacity: 1; transition-delay: 0.1s;
          }
          .cgpt-chat-item { 
            background: var(--navgpt-surface); 
            border: 1px solid var(--navgpt-border);
            border-radius: 12px; padding: 20px; position: relative;
            display: flex; flex-direction: column; transition: transform 0.2s, box-shadow 0.2s, z-index 0s;
            color: var(--navgpt-fg);
            overflow: visible;
            z-index: 1;
          }
          .cgpt-chat-item.dropdown-active {
            z-index: 9999;
          }
          .cgpt-chat-item:hover {
            transform: translateY(-2px);
            box-shadow: 0 4px 12px rgba(0,0,0,0.08);
            background: var(--navgpt-surface-hover);
          }
          
          .cgpt-chats-sidebar {
            width: 70px; transition: width 0.3s cubic-bezier(0.4, 0, 0.2, 1);
            z-index: 10;
            border-right: 1px solid var(--navgpt-border) !important;
          }
          .cgpt-chats-sidebar:hover {
            width: 260px;
            box-shadow: 4px 0 24px rgba(0,0,0,0.05);
          }
          .cgpt-chats-sidebar-item {
            display: flex; align-items: center; padding: 12px 24px; cursor: pointer;
            color: inherit; transition: background 0.1s; border-radius: 0 25px 25px 0;
            margin-right: 12px; font-size: 14px; font-weight: 500;
            white-space: nowrap; overflow: hidden;
          }
          .cgpt-chats-sidebar-item:hover { background: var(--navgpt-surface); }
          .cgpt-chats-sidebar-item.active { background: var(--navgpt-surface-hover); color: var(--navgpt-primary); }
          .cgpt-chats-sidebar-item svg { width: 20px; height: 20px; opacity: 0.7; min-width: 20px; }
          .cgpt-chats-sidebar-item span { opacity: 0; transition: opacity 0.2s; }
          .cgpt-chats-sidebar:hover .cgpt-chats-sidebar-item span { opacity: 1; transition-delay: 0.1s; }
          
          .cgpt-chats-search { width: 100%; position: relative; }
          .cgpt-chats-search input {
            width: 100%; padding: 12px 16px 12px 48px; border-radius: 8px; border: none;
            background: var(--navgpt-surface); font-size: 16px; color: inherit; outline: none;
          }
          .cgpt-chats-search input:focus {
             background: var(--navgpt-bg);
             box-shadow: 0 0 0 2px var(--navgpt-primary);
          }
          .cgpt-chats-search svg {
            position: absolute; left: 16px; top: 50%; transform: translateY(-50%);
            width: 20px; height: 20px; opacity: 0.5; pointer-events: none;
          }

          /* Chat Actions (Hover) - Matching Saved Notes */
          .cgpt-chat-actions {
            position: absolute; bottom: 12px; right: 12px;
            display: flex; gap: 8px; opacity: 0; transition: opacity 0.2s;
            background: var(--navgpt-bg);
            padding: 4px; border-radius: 8px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            border: 1px solid var(--navgpt-border);
            z-index: 2;
          }
          .cgpt-chat-item:hover .cgpt-chat-actions { opacity: 1; }
          .cgpt-chat-actions button { 
            background: none; border: none; cursor: pointer; 
            padding: 6px; border-radius: 4px; display: flex; align-items: center; justify-content: center;
            color: var(--navgpt-text-secondary); transition: background 0.1s, color 0.1s;
          }
          .cgpt-chat-actions button:hover { background: var(--navgpt-surface-hover); color: var(--navgpt-fg); }
          .cgpt-chat-actions button svg { width: 16px; height: 16px; }

          /* Label Chips */
          .cgpt-chat-label-chip {
            background: rgba(0,0,0,0.05); border-radius: 12px; padding: 2px 8px; font-size: 11px; color: var(--navgpt-text-secondary);
            display: flex; align-items: center; font-weight: 500;
          }
          @media (prefers-color-scheme: dark) {
            .cgpt-chat-label-chip { background: rgba(255,255,255,0.1); color: #ccc; }
          }
          .dark .cgpt-chat-label-chip, .dark-mode .cgpt-chat-label-chip { background: rgba(255,255,255,0.1); color: #ccc; }

          /* Dark Mode Overrides for specific elements if needed */
          @media (prefers-color-scheme: dark) {
             .cgpt-chats-modal { background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; }
            .close-btn { color: #ececf1 !important; }
             .cgpt-chat-item { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
             .cgpt-chat-item:hover { background: rgba(255,255,255,0.08); }
             .cgpt-chats-sidebar { border-right-color: #444 !important; }
             
             .cgpt-chat-actions { background: #2d2d30 !important; border-color: rgba(0,0,0,0.3) !important; box-shadow: 0 2px 8px rgba(0,0,0,0.3) !important; }
             .cgpt-chat-actions button:hover { background: rgba(255,255,255,0.1); color: #fff; }
          }
          .dark .cgpt-chats-modal, .dark-mode .cgpt-chats-modal { background: #202123 !important; color: #ececf1 !important; border-color: rgba(255,255,255,0.1) !important; }
          .dark .close-btn, .dark-mode .close-btn { color: #ececf1 !important; }
          .dark .cgpt-chat-item, .dark-mode .cgpt-chat-item { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.1); }
          .dark .cgpt-chats-sidebar, .dark-mode .cgpt-chats-sidebar { border-right-color: #444 !important; }
          .dark .cgpt-chat-actions, .dark-mode .cgpt-chat-actions { background: #2d2d30 !important; border-color: rgba(0,0,0,0.3) !important; box-shadow: 0 2px 8px rgba(0,0,0,0.3) !important; }
          .dark .cgpt-chat-actions button:hover, .dark-mode .cgpt-chat-actions button:hover { background: rgba(255,255,255,0.1); color: #fff; }

          /* Folder Dropdown */
          .cgpt-chat-folder-dropdown {
            position: absolute;
            top: 100%;
            right: 0;
            margin-top: 8px;
            background: var(--navgpt-bg);
            border: 1px solid var(--navgpt-border);
            border-radius: 8px;
            box-shadow: 0 4px 16px rgba(0,0,0,0.15);
            min-width: 200px;
            max-height: 300px;
            overflow-y: auto;
            z-index: 10000;
            opacity: 0;
            transform: translateY(-4px);
            pointer-events: none;
            transition: opacity 0.15s, transform 0.15s;
          }
          .cgpt-chat-folder-dropdown.visible {
            opacity: 1;
            transform: translateY(0);
            pointer-events: auto;
          }
          .cgpt-folder-dropdown-header {
            padding: 10px 12px;
            font-size: 12px;
            font-weight: 600;
            color: var(--navgpt-text-secondary);
            border-bottom: 1px solid var(--navgpt-border);
            text-transform: uppercase;
            letter-spacing: 0.3px;
          }
          .cgpt-folder-dropdown-item {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 10px 12px;
            cursor: pointer;
            transition: background 0.1s;
            font-size: 14px;
          }
          .cgpt-folder-dropdown-item:hover {
            background: var(--navgpt-surface-hover);
          }
          .cgpt-folder-dropdown-item svg {
            width: 16px;
            height: 16px;
            opacity: 0.7;
          }
          .cgpt-folder-dropdown-item.subfolder {
            padding-left: 28px;
          }
          .cgpt-folder-dropdown-item.added {
            color: var(--navgpt-primary);
          }
          .cgpt-folder-dropdown-item.added svg {
            opacity: 1;
          }
          .cgpt-folder-dropdown-empty {
            padding: 16px 12px;
            text-align: center;
            color: var(--navgpt-text-secondary);
            font-size: 13px;
          }
          @media (prefers-color-scheme: dark) {
            .cgpt-chat-folder-dropdown {
              background: #2d2d30;
              border-color: rgba(255,255,255,0.1);
              box-shadow: 0 4px 16px rgba(0,0,0,0.4);
            }
          }
          .dark .cgpt-chat-folder-dropdown, .dark-mode .cgpt-chat-folder-dropdown {
            background: #2d2d30;
            border-color: rgba(255,255,255,0.1);
            box-shadow: 0 4px 16px rgba(0,0,0,0.4);
          }

          /* Selection Checkbox */
          .cgpt-chat-select {
            position: absolute; top: 12px; left: 12px;
            width: 22px; height: 22px; border-radius: 50%;
            border: 2px solid #ccc; background: rgba(255,255,255,0.95);
            cursor: pointer; z-index: 5;
            display: flex; align-items: center; justify-content: center;
            opacity: 0; transition: opacity 0.2s, background 0.2s, border-color 0.2s;
          }
          .cgpt-chat-item:hover .cgpt-chat-select,
          .cgpt-chat-item.selected .cgpt-chat-select { opacity: 1; }
          .cgpt-chat-item.selected .cgpt-chat-select {
            background: var(--navgpt-primary, #10a37f); border-color: var(--navgpt-primary, #10a37f);
          }
          .cgpt-chat-select svg { width: 14px; height: 14px; color: #fff; display: none; stroke-width: 3; }
          .cgpt-chat-item.selected .cgpt-chat-select svg { display: block; }
          .cgpt-chat-item.selected {
            border-color: var(--navgpt-primary, #10a37f);
            background: rgba(16, 163, 127, 0.05);
          }
          @media (prefers-color-scheme: dark) {
            .cgpt-chat-select { background: rgba(45, 45, 48, 0.95); border-color: #666; }
            .cgpt-chat-item.selected { background: rgba(16, 163, 127, 0.1); }
            .cgpt-chat-item.selected .cgpt-chat-select { background: #10a37f; border-color: #10a37f; }
          }
          .dark .cgpt-chat-select, .dark-mode .cgpt-chat-select { background: rgba(45, 45, 48, 0.95); border-color: #666; }
          .dark .cgpt-chat-item.selected, .dark-mode .cgpt-chat-item.selected { background: rgba(16, 163, 127, 0.1); }
          .dark .cgpt-chat-item.selected .cgpt-chat-select, .dark-mode .cgpt-chat-item.selected .cgpt-chat-select { background: #10a37f; border-color: #10a37f; }

          /* Floating Action Bar for bulk actions */
          .cgpt-chats-fab {
            position: absolute; bottom: 32px; left: 50%; transform: translateX(-50%) translateY(100px);
            background: var(--navgpt-bg, #fff); color: var(--navgpt-fg, #333);
            padding: 8px; border-radius: 30px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.25);
            border: 1px solid var(--navgpt-border, rgba(0,0,0,0.1));
            display: flex; align-items: center; gap: 8px;
            font-weight: 600; font-size: 14px;
            transition: transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s;
            z-index: 10020; opacity: 0; pointer-events: none;
          }
          .cgpt-chats-fab.visible {
            transform: translateX(-50%) translateY(0);
            opacity: 1; pointer-events: auto;
          }
          .cgpt-chats-fab-count {
            padding: 0 12px; font-size: 13px; font-weight: 600;
            white-space: nowrap;
          }
          .cgpt-chats-fab-btn {
            display: flex; align-items: center; gap: 6px;
            padding: 10px 16px; border-radius: 20px; border: none;
            cursor: pointer; font-size: 13px; font-weight: 500;
            transition: background 0.15s, transform 0.1s;
          }
          .cgpt-chats-fab-btn svg { width: 16px; height: 16px; }
          .cgpt-chats-fab-btn.folder-btn {
            background: var(--navgpt-primary, #10a37f); color: #fff;
          }
          .cgpt-chats-fab-btn.folder-btn:hover { background: #0d8a6a; }
          .cgpt-chats-fab-btn.delete-btn {
            background: #dc2626; color: #fff;
          }
          .cgpt-chats-fab-btn.delete-btn:hover { background: #b91c1c; }
          
          /* Folder dropdown for FAB */
          .cgpt-fab-folder-dropdown {
            position: absolute; bottom: 100%; left: 0; right: 0;
            margin-bottom: 12px;
            background: var(--navgpt-bg, #fff);
            border: 1px solid var(--navgpt-border, rgba(0,0,0,0.1));
            border-radius: 12px;
            box-shadow: 0 4px 20px rgba(0,0,0,0.2);
            max-height: 300px; overflow-y: auto;
            opacity: 0; transform: translateY(10px);
            pointer-events: none;
            transition: opacity 0.15s, transform 0.15s;
          }
          .cgpt-fab-folder-dropdown.visible {
            opacity: 1; transform: translateY(0);
            pointer-events: auto;
          }
          .cgpt-fab-folder-dropdown-item {
            display: flex; align-items: center; gap: 10px;
            padding: 12px 16px; cursor: pointer;
            transition: background 0.1s; font-size: 14px;
          }
          .cgpt-fab-folder-dropdown-item:first-child { border-radius: 12px 12px 0 0; }
          .cgpt-fab-folder-dropdown-item:last-child { border-radius: 0 0 12px 12px; }
          .cgpt-fab-folder-dropdown-item:hover { background: var(--navgpt-surface-hover, rgba(0,0,0,0.05)); }
          .cgpt-fab-folder-dropdown-item svg { width: 18px; height: 18px; opacity: 0.7; }
          .cgpt-fab-folder-dropdown-empty {
            padding: 20px; text-align: center; color: var(--navgpt-text-secondary, #888); font-size: 13px;
          }
          @media (prefers-color-scheme: dark) {
            .cgpt-chats-fab { background: #2d2d30; color: #ececf1; border-color: rgba(255,255,255,0.1); }
            .cgpt-fab-folder-dropdown { background: #2d2d30; border-color: rgba(255,255,255,0.1); }
          }
          .dark .cgpt-chats-fab, .dark-mode .cgpt-chats-fab { background: #2d2d30; color: #ececf1; border-color: rgba(255,255,255,0.1); }
          .dark .cgpt-fab-folder-dropdown, .dark-mode .cgpt-fab-folder-dropdown { background: #2d2d30; border-color: rgba(255,255,255,0.1); }
        `;
        document.head.appendChild(style);
      }

      const OVERLAY_ID = 'cgpt-all-chats-overlay';
      let overlay = document.getElementById(OVERLAY_ID);
      
      if (overlay) {
        overlay.style.display = 'flex';
        requestAnimationFrame(() => {
          overlay.style.opacity = '1';
          const content = overlay.querySelector('.cgpt-chats-modal');
          if (content) content.style.transform = 'scale(1)';
        });
        this.loadChatsIntoOverlay(overlay.querySelector('.cgpt-chats-list-container'));
        return;
      }

      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      overlay.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: var(--navgpt-overlay-bg); z-index: 24000;
        display: flex; justify-content: center; align-items: center;
        backdrop-filter: blur(2px); opacity: 0; transition: opacity 0.2s;
      `;

      // Main Modal Content
      const content = document.createElement('div');
      content.className = 'cgpt-chats-modal';
      content.style.cssText = `
        width: 95vw; max-width: 1800px; max-height: 90vh;
        background: var(--navgpt-bg);
        color: var(--navgpt-fg);
        border-radius: 12px;
        box-shadow: 0 10px 30px rgba(0,0,0,0.3);
        display: flex; flex-direction: row;
        overflow: hidden; transform: scale(0.95); transition: transform 0.2s;
        border: 1px solid var(--navgpt-border);
      `;

      // Sidebar
      const sidebar = document.createElement('div');
      sidebar.className = 'cgpt-chats-sidebar';
      sidebar.style.cssText = `
        border-right: 1px solid var(--navgpt-border);
        display: flex; flex-direction: column; padding: 16px 0; background: rgba(0,0,0,0.02);
        overflow-y: auto; overflow-x: hidden;
      `;
      sidebar.innerHTML = `
        <div class="cgpt-chats-sidebar-item active" data-type="all">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
          <span>All Chats</span>
        </div>
        <div class="cgpt-chats-section-title" style="padding:16px 24px 8px;">LABELS</div>
        <div class="cgpt-chats-labels-list"></div>
        <div class="cgpt-chats-sidebar-item create-label-btn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span>Create new label</span>
        </div>
        <div class="cgpt-chats-create-input" style="display:none; padding: 0 16px;">
          <input type="text" placeholder="Enter label name" style="width: 100%; padding: 8px; border-radius: 4px; border: 1px solid var(--navgpt-border); background: transparent; color: inherit;">
          <div style="display:flex; justify-content:flex-end; margin-top:8px; gap:8px;">
             <button class="cancel-label" style="background:none; border:none; cursor:pointer; font-size:12px; opacity:0.7; color:var(--navgpt-fg);">Cancel</button>
             <button class="save-label" style="background:none; border:none; cursor:pointer; font-size:12px; font-weight:600; color:var(--navgpt-fg);">Create</button>
          </div>
        </div>
      `;

      // Main Content Area
      const mainContent = document.createElement('div');
      mainContent.className = 'cgpt-chats-main';
      mainContent.style.cssText = `
        flex: 1; display: flex; flex-direction: column; overflow: hidden;
      `;

      // Header matches Saved Notes (Search, etc.)
      const header = document.createElement('div');
      header.style.cssText = `
        padding: 12px 24px; border-bottom: 1px solid var(--navgpt-border);
        display: grid; grid-template-columns: 200px 1fr 200px; align-items: center; gap: 16px;
        color: var(--navgpt-fg);
      `;
      header.innerHTML = `
        <div style="display:flex; align-items:center; min-width: 0;">
           <h2 style="margin:0; font-size:18px; font-weight:600; white-space:nowrap; color:inherit;">All Chats</h2>
        </div>
        <div class="cgpt-chats-search">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
           <input type="text" placeholder="Search chats...">
        </div>
        <div style="display:flex; justify-content:flex-end;">
            <button class="close-btn" style="background:none; border:none; cursor:pointer; font-size:24px; color:inherit; padding:0 8px; display:flex; align-items:center; justify-content:center; opacity:0.7;">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:24px;height:24px;"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
        </div>
      `;

      // List Container
      const listContainer = document.createElement('div');
      listContainer.className = 'cgpt-chats-list-container';
      listContainer.style.cssText = `
        padding: 24px; overflow-y: auto; flex: 1;
      `;

      // Close handlers
      const close = () => {
        overlay.style.opacity = '0';
        content.style.transform = 'scale(0.95)';
        setTimeout(() => overlay.remove(), 200);
        this.markActive(null);
      };
      header.querySelector('.close-btn').addEventListener('click', close);
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
      });

      // Search Handler
      const searchInput = header.querySelector('input');
      let debounceTimer;
      searchInput.addEventListener('input', (e) => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          this.loadChatsIntoOverlay(listContainer, e.target.value);
        }, 300);
      });

      // Assemble
      mainContent.appendChild(header);
      mainContent.appendChild(listContainer);
      content.appendChild(sidebar);
      content.appendChild(mainContent);
      
      // Floating Action Bar for bulk actions
      const fab = document.createElement('div');
      fab.className = 'cgpt-chats-fab';
      fab.innerHTML = `
        <div class="cgpt-fab-folder-dropdown"></div>
        <span class="cgpt-chats-fab-count">0 selected</span>
        <button class="cgpt-chats-fab-btn folder-btn" title="Add to Folder">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
            <line x1="12" y1="11" x2="12" y2="17"></line>
            <line x1="9" y1="14" x2="15" y2="14"></line>
          </svg>
          Add to Folder
        </button>
        <button class="cgpt-chats-fab-btn delete-btn" title="Delete">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
          Delete
        </button>
      `;
      content.appendChild(fab);
      
      // Store FAB and selected chats for reference
      overlay._fab = fab;
      overlay._selectedChats = [];
      
      const folderDropdown = fab.querySelector('.cgpt-fab-folder-dropdown');
      const folderBtn = fab.querySelector('.folder-btn');
      const deleteBtn = fab.querySelector('.delete-btn');
      
      // Folder button click - show folder dropdown
      folderBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        
        const isVisible = folderDropdown.classList.contains('visible');
        if (isVisible) {
          folderDropdown.classList.remove('visible');
          return;
        }
        
        // Load folders
        chrome.storage.local.get(['work_folders'], (res) => {
          const folders = res.work_folders || [];
          
          if (folders.length === 0) {
            folderDropdown.innerHTML = `
              <div class="cgpt-fab-folder-dropdown-empty">
                No folders yet.<br>Create folders in Work Manager first.
              </div>
            `;
          } else {
            // Build folder list
            const rootFolders = folders.filter(f => !f.parentId);
            const getSubfolders = (parentId) => folders.filter(f => f.parentId === parentId);
            
            let html = '';
            const renderFolders = (folderList, depth = 0) => {
              folderList.forEach(folder => {
                const indent = depth * 16;
                html += `
                  <div class="cgpt-fab-folder-dropdown-item" data-folder-id="${folder.id}" style="padding-left: ${16 + indent}px;">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                    </svg>
                    <span>${this.escapeHtml(folder.name)}</span>
                  </div>
                `;
                const subs = getSubfolders(folder.id);
                if (subs.length > 0) renderFolders(subs, depth + 1);
              });
            };
            
            renderFolders(rootFolders);
            folderDropdown.innerHTML = html;
            
            // Add click handlers
            folderDropdown.querySelectorAll('.cgpt-fab-folder-dropdown-item').forEach(item => {
              item.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const folderId = item.getAttribute('data-folder-id');
                const selectedChats = overlay._selectedChats || [];
                
                if (selectedChats.length === 0) return;
                
                chrome.storage.local.get(['work_folders'], (res) => {
                  const folders = res.work_folders || [];
                  const folderIdx = folders.findIndex(f => f.id === folderId);
                  
                  if (folderIdx !== -1) {
                    if (!folders[folderIdx].chats) folders[folderIdx].chats = [];
                    
                    // Add each selected chat if not already in folder
                    selectedChats.forEach(chat => {
                      const exists = folders[folderIdx].chats.find(c => c.id === chat.id);
                      if (!exists) {
                        folders[folderIdx].chats.push({
                          id: chat.id,
                          title: chat.title,
                          url: `https://chatgpt.com/c/${chat.id}`,
                          addedAt: Date.now()
                        });
                      }
                    });
                    
                    chrome.storage.local.set({ work_folders: folders }, () => {
                      // Clear selection
                      document.querySelectorAll('.cgpt-chat-item.selected').forEach(c => c.classList.remove('selected'));
                      overlay._selectedChats = [];
                      fab.classList.remove('visible');
                      folderDropdown.classList.remove('visible');
                      
                      // Update FAB count
                      fab.querySelector('.cgpt-chats-fab-count').textContent = '0 selected';
                    });
                  }
                });
              });
            });
          }
          
          folderDropdown.classList.add('visible');
        });
      });
      
      // Close folder dropdown when clicking outside
      document.addEventListener('click', (e) => {
        if (!e.target.closest('.cgpt-fab-folder-dropdown') && !e.target.closest('.folder-btn')) {
          folderDropdown.classList.remove('visible');
        }
      });
      
      // Delete button click - show confirmation and delete chats
      deleteBtn.addEventListener('click', () => {
        const selectedChats = overlay._selectedChats || [];
        if (selectedChats.length === 0) return;
        
        this.showConfirmDialog({
          title: 'Delete Chats',
          message: `Are you sure you want to delete ${selectedChats.length} chat${selectedChats.length !== 1 ? 's' : ''}? This will remove them from ChatGPT.`,
          confirmText: 'Delete',
          onConfirm: async () => {
            // Delete chats via ChatGPT API
            try {
              const token = await this.getAccessToken();
              
              for (const chat of selectedChats) {
                try {
                  await fetch(`https://chatgpt.com/backend-api/conversation/${chat.id}`, {
                    method: 'PATCH',
                    headers: {
                      'Authorization': `Bearer ${token}`,
                      'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ is_visible: false })
                  });
                } catch (err) {
                  console.error('Failed to delete chat:', chat.id, err);
                }
              }
              
              // Clear selection
              overlay._selectedChats = [];
              fab.classList.remove('visible');
              
              // Refresh the chats list
              this.loadChatsIntoOverlay(listContainer);
            } catch (err) {
              console.error('Failed to get access token:', err);
            }
          }
        });
      });
      
      overlay.appendChild(content);
      document.body.appendChild(overlay);

      // --- Sidebar Logic (Label Creation) ---
      const labelsList = sidebar.querySelector('.cgpt-chats-labels-list');
      const createBtn = sidebar.querySelector('.create-label-btn');
      const createInputDiv = sidebar.querySelector('.cgpt-chats-create-input');
      const input = createInputDiv.querySelector('input');
      const saveBtn = createInputDiv.querySelector('.save-label');
      const cancelBtn = createInputDiv.querySelector('.cancel-label');

      // Styles for sidebar label header animation (similar to notes)
      // Using existing style block to add rules if not present? 
      // We added 'cgpt-chats-section-title' but we need hover effect for it and span.
      // Assuming 'cgpt-chats-sidebar:hover' styles in css cover basic visibility.

      // Helper Dialog (Local Scope)
      const showCustomDialog = ({ title, message, value, type = 'confirm', confirmText = 'Confirm', confirmColor = 'var(--navgpt-primary)', onConfirm }) => {
          const dOverlay = document.createElement('div');
          dOverlay.style.cssText = `
             position:fixed; top:0; left:0; width:100vw; height:100vh; background:rgba(0,0,0,0.5); z-index:30010;
             display:flex; align-items:center; justify-content:center;
          `;
          const dCard = document.createElement('div');
          dCard.style.cssText = `
             background:var(--navgpt-bg); padding:24px; border-radius:12px; width:400px;
             box-shadow:0 10px 40px rgba(0,0,0,0.3); color:var(--navgpt-fg); border:1px solid var(--navgpt-border);
          `;
          dCard.innerHTML = `
             <h3 style="margin:0 0 16px; font-size:18px; font-weight:600;">${this.escapeHtml(title)}</h3>
             ${message ? `<p style="margin:0 0 24px; opacity:0.8; font-size:14px; line-height:1.5;">${this.escapeHtml(message)}</p>` : ''}
             ${type === 'prompt' ? `<input type="text" value="${this.escapeHtml(value || '')}" style="width:100%; padding:10px; margin-bottom:24px; border-radius:6px; border:1px solid var(--navgpt-border); background:var(--navgpt-surface); color:inherit; outline:none;">` : ''}
             <div style="display:flex; justify-content:flex-end; gap:12px;">
                <button class="d-cancel" style="padding:8px 16px; border-radius:6px; border:1px solid var(--navgpt-border); background:none; cursor:pointer; color:inherit;">Cancel</button>
                <button class="d-confirm" style="padding:8px 16px; border-radius:6px; border:none; background:${confirmColor}; color:white; cursor:pointer; font-weight:500;">${confirmText}</button>
             </div>
          `;
          dOverlay.appendChild(dCard);
          document.body.appendChild(dOverlay);
          
          if (type === 'prompt') dCard.querySelector('input').focus();
          
          dCard.querySelector('.d-cancel').addEventListener('click', () => dOverlay.remove());
          dCard.querySelector('.d-confirm').addEventListener('click', () => {
             const val = type === 'prompt' ? dCard.querySelector('input').value : null;
             dOverlay.remove();
             if (onConfirm) onConfirm(val);
          });
      };

      // Load Labels
      const loadChatLabels = () => {
        chrome.storage.local.get(['saved_chat_labels'], (res) => {
          const labels = res.saved_chat_labels || [];
          labelsList.innerHTML = '';
          labels.forEach(label => {
            const div = document.createElement('div');
            div.className = 'cgpt-chats-sidebar-item';
            div.setAttribute('data-label', label);
            // Absolute positioning for alignment per user request
            div.style.position = 'relative';
            div.innerHTML = `
              <div style="display:flex; align-items:center; flex:1; min-width:0; padding-right: 48px;">
                 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="min-width:20px; width:20px; height:20px; margin-right:12px; opacity:0.7;"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
                 <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${this.escapeHtml(label)}</span>
              </div>
              <div class="cgpt-chats-sidebar-actions" style="position:absolute; right:8px; top:50%; transform:translateY(-50%); display:flex; gap:0; opacity:0; pointer-events:none; transition:opacity 0.2s;">
                 <button class="edit-label" title="Rename" style="background:none; border:none; padding:4px; opacity:0.6; cursor:pointer; color:inherit;"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px;"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg></button>
                 <button class="delete-label" title="Delete" style="background:none; border:none; padding:4px; opacity:0.6; cursor:pointer; color:inherit;"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px;"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg></button>
              </div>
            `;
            
            // Hover logic via JS because styles are inline/messy for actions currently
            div.addEventListener('mouseenter', () => {
                if (sidebar.style.width === '260px' || sidebar.matches(':hover')) {
                     const acts = div.querySelector('.cgpt-chats-sidebar-actions');
                     acts.style.opacity = '1';
                     acts.style.pointerEvents = 'auto';
                }
            });
            div.addEventListener('mouseleave', () => {
                 const acts = div.querySelector('.cgpt-chats-sidebar-actions');
                 acts.style.opacity = '0';
                 acts.style.pointerEvents = 'none';
            });
            
            div.addEventListener('click', (e) => {
                if (e.target.closest('.cgpt-chats-sidebar-actions')) return;
                
                sidebar.querySelectorAll('.cgpt-chats-sidebar-item').forEach(el => el.classList.remove('active'));
                div.classList.add('active');
                this.currentChatFilter = label;
                this.loadChatsIntoOverlay(listContainer);
            });

            // Rename
            div.querySelector('.edit-label').addEventListener('click', (e) => {
               e.stopPropagation();
               showCustomDialog({
                 type: 'prompt', title: 'Rename Label', value: label, confirmText: 'Save',
                 onConfirm: (newName) => {
                     if (newName && newName.trim() && newName.trim() !== label) {
                         const cleanName = newName.trim();
                         chrome.storage.local.get(['saved_chat_labels', 'chat_labels_map'], (store) => {
                             let sl = store.saved_chat_labels || [];
                             let map = store.chat_labels_map || {};
                             
                             if (sl.includes(cleanName)) { alert('Label already exists'); return; }
                             
                             // Update List
                             const idx = sl.indexOf(label);
                             if (idx !== -1) sl[idx] = cleanName;
                             
                             // Update Map
                             Object.keys(map).forEach(cid => {
                                 if (map[cid].includes(label)) {
                                     map[cid] = map[cid].map(l => l === label ? cleanName : l);
                                 }
                             });
                             
                             chrome.storage.local.set({ saved_chat_labels: sl, chat_labels_map: map }, () => {
                                 if (this.currentChatFilter === label) this.currentChatFilter = cleanName;
                                 loadChatLabels();
                                 if (this.currentChatFilter === cleanName) this.loadChatsIntoOverlay(listContainer);
                             });
                         });
                     }
                 }
               });
            });

            // Delete
            div.querySelector('.delete-label').addEventListener('click', (e) => {
               e.stopPropagation();
               showCustomDialog({
                 title: 'Delete Label?', message: `Delete "${label}"? It will be removed from all chats.`, confirmColor: '#ef4444', confirmText: 'Delete',
                 onConfirm: () => {
                     chrome.storage.local.get(['saved_chat_labels', 'chat_labels_map'], (store) => {
                         let sl = store.saved_chat_labels || [];
                         let map = store.chat_labels_map || {};
                         
                         sl = sl.filter(l => l !== label);
                         
                         Object.keys(map).forEach(cid => {
                             if (map[cid].includes(label)) {
                                 map[cid] = map[cid].filter(l => l !== label);
                             }
                         });
                         
                         chrome.storage.local.set({ saved_chat_labels: sl, chat_labels_map: map }, () => {
                             if (this.currentChatFilter === label) {
                                 this.currentChatFilter = null;
                                 this.loadChatsIntoOverlay(listContainer);
                             }
                             loadChatLabels();
                         });
                     });
                 }
               });
            });

            labelsList.appendChild(div);
          });
          
          if (this.currentChatFilter) {
              const active = Array.from(labelsList.children).find(el => el.getAttribute('data-label') === this.currentChatFilter);
              if (active) active.classList.add('active');
          }
        });
      };
      
      // Initial Load
      loadChatLabels();

      // Create Label Interaction
      createBtn.addEventListener('click', () => {
        createBtn.style.display = 'none';
        createInputDiv.style.display = 'block';
        // Sidebar expand lock logic? We can just force width if we want,
        // or rely on user hovering. For better UX, let's keep it expanded.
        sidebar.style.width = '260px'; 
        // We'll need to handle resetting width on cancel/save ideally, or just leave it.
        // Or add a class 'expanded-lock' if we had that CSS for chats.
        // Let's manually set opacity of spans to 1 for now or rely on width.
        sidebar.querySelectorAll('span, .cgpt-chats-section-title').forEach(el => el.style.opacity = '1');
        input.focus();
      });

      const resetInput = () => {
        input.value = '';
        createInputDiv.style.display = 'none';
        createBtn.style.display = 'flex';
        // Reset sidebar style
        sidebar.style.width = '';
        sidebar.querySelectorAll('span, .cgpt-chats-section-title').forEach(el => el.style.opacity = '');
      };

      const saveLabel = () => {
         const name = input.value.trim();
         if (name) {
            chrome.storage.local.get(['saved_chat_labels'], (res) => {
               const labels = res.saved_chat_labels || [];
               if (!labels.includes(name)) {
                  labels.push(name);
                  chrome.storage.local.set({ saved_chat_labels: labels }, () => {
                     loadChatLabels();
                     resetInput();
                  });
               } else {
                  resetInput();
               }
            });
         } else {
            resetInput();
         }
      };

      saveBtn.addEventListener('click', saveLabel);
      cancelBtn.addEventListener('click', resetInput);
      input.addEventListener('keydown', (e) => {
         if (e.key === 'Enter') saveLabel();
         if (e.key === 'Escape') resetInput();
      });

      // Show All Chats Click
      sidebar.querySelector('.cgpt-chats-sidebar-item[data-type="all"]').addEventListener('click', (e) => {
         sidebar.querySelectorAll('.cgpt-chats-sidebar-item').forEach(el => el.classList.remove('active'));
         e.currentTarget.classList.add('active');
         this.currentChatFilter = null;
         this.loadChatsIntoOverlay(listContainer); // Reload all (resets)
      });

      // Scroll Listener for Infinite Loading
      listContainer.addEventListener('scroll', () => {
        if (listContainer.scrollTop + listContainer.clientHeight >= listContainer.scrollHeight - 200) {
           if (this.hasMoreChats && !this.isLoadingChats) {
              this.loadChatsIntoOverlay(listContainer, searchInput.value, true);
           }
        }
      });

      // Animation
      requestAnimationFrame(() => {
        overlay.style.opacity = '1';
        content.style.transform = 'scale(1)';
      });

      // Initial Load Chats
      this.initChatState();
      this.loadChatsIntoOverlay(listContainer);
    }

    initChatState() {
       this.chatOffset = 0;
       this.chatLimit = 20;
       this.isLoadingChats = false;
       this.hasMoreChats = true;
       this.currentChatFilter = null; // Label
    }

    async getAccessToken() {
      try {
        const resp = await fetch('/api/auth/session');
        if (resp.ok) {
           const data = await resp.json();
           return data.accessToken;
        }
      } catch (e) {
         console.warn("[NavGPT] Failed to get session", e);
      }
      return null;
    }

    async fetchConversations(offset = 0, limit = 20) {
       try {
          const token = await this.getAccessToken();
          const headers = { 'Content-Type': 'application/json' };
          if (token) headers['Authorization'] = `Bearer ${token}`;

          const resp = await fetch(`/backend-api/conversations?offset=${offset}&limit=${limit}&order=updated`, { headers });
          if (!resp.ok) throw new Error(`API Error: ${resp.status}`);
          const data = await resp.json();
          return data.items || [];
       } catch (e) {
          console.error("[NavGPT] Failed to fetch conversations", e);
          throw e;
       }
    }

    async loadChatsIntoOverlay(container, searchQuery = '', append = false) {
       if (this.isLoadingChats) return;
       this.isLoadingChats = true;

       if (!append) {
          // Update Header Title based on filter
          const parentOverlay = container.closest('.cgpt-chats-modal') || document.getElementById('cgpt-all-chats-overlay');
          if (parentOverlay) {
             const titleEl = parentOverlay.querySelector('h2');
             if (titleEl) {
                 titleEl.textContent = this.currentChatFilter ? this.currentChatFilter : 'All Chats';
             }
          }

          this.chatOffset = 0;
          this.hasMoreChats = true;
          container.innerHTML = '<div style="text-align:center; padding:40px; color:#888;" class="loading-indicator">Loading chats...</div>';
       } else {
          // Add small loading indicator at bottom if not exists
          let loader = container.querySelector('.loading-more');
          if (!loader) {
             loader = document.createElement('div');
             loader.className = 'loading-more';
             loader.style.cssText = 'text-align:center; padding:20px; color:#888; font-size:12px; grid-column: 1 / -1;';
             loader.innerText = 'Loading more...';
             // If grid exists, append after it or inside? Grid is usually last. 
             // We can append to container.
             container.appendChild(loader);
          }
       }
       
       let chats;
       let labelsMap = {};
       let pinnedIds = [];
       // Load summaries map
       let summariesMap = {};
       let notesMap = {};
       
       try {
         // We might need to fetch MORE than limit if we are filtering, to assume we find some matches?
         // For now, strict pagination.
         const [chatsData, storageData] = await Promise.all([
             this.fetchConversations(this.chatOffset, this.chatLimit),
             new Promise(resolve => chrome.storage.local.get(['chat_labels_map', 'pinned_chat_ids', 'chat_summaries_map', 'chat_notes_map'], resolve))
         ]);
         chats = chatsData;
         labelsMap = storageData.chat_labels_map || {};
         pinnedIds = storageData.pinned_chat_ids || [];
         summariesMap = storageData.chat_summaries_map || {};
         notesMap = storageData.chat_notes_map || {};
       } catch (err) {
         this.isLoadingChats = false;
         if (!append) {
             container.innerHTML = `<div style="text-align:center; padding:40px; color:#ef4444;">
                Failed to load chats.<br><span style="font-size:12px; opacity:0.8;">${this.escapeHtml(err.message)}</span>
                <br><br><button class="retry-btn" style="padding:6px 12px; cursor:pointer;">Retry</button>
             </div>`;
             container.querySelector('.retry-btn').addEventListener('click', () => this.loadChatsIntoOverlay(container, searchQuery, false));
         } else {
             const loader = container.querySelector('.loading-more');
             if (loader) loader.innerText = 'Error loading more chats.';
         }
         return;
       }

       // Remove loading indicators
       const spinner = container.querySelector('.loading-indicator');
       if (spinner) spinner.remove();
       const loader = container.querySelector('.loading-more');
       if (loader) loader.remove();

       if (!chats || chats.length === 0) {
          this.hasMoreChats = false;
          if (!append) container.innerHTML = '<div style="text-align:center; padding:40px; color:#888;">No chats found.</div>';
          this.isLoadingChats = false;
          return;
       }
       
       if (chats.length < this.chatLimit) {
          this.hasMoreChats = false;
       }
       this.chatOffset += chats.length;

       // Filter by Search Query
       if (searchQuery) {
          const q = searchQuery.toLowerCase();
          chats = chats.filter(c => c.title.toLowerCase().includes(q));
       }

       // Filter by Label
       if (this.currentChatFilter) {
          chats = chats.filter(c => {
             const cLabels = labelsMap[c.id] || [];
             return cLabels.includes(this.currentChatFilter);
          });
          
          // If we filtered out everything in this batch but there are more chats, 
          // we should ideally auto-fetch next page. But to avoid infinite loops/complexity,
          // we'll just show what we found or blank/load more button.
          // For truly robust "Show only labeled", we'd need an index of all chats or a different backend endpoint.
       }

       // Helper to get section name
       const getSectionName = (chat) => {
           if (pinnedIds.includes(chat.id)) return 'PINNED';
           
           const ts = chat.update_time || chat.create_time;
           if (!ts) return 'Unknown';
           
           const date = new Date(ts < 10000000000 ? ts * 1000 : ts);
           const now = new Date();
           const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
           const yesterday = new Date(today); 
           yesterday.setDate(yesterday.getDate() - 1);
           const weekAgo = new Date(today);
           weekAgo.setDate(weekAgo.getDate() - 7);
           
           if (date >= today) return 'TODAY';
           if (date >= yesterday) return 'YESTERDAY';
           if (date >= weekAgo) return 'LAST 7 DAYS';
           return 'MORE THAN A WEEK AGO';
       };

       // Section Order for sorting/insertion if needed, though we append mostly
       const sectionOrder = ['PINNED', 'TODAY', 'YESTERDAY', 'PREVIOUS 7 DAYS', 'MORE THAN A WEEK AGO'];

       // Helper to find or create section
       const getOrCreateSection = (sectName) => {
          let sectionId = `cgpt-section-${sectName.replace(/\s+/g, '-')}`;
          let section = container.querySelector(`#${sectionId}`);
          
          if (!section) {
             section = document.createElement('div');
             section.id = sectionId;
             section.className = 'cgpt-chats-section';
             section.style.marginBottom = '32px';
             
             const title = document.createElement('h3');
             title.style.cssText = 'font-size:12px; font-weight:600; color:#888; margin:0 0 12px 4px; text-transform:uppercase; letter-spacing:0.5px;';
             title.textContent = sectName;
             
             const grid = document.createElement('div');
             grid.className = 'cgpt-chats-grid'; // Reusing grid class
             // Ensure grid style is applied if not controlled by CSS class alone (it was blank div before)
             // We can use same class as Saved Notes: cgpt-notes-grid or define one.
             // Let's ensure cgpt-chats-grid matches the grid layout we want.
             grid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:16px; align-items: start;';
             
             section.appendChild(title);
             section.appendChild(grid);
             
             // Simple insertion: append to container. 
             // Since API returns sorted by updated, new sections appearing will naturally be in order (Today -> Yesterday...)
             // Exception is PINNED. Pinned usually appears at top.
             // If we append Pinned later (e.g. paginated), it should be hoisted? 
             // Ideally pinned chats shouldn't rely on pagination if we want them all top, but for now we follow fetching.
             // If we encounter a PINNED item in page 2, we should slot it into top PINNED section.
             if (sectName === 'PINNED') {
                 container.prepend(section);
             } else {
                 container.appendChild(section);
             }
          }
          return section.querySelector('.cgpt-chats-grid');
       };

       if (!this.summaryQueue) this.summaryQueue = [];

       chats.forEach(chat => {
          const sectName = getSectionName(chat);
          const grid = getOrCreateSection(sectName);

          const card = document.createElement('div');
          card.className = 'cgpt-chat-item';
          
          // Chips HTML
          let chipsHtml = '';
          const chatLabels = labelsMap[chat.id] || [];
          if (chatLabels.length > 0) {
              chipsHtml = `<div class="cgpt-chat-chips" style="display:flex; flex-wrap:wrap; gap:6px; margin-top:8px;">` + 
                chatLabels.map(l => `<span class="cgpt-chat-label-chip">${this.escapeHtml(l)}</span>`).join('') +
                `</div>`;
          }


            // Notes
            const chatNotes = notesMap[chat.id] || [];
            let notesHtml = '';
            if (chatNotes.length > 0) {
                notesHtml = `<div class="cgpt-chat-notes" style="margin-top:8px; border-top:1px solid var(--navgpt-border); padding-top:8px;">` +
                   chatNotes.map(n => `<div class="cgpt-chat-note" style="font-size:12px; color:var(--navgpt-fg); margin-bottom:4px; display:flex; gap:6px;"><span style="opacity:0.5;">•</span><span>${this.escapeHtml(n)}</span></div>`).join('') +
                   `</div>`;
            }

          // Check pinned state for icon
          const isPinned = pinnedIds.includes(chat.id);
          const pinIcon = isPinned 
              ? `<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M16 12V4H8v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"></path></svg>`
              : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="17" x2="12" y2="22"></line><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17z"></path></svg>`;


          card.innerHTML = `
             <div class="cgpt-chat-select" title="Select">
               <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
                 <polyline points="20 6 9 17 4 12"></polyline>
               </svg>
             </div>
             <div class="cgpt-chat-content" style="flex:1; margin-bottom:12px; cursor:default;">
               <h3 style="margin:0 0 6px; font-size:16px; font-weight:600; line-height:1.4; color:inherit;">${this.escapeHtml(chat.title || 'New Chat')}</h3>
               ${chipsHtml}
                 <div class="cgpt-chat-notes-container">${notesHtml}</div>
                 <div class="cgpt-chat-note-input" style="display:none; margin-top:8px;">
                    <input type="text" placeholder="Add a note..." style="width:100%; padding:6px; border-radius:4px; border:1px solid var(--navgpt-border); background:var(--navgpt-surface); color:inherit; font-size:12px; outline:none;">
                 </div>
             </div>
             
             <div class="cgpt-chat-actions">
                <button class="action-btn outline" title="Chat overview">
                   <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM9 19H5V5h4v14zm10 0h-8V5h8v14z"></path></svg>
                </button>
                <button class="action-btn note" title="Add Note">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                </button>
                <button class="action-btn label" title="Add label">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>
                </button>
                <button class="action-btn folder" title="Add to folder">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                </button>
                <button class="action-btn open" title="Open Chat">
                   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="7" y1="17" x2="17" y2="7"></line><polyline points="7 7 17 7 17 17"></polyline></svg>
                </button>
                <button class="action-btn pin" title="${isPinned ? 'Unpin' : 'Pin'}">
                   ${pinIcon}
                </button>
                <div class="cgpt-chat-folder-dropdown"></div>
             </div>
          `;
          
          // CSS for hover visibility is handled by .cgpt-chat-item:hover .cgpt-chat-actions (need to ensure this rule exists or add inline style for now)
          // Adding style to style block dynamically if needed, or inline style on chat item.
          // Since we can't easily edit the big style block again without a large replacement, we can add a mouseover listener or just rely on the inline style opacity transition and a mouseenter/leave on the card.
          
          card.addEventListener('mouseenter', () => {
             card.querySelector('.cgpt-chat-actions').style.opacity = '1';
          });
          card.addEventListener('mouseleave', () => {
             card.querySelector('.cgpt-chat-actions').style.opacity = '0';
          });

          // Selection checkbox click handler
          const selectBox = card.querySelector('.cgpt-chat-select');
          selectBox.addEventListener('click', (e) => {
             e.stopPropagation();
             card.classList.toggle('selected');
             
             // Get overlay reference
             const overlay = document.getElementById('cgpt-all-chats-overlay');
             if (!overlay) return;
             
             const selectedChats = overlay._selectedChats || [];
             const fab = overlay._fab;
             
             if (card.classList.contains('selected')) {
                // Add to selected
                if (!selectedChats.find(c => c.id === chat.id)) {
                   selectedChats.push({ id: chat.id, title: chat.title });
                }
             } else {
                // Remove from selected
                const idx = selectedChats.findIndex(c => c.id === chat.id);
                if (idx !== -1) selectedChats.splice(idx, 1);
             }
             
             overlay._selectedChats = selectedChats;
             
             // Update FAB
             if (fab) {
                const fabCount = fab.querySelector('.cgpt-chats-fab-count');
                if (fabCount) {
                  fabCount.textContent = `${selectedChats.length} selected`;
                }
                
                if (selectedChats.length > 0) {
                   fab.classList.add('visible');
                } else {
                   fab.classList.remove('visible');
                }
             }
          });

          // Action Listeners
          card.querySelector('.action-btn.outline').addEventListener('click', (e) => {
             e.stopPropagation();
             this.showChatOutlineInOverlay(chat.id, chat.title);
          });

          card.querySelector('.action-btn.open').addEventListener('click', (e) => {
             e.stopPropagation();
             window.location.href = `https://chatgpt.com/c/${chat.id}`;
          });

          card.querySelector('.action-btn.label').addEventListener('click', (e) => {
             e.stopPropagation();
             // Show label popup
             this.showLabelPopupForChat(e.currentTarget, chat.id);
          });
          
            // Note Interaction
            const noteBtn = card.querySelector('.action-btn.note');
            const noteInputDiv = card.querySelector('.cgpt-chat-note-input');
            const noteInput = noteInputDiv.querySelector('input');
            noteBtn.addEventListener('click', (e) => {
               e.stopPropagation();
               noteInputDiv.style.display = noteInputDiv.style.display === 'none' ? 'block' : 'none';
               if (noteInputDiv.style.display === 'block') noteInput.focus();
            });
            noteInput.addEventListener('click', (e) => e.stopPropagation());
            noteInput.addEventListener('keydown', (e) => {
               if (e.key === 'Enter' && noteInput.value.trim()) {
                  const txt = noteInput.value.trim();
                  // Save
                  chrome.storage.local.get(['chat_notes_map'], (res) => {
                      const map = res.chat_notes_map || {};
                      if (!map[chat.id]) map[chat.id] = [];
                      map[chat.id].push(txt);
                      chrome.storage.local.set({ chat_notes_map: map }, () => {
                          this.loadChatsIntoOverlay(container);
                      });
                  });
               }
            });

          card.querySelector('.action-btn.pin').addEventListener('click', (e) => {
             e.stopPropagation();
             chrome.storage.local.get(['pinned_chat_ids'], (res) => {
                let pins = res.pinned_chat_ids || [];
                if (pins.includes(chat.id)) {
                   pins = pins.filter(pid => pid !== chat.id);
                   // Move to time section immediately? Better to reload.
                } else {
                   pins.push(chat.id);
                }
                chrome.storage.local.set({ pinned_chat_ids: pins }, () => {
                   // Refresh view to re-sort
                   this.currentChatFilter = this.currentChatFilter; // keep filter
                   this.loadChatsIntoOverlay(container);
                });
             });
          });

          // Folder button - Add to Work Manager folder
          const folderBtn = card.querySelector('.action-btn.folder');
          const folderDropdown = card.querySelector('.cgpt-chat-folder-dropdown');
          
          folderBtn.addEventListener('click', (e) => {
             e.stopPropagation();
             
             // Toggle dropdown visibility
             const isVisible = folderDropdown.classList.contains('visible');
             
             // Close all other dropdowns and remove active class from all cards
             document.querySelectorAll('.cgpt-chat-folder-dropdown.visible').forEach(d => {
                d.classList.remove('visible');
             });
             document.querySelectorAll('.cgpt-chat-item.dropdown-active').forEach(c => {
                c.classList.remove('dropdown-active');
             });
             
             if (!isVisible) {
                // Load folders and show dropdown
                chrome.storage.local.get(['work_folders'], (res) => {
                   const folders = res.work_folders || [];
                   
                   if (folders.length === 0) {
                      folderDropdown.innerHTML = `
                         <div class="cgpt-folder-dropdown-header">Add to Folder</div>
                         <div class="cgpt-folder-dropdown-empty">
                            No folders yet.<br>Create folders in Work Manager first.
                         </div>
                      `;
                   } else {
                      // Build folder hierarchy
                      const rootFolders = folders.filter(f => !f.parentId);
                      const getSubfolders = (parentId) => folders.filter(f => f.parentId === parentId);
                      
                      // Check if chat is already in folder
                      const isChatInFolder = (folder) => {
                         return (folder.chats || []).some(c => c.id === chat.id || c.url?.includes(chat.id));
                      };
                      
                      let itemsHtml = `<div class="cgpt-folder-dropdown-header">Add to Folder</div>`;
                      
                      // Recursive function to render folders
                      const renderFolders = (folderList, isSubfolder = false) => {
                         folderList.forEach(folder => {
                            const isAdded = isChatInFolder(folder);
                            const subfolderClass = isSubfolder ? 'subfolder' : '';
                            const addedClass = isAdded ? 'added' : '';
                            const checkIcon = isAdded 
                               ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>`
                               : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`;
                            
                            itemsHtml += `
                               <div class="cgpt-folder-dropdown-item ${subfolderClass} ${addedClass}" data-folder-id="${folder.id}">
                                  ${checkIcon}
                                  <span>${this.escapeHtml(folder.name)}</span>
                               </div>
                            `;
                            
                            // Render subfolders
                            const subs = getSubfolders(folder.id);
                            if (subs.length > 0) {
                               renderFolders(subs, true);
                            }
                         });
                      };
                      
                      renderFolders(rootFolders);
                      folderDropdown.innerHTML = itemsHtml;
                      
                      // Add click handlers for each folder item
                      folderDropdown.querySelectorAll('.cgpt-folder-dropdown-item').forEach(item => {
                         item.addEventListener('click', (ev) => {
                            ev.stopPropagation();
                            const folderId = item.getAttribute('data-folder-id');
                            
                            chrome.storage.local.get(['work_folders'], (res) => {
                               const folders = res.work_folders || [];
                               const folderIdx = folders.findIndex(f => f.id === folderId);
                               
                               if (folderIdx !== -1) {
                                  const folder = folders[folderIdx];
                                  const chatData = {
                                     id: chat.id,
                                     title: chat.title || 'New Chat',
                                     url: `https://chatgpt.com/c/${chat.id}`,
                                     addedAt: Date.now()
                                  };
                                  
                                  // Check if already added
                                  const existingIdx = (folder.chats || []).findIndex(c => c.id === chat.id);
                                  
                                  if (existingIdx === -1) {
                                     // Add chat to folder
                                     if (!folders[folderIdx].chats) folders[folderIdx].chats = [];
                                     folders[folderIdx].chats.push(chatData);
                                     
                                     chrome.storage.local.set({ work_folders: folders }, () => {
                                        // Update UI to show added state
                                        item.classList.add('added');
                                        item.querySelector('svg').outerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
                                        
                                        // Close dropdown after short delay
                                        setTimeout(() => {
                                           folderDropdown.classList.remove('visible');
                                        }, 300);
                                     });
                                  } else {
                                     // Remove chat from folder (toggle behavior)
                                     folders[folderIdx].chats.splice(existingIdx, 1);
                                     
                                     chrome.storage.local.set({ work_folders: folders }, () => {
                                        item.classList.remove('added');
                                        item.querySelector('svg').outerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`;
                                     });
                                  }
                               }
                            });
                         });
                      });
                   }
                   
                   folderDropdown.classList.add('visible');
                   card.classList.add('dropdown-active');
                });
             }
          });
          
          // Close dropdown when clicking outside
          document.addEventListener('click', (e) => {
             if (!e.target.closest('.cgpt-chat-folder-dropdown') && !e.target.closest('.action-btn.folder')) {
                folderDropdown.classList.remove('visible');
                card.classList.remove('dropdown-active');
             }
          }, { once: true });

          grid.appendChild(card);
       });
       
       this.isLoadingChats = false;
       this.processSummaryQueue();
    }

    async processSummaryQueue() {
       if (this.isProcessingQueue) return;
       this.isProcessingQueue = true;

       while (this.summaryQueue.length > 0) {
          const item = this.summaryQueue.shift();
          const el = document.getElementById(item.elId);
          if (!el) continue; // Card might be gone (closed/filtered)

          try {
             const token = await this.getAccessToken();
             const resp = await fetch(`/backend-api/conversation/${item.id}`, {
                 headers: { 'Authorization': `Bearer ${token}` }
             });
             
             if (resp.status === 429) {
                 this.summaryQueue.unshift(item); // Put back
                 await new Promise(r => setTimeout(r, 5000)); // Wait longer
                 continue;
             }

             if (resp.ok) {
                 const data = await resp.json();
                 // Extract last user/assistant message
                 let summary = 'No content';
                 const mapping = data.mapping || {};
                 let currentNode = data.current_node;
                 while (currentNode) {
                    const node = mapping[currentNode];
                    if (node && node.message && node.message.content && node.message.content.parts && node.message.content.parts.length > 0) {
                       const text = node.message.content.parts[0];
                       if (typeof text === 'string' && text.length > 0) {
                          summary = text;
                          break; 
                       }
                    }
                    currentNode = node ? node.parent : null;
                 }
                 
                 // Truncate
                 if (summary.length > 150) summary = summary.substring(0, 150) + '...';
                 
                 // Update UI
                 if (document.getElementById(item.elId)) {
                     const target = document.getElementById(item.elId);
                     target.textContent = summary;
                     target.style.opacity = '1';
                 }

                 // Cache
                 chrome.storage.local.get(['chat_summaries_map'], (res) => {
                     const map = res.chat_summaries_map || {};
                     map[item.id] = summary;
                     chrome.storage.local.set({ chat_summaries_map: map });
                 });
             }
          } catch (e) {
             console.warn('Failed to fetch summary for', item.id, e);
          }
          
          // Rate limit delay
          await new Promise(r => setTimeout(r, 800)); // 800ms delay
       }
       
       this.isProcessingQueue = false;
    }

    showLabelPopupForChat(btn, chatId) {
        // Find the card element to update UI later
        const card = btn.closest('.cgpt-chat-item');
        
        const existing = document.querySelector('.cgpt-label-popup');
        if (existing) existing.remove();

        chrome.storage.local.get(['saved_chat_labels', 'chat_labels_map'], (res) => {
            const allLabels = res.saved_chat_labels || [];
            const map = res.chat_labels_map || {}; // chatId -> [label1, label2]
            const currentLabels = map[chatId] || [];

            const popup = document.createElement('div');
            popup.className = 'cgpt-label-popup';
            popup.style.cssText = `
               position: fixed; background: var(--navgpt-bg); border: 1px solid var(--navgpt-border);
               border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); padding: 8px 0; z-index: 30005; min-width: 180px;
            `;
            
            // Calc position
            const rect = btn.getBoundingClientRect();
            popup.style.top = `${rect.bottom + 8}px`;
            popup.style.left = `${rect.left}px`;

            if (allLabels.length === 0) {
               popup.innerHTML = '<div style="padding:8px 16px; font-size:13px; color:var(--navgpt-text-secondary);">No labels created</div>';
            } else {
               allLabels.forEach(lbl => {
                  const item = document.createElement('div');
                  item.className = 'cgpt-label-popup-item';
                  item.style.cssText = 'padding: 8px 16px; display: flex; align-items: center; cursor: pointer; font-size: 13px; color:var(--navgpt-fg);';
                  const isSelected = currentLabels.includes(lbl);
                  item.innerHTML = `
                     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px;margin-right:8px; opacity:${isSelected ? 1 : 0}; color:var(--navgpt-primary);">
                       <polyline points="20 6 9 17 4 12"></polyline>
                     </svg>
                     ${this.escapeHtml(lbl)}
                  `;
                  
                  item.addEventListener('hover', () => item.style.background = 'var(--navgpt-surface)');
                  
                  item.addEventListener('click', (e) => {
                      e.stopPropagation();
                      // Toggle
                      chrome.storage.local.get(['chat_labels_map'], (r2) => {
                         const m = r2.chat_labels_map || {};
                         let cArgs = m[chatId] || [];
                         if (cArgs.includes(lbl)) cArgs = cArgs.filter(x => x !== lbl);
                         else cArgs.push(lbl);
                         m[chatId] = cArgs;
                         chrome.storage.local.set({ chat_labels_map: m }, () => {
                             // Update Popup State
                             const svg = item.querySelector('svg');
                             if (cArgs.includes(lbl)) svg.style.opacity = '1';
                             else svg.style.opacity = '0';
                             
                             // Update Card UI (Chips)
                             if (card) {
                                 const contentDiv = card.querySelector('.cgpt-chat-content');
                                 // Remove existing chips container if any
                                 const existingChips = contentDiv.querySelector('.cgpt-chat-chips');
                                 if (existingChips) existingChips.remove();
                                 
                                 if (cArgs.length > 0) {
                                     const chipsDiv = document.createElement('div');
                                     chipsDiv.className = 'cgpt-chat-chips';
                                     chipsDiv.style.cssText = 'display:flex; flex-wrap:wrap; gap:4px; margin-top:8px;';
                                     cArgs.forEach(l => {
                                         const chip = document.createElement('span');
                                         chip.style.cssText = 'background:rgba(0,0,0,0.05); color:var(--navgpt-text-secondary); padding:2px 6px; border-radius:4px; font-size:10px; font-weight:500;';
                                         chip.textContent = l;
                                         chipsDiv.appendChild(chip);
                                     });
                                     contentDiv.appendChild(chipsDiv);
                                 }
                             }
                         });
                      });
                  });
                  popup.appendChild(item);
               });
            }
            
            document.body.appendChild(popup);
            
            // Close on click outside
            const closeFn = (e) => {
               if (!popup.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
                  popup.remove();
                  document.removeEventListener('click', closeFn);
               }
            };
            setTimeout(() => document.addEventListener('click', closeFn), 0);
        });
    }

    async showChatOutlineInOverlay(conversationId, title) {
        // Updated selector to target the new CHATS modal
        const overlayContent = document.querySelector('.cgpt-chats-modal');
        if (!overlayContent) return;

        let outlineView = overlayContent.querySelector('.cgpt-chat-outline-view');
        if (!outlineView) {
            outlineView = document.createElement('div');
            outlineView.className = 'cgpt-chat-outline-view';
            outlineView.style.cssText = `
                width: 400px; border-left: 1px solid var(--navgpt-border); background: var(--navgpt-bg);
                display: flex; flex-direction: column; animation: slideInRight 0.2s;
            `;
            // Inject keyframes if needed
            if (!document.getElementById('cgpt-outline-keyframes')) {
                const style = document.createElement('style');
                style.id = 'cgpt-outline-keyframes';
                style.textContent = `@keyframes slideInRight { from { width: 0; opacity: 0; } to { width: 400px; opacity: 1; } }`;
                document.head.appendChild(style);
            }

            overlayContent.appendChild(outlineView);
        }

        // Render skeleton
        outlineView.innerHTML = `
           <div style="padding:16px; border-bottom:1px solid var(--navgpt-border); display:flex; justify-content:space-between; align-items:center;">
              <h3 style="margin:0; font-size:16px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:300px; color:var(--navgpt-fg);">${this.escapeHtml(title)}</h3>
              <button class="close-outline" style="background:none; border:none; cursor:pointer; font-size:20px; color:var(--navgpt-text-secondary);">&times;</button>
           </div>
           <div class="outline-body" style="flex:1; overflow-y:auto; padding:16px; color:var(--navgpt-fg);">
              <div style="text-align:center; color:var(--navgpt-text-secondary); margin-top:40px;">Generating outline...</div>
           </div>
           <div style="padding:16px; border-top:1px solid var(--navgpt-border); text-align:right;">
              <button class="open-chat-btn" style="background:var(--navgpt-primary); color:white; border:none; padding:8px 16px; border-radius:6px; cursor:pointer;">Open Chat</button>
           </div>
        `;
        
        outlineView.querySelector('.close-outline').addEventListener('click', () => {
            outlineView.remove();
        });
        outlineView.querySelector('.open-chat-btn').addEventListener('click', () => {
             window.location.href = `https://chatgpt.com/c/${conversationId}`;
        });

        // Fetch Content
        try {
            const token = await this.getAccessToken();
            const resp = await fetch(`/backend-api/conversation/${conversationId}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (!resp.ok) throw new Error('Failed to load chat');
            const data = await resp.json();
            
            // Generate TOC-style structure
            const mapping = data.mapping;
            let node = mapping[data.current_node];
            const thread = [];
            while (node) {
               thread.unshift(node);
               if (!node.parent) break;
               node = mapping[node.parent];
            }
            
            // Linearize into pairs (Prompt -> Response)
            const groups = [];
            let currentPrompt = null;
            
            thread.forEach(item => {
               const msg = item.message;
               if (!msg || !msg.content || !msg.content.parts) return;
               const role = msg.author.role;
               if (role === 'system') return;
               
               const text = msg.content.parts.join('');
               if (!text) return;

               if (role === 'user') {
                   currentPrompt = text;
               } else if (role === 'assistant') {
                   // Parse headings from assistant response
                   const headings = [];
                   const lines = text.split('\n');
                   lines.forEach((line, idx) => {
                       const match = line.match(/^(#{1,6})\s+(.+)$/);
                       if (match) {
                           headings.push({
                               level: match[1].length,
                               text: match[2].trim(),
                               lineIndex: idx
                           });
                       }
                   });
                   
                   groups.push({
                       prompt: currentPrompt || 'Continued...',
                       headings: headings
                   });
                   currentPrompt = null; // Reset
               }
            });

            const body = outlineView.querySelector('.outline-body');
            body.innerHTML = '';
            
            if (groups.length === 0) {
               body.innerHTML = '<div style="color:var(--navgpt-text-secondary); text-align:center; margin-top:40px;">No outline available.</div>';
               return;
            }

            // Render Groups
            const arrowIcons = {
              right: '<svg width="12" height="12" viewBox="0 0 12 12" style="vertical-align:middle"><polyline points="4,3 8,6 4,9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
              down: '<svg width="12" height="12" viewBox="0 0 12 12" style="vertical-align:middle"><polyline points="3,4 6,8 9,4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
            };

            groups.forEach((group, idx) => {
               // Group Header
               const groupDiv = document.createElement('div');
               groupDiv.className = 'cgpt-toc-group';
               groupDiv.style.cssText = 'margin-bottom: 16px;';
               
               const headerHtml = `
                 <div class="cgpt-toc-header" style="display:flex; align-items:flex-start; cursor:pointer; padding:4px 0;">
                    <span class="icon" style="margin-right:8px; margin-top:2px; color:var(--navgpt-text-secondary);">${arrowIcons.down}</span>
                    <div style="flex:1;">
                       <div style="font-size:12px; font-weight:600; text-transform:uppercase; color:var(--navgpt-text-secondary); margin-bottom:2px;">Prompt ${idx + 1}</div>
                       <div style="font-size:14px; color:var(--navgpt-fg); font-weight:500; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden;">${this.escapeHtml(group.prompt)}</div>
                    </div>
                 </div>
               `;
               
               const contentDiv = document.createElement('div');
               contentDiv.className = 'cgpt-toc-content';
               contentDiv.style.cssText = 'padding-left: 20px; margin-top: 8px;';
               
               // Render Headings Tree
               if (group.headings.length === 0) {
                   contentDiv.innerHTML = '<div style="font-size:13px; color:var(--navgpt-text-secondary); font-style:italic;">No headings</div>';
               } else {
                   group.headings.forEach(h => {
                       const hDiv = document.createElement('div');
                       hDiv.style.cssText = `
                           font-size: 13px; color: var(--navgpt-fg); margin-bottom: 6px; 
                           padding-left: ${(h.level - 1) * 12}px; display: flex; align-items: center;
                       `;
                       hDiv.innerHTML = `<span style="margin-right:6px; opacity:0.6;">#</span> ${this.escapeHtml(h.text)}`;
                       contentDiv.appendChild(hDiv);
                   });
               }

               groupDiv.innerHTML = headerHtml;
               groupDiv.appendChild(contentDiv);
               
               // Toggle Logic
               groupDiv.querySelector('.cgpt-toc-header').addEventListener('click', () => {
                   const isHidden = contentDiv.style.display === 'none';
                   contentDiv.style.display = isHidden ? 'block' : 'none';
                   groupDiv.querySelector('.icon').innerHTML = isHidden ? arrowIcons.down : arrowIcons.right;
               });

               body.appendChild(groupDiv);
            });

        } catch (e) {
            console.error(e);
            outlineView.querySelector('.outline-body').innerHTML = `<div style="color:#ef4444; padding:20px; text-align:center;">Error loading outline.<br><small>${e.message}</small></div>`;
        }
    }
  }



  // Boot
  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      () => new ChatGPTFloatingMenu(),
      { once: true }
    );
  } else {
    new ChatGPTFloatingMenu();
  }
})();
