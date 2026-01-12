// ============================================================
// Collapsable Assistant Message Button — DEBUG BUILD
// Adds verbose console logging to trace execution and DOM state.
// Look for logs prefixed with: [CollapseDbg]
// ============================================================
(function () {
  const TAG = "[CollapseDbg]";
  const STORAGE_PREFIX = "cgpt-collapsed:";
  const BTN_CLASS = "cgpt-collapse-btn";
  const CONTAINER_CLASS = "cgpt-collapse-container";
  const HIDDEN_CLASS = "cgpt-collapsed-message";
  const COLLAPSED_WRAP_CLASS = "cgpt-collapsed-wrap";
  const PREVIEW_CLASS = "cgpt-collapse-preview";

  // ---- Boot sanity checks -----------------------------------
  console.log(TAG, "script loaded, readyState:", document.readyState, "url:", location.href);

  // Some sites delay main content; re-check after DOMContentLoaded
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      console.log(TAG, "DOMContentLoaded fired");
      scanAndAttach();
    });
  }

  // ---- Utilities --------------------------------------------
  function getChatScopeKey() {
    // Scope collapsed state per conversation
    const key = location.pathname || "chatgpt";
    // console.log(TAG, "getChatScopeKey ->", key);
    return key;
  }

  function getMessageId(el) {
    const mid = el.getAttribute("data-message-id") || el.getAttribute("data-id") || el.id;
    if (mid) return String(mid);
    const idx = Array.from(el.parentNode?.children || []).indexOf(el);
    const fallback = `auto-${(el.textContent || "").length}-${idx}`;
    return fallback;
  }

  function storageKeyFor(messageId) {
    return `${STORAGE_PREFIX}${getChatScopeKey()}#${messageId}`;
  }

  function isCollapsedStored(messageId) {
    // User requested not to persist collapse state.
    // Always start as expanded (false).
    return false;
  }

  function setCollapsedStored(messageId, collapsed) {
    // User requested not to persist collapse state. Do nothing.
    // console.log(TAG, "collapse state changed (not persisted):", { messageId, collapsed });
  }

  // ---- Core -------------------------------------------------
  function applyCollapse(el, collapsed, container) {
    const messageId = getMessageId(el);
    const parts = Array.from(el.children).filter((c) => c !== container);

    console.log(TAG, "applyCollapse ->", {
      messageId,
      collapsed,
      partsCount: parts.length,
    });

    parts.forEach((child) => {
      if (collapsed) child.classList.add(HIDDEN_CLASS);
      else child.classList.remove(HIDDEN_CLASS);
    });

    // Tag the message element so CSS can target descendants/siblings
    el.classList.toggle(COLLAPSED_WRAP_CLASS, !!collapsed);

    // Handle preview visibility
    const preview = container.querySelector("." + PREVIEW_CLASS);
    if (preview) {
      if (collapsed) {
        // Recompute in case content changed
        preview.textContent = buildPreviewText(el);
        preview.style.display = "block";
      } else {
        preview.style.display = "none";
      }
    }

    // Also hide common bottom controls/icon bars associated with assistant messages
    try {
      const CONTROL_SELECTORS = [
        "[data-testid*='hover-button-group']",
        "[data-testid*='hover-buttons']",
        "[data-testid*='conversation-turn-controls']",
        "[data-testid*='conversation-turn-actions']",
        "[data-testid*='inline-feedback']",
        "[data-testid*='like']",
        "[data-testid*='dislike']",
        "[data-testid*='copy']",
        "button[aria-label*='Copy']",
        "button[aria-label*='Copy code']",
        "button[aria-label*='Share']",
        "[aria-label*='Copy']",
        "[aria-label*='Good']",
        "[aria-label*='Bad']",
      ];

      const hideControls = (root) => {
        CONTROL_SELECTORS.forEach((sel) => {
          root.querySelectorAll(sel).forEach((node) => {
            if (collapsed) node.classList.add(HIDDEN_CLASS);
            else node.classList.remove(HIDDEN_CLASS);
          });
        });
      };

      // Controls inside the message element
      hideControls(el);
      // Sometimes controls are placed in an adjacent container immediately after the message
      if (el.nextElementSibling) hideControls(el.nextElementSibling);
      if (el.nextElementSibling && el.nextElementSibling.nextElementSibling) hideControls(el.nextElementSibling.nextElementSibling);
      // Some UIs place actions in a wrapper alongside messages
      if (el.parentElement) hideControls(el.parentElement);
    } catch (e) {
      console.warn(TAG, "controls hide failed", e);
    }

    const btn = container.querySelector("." + BTN_CLASS);
    if (btn) {
      btn.classList.toggle("collapsed", collapsed);
      btn.setAttribute("aria-pressed", String(collapsed));
      btn.setAttribute("title", collapsed ? "Expand message" : "Collapse message");
      btn.setAttribute("aria-label", collapsed ? "Expand assistant message" : "Collapse assistant message");
      // btn.querySelector("span").textContent = collapsed ? "Expand" : "Collapse";
      console.log(TAG, "button UI updated", { collapsed });
    } else {
      console.warn(TAG, "applyCollapse: button not found in container");
    }

    setCollapsedStored(messageId, collapsed);
  }

  function createButton() {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = BTN_CLASS;
    btn.setAttribute("aria-label", "Collapse assistant message");
    btn.setAttribute("aria-pressed", "false");
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M12 8a1 1 0 0 1 .71.29l6 6a1 1 0 1 1-1.42 1.42L12 10.41l-5.29 5.3a1 1 0 1 1-1.42-1.42l6-6A1 1 0 0 1 12 8z"></path>
      </svg>
    `;
    return btn;
  }

  function createFlowDocButton(el) {
    const btn = document.createElement("button");
    btn.type = "button";
    // Use a distinct class, keep BTN_CLASS for layout but override styles
    btn.className = "cgpt-flow-doc-btn " + BTN_CLASS; 
    btn.setAttribute("aria-label", "Send to Flow Doc");
    btn.setAttribute("title", "Send to Flow Doc");
    
    // Override styles to look more like a standalone icon if needed, 
    // or just rely on the new SVG. User said "not a button" -> implies no text label, maybe specific styling.
    // I will remove the text span.
    // SVG: File with Text Lines
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
        <line x1="16" y1="13" x2="8" y2="13"></line>
        <line x1="16" y1="17" x2="8" y2="17"></line>
        <polyline points="10 9 9 9 8 9"></polyline>
      </svg>
    `;
    // Add specific style to remove padding/bg if they really want just the icon
    // But usually actionable icons have a hover state.
    // I'll leave the class but remove the text, which makes it a square-ish icon button.
    
    btn.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        
        const content = el.cloneNode(true);
        // Clean content?
        // We want to preseve formatting (b, i, pre, code, tables), so we only remove interactive/UI elements.
        // Added 'hr' to removal list as requested.
        content.querySelectorAll("." + CONTAINER_CLASS + ", button, svg, nav, footer, hr, [role='button'], [data-testid*='controls'], [data-testid*='actions']").forEach((n) => n.remove());
        
        let html = content.innerHTML;
        // Strip emojis
        html = html.replace(/([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g, '');

        const cleanContent = content.innerText.replace(/([\u2700-\u27BF]|[\uE000-\uF8FF]|\uD83C[\uDC00-\uDFFF]|\uD83D[\uDC00-\uDFFF]|[\u2011-\u26FF]|\uD83E[\uDD10-\uDDFF])/g, '');
        
        document.dispatchEvent(new CustomEvent('cgpt-send-to-flow-doc', { 
            detail: { 
                text: cleanContent,
                html: html 
            }
        }));
    });
    
    return btn;
  }

  function buildPreviewText(el) {
    try {
      // Clone and strip non-textual or control content for a clean preview
      const clone = el.cloneNode(true);
      // Remove our container and common controls
      clone.querySelectorAll("." + CONTAINER_CLASS + ", [data-testid], button, svg, code, pre").forEach((n) => n.remove());
      const raw = (clone.textContent || "").replace(/\s+/g, " ").trim();
      if (!raw) return "";
      // Prefer first ~18 words up to ~140 chars
      const words = raw.split(" ");
      const snippet = words.slice(0, 18).join(" ");
      const limited = snippet.length > 140 ? snippet.slice(0, 140) : snippet;
      return limited + (raw.length > limited.length ? " …" : "");
    } catch (e) {
      console.warn(TAG, "buildPreviewText failed", e);
      return "…";
    }
  }

  function ensureButtonOn(el) {
    if (!el || !(el instanceof Element)) {
      console.warn(TAG, "ensureButtonOn: invalid element");
      return;
    }

    const existingButton = el.querySelector("." + BTN_CLASS);
    if (existingButton) {
      // If already injected but marked to start expanded, apply expansion now
      if (el.hasAttribute("data-cgpt-should-start-expanded")) {
        const existingContainer = el.querySelector("." + CONTAINER_CLASS);
        if (existingContainer) {
          applyCollapse(el, false, existingContainer);
          el.removeAttribute("data-cgpt-should-start-expanded");
        }
      }
      return;
    }

    // Create container at top of assistant message
    const container = document.createElement("div");
    container.className = CONTAINER_CLASS;

    const button = createButton();
    container.appendChild(button);
    
    const flowBtn = createFlowDocButton(el);
    container.appendChild(flowBtn);
    // Add preview holder (hidden by default)
    const preview = document.createElement("div");
    preview.className = PREVIEW_CLASS;
    preview.style.display = "none";
    preview.textContent = buildPreviewText(el);
    container.appendChild(preview);

    // Insert
    el.insertAdjacentElement("afterbegin", container);
    console.log(TAG, "button inserted for message", getMessageId(el));

    // Initialize collapsed state:
    // - Default to collapsed on load
    // - If element is marked to start expanded, expand it
    const messageId = getMessageId(el);
    // Default to expanded unless user has explicitly collapsed it previously
    const willStartCollapsed = isCollapsedStored(messageId);
    applyCollapse(el, willStartCollapsed, container);
    
    // Clean up attribute if it exists (though we aren't setting it anymore)
    if (el.hasAttribute("data-cgpt-should-start-expanded")) {
      el.removeAttribute("data-cgpt-should-start-expanded");
    }

    // Click handler
    button.addEventListener("click", (e) => {
      e.stopPropagation();
      const willCollapse = !button.classList.contains("collapsed");
      console.log(TAG, "button clicked -> toggling", { messageId, willCollapse });
      applyCollapse(el, willCollapse, container);
    });
  }

  function selectAssistantNodes() {
    const nodes = document.querySelectorAll(
      "div[data-message-author-role='assistant'], [data-role='assistant'], [data-testid*='assistant']"
    );
    return nodes;
  }

  function scanAndAttach() {
    const nodes = selectAssistantNodes();
    console.log(TAG, "scanAndAttach: assistant nodes found:", nodes.length);

    // Mark the last three assistant messages to start expanded on first render
    // Respect user action and stored state: do not mark if currently collapsed or stored as collapsed
    // Previously we forced the last 3 messages to expand.
    // Now that default is expanded, we don't need this logic.
    /*
    if (nodes.length > 0) {
      const count = Math.min(3, nodes.length);
      for (let i = nodes.length - count; i < nodes.length; i++) {
        // ...
      }
    }
    */

    nodes.forEach((el, i) => {
      // Show a small sample of each node so we know which ones we’re touching
      if (i < 3) {
        const sample = (el.textContent || "").trim().slice(0, 60);
        console.log(TAG, `node[${i}] id=${getMessageId(el)} sample=`, sample);
      }
      ensureButtonOn(el);
    });

    if (nodes.length === 0) {
      // Helpful hints if nothing is found
      console.warn(
        TAG,
        "No assistant nodes found. The site may have changed DOM structure, or content hasn't rendered yet."
      );
    }
  }

  // ---- Observers / Re-render handling -----------------------
  let debouncedTimer = null;
  const observer = new MutationObserver((muts) => {
    // Avoid log spam: debounce re-scan
    if (debouncedTimer) clearTimeout(debouncedTimer);
    debouncedTimer = setTimeout(() => {
      console.log(TAG, "MutationObserver triggered, re-scanning…", { mutations: muts.length });
      scanAndAttach();
    }, 250);
  });

  // Start observing as early as possible
  try {
    observer.observe(document.documentElement, { childList: true, subtree: true });
    console.log(TAG, "MutationObserver attached");
  } catch (e) {
    console.error(TAG, "Failed to attach MutationObserver:", e);
  }

  // Initial pass (in case content is already present)
  scanAndAttach();

  // ---- Final helpful checks --------------------------------
  // Check that required CSS exists (optional hint)
  setTimeout(() => {
    const btnStylePresent = !!document.querySelector("link[href*='collapse-assistant.css'], style")
      || !!document.querySelector("." + BTN_CLASS);
    console.log(TAG, "CSS likely present?", btnStylePresent);
  }, 1000);
})();
