// src/services/pinsService.js
const KEY = 'pinned';

function readLocal() {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function writeLocal(arr) {
  try { localStorage.setItem(KEY, JSON.stringify(arr)); } catch {}
}

function broadcast() {
  try { chrome.runtime?.sendMessage?.({ action: 'pins_updated' }); } catch {}
  try { window.dispatchEvent(new CustomEvent('navgpt:pins-updated')); } catch {}
}

export function getPins(cb) {
  try {
    chrome.storage.sync.get({ [KEY]: [] }, (data) => cb(data[KEY] || []));
  } catch {
    cb(readLocal());
  }
}

export function addPin(pin, cb) {
  getPins((arr) => {
    const next = [...arr, pin];
    try {
      chrome.storage.sync.set({ [KEY]: next }, () => {
        broadcast();
        cb && cb(next);
      });
    } catch {
      writeLocal(next);
      broadcast();
      cb && cb(next);
    }
  });
}

export function deletePinAt(index, cb) {
  getPins((arr) => {
    const next = arr.filter((_, i) => i !== index);
    try {
      chrome.storage.sync.set({ [KEY]: next }, () => {
        broadcast();
        cb && cb(next);
      });
    } catch {
      writeLocal(next);
      broadcast();
      cb && cb(next);
    }
  });
}

export function removePinByMessageId(messageId, cb) {
  getPins((arr) => {
    const idx = arr.findIndex(p => p && p.messageId === messageId);
    if (idx === -1) { cb && cb(arr, -1); return; }
    const next = arr.filter((_, i) => i !== idx);
    try {
      chrome.storage.sync.set({ [KEY]: next }, () => {
        broadcast();
        cb && cb(next, idx);
      });
    } catch {
      writeLocal(next);
      broadcast();
      cb && cb(next, idx);
    }
  });
}
