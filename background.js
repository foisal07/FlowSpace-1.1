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

// --- Google Docs Integration ---

// Buffer replacement for browser env if needed, but we use Blob/fetch so fairly standard.
// Helper to retry fetch on 401? For implicit flow we might just fail and ask re-auth.

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'google_auth') {
        // Implicit Grant Flow
        // We need a Client ID. 
        // Since we don't have one from the user, we will use a PLACEHOLDER and expect the user to fill it or providing instructions.
        // NOTE: USER MUST REPLACE THIS CLIENT_ID
        const CLIENT_ID = '699534424070-088kmn5c6tkm8j2smh0d181mvq2j4q1u.apps.googleusercontent.com'; 
        const REDIRECT_URI = `https://${chrome.runtime.id}.chromiumapp.org/`;
        const SCOPES = 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/documents';
        const AUTH_URL = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${CLIENT_ID}&response_type=token&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&scope=${encodeURIComponent(SCOPES)}`;



        chrome.identity.launchWebAuthFlow({
            url: AUTH_URL,
            interactive: true
        }, (redirectUrl) => {
            if (chrome.runtime.lastError || !redirectUrl) {
                sendResponse({ success: false, error: chrome.runtime.lastError?.message || 'Auth Canceled' });
                return;
            }
            
            // Parse token from hash
            const url = new URL(redirectUrl);
            const params = new URLSearchParams(url.hash.substring(1)); // hash has #access_token=...
            const token = params.get('access_token');
            
            if (token) {
                sendResponse({ success: true, token });
            } else {
                sendResponse({ success: false, error: 'No token found' });
            }
        });
        return true;
    }

    if (msg.action === 'google_search') {
        // Search for Folders and Docs
        // mimeType = 'application/vnd.google-apps.folder' or 'application/vnd.google-apps.document'
        const q = "(mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/vnd.google-apps.document') and trashed = false";
        const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,iconLink)&pageSize=100`;
        
        fetch(url, {
            headers: { 'Authorization': `Bearer ${msg.token}` }
        })
        .then(res => res.json())
        .then(data => {
            if (data.error) throw new Error(data.error.message);
            sendResponse({ success: true, data: data.files });
        })
        .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    if (msg.action === 'google_create') {
        // Multipart upload to create Doc from HTML
        const metadata = {
            name: msg.name,
            mimeType: 'application/vnd.google-apps.document',
            parents: msg.parentId ? [msg.parentId] : []
        };
        
        const form = new FormData();
        form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
        form.append('file', new Blob([msg.htmlContent], { type: 'text/html' }));

        fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${msg.token}` },
            body: form
        })
        .then(res => res.json())
        .then(data => {
            if (data.error) throw new Error(data.error.message);
            sendResponse({ success: true, data });
        })
        .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    if (msg.action === 'google_append') {
        // HTML-based append: Export doc as HTML, append new content, update doc
        if (!msg.docId || !msg.htmlContent) { 
            sendResponse({ success: false, error: 'No docId or htmlContent' }); 
            return; 
        }

        // Step 1: Export existing document as HTML
        fetch(`https://www.googleapis.com/drive/v3/files/${msg.docId}/export?mimeType=text/html`, {
            headers: { 'Authorization': `Bearer ${msg.token}` }
        })
        .then(res => {
            if (!res.ok) throw new Error('Failed to export document');
            return res.text();
        })
        .then(existingHtml => {
            // Step 2: Find </body> and insert new content before it
            let combinedHtml;
            const bodyEndMatch = existingHtml.match(/<\/body>/i);
            if (bodyEndMatch) {
                const insertPos = existingHtml.toLowerCase().lastIndexOf('</body>');
                combinedHtml = existingHtml.slice(0, insertPos) + 
                               msg.htmlContent + 
                               existingHtml.slice(insertPos);
            } else {
                // Fallback: just append
                combinedHtml = existingHtml + msg.htmlContent;
            }
            
            // Step 3: Update the document with combined HTML
            const form = new FormData();
            form.append('file', new Blob([combinedHtml], { type: 'text/html' }));
            
            return fetch(`https://www.googleapis.com/upload/drive/v3/files/${msg.docId}?uploadType=media`, {
                method: 'PATCH',
                headers: { 'Authorization': `Bearer ${msg.token}` },
                body: new Blob([combinedHtml], { type: 'text/html' })
            });
        })
        .then(res => res.json())
        .then(data => {
            if (data.error) throw new Error(data.error.message);
            sendResponse({ success: true, data });
        })
        .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    if (msg.action === 'google_append_rich') {
        // Rich Text Append: Preserves formatting
        if (!msg.docId || !msg.segments) { 
            sendResponse({ success: false, error: 'No docId or segments' }); 
            return; 
        }

        // Combine all segments into one text block first, then apply styles
        // This avoids index shifting issues
        let fullText = '';
        const styleRanges = [];
        
        msg.segments.forEach(segment => {
            const text = segment.text || '';
            if (!text) return;
            
            const startOffset = fullText.length;
            fullText += text;
            const endOffset = fullText.length;
            
            // Track style ranges relative to the combined text
            if (segment.bold || segment.italic || segment.type) {
                styleRanges.push({
                    startOffset,
                    endOffset,
                    bold: segment.bold || false,
                    italic: segment.italic || false,
                    type: segment.type || null
                });
            }
        });

        if (!fullText) {
            sendResponse({ success: false, error: 'No content to append' });
            return;
        }

        // Step 1: Get current document end index, then insert all text at once
        fetch(`https://docs.googleapis.com/v1/documents/${msg.docId}`, {
            headers: { 'Authorization': `Bearer ${msg.token}` }
        })
        .then(res => res.json())
        .then(doc => {
            if (doc.error) throw new Error(doc.error.message);
            
            // Get the base index where we'll insert
            const body = doc.body;
            const baseIndex = body.content[body.content.length - 1].endIndex - 1;
            
            // Build requests: first insert all text, then apply styles
            const requests = [];
            
            // Insert all text at once at the end
            requests.push({
                insertText: {
                    text: fullText,
                    location: { index: baseIndex }
                }
            });
            
            // Now add style requests - indices are relative to baseIndex
            styleRanges.forEach(range => {
                const startIdx = baseIndex + range.startOffset;
                const endIdx = baseIndex + range.endOffset;
                
                // Apply text style (bold, italic)
                if (range.bold || range.italic) {
                    requests.push({
                        updateTextStyle: {
                            range: { startIndex: startIdx, endIndex: endIdx },
                            textStyle: {
                                bold: range.bold,
                                italic: range.italic
                            },
                            fields: 'bold,italic'
                        }
                    });
                }
                
                // Apply paragraph style (headings)
                if (range.type && range.type.startsWith('HEADING_')) {
                    requests.push({
                        updateParagraphStyle: {
                            range: { startIndex: startIdx, endIndex: endIdx },
                            paragraphStyle: {
                                namedStyleType: range.type
                            },
                            fields: 'namedStyleType'
                        }
                    });
                }
            });
            
            // Execute batch update
            return fetch(`https://docs.googleapis.com/v1/documents/${msg.docId}:batchUpdate`, {
                method: 'POST',
                headers: { 
                    'Authorization': `Bearer ${msg.token}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ requests })
            });
        })
        .then(res => res.json())
        .then(data => {
            if (data.error) throw new Error(data.error.message);
            sendResponse({ success: true, data });
        })
        .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }
});
