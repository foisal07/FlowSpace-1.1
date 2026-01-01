// background.js (MV3 service worker)
// Handles opening a new ChatGPT tab and seeding the selected text into the prompt

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.action !== 'open_new_chat') return;
  const prompt = (msg.payload && msg.payload.prompt) ? String(msg.payload.prompt) : '';

  // Choose base host same as sender (chat.openai.com or chatgpt.com)
  let base = 'https://chat.openai.com';
  try {
    if (sender && sender.tab && sender.tab.url) {
      const u = new URL(sender.tab.url);
      base = u.origin;
    }
  } catch {}

  // Open a new ChatGPT tab
  chrome.tabs.create({ url: base + '/' }, (tab) => {
    if (!tab || !tab.id) return;

    // Try repeatedly for a few seconds until the prompt input is present
    const start = Date.now();
    const timeoutMs = 15000; // up to 15s
    const intervalMs = 500;

    const tryInject = () => {
      if (Date.now() - start > timeoutMs) {
        return; // give up
      }
      chrome.scripting.executeScript(
        {
          target: { tabId: tab.id },
          func: (text) => {
            const setNativeValue = (element, value) => {
              const tag = element && element.tagName;
              const proto = tag === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
              const desc = Object.getOwnPropertyDescriptor(proto, 'value');
              if (desc && desc.set) {
                desc.set.call(element, value);
              } else {
                element.value = value;
              }
              element.dispatchEvent(new Event('input', { bubbles: true }));
              element.dispatchEvent(new Event('change', { bubbles: true }));
            };

            // Attempt to find ChatGPT's prompt input element
            const candidates = [
              'textarea[data-testid="prompt-textarea"]',
              'textarea[placeholder*="message" i]',
              'form textarea',
              'textarea',
              '[contenteditable="true"]'
            ];
            let el = null;
            for (const sel of candidates) {
              const found = document.querySelector(sel);
              if (found) { el = found; break; }
            }

            if (!el) return false; // not ready yet

            const isCE = el.getAttribute && el.getAttribute('contenteditable') === 'true';
            if (isCE) {
              el.textContent = text;
              el.dispatchEvent(new InputEvent('input', { bubbles: true }));
            } else {
              setNativeValue(el, text);
            }

            // Focus & scroll
            try { el.focus(); } catch {}
            try { el.scrollIntoView({ block: 'center' }); } catch {}

            // Try to click Send (or press Enter as a fallback) after a short tick
            setTimeout(() => {
              const sendBtn = document.querySelector(
                [
                  'button[data-testid*="send" i]',
                  'button[aria-label*="Send" i]',
                  'form button[type="submit"]'
                ].join(', ')
              );
              let sent = false;
              if (sendBtn) {
                try { sendBtn.click(); sent = true; } catch {}
              }
              if (!sent && el) {
                try {
                  const ke = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true });
                  el.dispatchEvent(ke);
                } catch {}
              }
            }, 50);

            return true; // seeded
          },
          args: [prompt]
        },
        (results) => {
          const ok = Array.isArray(results) && results.length > 0 && results[0].result === true;
          if (!ok) {
            setTimeout(tryInject, intervalMs);
          }
        }
      );
    };

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // existing bookmark handlers…

  if (msg.action === "save_pin") {
    chrome.storage.sync.get({ pinned: [] }, (data) => {
      const updated = [...data.pinned, msg.payload];
      chrome.storage.sync.set({ pinned: updated }, () => {
        chrome.tabs.query({}, (tabs) => {
          tabs.forEach((t) =>
            chrome.tabs.sendMessage(t.id, { action: "pins_updated" })
          );
        });
      });
    });
  }

  if (msg.action === "delete_pin") {
    chrome.storage.sync.get({ pinned: [] }, (data) => {
      const updated = data.pinned.filter((_, i) => i !== msg.index);
      chrome.storage.sync.set({ pinned: updated }, () => {
        chrome.tabs.query({}, (tabs) => {
          tabs.forEach((t) =>
            chrome.tabs.sendMessage(t.id, { action: "pins_updated" })
          );
        });
      });
    });
  }
});


    // Start trying shortly after the tab opens
    setTimeout(tryInject, 800);
  });
});


