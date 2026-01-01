// src/sidebar/views/pinsView.js
import { getPins } from '../../services/pinsService.js';

export function renderPinsView(container) {
  container.innerHTML = '<div class="toc-loading">Loading pinned…</div>';
  getPins((pins) => {
    if (!pins || !pins.length) {
      container.innerHTML = '<div class="toc-empty">No pinned messages yet</div>';
      return;
    }
    // newest first
    const list = pins.slice().reverse();
    let html = '';
    list.forEach((p, idx) => {
      const groupIndex = list.length - idx; // just a display index
      const title = p.chatTitle ? `Pin ${groupIndex} · ${escapeHtml(p.chatTitle)}` : `Pin ${groupIndex}`;
      const deep = p && p.chatUrl ? `${p.chatUrl}${p.messageId ? `#msg-${p.messageId}` : ''}` : '#';
      const asstRaw = (p.contentText || '').replace(/\s+/g, ' ').trim();
      const asstTrim = asstRaw.length > 220 ? asstRaw.slice(0, 220) + '…' : asstRaw;
      html += `
        <div class="toc-group-header toc-group-header-clickable" data-pin-index="${idx}">
          <div class="toc-group-text" data-href="${escapeHtml(deep)}" title="Open pinned message">
            <span class="toc-group-title">${title}</span>
            <span class="toc-group-prompt">${escapeHtml(p.promptSnippet || '(No prompt captured)')}</span>
          </div>
          <span class="toc-group-collapse-icon">▾</span>
        </div>
      `;
      html += `
        <div class="toc-group-content" data-pin-index="${idx}" data-href="${escapeHtml(deep)}" title="Open pinned message">
          <div class="toc-item" style="padding-left:0;">
            <span class="toc-text" style="font-weight:600">Assistant</span>
          </div>
          <div class="toc-children" style="display:block;">
            <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:0.925rem; line-height:1.4; opacity:.95;">${escapeHtml(asstTrim)}</div>
          </div>
        </div>
      `;
      if (idx < list.length - 1) html += '<div class="toc-group-separator"></div>';
    });
    container.innerHTML = html;

    // listeners: collapse group
    container.addEventListener('click', (e) => {
      const icon = e.target.closest('.toc-group-collapse-icon');
      const header = e.target.closest('.toc-group-header');
      // If clicking on the header text area or the content area with a deeplink, navigate
      const navEl = e.target.closest('.toc-group-text, .toc-group-content');
      const href = navEl && navEl.getAttribute && navEl.getAttribute('data-href');
      if (href) {
        // Allow modifiers to open in new tab/window
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) {
          window.open(href, '_blank');
        } else {
          window.location.href = href;
        }
        return;
      }
      // Collapse/expand only if clicking on caret or empty header area (not the text area)
      if (icon || (header && !e.target.closest('.toc-group-text'))) {
        const h = icon ? icon.closest('.toc-group-header') : header;
        const key = h && h.getAttribute('data-pin-index');
        const content = key != null ? container.querySelector(`.toc-group-content[data-pin-index="${key}"]`) : null;
        if (content) {
          const isHidden = content.style.display === 'none';
          content.style.display = isHidden ? 'block' : 'none';
          if (icon) icon.textContent = isHidden ? '▾' : '▸';
        }
      }
    });
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
