// src/utils/text.js
export function snippetFromText(t, max = 200) {
  const s = (t || "").trim().replace(/\s+/g, " ");
  return s.length > max ? s.slice(0, max) + "…" : s;
}

export function cleanText(el) {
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
  return (clone.innerText || clone.textContent || "").trim().replace(/\s+/g, ' ');
}

export function findClosestUserBefore(assistantEl) {
  const users = document.querySelectorAll('[data-message-author-role="user"], [data-testid*="user"]');
  let best = null;
  users.forEach((u) => {
    if (u.compareDocumentPosition(assistantEl) & Node.DOCUMENT_POSITION_FOLLOWING) best = u;
  });
  return best;
}

export function domToMarkdown(root) {
  if (!root) return '';
  const clone = root.cloneNode(true);
  
  // Clean UI elements
  const removeSel = [
    'button', '[role="button"]', '[data-testid*="toolbar"]', '[data-testid*="actions"]',
    '[data-testid*="copy"]', '[aria-label*="Copy"]', 'footer', 'nav', '.cgpt-pin-btn'
  ].join(',');
  clone.querySelectorAll(removeSel).forEach(n => n.remove());

  // Helper to process nodes recursively
  function process(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    let content = '';
    // Process child nodes
    node.childNodes.forEach(child => {
      content += process(child);
    });

    const tag = node.tagName.toLowerCase();
    
    switch (tag) {
      case 'h1': return `\n# ${content}\n\n`;
      case 'h2': return `\n## ${content}\n\n`;
      case 'h3': return `\n### ${content}\n\n`;
      case 'h4': return `\n#### ${content}\n\n`;
      case 'p': return `\n${content}\n\n`;
      case 'br': return '\n';
      case 'strong':
      case 'b': return `**${content}**`;
      case 'em':
      case 'i': return `_${content}_`;
      case 'code': 
        // If inside pre, it's a code block, handled by pre
        if (node.parentElement && node.parentElement.tagName === 'PRE') return content;
        return `\`${content}\``;
      case 'pre':
        // Try to get language class
        const codeEl = node.querySelector('code');
        let lang = '';
        if (codeEl) {
            const classes = Array.from(codeEl.classList).find(c => c.startsWith('language-'));
            if (classes) lang = classes.replace('language-', '');
        }
        return `\n\`\`\`${lang}\n${content}\n\`\`\`\n\n`;
      case 'ul': return `\n${content}\n`;
      case 'ol': return `\n${content}\n`;
      case 'li': 
        // Determine parent type for numbering vs bullets (simple approximation)
        return `- ${content.trim()}\n`;
      case 'a': return `[${content}](${node.getAttribute('href')})`;
      case 'div': 
        // just container, but maybe add newline if block like
        return `${content}\n`;
      default: return content;
    }
  }

  return process(clone).trim();
}