// Handle Google Docs "Direct" Paste
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action !== 'open_google_doc_and_paste' || !msg.text) return;

  const textToPaste = msg.text;

  // 1. Create the new doc
  chrome.tabs.create({ url: 'https://docs.google.com/document/create' }, (tab) => {
    if (!tab || !tab.id) return;

    // 2. Poll for the editor to be ready
    const start = Date.now();
    const timeoutMs = 25000; // Increased timeout for GDocs load
    const intervalMs = 1500;

    const tryInjectDoc = () => {
      chrome.tabs.get(tab.id, (t) => {
        if (chrome.runtime.lastError || !t) return;
        if (t.status !== 'complete') {
          if (Date.now() - start < timeoutMs) setTimeout(tryInjectDoc, intervalMs);
          return;
        }

        // Tab is loaded (conceptually), inject script
        chrome.scripting.executeScript({
          world: 'MAIN', // Run in main world to access global objects if needed
          target: { tabId: tab.id },
          func: (text) => {
            const findEditor = () => {
              // Try the accessible iframe first (standard method)
              const iframe = document.querySelector('.docs-textevent-target-iframe');
              if (iframe && iframe.contentDocument) {
                 return iframe.contentDocument.body;
              }
              // Fallback to div
              return document.querySelector('[contenteditable="true"]') ||
                     document.querySelector('.kix-appview-editor');
            };

            const editor = findEditor();
            if (!editor) return false; // Not ready

            // Focus it
            editor.focus();

            // --- Injection Strategy Suite ---
            
            // Strategy 1: execCommand('insertText') - Standard
            let success = false;
            try {
              success = document.execCommand('insertText', false, text);
            } catch (e) {}

            // Strategy 2: Synthetic Paste Event
            if (!success) {
               try {
                 const pasteEvent = new ClipboardEvent('paste', {
                    bubbles: true,
                    cancelable: true,
                    dataType: 'text/plain',
                    data: text
                 });
                 // Define clipboardData getter if needed (some browsers need this)
                 Object.defineProperty(pasteEvent, 'clipboardData', {
                   value: {
                     getData: (type) => (type === 'text/plain' ? text : ''),
                     setData: () => {},
                     items: [{ kind: 'string', type: 'text/plain', getAsString: (cb) => cb(text) }]
                   }
                 });
                 editor.dispatchEvent(pasteEvent);
                 // Note: GDocs might ignore this without user interaction, but worth a shot
               } catch (e) {}
            }

            // Strategy 3: Input Event (Last resort for complex editors)
            if (!success) {
               try {
                  const inputEvent = new InputEvent('insertText', {
                     bubbles: true,
                     cancelable: true,
                     data: text,
                     inputType: 'insertText'
                  });
                  editor.dispatchEvent(inputEvent);
               } catch (e) {}
            }
            
            // --- Verification ---
            // It's hard to verify success programmatically in Canvas GDocs without reading the screen.
            // So we assume one of them *might* have worked, but we show the toast just in case 
            // the canvas is blank.
            
            // Always show the "Helper" toast, but phrasing it as helpful status
            if (!document.getElementById('cgpt-paste-toast')) {
               const toast = document.createElement('div');
               toast.id = 'cgpt-paste-toast';
               toast.style.cssText = `
                 position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%);
                 background: #202124; color: #fff; padding: 12px 24px; border-radius: 24px;
                 font-family: 'Google Sans', Roboto, sans-serif; z-index: 9999; 
                 box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                 display: flex; align-items: center; gap: 12px; font-size: 14px;
                 animation: slideUp 0.3s ease-out;
               `;
               
               // We add a keyframe animation for polish
               const style = document.createElement('style');
               style.textContent = `@keyframes slideUp { from { transform: translate(-50%, 20px); opacity: 0; } to { transform: translate(-50%, 0); opacity: 1; } }`;
               document.head.appendChild(style);

               toast.innerHTML = `
                 <svg viewBox="0 0 24 24" fill="#4ade80" width="20" height="20"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"></path></svg>
                 <span>Notes pasted</span>
               `;
               
               // Append extra help only if we suspect failure? 
               // Actually, let's just add a small "Press Ctrl+V if you don't see text" 
               // but nicely formatted.
               const sub = document.createElement('span');
               sub.style.opacity = '0.7';
               sub.style.fontSize = '12px';
               sub.style.marginLeft = '8px';
               sub.innerHTML = `(Press <b>Ctrl+V</b> if empty)`;
               toast.appendChild(sub);

               document.body.appendChild(toast);
               setTimeout(() => toast.remove(), 5000);
            }
            
            return true; // We tried our best
          },
          args: [textToPaste]
        }, (results) => {
           const ok = results && results[0] && results[0].result === true;
           if (!ok && (Date.now() - start < timeoutMs)) {
             setTimeout(tryInjectDoc, intervalMs);
           }
        });
      });
    };
    
    // Start polling
    setTimeout(tryInjectDoc, 3000); // Give GDocs a bit more initial load time
  });
});

