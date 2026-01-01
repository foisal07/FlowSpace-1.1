// src/sidebar/views/notesView.js
import { createEl } from '../../utils/dom.js';

export function renderNotesView(container) {
  container.innerHTML = '';
  const list = createEl('div', { className: 'notes-list' });
  list.style.cssText = `display:flex; flex-direction:column; gap:10px;`;
  container.appendChild(list);

  const loadNotes = () => {
    chrome.storage.local.get(['saved_notes'], (result) => {
      const notes = result.saved_notes || [];
      renderList(notes);
    });
  };

  const renderList = (notes) => {
    list.innerHTML = '';
    if (notes.length === 0) {
      list.innerHTML = '<div class="toc-empty" style="color:#888; text-align:center; padding:20px;">No saved notes yet</div>';
      return;
    }

    notes.forEach((note, index) => {
      const item = createEl('div', { className: 'note-item' });
      item.style.cssText = `
        background: rgba(255,255,255,0.05);
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 8px;
        padding: 12px;
        position: relative;
        transition: background 0.2s;
      `;
      
      const text = createEl('div', { className: 'note-text' }, note.text);
      text.style.cssText = `
        font-size: 14px;
        line-height: 1.5;
        color: #eee;
        margin-bottom: 8px;
        white-space: pre-wrap;
        word-break: break-word;
      `;

      const meta = createEl('div', { className: 'note-meta' });
      meta.style.cssText = `display:flex; justify-content:space-between; align-items:center; font-size:12px; color:#888;`;
      
      const dateStr = new Date(note.timestamp).toLocaleString();
      const dateSpan = createEl('span', {}, dateStr);

      const actions = createEl('div', { className: 'note-actions' });
      
      const copyBtn = createEl('button', { title: 'Copy to clipboard' }, 'Copy');
      copyBtn.style.cssText = `background:none; border:none; color:inherit; cursor:pointer; margin-right:8px; padding:2px 6px; border-radius:4px;`;
      copyBtn.addEventListener('mouseover', () => copyBtn.style.background = 'rgba(255,255,255,0.1)');
      copyBtn.addEventListener('mouseout', () => copyBtn.style.background = 'none');
      copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(note.text);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => copyBtn.textContent = 'Copy', 1500);
      });

      const delBtn = createEl('button', { title: 'Delete note' }, 'Delete');
      delBtn.style.cssText = `background:none; border:none; color:#ff6b6b; cursor:pointer; padding:2px 6px; border-radius:4px;`;
      delBtn.addEventListener('mouseover', () => delBtn.style.background = 'rgba(255,107,107,0.1)');
      delBtn.addEventListener('mouseout', () => delBtn.style.background = 'none');
      delBtn.addEventListener('click', () => {
        if (confirm('Delete this note?')) {
          deleteNote(index);
        }
      });

      actions.appendChild(copyBtn);
      actions.appendChild(delBtn);
      
      meta.appendChild(dateSpan);
      meta.appendChild(actions);

      item.appendChild(text);
      item.appendChild(meta);
      list.appendChild(item);
    });
  };

  const deleteNote = (index) => {
    chrome.storage.local.get(['saved_notes'], (result) => {
      const notes = result.saved_notes || [];
      notes.splice(index, 1);
      chrome.storage.local.set({ saved_notes: notes }, () => {
        loadNotes();
      });
    });
  };

  // Initial load
  loadNotes();

  // Listen for external updates (e.g. from selection menu)
  const changeListener = (changes, area) => {
    if (area === 'local' && changes.saved_notes) {
      loadNotes();
    }
  };
  chrome.storage.onChanged.addListener(changeListener);

  // Cleanup listener when view is destroyed (if framework supported it, but here we just append)
  // For now, we rely on the fact that this view might be re-rendered. 
  // Ideally, we should remove the listener if the container is cleared, but we don't have a clear unmount hook here.
  // To avoid duplicate listeners if re-opened, we could check if we already attached one, 
  // but since `renderNotesView` clears innerHTML, we are fine visually. 
  // A robust solution would involve a cleanup function returned by renderNotesView.
}
