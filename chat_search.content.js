// chat_search.content.js
(() => {
  const TAG = '[ChatSearch]';
  const SEARCH_CONTAINER_ID = 'cgpt-search-container';
  const CLASS_HIGHLIGHT = 'cgpt-search-highlight-persist';
  let activeHighlights = [];

  // --- HTML Utils ---
  const escapeHtml = (unsafe) => {
    return unsafe
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  };

  // --- Search Widget Injection ---
  function mountSearchWidget() {
    if (document.getElementById(SEARCH_CONTAINER_ID)) return;

    // Load CSS
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL("chat_search.css");
    document.head.appendChild(link);

    const container = document.createElement('div');
    container.id = SEARCH_CONTAINER_ID;
    container.className = 'cgpt-search-widget';
    container.innerHTML = `
      <div class="cgpt-search-bar">
        <svg class="cgpt-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input type="text" placeholder="Search this conversation..." class="cgpt-search-input">
        <button class="cgpt-search-clear" title="Clear search">
           <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      </div>
      <div class="cgpt-search-results-dropdown">
        <div class="cgpt-search-empty">Type to search...</div>
      </div>
    `;

    document.body.appendChild(container);

    const input = container.querySelector('.cgpt-search-input');
    const clearBtn = container.querySelector('.cgpt-search-clear');
    const resultsDropdown = container.querySelector('.cgpt-search-results-dropdown');

    // Search Logic
    let debounceTimer;
    input.addEventListener('input', (e) => {
      const query = e.target.value;
      
      // Clear button visibility
      clearBtn.style.display = query ? 'flex' : 'none';
      
      // If cleared manually, remove highlights
      if (!query) {
         clearHighlights();
         resultsDropdown.classList.remove('visible');
      }

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (query.length > 0) {
           resultsDropdown.classList.add('visible');
           performSearch(query, resultsDropdown);
        } else {
           resultsDropdown.classList.remove('visible');
           clearHighlights();
        }
      }, 300);
    });
    
    input.addEventListener('focus', () => {
        if (input.value.length > 0 && !resultsDropdown.classList.contains('visible')) {
            resultsDropdown.classList.add('visible');
            performSearch(input.value, resultsDropdown);
        }
    });

    // Clear handler
    clearBtn.addEventListener('click', () => {
        input.value = '';
        clearBtn.style.display = 'none';
        resultsDropdown.classList.remove('visible');
        clearHighlights();
        input.focus();
    });

    // Close on click outside
    document.addEventListener('click', (e) => {
      if (container.contains(e.target)) return;
      resultsDropdown.classList.remove('visible');
    });
    
    // Keyboard navigation support
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            resultsDropdown.classList.remove('visible');
            input.blur();
        }
    });

    // --- Dynamic Positioning ---
    function updateSearchPosition() {
        const selector = '[data-message-author-role="assistant"]';
        const msg = document.querySelector(selector) || document.querySelector('[data-message-author-role]');
        
        if (msg) {
            const rect = msg.getBoundingClientRect();
            container.style.setProperty('--navgpt-search-left', `${rect.left}px`);
            container.classList.add('loaded');
        } else {
           container.classList.remove('loaded');
        }
    }

    window.addEventListener('resize', updateSearchPosition);
    
    const posObs = new MutationObserver((mutations) => {
        updateSearchPosition();
    });
    posObs.observe(document.body, { childList: true, subtree: true, attributes: false });
    
    // Initial call
    requestAnimationFrame(updateSearchPosition);
    setTimeout(updateSearchPosition, 500);
    setTimeout(updateSearchPosition, 2000);
  }

  function clearHighlights() {
      activeHighlights.forEach(span => {
          const parent = span.parentNode;
          if (parent) {
              while (span.firstChild) parent.insertBefore(span.firstChild, span);
              parent.removeChild(span);
              parent.normalize();
          }
      });
      activeHighlights = [];
  }

  function performSearch(query, container) {
    clearHighlights();

    if (!query || query.trim().length < 2) {
      container.innerHTML = '<div class="cgpt-search-empty">Type at least 2 characters...</div>';
      return;
    }

    const q = query.toLowerCase();
    const articles = document.querySelectorAll('[data-message-author-role]');
    const matches = [];

    articles.forEach((article, idx) => {
      // Highlight all occurrences first and get the span elements
      const articleSpans = highlightText(article, q, -1);
      
      const role = article.getAttribute('data-message-author-role');
      const text = article.innerText; 
      let startIndex = 0;
      let index;
      let occurrenceIndex = 0;

      while ((index = text.toLowerCase().indexOf(q, startIndex)) > -1) {
        // Snippet extraction with context
        const start = Math.max(0, index - 100);
        const end = Math.min(text.length, index + q.length + 100);
        
        const matchText = text.slice(index, index + q.length);
        const before = text.slice(start, index);
        const after = text.slice(index + q.length, end);
        
        const prefix = start > 0 ? '...' : '';
        const suffix = end < text.length ? '...' : '';

        const highlightedSnippet = `${prefix}${escapeHtml(before)}<span class="cgpt-highlight-match">${escapeHtml(matchText)}</span>${escapeHtml(after)}${suffix}`;
        
        // Link to the specific span if available
        const specificSpan = articleSpans && articleSpans[occurrenceIndex] ? articleSpans[occurrenceIndex] : null;

        matches.push({
          article,
          role,
          index,
          snippet: highlightedSnippet,
          query: q,
          occurrenceIndex: occurrenceIndex,
          span: specificSpan
        });

        occurrenceIndex++;
        startIndex = index + q.length;
      }
    });

    renderResults(matches, container);
  }

  function renderResults(matches, container) {
    container.innerHTML = '';
    if (matches.length === 0) {
      container.innerHTML = '<div class="cgpt-search-empty">No matches found.</div>';
      return;
    }

    let lastArticle = null;

    matches.forEach((m) => {
      const showHeader = m.article !== lastArticle;
      lastArticle = m.article;

      const item = document.createElement('div');
      item.className = 'cgpt-search-item';
      
      let html = '';
      if (showHeader) {
          html += `
            <div class="cgpt-search-match-role">
              <span>${m.role === 'user' ? 'You' : 'ChatGPT'}</span>
            </div>`;
      }
      
      html += `
        <div class="cgpt-search-match-text">
          ${m.snippet}
        </div>
      `;
      
      item.innerHTML = html;

      item.addEventListener('click', () => {
        // Scroll to the span if it exists, otherwise the article
        scrollToMatch(m.span || m.article);
        container.closest('.cgpt-search-widget').querySelector('.cgpt-search-results-dropdown').classList.remove('visible');
      });
      
      container.appendChild(item);
    });
  }

  function scrollToMatch(element) {
     if (!element) return;
     // Scroll the element into view, center it
     element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function highlightText(element, text, targetOccurrence) {
      if (!text || !element) return [];
      
      let fullText = '';
      const nodeMap = []; 

      function isBlock(node) {
        return ['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE', 'UL', 'OL', 'BR', 'TR', 'TD'].includes(node.nodeName);
      }
      
      // Helper to check visibility roughly
      function isVisible(node) {
          if (node.nodeType === 1) {
              const style = window.getComputedStyle(node);
              if (style.display === 'none' || style.visibility === 'hidden') return false;
          }
          return true;
      }

      function traverse(node) {
        if (node.nodeType === 1 && !isVisible(node)) return;

        if (node.nodeType === 3) { // Text
          const val = node.nodeValue;
          for (let i = 0; i < val.length; i++) {
            nodeMap.push({ node, index: i });
          }
          fullText += val;
        } else if (node.nodeType === 1) { // Element
          if (node.nodeName === 'BR') {
            fullText += '\n';
            nodeMap.push(null); 
          } else if (node.nodeName === 'SCRIPT' || node.nodeName === 'STYLE' || node.classList.contains(CLASS_HIGHLIGHT)) {
             // skip
          } else {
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

      const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      const regex = new RegExp(escapedText, 'gi'); 
      
      let match;
      let currentIdx = 0;
      const createdSpans = [];

      while ((match = regex.exec(fullText)) !== null) {
          // If targetOccurrence is -1, highlight ALL. Else check index.
          if (targetOccurrence === -1 || currentIdx === targetOccurrence) {
              const startIdx = match.index;
              const length = match[0].length;
              const endIdx = startIdx + length - 1;

              let realStart = startIdx;
              while (realStart <= endIdx && !nodeMap[realStart]) realStart++;
              
              let realEnd = endIdx;
              while (realEnd >= realStart && !nodeMap[realEnd]) realEnd--;

              if (realStart <= realEnd) {
                 const start = nodeMap[realStart];
                 const end = nodeMap[realEnd];
                 
                 if (start && end) {
                      try {
                        const range = document.createRange();
                        range.setStart(start.node, start.index);
                        range.setEnd(end.node, end.index + 1);
                        
                        const span = document.createElement('span');
                        span.className = CLASS_HIGHLIGHT;
                        range.surroundContents(span);
                        activeHighlights.push(span);
                        createdSpans.push(span);
                      } catch (e) {}
                 }
              }
              if (targetOccurrence !== -1) break; 
          }
          currentIdx++;
      }
      return createdSpans;
  }

  // Observer to ensure widget is present
  const obs = new MutationObserver(() => mountSearchWidget());
  obs.observe(document.body, { childList: true, subtree: true });
  setTimeout(mountSearchWidget, 1000);

})();