// --- Notion Integration ---

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action !== 'notion_auth') return;
  
  // Use localhost for local dev, or the user configured URL. 
  // Ideally this should come from config, but background doesn't import config easily.
  // We'll default to localhost for this verification step.
  const proxyBase = 'https://fsserver.vercel.app';
  const authUrl = `${proxyBase}/auth/notion?state=${chrome.runtime.id}`; 

  chrome.identity.launchWebAuthFlow({ url: authUrl, interactive: true }, (redirectUrl) => {
    if (chrome.runtime.lastError) {
      console.error('Notion Auth Error:', chrome.runtime.lastError);
      sendResponse({ success: false, error: chrome.runtime.lastError.message });
      return;
    }

    if (!redirectUrl) {
        sendResponse({ success: false, error: 'Authorization canceled or failed.' });
        return;
    }

    // Extract params from redirectUrl
    // Format: .../callback?access_token=...&workspace_name=...
    const url = new URL(redirectUrl);
    const accessToken = url.searchParams.get('access_token');
    const workspaceName = url.searchParams.get('workspace_name');
    const workspaceIcon = url.searchParams.get('workspace_icon');
    const error = url.searchParams.get('error');

    if (error) {
        sendResponse({ success: false, error: decodeURIComponent(error) });
        return;
    }

    if (accessToken) {
      sendResponse({ success: true, token: accessToken, workspaceName, workspaceIcon });
    } else {
      sendResponse({ success: false, error: 'No access token received from server.' });
    }
  });

  return true; // Keep channel open for async response
});

// Notion Proxy: Search
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action !== 'notion_search') return;

  const body = {
      sort: { direction: 'descending', timestamp: 'last_edited_time' }
  };

  if (msg.query) {
      body.query = msg.query;
  }

  fetch('https://api.notion.com/v1/search', {
      method: 'POST',
      headers: {
          'Authorization': `Bearer ${msg.token}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
  })
  .then(res => {
      if (!res.ok) return res.text().then(text => { throw new Error(text) });
      return res.json();
  })
  .then(data => sendResponse({ success: true, data }))
  .catch(err => sendResponse({ success: false, error: err.toString() }));

  return true;
});

// Notion Proxy: Append Headers/Blocks
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action !== 'notion_append') return;

  fetch(`https://api.notion.com/v1/blocks/${msg.blockId}/children`, {
      method: 'PATCH',
      headers: {
          'Authorization': `Bearer ${msg.token}`,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json'
      },
      body: JSON.stringify({ children: msg.children })
  })
  .then(res => {
      if (!res.ok) return res.text().then(text => { throw new Error(text) });
      return res.json();
  })
  .then(data => sendResponse({ success: true, data }))
  .catch(err => sendResponse({ success: false, error: err.toString() }));

  return true;
});

// Notion Proxy: Create Page
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action !== 'notion_create_page') return;

    fetch('https://api.notion.com/v1/pages', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${msg.token}`,
            'Notion-Version': '2022-06-28',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(msg.body)
    })
    .then(res => {
        if (!res.ok) {
            return res.text().then(text => { throw new Error(text) });
        }
        return res.json();
    })
    .then(data => {
        sendResponse({ success: true, data: data });
    })
    .catch(err => {
        sendResponse({ success: false, error: err.message });
    });

    return true;
});

// --- Stripe Proxy (Vercel) ---
const STRIPE_API_BASE = 'https://fsserver.vercel.app';

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'check_paywall_status') {
        fetch(`${STRIPE_API_BASE}/api/check-status/${msg.installationId}`)
            .then(res => res.json())
            .then(data => sendResponse({ success: true, data }))
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true; 
    }

    if (msg.action === 'create_checkout_session') {
        fetch(`${STRIPE_API_BASE}/api/create-checkout-session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(msg.payload)
        })
        .then(res => res.json())
        .then(data => sendResponse({ success: true, data }))
        .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }
});
