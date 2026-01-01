// src/injection/pinsButtons.js
import { cleanText, findClosestUserBefore, snippetFromText, domToMarkdown } from '../utils/text.js';
import { addPin, getPins, removePinByMessageId } from '../services/pinsService.js';

export function ensurePinButtons(openSidebarPinsCb) {
  const assistants = document.querySelectorAll("div[data-message-author-role='assistant'], [data-role='assistant'], [data-testid*='assistant']");
  assistants.forEach((root) => {
    if (root.querySelector('.cgpt-pin-btn')) return;
    let actionRow = root.querySelector('[data-testid*="actions"], [data-testid*="toolbar"], footer div:has(button)')
      || root.querySelector("div:has(button[aria-label*='Copy'])");
    let usedFallback = false;
    if (!actionRow) { actionRow = root; usedFallback = true; }

    const btn = document.createElement('button');
    btn.className = 'cgpt-pin-btn';
    btn.setAttribute('title', 'Save note');
    btn.setAttribute('aria-label', 'Save note');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
        <line x1="12" y1="18" x2="12" y2="12"></line>
        <line x1="9" y1="15" x2="15" y2="15"></line>
      </svg>
    `;
    btn.style.display = 'inline-flex';
    btn.style.transition = 'transform 0.2s ease, color 0.2s ease';
    const PRIMARY = 'var(--primary, #10a37f)';
    const DIM = 'currentColor';

    if (!usedFallback && actionRow) {
      const firstBtn = actionRow.querySelector('button, [role="button"]');
      if (firstBtn) {
        if (firstBtn.parentElement === actionRow) actionRow.insertBefore(btn, firstBtn);
        else firstBtn.insertAdjacentElement('beforebegin', btn);
      } else {
        actionRow.appendChild(btn);
      }
    } else {
      btn.classList.add('cgpt-pin-fallback');
      try { const cs = root instanceof Element ? getComputedStyle(root) : null; if (cs && cs.position === 'static') root.style.position = 'relative'; } catch {}
      root.appendChild(btn);
    }

    // Helper: compute stable messageId
    const computeMessageId = () => {
      const attr = root.getAttribute('data-message-id');
      if (attr) return attr;
      const elId = root.id && root.id.startsWith('message-') ? root.id : null;
      if (elId) return elId;
      // Fallback: stable hash of text content
      const txt = (root.innerText || root.textContent || '').trim();
      return 'msg-' + hashString(txt);
    };

    // Check state on load
    const messageId = computeMessageId();
    chrome.storage.local.get({ saved_notes: [] }, (result) => {
        const notes = result.saved_notes || [];
        // Check if note with this URL hash exists (roughly matches messageId)
        const exists = notes.some(n => n.url && n.url.endsWith('#msg-' + messageId));
        if (exists) {
            btn.classList.add('active');
            btn.style.color = PRIMARY;
        }
    });

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const contentText = domToMarkdown(root) || '';
      
      const chatTitle = document.title.replace(' - ChatGPT', '');
      const chatUrl = window.location.href.split('#')[0] + '#msg-' + messageId;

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

      chrome.storage.local.get({ saved_notes: [] }, (result) => {
          let notes = result.saved_notes || [];
          const existingIndex = notes.findIndex(n => n.url && n.url.endsWith('#msg-' + messageId));
          
          if (existingIndex !== -1) {
              // Toggle OFF: Unsave
              notes.splice(existingIndex, 1);
              btn.classList.remove('active');
              btn.style.color = DIM;
              showToast('Note removed');
          } else {
              // Toggle ON: Save
              notes.unshift(newNote);
              btn.classList.add('active');
              btn.style.color = PRIMARY;
              btn.style.transform = 'scale(1.2)';
              setTimeout(() => { btn.style.transform = 'scale(1)'; }, 200);
              showToast('Saved Notes');
          }
          
          chrome.storage.local.set({ saved_notes: notes }, () => {
              try { window.dispatchEvent(new CustomEvent('navgpt:notes-updated')); } catch {}
          });
      });
    });
  });
}

function showToast(text) {
  try {
    let host = document.getElementById('cgpt-toast-host');
    if (!host) {
      host = document.createElement('div');
      host.id = 'cgpt-toast-host';
      host.style.cssText = 'position:fixed; left:50%; top:16px; transform:translateX(-50%); z-index:2147483647; pointer-events:none;';
      document.documentElement.appendChild(host);
    }
    const toast = document.createElement('div');
    toast.textContent = text;
    toast.style.cssText = 'background:rgba(25,25,28,0.96); color:#fff; padding:8px 12px; border-radius:8px; box-shadow:0 8px 20px rgba(0,0,0,0.35); font-size:13px; margin-top:8px; pointer-events:auto; border:1px solid rgba(255,255,255,0.12)';
    host.appendChild(toast);
    setTimeout(() => {
      toast.style.transition = 'opacity .25s ease, transform .25s ease';
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-8px)';
      setTimeout(() => toast.remove(), 300);
    }, 1100);
  } catch {}
}

// Simple deterministic hash for text
function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h) + str.charCodeAt(i);
  return (h >>> 0).toString(36);
}
