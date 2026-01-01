// src/sidebar/sidebar.js
import { createEl } from '../utils/dom.js';
import { renderTOC } from './views/tocView.js';
import { renderPinsView } from './views/pinsView.js';
import { renderNotesView } from './views/notesView.js';

export class Sidebar {
  constructor() {
    this.mode = 'toc'; // 'toc' | 'pins'
    this.host = null;
    this.shadow = null;
    this.sidebar = null;
    this.isOpen = false;
  }

  mount() {
    if (this.host) return this;
    this.host = createEl('div', { id: 'navgpt-sidebar-host' });
    this.host.style.cssText = `position:fixed; top:0; right:0; height:100vh; width:320px; z-index:2147483647; pointer-events:none;`;
    document.documentElement.appendChild(this.host);
    this.shadow = this.host.attachShadow({ mode: 'open' });

    // Container
    this.sidebar = createEl('div', { id: 'chatgpt-toc-sidebar', role: 'dialog', 'aria-labelledby': 'toc-title', 'aria-describedby': 'toc-content' });
    this.sidebar.style.cssText = `display:flex; flex-direction:column; background:rgba(20,20,20,.96); color:#eee; width:100%; height:100%; transform:translateX(100%); transition:transform .3s ease; pointer-events:auto; border-left:1px solid rgba(255,255,255,.08);`;

    // Header
    const header = createEl('div', { className: 'toc-header' });
    header.style.cssText = `display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-bottom:1px solid rgba(255,255,255,.08);`;
    const title = createEl('h3', { id: 'toc-title', className: 'toc-title' }, 'Navigate messages');
    title.style.cssText = `margin:0; font-size:16px; font-weight:600;`;
    const close = createEl('button', { id: 'toc-close', 'aria-label': 'Close' }, '×');
    close.style.cssText = `background:none; color:inherit; border:none; font-size:18px; cursor:pointer;`;
    header.appendChild(title); header.appendChild(close);

    // Content
    const content = createEl('div', { id: 'toc-content', className: 'toc-content' });
    content.style.cssText = `padding:10px 12px; overflow:auto; flex:1;`;

    this.sidebar.appendChild(header);
    this.sidebar.appendChild(content);
    this.shadow.appendChild(this.sidebar);

    close.addEventListener('click', () => this.close());
    return this;
  }

  open(mode = this.mode) {
    this.mode = mode;
    this.mount();
    this.sidebar.style.transform = 'translateX(0)';
    this.isOpen = true;
    const title = this.shadow.getElementById('toc-title');
    const content = this.shadow.getElementById('toc-content');
    if (mode === 'pins') {
      title.textContent = 'Pinned message';
      renderPinsView(content);
    } else if (mode === 'notes') {
      title.textContent = 'Saved notes';
      renderNotesView(content);
    } else {
      title.textContent = 'Navigate messages';
      renderTOC(content);
    }
  }

  close() {
    if (!this.sidebar) return;
    this.sidebar.style.transform = 'translateX(100%)';
    this.isOpen = false;
  }
}
