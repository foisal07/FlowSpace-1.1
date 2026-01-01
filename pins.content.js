// pins.content.js
(() => {
  try { console.log('[Pins] content script boot'); } catch {}
  // load modular bootstrap in Isolated World (Content Script) so it can access chrome.storage
  try {
    if (!window.__NAVGPT_BOOTSTRAPPED) {
      (async () => {
        const src = chrome.runtime.getURL('src/bootstrap.js');
        await import(src);
      })();
    }
  } catch (e) {
    console.error('[Pins] failed to import bootstrap', e);
  }
  return;
  /* ---------- helpers ---------- */
  function getMessageId(el) {
    return (
      el.getAttribute("data-message-id") ||
      (el.id && el.id.startsWith("message-") && el.id) ||
      String((el.innerText || "").length) + "-" + Date.now()
    );
  }

  function renderPinsInNavGPTSidebar() {
    try { console.log('[Pins][debug] renderPinsInNavGPTSidebar:start'); } catch {}
    window.NavGPT_SidebarMode = 'pins';
    if (!window.NavGPTApp || !window.NavGPTApp.sidebarManager) {
      try { console.warn('[Pins][debug] NavGPTApp not ready, falling back to pins panel'); } catch {}
      mountPinsPanel();
      renderSavedTocPreview();
      const p = document.getElementById('cgpt-pins-panel');
      if (p) p.classList.remove('hidden');
      return;
    }

    // Open the unified TOC sidebar
    try { window.NavGPTApp.sidebarManager.open(); } catch {}

    const applyRender = () => {
      const tocTitle = document.getElementById('toc-title');
      const tocContent = document.getElementById('toc-content');
      if (!tocContent) {
        setTimeout(applyRender, 100);
        return;
      }

      if (tocTitle) tocTitle.textContent = 'Pinned message';
      tocContent.innerHTML = `<div class="toc-loading">Loading pinned…</div>`;

      chrome.storage.sync.get({ pinned: [] }, (data) => {
        const last = data.pinned && data.pinned.length ? data.pinned[data.pinned.length - 1] : null;
        if (!last) {
          tocContent.innerHTML = '<div class="toc-empty">No pinned messages yet</div>';
          return;
        }
        const promptText = last.promptSnippet || '(No prompt captured)';
        const assistantText = last.contentText || '';
        tocContent.innerHTML = `
          <div class="cgpt-toc" style="display:flex; flex-direction:column; gap:12px; padding:8px 0;">
            <div class="cgpt-toc-section" style="border-left:3px solid currentColor; padding-left:10px;">
              <h4 style="margin:0 0 6px 0; font-weight:600;">Prompt</h4>
              <div class="cgpt-toc-content" style="white-space:pre-wrap; font-size:0.925rem; line-height:1.4;">${promptText}</div>
            </div>
            <div class="cgpt-toc-section" style="border-left:3px solid currentColor; padding-left:10px;">
              <h4 style="margin:0 0 6px 0; font-weight:600;">Assistant</h4>
              <div class="cgpt-toc-content" style="white-space:pre-wrap; font-size:0.925rem; line-height:1.4;">${assistantText}</div>
            </div>
          </div>
        `;
        try { console.log('[Pins][debug] renderPinsInNavGPTSidebar: rendered'); } catch {}
      });
    };

    // Render immediately or after the DOM is ready
    setTimeout(applyRender, 0);
  }

  // Expose a dedicated opener for the Chat Outline icon (regular TOC)
  window.CGPT_openTOCSidebar = function () {
    try { console.log('[Pins][debug] CGPT_openTOCSidebar'); } catch {}
    window.NavGPT_SidebarMode = 'toc';
    if (window.NavGPTApp && window.NavGPTApp.sidebarManager) {
      try { window.NavGPTApp.sidebarManager.open(); } catch {}
      const setTitleAndRefresh = () => {
        const tocTitle = document.getElementById('toc-title');
        if (tocTitle) tocTitle.textContent = 'Navigate messages';
        try { document.dispatchEvent(new CustomEvent('tocRefreshRequested')); } catch {}
      };
      setTimeout(setTitleAndRefresh, 0);
    } else {
      // If NavGPT isn’t ready yet, try again shortly
      setTimeout(() => window.CGPT_openTOCSidebar(), 200);
    }
  };

  function renderSavedTocPreview() {
    try { console.log('[Pins][debug] renderSavedTocPreview:start'); } catch {}
    const panel = document.getElementById("cgpt-pins-panel");
    if (!panel) return;
    const body = panel.querySelector("#cgpt-pins-body");
    body.innerHTML = `<div class="cgpt-pinned-header">Loading…</div>`;

    chrome.storage.sync.get({ pinned: [] }, (data) => {
      try { console.log('[Pins][debug] storage.pinned length:', (data.pinned || []).length); } catch {}
      const last = data.pinned && data.pinned.length ? data.pinned[data.pinned.length - 1] : null;
      if (!last) {
        body.innerHTML = `<div class=\"cgpt-pinned-header\">No pinned messages yet.</div>`;
        try { console.log('[Pins][debug] renderSavedTocPreview: no last pin'); } catch {}
        return;
      }
      const promptText = (last.promptSnippet || "(No prompt captured)");
      const assistantText = (last.contentText || "");
      body.innerHTML = `
        <div class="cgpt-toc" style="display:flex; flex-direction:column; gap:12px; padding:8px 0;">
          <div class="cgpt-toc-section" style="border-left:3px solid currentColor; padding-left:10px;">
            <h4 style="margin:0 0 6px 0; font-weight:600;">Prompt</h4>
            <div class="cgpt-toc-content" style="white-space:pre-wrap; font-size:0.925rem; line-height:1.4;">${promptText}</div>
          </div>
          <div class="cgpt-toc-section" style="border-left:3px solid currentColor; padding-left:10px;">
            <h4 style="margin:0 0 6px 0; font-weight:600;">Assistant</h4>
            <div class="cgpt-toc-content" style="white-space:pre-wrap; font-size:0.925rem; line-height:1.4;">${assistantText}</div>
          </div>
        </div>
      `;
      try { console.log('[Pins][debug] renderSavedTocPreview: rendered'); } catch {}
    });
  }

  function renderTocPreview() {
    const panel = document.getElementById("cgpt-pins-panel");
    if (!panel) return;
    const body = panel.querySelector("#cgpt-pins-body");
    body.innerHTML = `<div class="cgpt-pinned-header">Loading…</div>`;

    const assistants = document.querySelectorAll(
      "div[data-message-author-role='assistant'], [data-role='assistant'], [data-testid*='assistant']"
    );
    const lastAssistant = assistants[assistants.length - 1] || null;
    if (!lastAssistant) {
      body.innerHTML = `<div class="cgpt-pinned-header">No assistant message found.</div>`;
      return;
    }

    const userEl = findClosestUserBefore(lastAssistant);
    const promptText = cleanText(userEl);
    const assistantText = cleanText(lastAssistant);

    body.innerHTML = `
      <div class="cgpt-toc" style="display:flex; flex-direction:column; gap:12px; padding:8px 0;">
        <div class="cgpt-toc-section" style="border-left:3px solid currentColor; padding-left:10px;">
          <h4 style="margin:0 0 6px 0; font-weight:600;">Prompt</h4>
          <div class="cgpt-toc-content" style="white-space:pre-wrap; font-size:0.925rem; line-height:1.4;">${promptText || "(No prompt captured)"}</div>
        </div>
        <div class="cgpt-toc-section" style="border-left:3px solid currentColor; padding-left:10px;">
          <h4 style="margin:0 0 6px 0; font-weight:600;">Assistant</h4>
          <div class="cgpt-toc-content" style="white-space:pre-wrap; font-size:0.925rem; line-height:1.4;">${assistantText || ""}</div>
        </div>
      </div>
    `;
  }

  function getCurrentChatTitle() {
    const headerTitle = document.querySelector("h1, header h1, main h1");
    if (headerTitle?.textContent?.trim()) return headerTitle.textContent.trim();
    const activeChat = document.querySelector("nav a[aria-current='page'], aside a[aria-current='page']");
    if (activeChat?.textContent?.trim()) return activeChat.textContent.trim();
    return (document.title || "Untitled Chat").replace(" - ChatGPT", "").trim();
  }

  function findClosestUserBefore(assistantEl) {
    const users = document.querySelectorAll(
      '[data-message-author-role="user"], [data-testid*="user"]'
    );
    let best = null;
    users.forEach((u) => {
      if (u.compareDocumentPosition(assistantEl) & Node.DOCUMENT_POSITION_FOLLOWING) best = u;
    });
    return best;
  }

  function snippet(el, max = 200) {
    const t = (el?.innerText || el?.textContent || "").trim().replace(/\s+/g, " ");
    return t.length > max ? t.slice(0, max) + "…" : t;
  }

  function cleanText(el) {
    if (!el) return "";
    const clone = el.cloneNode(true);
    const removeSel = [
      'button',
      '[role="button"]',
      '[data-testid*="toolbar"]',
      '[data-testid*="actions"]',
      '[data-testid*="copy"]',
      '[aria-label*="Copy"]',
      'footer',
      'nav',
      '.cgpt-pin-btn'
    ].join(',');
    clone.querySelectorAll(removeSel).forEach(n => n.remove());
    const txt = (clone.innerText || clone.textContent || "").trim().replace(/\s+/g, ' ');
    return txt;
  }

  function savePin(payload) {
    chrome.runtime.sendMessage({ action: "save_pin", payload });
  }

  /* ---------- action button injection ---------- */
  function ensurePinButtons() {
    const assistants = document.querySelectorAll(
      "div[data-message-author-role='assistant'], [data-role='assistant'], [data-testid*='assistant']"
    );
    try { console.log('[Pins] found assistant nodes:', assistants.length); } catch {}

    assistants.forEach((root, idx) => {
      if (root.querySelector(".cgpt-pin-btn")) return;

      // Try to locate the chat action row (where Copy / 👍 / 👎 / … live)
      let actionRow =
        root.querySelector('[data-testid*="actions"], [data-testid*="toolbar"], footer div:has(button)') ||
        root.querySelector("div:has(button[aria-label*='Copy'])");
      let usedFallback = false;
      if (!actionRow) {
        actionRow = root; // fallback overlay inside root
        usedFallback = true;
      }

      // Build button
      const btn = document.createElement("button");
      btn.className = "cgpt-pin-btn";
      btn.setAttribute("title", "Save note");
      btn.setAttribute("aria-label", "Save note");
      btn.innerHTML = `
        <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="12" y1="18" x2="12" y2="12"></line>
          <line x1="9" y1="15" x2="15" y2="15"></line>
        </svg>
      `;
      // Ensure visible even if CSS not loaded
      btn.style.display = 'inline-flex';

      // Place it as the FIRST icon in the action row
      if (!usedFallback && actionRow) {
        const firstBtn = actionRow.querySelector('button, [role="button"]');
        if (firstBtn) {
          if (firstBtn.parentElement === actionRow) {
            actionRow.insertBefore(btn, firstBtn);
          } else {
            firstBtn.insertAdjacentElement("beforebegin", btn);
          }
        } else {
          actionRow.appendChild(btn);
        }
        try { console.log('[Pins] injected at actionRow head for idx', idx); } catch {}
      } else {
        // Fallback: top-right overlay inside the assistant message block
        btn.classList.add('cgpt-pin-fallback');
        try {
          const cs = root instanceof Element ? getComputedStyle(root) : null;
          if (cs && cs.position === 'static') root.style.position = 'relative';
        } catch {}
        root.appendChild(btn);
        try { console.log('[Pins] injected using top-right fallback for idx', idx); } catch {}
      }

      btn.addEventListener("click", (e) => {
        e.stopPropagation();

        const messageId = getMessageId(root);
        root.setAttribute("data-message-id", messageId); // ensure future deep-links

        // Prompt snippet (closest earlier user message)
        const userEl = findClosestUserBefore(root);
        const promptSnippet = snippet({ innerText: cleanText(userEl), textContent: cleanText(userEl) }, 220);

        const contentText = cleanText(root) || "";
        const chatTitle = getCurrentChatTitle();
        // Construct deep link URL
        const chatUrl = window.location.href.split('#')[0] + '#msg-' + messageId;

        // Save to "Saved Notes" (chrome.storage.local -> saved_notes)
        chrome.storage.local.get({ saved_notes: [] }, (result) => {
            const notes = result.saved_notes;
            
            // Check for duplicates based on text or ID? 
            // For now, let's just add it, or maybe checking if text + chatName match is safer?
            // "Saved Notes" usually allows duplicates but let's try to avoid exact same click spam
            // But user might want to save same text from different context. 
            // I'll just append.
            
            const newNote = {
                id: Date.now().toString(),
                text: contentText,
                chatName: chatTitle,
                url: chatUrl,
                timestamp: new Date().toISOString(),
                labels: [], 
                pinned: false,
                comments: []
            };
            
            notes.unshift(newNote); // Add to top
            
            chrome.storage.local.set({ saved_notes: notes }, () => {
                console.log('[Pins] Saved to notes:', newNote);
                
                // Feedback
                btn.dataset.state = "pinned"; // Keep this for visual feedback or change to "saved" if CSS allows
                
                // Show a toast? The user previously asked for toast on sticky note.
                // Let's reuse the toast logic from floating menu if possible, or inject a simple one.
                const toast = document.createElement('div');
                toast.textContent = 'Saved Notes';
                toast.style.cssText = `
                  position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
                  background: #10a37f; color: white; padding: 12px 24px; border-radius: 8px;
                  z-index: 2147483647; font-size: 14px; font-weight: 500;
                  box-shadow: 0 4px 12px rgba(0,0,0,0.2); animation: fadeInUp 0.3s ease;
                `;
                document.body.appendChild(toast);
                setTimeout(() => toast.remove(), 2000);
            });
        });
      });

      // Toolbars may render only on hover; schedule a retry after hover
      root.addEventListener('mouseenter', () => {
        setTimeout(() => {
          if (!root.querySelector('.cgpt-pin-btn')) ensurePinButtons();
        }, 60);
      }, { once: true, passive: true });
    });
  }

  /* ---------- panel (opened from your floating menu) ---------- */
  function mountPinsPanel() {
    if (document.getElementById("cgpt-pins-panel")) return;
    const panel = document.createElement("div");
    panel.id = "cgpt-pins-panel";
    panel.className = "hidden";
    panel.style.cssText = [
      'position:fixed',
      'top:0',
      'right:0',
      'height:100vh',
      'width:360px',
      'max-width:90vw',
      'background:var(--bg, #111)',
      'color:var(--fg, #eee)',
      'border-left:1px solid rgba(255,255,255,0.08)',
      'box-shadow:-8px 0 24px rgba(0,0,0,0.35)',
      'z-index:2147483647',
      'padding:12px 14px',
      'overflow:auto',
      'box-sizing:border-box'
    ].join(';');
    panel.innerHTML = `
      <div id="cgpt-pins-header">
        <span>Pinned messages</span>
        <div style="display:flex; gap:6px;">
          <button id="cgpt-pins-close" class="cgpt-pin-actions-btn">Close</button>
        </div>
      </div>
      <div id="cgpt-pins-body" role="list"></div>
    `;
    document.body.appendChild(panel);
    try { console.log('[Pins][debug] mountPinsPanel: panel added to DOM'); } catch {}

    panel.querySelector("#cgpt-pins-close").addEventListener("click", () => {
      panel.classList.add("hidden");
    });
  }

  function renderPins() {
    const panel = document.getElementById("cgpt-pins-panel");
    if (!panel) return;
    const body = panel.querySelector("#cgpt-pins-body");
    body.innerHTML = `<div class="cgpt-pinned-header">Loading…</div>`;

    chrome.storage.sync.get({ pinned: [] }, (data) => {
      if (!data.pinned.length) {
        body.innerHTML = `<div class="cgpt-pinned-header">No pinned messages yet.</div>`;
        return;
      }

      body.innerHTML = "";
      data.pinned
        .slice()
        .reverse()
        .forEach((p, i) => {
          const trueIndex = data.pinned.length - 1 - i;
          const item = document.createElement("div");
          item.className = "cgpt-pin-item";
          item.innerHTML = `
            <h4>${p.promptSnippet || "(No prompt captured)"} <span class="cgpt-pinned-pill">Pinned</span></h4>
            <p>${(p.contentText || "").slice(0, 600)}${(p.contentText || "").length > 600 ? "…" : ""}</p>
            <div class="cgpt-pin-meta">
              <span>${p.chatTitle ? `From: ${p.chatTitle}` : ""}</span>
            </div>
            <div class="cgpt-pin-actions">
              <button data-act="open" data-url="${p.chatUrl || ""}" data-mid="${p.messageId}">Open</button>
              <button data-act="copy">Copy</button>
              <button data-act="delete" data-index="${trueIndex}">Delete</button>
            </div>
          `;
          body.appendChild(item);

          // actions
          item.querySelectorAll("button").forEach((b) => {
            b.addEventListener("click", (e) => {
              const act = b.dataset.act;
              if (act === "open" && b.dataset.url) {
                const dest = `${b.dataset.url}#msg-${b.dataset.mid}`;
                window.location.href = dest;
              } else if (act === "copy") {
                navigator.clipboard.writeText(p.contentText || "");
              } else if (act === "delete") {
                chrome.runtime.sendMessage({ action: "delete_pin", index: Number(b.dataset.index) });
              }
            });
          });
        });
    });
  }

  // expose open function so your floating menu’s Pin icon can call it
  window.CGPT_openPinnedPanel = function () {
    renderPinsInNavGPTSidebar();
  };

  // Optional: listen for a custom event from your floating menu
  document.addEventListener("cgpt-open-pins", () => window.CGPT_openPinnedPanel());

  /* ---------- live wiring ---------- */
  const domObs = new MutationObserver(() => ensurePinButtons());
  domObs.observe(document.body, { childList: true, subtree: true });
  ensurePinButtons();
  mountPinsPanel();

  // refresh sidebar when storage changes
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === "pins_updated") {
      if (
        window.NavGPTApp &&
        window.NavGPTApp.sidebarManager &&
        window.NavGPTApp.sidebarManager.isVisible &&
        window.NavGPT_SidebarMode === 'pins'
      ) {
        renderPinsInNavGPTSidebar();
      }
    }
  });
})();
