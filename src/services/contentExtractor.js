// src/services/contentExtractor.js
import { createEl } from '../utils/dom.js';

export const SELECTORS = {
  USER: '[data-message-author-role="user"]',
  ASSISTANT: '[data-message-author-role="assistant"]',
  HEADINGS: 'h1, h2, h3, h4, h5, h6'
};

export function extractResponseGroups() {
  const users = document.querySelectorAll(SELECTORS.USER);
  const assistants = document.querySelectorAll(SELECTORS.ASSISTANT);
  return Array.from(assistants).map((msg, i) => {
    const promptEl = i < users.length ? users[i] : null;
    const promptText = promptEl ? (promptEl.textContent || '').trim() : '';
    const headings = msg.querySelectorAll(SELECTORS.HEADINGS);
    const messageText = (msg.textContent || '').trim();
    const preview = messageText.length > 50 ? messageText.slice(0, 50) + '...' : messageText;
    return {
      messageIndex: i,
      messageElement: msg,
      promptElement: promptEl,
      headings: Array.from(headings),
      prompt: promptText.length > 50 ? promptText.substring(0, 200) + '...' : promptText,
      preview
    };
  });
}

export function buildHeadingsTree(headings) {
  const tree = []; const stack = [];
  headings.forEach((h, i) => {
    const level = parseInt(h.tagName.charAt(1));
    const node = { index: i, level, text: (h.textContent||'').trim(), children: [], heading: h };
    while (stack.length && stack[stack.length-1].level >= node.level) stack.pop();
    if (stack.length) stack[stack.length-1].children.push(node); else tree.push(node);
    stack.push(node);
  });
  return tree;
}
