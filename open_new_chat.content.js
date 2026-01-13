// open-new-chat-from-selection.content.js
(() => {
  const POP_ID = 'cgpt-open-new-chat-pop';
  const TAG = '[OpenNewChat]';

  // Only show popup if selection is inside an assistant message
  function selectionWithinAssistant() {
    const sel = window.getSelection();
    if (!sel) { try { console.log(TAG, 'no selection object'); } catch {} return null; }
    if (sel.rangeCount === 0) { try { console.log(TAG, 'no range in selection'); } catch {} return null; }
    const range = sel.getRangeAt(0);
    const anchor = sel.anchorNode;
    if (!anchor) { try { console.log(TAG, 'no anchor node'); } catch {} return null; }
    // Prefer common ancestor for robust matching
    const common = range.commonAncestorContainer;
    const node = common.nodeType === 1 ? common : common.parentElement;
    const container = node || (anchor.nodeType === 1 ? anchor : anchor.parentElement);
    const assistantRoot = container && container.closest?.(
      [
        "div[data-message-author-role='assistant']",
        "[data-message-author-role='assistant']",
        "[data-role='assistant']",
        "[data-testid*='assistant']",
        "[aria-label*='assistant']",
        "article:has([data-testid*='assistant'])",
      ].join(", ")
    );
    if (!assistantRoot) { try { console.log(TAG, 'selection not in assistant root'); } catch {} return null; }

    const text = sel.toString().trim();
    if (!text) { try { console.log(TAG, 'selection empty text'); } catch {} return null; }
    try { console.log(TAG, 'selection ok', { len: text.length, sample: text.slice(0, 50) }); } catch {}
    return { text, range };
  }

  function ensurePopup() {
    let pop = document.getElementById(POP_ID);
    if (!pop) {
      pop = document.createElement('div');
      pop.id = POP_ID;
      pop.className = 'cgpt-open-new-chat-pop';
      pop.innerHTML = `
        <div class="cgpt-pop-row">
          <button class="cgpt-open-btn" id="cgpt-btn-new-chat" title="In new chat" aria-label="In new chat">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"
                 viewBox="0 0 24 24" fill="none" stroke="currentColor"
                 stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 3h7v7"></path>
              <path d="M10 14L21 3"></path>
              <path d="M21 14v7h-7"></path>
              <path d="M3 10h7V3"></path>
            </svg>
            <span class="cgpt-open-tooltip">In new chat</span>
          </button>
          <div class="cgpt-pop-divider"></div>
          <button class="cgpt-open-btn" id="cgpt-btn-save-note" title="Save note" aria-label="Save note">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
            </svg>
            <span class="cgpt-open-tooltip">Save note</span>
          </button>
        </div>
      `;
      document.body.appendChild(pop);
      // CSS fallback if stylesheet failed to load
      if (!pop.style.position) {
        pop.style.position = 'absolute';
        pop.style.zIndex = '2147483647';
        pop.style.background = '#2a2b32';
        pop.style.color = '#fff';
        pop.style.border = '1px solid rgba(255,255,255,0.15)';
        pop.style.borderRadius = '10px';
        pop.style.boxShadow = '0 8px 24px rgba(0,0,0,0.4)';
        pop.style.padding = '6px';
        pop.style.display = 'none';
      }
    }
    return pop;
  }

  function positionPopup(pop, rect) {
    // Position slightly above and centered on the selection rect
    const pad = 6;
    const top = window.scrollY + rect.top - pop.offsetHeight - pad;
    const left = window.scrollX + rect.left + rect.width / 2 - pop.offsetWidth / 2;
    pop.style.top = `${Math.max(8, top)}px`;
    pop.style.left = `${Math.max(8, left)}px`;
  }

  function showPopup(range) {
    // Prefer first client rect to handle multi-range selections; fallback to overall rect
    let rect = null;
    try {
      const rects = range.getClientRects && range.getClientRects();
      rect = (rects && rects.length > 0) ? rects[0] : range.getBoundingClientRect();
    } catch {}
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      // Fallback: try the anchor/focus node parent element rect
      const sel = window.getSelection();
      const node = sel && (sel.anchorNode || sel.focusNode);
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      if (el && typeof el.getBoundingClientRect === 'function') {
        rect = el.getBoundingClientRect();
      }
    }
    if (!rect || (rect.width === 0 && rect.height === 0)) return hidePopup();

    const pop = ensurePopup();
    // measure once visible
    pop.style.opacity = '0';
    pop.style.pointerEvents = 'none';
    pop.style.display = 'block';

    // Next frame for layout then position
    requestAnimationFrame(() => {
      positionPopup(pop, rect);
      pop.style.opacity = '1';
      pop.style.pointerEvents = 'auto';
      try { console.log(TAG, 'popup shown', { top: pop.style.top, left: pop.style.left }); } catch {}
    });
  }

  function hidePopup() {
    const pop = document.getElementById(POP_ID);
    if (pop) {
      pop.style.display = 'none';
      try { console.log(TAG, 'popup hidden'); } catch {}
    }
  }

  function openNewChatWith(text) {
    // Ask background to open a new tab and seed the prompt
    chrome.runtime?.sendMessage?.({
      action: 'open_new_chat',
      payload: { prompt: text }
    });
  }

  function saveNote(text, btn, range) {
    const note = {
      id: Date.now().toString(),
      text: text,
      timestamp: Date.now(),
      url: window.location.href,
      chatName: document.title.replace(/ - ChatGPT$/, '').replace(/ChatGPT$/, 'New Chat')
    };

    chrome.storage.local.get(['saved_notes'], (result) => {
      const notes = result.saved_notes || [];
      notes.unshift(note); // Add to top
      chrome.storage.local.set({ saved_notes: notes }, () => {
        // Visual feedback
        const tooltip = btn.querySelector('.cgpt-open-tooltip');
        const originalText = tooltip.textContent;
        tooltip.textContent = 'Saved!';
        tooltip.style.opacity = '1'; // Force show
        
        // Highlight the text
        try {
          if (range) {
            const span = document.createElement('span');
            span.className = 'navgpt-saved-highlight';
            span.style.backgroundColor = 'rgba(255, 235, 59, 0.3)';
            span.style.borderBottom = '2px solid #fbc02d';
            span.style.borderRadius = '2px';
            range.surroundContents(span);
            
            // Remove selection to show highlight clearly
            window.getSelection()?.removeAllRanges();
          }
        } catch (e) {
          console.warn(TAG, 'Failed to highlight text', e);
        }
        
        setTimeout(() => {
          hidePopup();
          // Reset tooltip text after hiding
          setTimeout(() => {
            tooltip.textContent = originalText;
            tooltip.style.opacity = '';
          }, 200);
        }, 800);
      });
    });
  }

  // Debounced checker (coalesce rapid events)
  let checkTimer = null;
  function scheduleCheckSelection() {
    if (checkTimer) clearTimeout(checkTimer);
    checkTimer = setTimeout(() => {
      const hit = selectionWithinAssistant();
      if (!hit) return hidePopup();
      showPopup(hit.range);
    }, 30);
  }

  // Wire events to show/hide popup - DISABLED TO PREVENT DUPLICATE MENU
  // document.addEventListener('selectionchange', scheduleCheckSelection);
  // document.addEventListener('mouseup', scheduleCheckSelection);
  // document.addEventListener('keyup', (e) => {
  //   // support keyboard selection (Shift+Arrow), Enter ends selection
  //   if (e.key && (e.key.startsWith('Arrow') || e.key === 'Enter' || e.key === ' ')) {
  //     scheduleCheckSelection();
  //   }
  // });

  // Hide on scroll, click elsewhere, or escape
  window.addEventListener('scroll', hidePopup, { passive: true });
  document.addEventListener('click', (e) => {
    const pop = document.getElementById(POP_ID);
    if (!pop) return;
    if (!pop.contains(e.target)) {
      const sel = window.getSelection();
      if (!sel || !sel.toString()) hidePopup();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hidePopup();
  });

  // Click handler
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('.cgpt-open-btn');
    if (!btn) return;
    const hit = selectionWithinAssistant();
    if (!hit) return;

    e.preventDefault();
    e.stopPropagation();
    const text = hit.text;

    if (btn.id === 'cgpt-btn-new-chat') {
      hidePopup();
      openNewChatWith(text);
    } else if (btn.id === 'cgpt-btn-save-note') {
      saveNote(text, btn, hit.range);
    }
  });

  // --- Persistent Highlighting Logic ---

  // --- Persistent Highlighting Logic ---

  function highlightTextInElement(element, text) {
    let fullText = '';
    const nodeMap = []; // Maps char index in fullText to {node, index}

    function isBlock(node) {
      return ['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'BR', 'TR', 'TD'].includes(node.nodeName);
    }

    function traverse(node) {
      if (node.nodeType === 3) { // Text
        const val = node.nodeValue;
        for (let i = 0; i < val.length; i++) {
          nodeMap.push({ node, index: i });
        }
        fullText += val;
      } else if (node.nodeType === 1) { // Element
        if (node.nodeName === 'BR') {
          fullText += '\n';
          nodeMap.push(null); // Placeholder
        } else if (node.nodeName === 'SCRIPT' || node.nodeName === 'STYLE' || node.classList.contains('navgpt-saved-highlight')) {
          // Skip
        } else {
          // Recurse
          const isBlk = isBlock(node);
          
          for (let i = 0; i < node.childNodes.length; i++) {
            traverse(node.childNodes[i]);
          }
          
          if (isBlk) {
            fullText += '\n';
            nodeMap.push(null);
          }
        }
      }
    }

    traverse(element);

    // 2. Find matches using Regex
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = escapedText.replace(/\s+/g, '\\s+');
    const regex = new RegExp(pattern, 'g');

    let match;
    let found = false;
    while ((match = regex.exec(fullText)) !== null) {
      const startIdx = match.index;
      const length = match[0].length;
      const endIdx = startIdx + length - 1;

      let realStart = startIdx;
      while (realStart <= endIdx && !nodeMap[realStart]) realStart++;
      
      let realEnd = endIdx;
      while (realEnd >= realStart && !nodeMap[realEnd]) realEnd--;

      if (realStart > realEnd) continue;

      const start = nodeMap[realStart];
      const end = nodeMap[realEnd];

      if (!start || !end) continue;

      if (start.node.parentNode.classList.contains('navgpt-saved-highlight')) continue;

      try {
        const range = document.createRange();
        range.setStart(start.node, start.index);
        range.setEnd(end.node, end.index + 1);

        const span = document.createElement('span');
        span.className = 'navgpt-saved-highlight';
        span.style.backgroundColor = 'rgba(255, 235, 59, 0.3)';
        span.style.borderBottom = '2px solid #fbc02d';
        span.style.borderRadius = '2px';
        
        range.surroundContents(span);
        found = true;
        return true; 
      } catch (e) {
        // console.warn(TAG, 'Highlight error', e);
      }
    }
    return found;
  }

  function highlightSavedNotes() {
    const getCurrentUUID = () => {
      const m = window.location.pathname.match(/\/c\/([a-z0-9-]+)/i);
      return m ? m[1] : null;
    };
    const currentUUID = getCurrentUUID();

    chrome.storage.local.get(['saved_notes'], (result) => {
      const notes = result.saved_notes || [];
      
      const relevantNotes = notes.filter(n => {
        if (!n.url) return false;
        const m = n.url.match(/\/c\/([a-z0-9-]+)/i);
        const noteUUID = m ? m[1] : null;
        if (currentUUID && noteUUID) {
          return currentUUID === noteUUID;
        }
        return n.url.includes(window.location.pathname) || window.location.href.includes(n.url);
      });
      
      if (relevantNotes.length === 0) return;

      const contentNodes = document.querySelectorAll('.markdown');
      
      relevantNotes.forEach(note => {
        if (!note.text) return;
        contentNodes.forEach(node => {
          const cleanNode = node.textContent.replace(/\s+/g, ' ');
          const cleanNote = note.text.replace(/\s+/g, ' ');
          if (cleanNode.includes(cleanNote)) {
             highlightTextInElement(node, note.text);
          }
        });
      });
    });
  }


  // Debounced highlighter
  let highlightTimer = null;
  function scheduleHighlight() {
    if (highlightTimer) clearTimeout(highlightTimer);
    highlightTimer = setTimeout(highlightSavedNotes, 500);
  }

  // Listen for storage changes to update highlights
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.saved_notes) {
      scheduleHighlight();
    }
  });

  // In case of re-renders, keep it alive
  const obs = new MutationObserver(() => {
    // noop; popup is appended to body; selectionchange drives it.
    // Also trigger highlighting on DOM changes
    scheduleHighlight();
  });
  obs.observe(document.documentElement, { childList: true, subtree: true });
  
  // Initial highlight
  scheduleHighlight();
})();
