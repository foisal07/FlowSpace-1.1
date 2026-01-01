// src/utils/dom.js
export function createEl(tag, attrs = {}, html = "") {
  const el = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (k === "className") el.className = v;
    else if (k === "innerHTML") el.innerHTML = v;
    else el.setAttribute(k, v);
  });
  if (html && !attrs.innerHTML) el.textContent = html;
  return el;
}

export function on(el, events) {
  Object.entries(events || {}).forEach(([evt, handler]) => {
    if (typeof handler === "function") el.addEventListener(evt, handler);
  });
}

export function scrollToEl(el, options = {}) {
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "start", ...options });
}

export function highlight(el, ms = 2000) {
  if (!el) return;
  const orig = { bg: el.style.backgroundColor, tr: el.style.transition };
  el.style.backgroundColor = "#e3f2fd";
  el.style.transition = "background-color 0.3s ease";
  setTimeout(() => {
    el.style.backgroundColor = orig.bg;
    el.style.transition = orig.tr;
  }, ms);
}
