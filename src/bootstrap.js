// src/bootstrap.js
// Plain JS modular bootstrap for NavGPT
import { Sidebar } from './sidebar/sidebar.js';
import { ensurePinButtons } from './injection/pinsButtons.js';

(function () {
  if (window.__NAVGPT_BOOTSTRAPPED) return;
  window.__NAVGPT_BOOTSTRAPPED = true;
  const sidebar = new Sidebar();

  // Expose globals for floating menu
  window.CGPT_openTOCSidebar = function () {
    sidebar.open('toc');
  };
  window.CGPT_openPinnedPanel = function () {
    sidebar.open('pins');
  };

  // Toggle logic for floating menu events
  function toggle(mode) {
    try { console.log('[Sidebar][toggle] request mode=', mode, 'isOpen=', sidebar.isOpen, 'currentMode=', sidebar.mode); } catch {}
    if (sidebar.isOpen && sidebar.mode === mode) {
      sidebar.close();
      try { console.log('[Sidebar][toggle] closed'); } catch {}
    } else {
      sidebar.open(mode);
      try { console.log('[Sidebar][toggle] opened mode=', mode); } catch {}
    }

  // Expose toggle globally for direct calls
  window.CGPT_toggleSidebar = function(mode) { toggle(mode); };
  }

  window.addEventListener('cgpt-menu:open-outline', () => { try { console.log('[Sidebar][event] open-outline'); } catch {} toggle('toc'); });
  window.addEventListener('cgpt-menu:open-pins', () => { try { console.log('[Sidebar][event] open-pins'); } catch {} toggle('pins'); });
  window.addEventListener('cgpt-menu:open-notes', () => { try { console.log('[Sidebar][event] open-notes'); } catch {} toggle('notes'); });
  // Fallback legacy event
  document.addEventListener('cgpt-open-pins', () => { try { console.log('[Sidebar][event] legacy cgpt-open-pins'); } catch {} toggle('pins'); });

  // Inject pin buttons (save only; do not auto-open sidebar)
  const obs = new MutationObserver(() => ensurePinButtons());
  obs.observe(document.body, { childList: true, subtree: true });
  ensurePinButtons();

  // Basic content observer to refresh TOC when opened
  let lastHash = '';
  setInterval(() => {
    if (sidebar.mode !== 'toc') return;
    const as = document.querySelectorAll('[data-message-author-role="assistant"]');
    const last = as[as.length - 1];
    const current = last ? last.textContent : '';
    if (current !== lastHash) {
      lastHash = current;
      // reopening triggers re-render
      if (document.contains(sidebar.host)) sidebar.open('toc');
    }
  }, 1500);

  // Refresh Pins view when storage updates and pins sidebar is open
  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.action === 'pins_updated') {
        if (sidebar.isOpen && sidebar.mode === 'pins') {
          try { console.log('[Sidebar][pins] storage updated -> refresh'); } catch {}
          sidebar.open('pins');
        }
      }
    });
  } catch {}
})();
