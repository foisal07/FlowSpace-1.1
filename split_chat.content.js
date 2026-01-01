// split_chat.content.js
(() => {
  const SPLIT_ITEM_ID = 'navgpt-split-chat-item';

  function createSplitItem(templateItem) {
    const item = templateItem.cloneNode(true);
    item.id = SPLIT_ITEM_ID;
    
    // Remove specific attributes that might trigger original actions
    item.removeAttribute('data-testid');
    item.removeAttribute('aria-label');
    
    // Update icon
    const iconContainer = item.querySelector('svg')?.parentNode;
    if (iconContainer) {
      iconContainer.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2" y="3" width="20" height="18" rx="2" ry="2"></rect>
          <line x1="12" y1="3" x2="12" y2="21"></line>
        </svg>
      `;
    }

    // Update text
    // Usually the text is in a div or span next to the icon
    // We look for the element containing text
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
    let textNode = walker.nextNode();
    while (textNode) {
      if (textNode.textContent.trim().length > 0) {
        textNode.textContent = 'Split';
        break;
      }
      textNode = walker.nextNode();
    }

    // Add click listener
    item.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      
      // Close menu
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      // 1. Find the chat ID of the item that triggered this menu
      // The menu trigger usually has aria-expanded="true"
      const trigger = document.querySelector('button[aria-haspopup="menu"][aria-expanded="true"], [role="button"][aria-haspopup="menu"][aria-expanded="true"]');
      if (!trigger) {
        console.error('[NavGPT] Could not find menu trigger');
        return;
      }

      const chatLink = trigger.closest('a');
      if (!chatLink) {
        console.error('[NavGPT] Could not find chat link associated with menu');
        return;
      }

      const targetUrl = chatLink.href;
      const targetId = getChatIdFromUrl(targetUrl);
      const currentId = getChatIdFromUrl(window.location.href);

      if (targetId && targetId === currentId) {
        showNotification("Choose different chat");
      } else {
        showSplitView(targetUrl);
      }
    });

    return item;
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType === 1) {
            checkForMenu(node);
        }
      }
    }
  });

  function checkForMenu(node) {
      if (node.matches('[role="menu"]')) {
          handleMenu(node);
      } else if (node.querySelectorAll) {
          const menus = node.querySelectorAll('[role="menu"]');
          menus.forEach(handleMenu);
      }
  }

  function handleMenu(menu) {
      // Avoid double injection
      if (menu.querySelector('#' + SPLIT_ITEM_ID)) return;

      // Wait briefly for content
      setTimeout(() => {
          const items = Array.from(menu.querySelectorAll('[role="menuitem"], button'));
          // Filter for likely chat menu items
          const renameItem = items.find(i => i.textContent.toLowerCase().includes('rename'));
          const deleteItem = items.find(i => i.textContent.toLowerCase().includes('delete'));
          const archiveItem = items.find(i => i.textContent.toLowerCase().includes('archive'));
          
          if (renameItem || deleteItem || archiveItem) {
              // It's likely a chat menu
              const template = renameItem || archiveItem || items[0];
              if (template) {
                  const splitItem = createSplitItem(template);
                  
                  // Insert as the first item
                  if (menu.firstChild) {
                      menu.insertBefore(splitItem, menu.firstChild);
                  } else {
                      menu.appendChild(splitItem);
                  }
              }
          }
      }, 10);
  }

  function getChatIdFromUrl(url) {
    const m = url.match(/\/c\/([a-z0-9-]{10,})/i);
    return m ? m[1] : null;
  }

  function showNotification(msg) {
    const div = document.createElement('div');
    div.style.cssText = `
      position: fixed; top: 20px; left: 50%; transform: translateX(-50%);
      background: #ef4444; color: white; padding: 10px 20px; border-radius: 8px;
      z-index: 10000; font-weight: 500; box-shadow: 0 4px 12px rgba(0,0,0,0.2);
      animation: fadeInOut 2s ease forwards;
    `;
    div.textContent = msg;
    document.body.appendChild(div);
    
    // Add keyframes if not present
    if (!document.getElementById('navgpt-notify-style')) {
      const style = document.createElement('style');
      style.id = 'navgpt-notify-style';
      style.textContent = `
        @keyframes fadeInOut {
          0% { opacity: 0; transform: translate(-50%, -20px); }
          10% { opacity: 1; transform: translate(-50%, 0); }
          90% { opacity: 1; transform: translate(-50%, 0); }
          100% { opacity: 0; transform: translate(-50%, -20px); }
        }
      `;
      document.head.appendChild(style);
    }
    
    setTimeout(() => div.remove(), 2000);
  }

  function showSplitView(targetUrl) {
    let container = document.getElementById('navgpt-split-view');
    if (container) {
      // Update existing right side
      const iframes = container.querySelectorAll('iframe');
      if (iframes[1]) iframes[1].src = targetUrl;
      return;
    }

    // Inject styles if not present
    if (!document.getElementById('navgpt-split-style')) {
      const style = document.createElement('style');
      style.id = 'navgpt-split-style';
      style.textContent = `
        #navgpt-split-view {
          background: #ffffff;
          color: #000000;
          --navgpt-split-border: rgba(0,0,0,0.1);
        }
        @media (prefers-color-scheme: dark) {
          #navgpt-split-view {
            background: #212121;
            color: #ffffff;
            --navgpt-split-border: rgba(255,255,255,0.1);
          }
        }
        .dark #navgpt-split-view, .dark-mode #navgpt-split-view {
          background: #212121;
          color: #ffffff;
          --navgpt-split-border: rgba(255,255,255,0.1);
        }
        
        @keyframes fadeInOut {
          0% { opacity: 0; transform: translate(-50%, -20px); }
          10% { opacity: 1; transform: translate(-50%, 0); }
          90% { opacity: 1; transform: translate(-50%, 0); }
          100% { opacity: 0; transform: translate(-50%, -20px); }
        }
      `;
      document.head.appendChild(style);
    }

    container = document.createElement('div');
    container.id = 'navgpt-split-view';
    container.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      z-index: 9999;
      display: flex; flex-direction: column;
    `;
    
    const currentUrl = window.location.href;
    
    container.innerHTML = `
      <div style="padding: 10px 20px; border-bottom: 1px solid var(--navgpt-split-border); display: flex; justify-content: space-between; align-items: center; background: inherit; height: 50px; box-sizing: border-box;">
        <span style="font-weight: 600;">Split View</span>
        <button id="navgpt-split-close" style="background: none; border: none; cursor: pointer; font-size: 24px; padding: 0 10px; color: inherit;">×</button>
      </div>
      <div style="flex: 1; display: flex; width: 100%; height: calc(100vh - 50px);">
        <div style="flex: 1; border-right: 1px solid var(--navgpt-split-border); position: relative;">
            <iframe src="${currentUrl}" style="width: 100%; height: 100%; border: none;"></iframe>
        </div>
        <div style="flex: 1; position: relative;">
            <iframe src="${targetUrl}" style="width: 100%; height: 100%; border: none;"></iframe>
        </div>
      </div>
    `;
    
    document.body.appendChild(container);
    
    // Prevent body scroll while overlay is open
    document.body.style.overflow = 'hidden';
    
    container.querySelector('#navgpt-split-close').addEventListener('click', () => {
      container.remove();
      document.body.style.overflow = '';
    });
  }

  observer.observe(document.body, { childList: true, subtree: true });
})();
