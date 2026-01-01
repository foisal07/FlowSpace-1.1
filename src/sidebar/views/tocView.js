// src/sidebar/views/tocView.js
import { extractResponseGroups, buildHeadingsTree } from '../../services/contentExtractor.js';
import { scrollToEl } from '../../utils/dom.js';

export function renderTOC(container) {
  const groups = extractResponseGroups();
  if (!groups.length) {
    container.innerHTML = '<div class="toc-empty">No responses found</div>';
    return;
  }
  container.innerHTML = buildTOCHTML(groups);
  setupListeners(container, groups);
}

function buildTOCHTML(groups) {
  let html = '';
  groups.forEach((group, gi) => {
    html += `
      <div class="toc-group-header toc-group-header-clickable" data-group="${gi}">
        <div class="toc-group-text">
          <span class="toc-group-title">Prompt ${gi + 1}</span>
          <span class="toc-group-prompt">${group.prompt}</span>
        </div>
        <label class="toc-compare-label" onclick="event.stopPropagation()">
          <input type="checkbox" class="toc-compare-checkbox" data-group="${gi}">
          <span class="toc-compare-text">Compare</span>
        </label>
        <span class="toc-group-collapse-icon">▾</span>
      </div>
    `;
    const tree = buildHeadingsTree(group.headings);
    html += `<div class="toc-group-content" data-group="${gi}">${renderTree(tree, gi)}</div>`;
    if (gi < groups.length - 1) html += '<div class="toc-group-separator"></div>';
  });
  return html;
}

function renderTree(nodes, gi) {
  let html = '';
  nodes.forEach((n) => {
    html += `<div class="toc-item toc-h${n.level}" data-group="${gi}" data-heading="${n.index}" style="padding-left:${(n.level-1)*16}px;">
      <span class="toc-text">${n.text}</span>
      ${n.children.length ? '<span class="toc-collapse-icon">▾</span>' : ''}
    </div>`;
    if (n.children.length) {
      html += `<div class="toc-children">${renderTree(n.children, gi)}</div>`;
    }
  });
  return html;
}

function ensureExpanded(node) {
  const wrap = node && typeof node.closest === 'function' ? node.closest('.cgpt-collapsed-wrap') : null;
  if (wrap) {
    const btn = wrap.querySelector('.cgpt-collapse-btn.collapsed') || wrap.querySelector('.cgpt-collapse-btn[aria-pressed="true"]');
    if (btn) btn.click();
  }
}

function setupListeners(container, groups) {
  container.addEventListener('click', (e) => {
    const item = e.target.closest('.toc-item');
    if (item) {
      const gi = parseInt(item.getAttribute('data-group'));
      const hi = parseInt(item.getAttribute('data-heading'));
      const heading = groups[gi]?.headings?.[hi];
      if (heading) { ensureExpanded(heading); scrollToEl(heading); }
      return;
    }
    const header = e.target.closest('.toc-group-header-clickable');
    if (header) {
      const gi = parseInt(header.getAttribute('data-group'));
      const target = groups[gi]?.promptElement || groups[gi]?.messageElement;
      if (target) { ensureExpanded(target); scrollToEl(target); }
      return;
    }
    const collapse = e.target.closest('.toc-collapse-icon');
    if (collapse) {
      const row = collapse.closest('.toc-item');
      if (row) {
        const next = row.nextElementSibling;
        if (next && next.classList.contains('toc-children')) {
          next.style.display = next.style.display === 'none' ? 'block' : 'none';
          collapse.textContent = next.style.display === 'none' ? '▸' : '▾';
        }
      }
    }
  });
}
