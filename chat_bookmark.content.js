// // /* ==========================================================================
//    ChatGPT – Chat-level Bookmarks (caret UX + Projects insertion + dedupe)
//    ==========================================================================

(() => {
  // --- Prevent duplicate injection inside iframes (seen in Projects) ---
  if (window.top !== window.self) return;

  // ---------- Config ----------
  const STORAGE_KEY = "cgpt_chat_bookmarks";
  const COLLAPSE_KEY = "cgpt_bm_collapsed";
  const MAX_BOOKMARKS = 500;
  const SECTION_ID = "cgpt-bm-section";
  const LIST_ID = "cgpt-bm-list";
  const PIN_LIST_ID = "cgpt-pin-list";
  const PIN_SECTION_ID = "cgpt-pin-section";
  const PIN_COLLAPSE_KEY = "cgpt_pin_collapsed";
  const HEADER_BTN_ID = "cgpt-bm-header-btn";
  const MINI_FAB_ID = "cgpt-bm-mini-fab";
  const URL_CHECK_MS = 500;

  // ---------- Storage helpers ----------
  const sto = {
    async get(keys) {
      try {
        return await new Promise((res) =>
          chrome.storage.sync.get(keys, (v) => res(v))
        );
      } catch {
        const out = {};
        for (const k of keys)
          out[k] = JSON.parse(localStorage.getItem(k) || "null");
        return out;
      }

  async function renderPinsSidebarList() {
    const listEl = document.getElementById(PIN_LIST_ID);
    if (!listEl) return;
    const pins = await readPins();
    listEl.innerHTML = "";
    if (!pins.length) {
      const empty = document.createElement("div");
      empty.className = "cgpt-bm-empty";
      empty.textContent = "No pinned messages yet.";
      listEl.appendChild(empty);
      return;
    }
    const items = pins.slice().reverse();
    for (const p of items) {
      const deep = p && p.chatUrl ? `${p.chatUrl}${p.messageId ? `#msg-${p.messageId}` : ''}` : '#';
      const full = (p.contentText || '').replace(/\s+/g, ' ').trim();
      const text = full.length > 160 ? full.slice(0, 160) + '…' : full;
      const a = document.createElement('a');
      a.className = 'cgpt-bm-item';
      a.href = deep;
      a.title = full || 'Pinned message';
      a.setAttribute('data-pin-id', p.messageId || '');
      a.innerHTML = `<span class="cgpt-bm-item-text">${escapeHTML(text)}</span>`;
      listEl.appendChild(a);
    }
  }
    },
    async set(obj) {
      try {
        return await new Promise((res) =>
          chrome.storage.sync.set(obj, () => res())
        );
      } catch {
        for (const [k, v] of Object.entries(obj))
          localStorage.setItem(k, JSON.stringify(v));
      }
    },
  };

  // ---------- URL / Title ----------
  function getChatIdFromUrl(url = location.href) {
    const m = url.match(/\/c\/([a-z0-9-]{10,})/i);
    return m ? m[1] : null;
  }
  function getChatUrl() {
    const id = getChatIdFromUrl();
    return id ? `${location.origin}/c/${id}` : location.href;
  }
  function getChatTitle() {
    const h1 = document.querySelector("header h1, main h1, h1");
    if (h1?.textContent?.trim()) return h1.textContent.trim();
    const active = document.querySelector(
      "aside nav a[aria-current='page'], nav a[aria-current='page']"
    );
    if (active?.textContent?.trim()) return active.textContent.trim();
    if (document.title)
      return document.title.replace(/\s*-\s*ChatGPT\b/i, "").trim();
    return "Untitled chat";
  }

  // ---------- Bookmarks ----------
  async function readBookmarks() {
    const { [STORAGE_KEY]: arr = [] } = await sto.get([STORAGE_KEY]);
    return Array.isArray(arr) ? arr : [];
  }
  async function writeBookmarks(list) {
    await sto.set({ [STORAGE_KEY]: list.slice(-MAX_BOOKMARKS) });
  }
  async function isBookmarked(chatId) {
    if (!chatId) return false;
    const list = await readBookmarks();
    return list.some((b) => b.chatId === chatId);
  }
  async function addBookmark() {
    const chatId = getChatIdFromUrl();
    if (!chatId) throw new Error("No chat id yet.");
    const list = await readBookmarks();
    if (list.some((b) => b.chatId === chatId)) return false;
    list.push({
      chatId,
      title: getChatTitle(),
      url: getChatUrl(),
      createdISO: new Date().toISOString(),
    });
    await writeBookmarks(list);
    return true;
  }
  async function removeBookmark(chatId) {
    if (!chatId) return false;
    const list = await readBookmarks();
    const next = list.filter((b) => b.chatId !== chatId);
    await writeBookmarks(next);
    return next.length !== list.length;
  }

  // ---------- Header star button ----------
  // function createBookmarkIcon(filled) {
  //   const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  //   svg.setAttribute("viewBox", "0 0 24 24");
  //   svg.setAttribute("width", "18");
  //   svg.setAttribute("height", "18");
  //   const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  //   path.setAttribute(
  //     "d",
  //     filled
  //       ? "M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.62L12 2 9.19 8.62 2 9.24l5.46 4.73L5.82 21z"
  //       : "M22 9.24l-7.19-.62L12 2 9.19 8.62 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.64-7.03L22 9.24zm-10 6.11-3.76 2.27 1-4.28-3.32-2.87 4.38-.38L12 6.1l1.71 4 4.38.38-3.32 2.87 1 4.28L12 15.35z"
  //   );
  //   svg.appendChild(path);
  //   if (!filled) svg.classList.add("cgpt-bm-star-outline");
  //   return svg;
  // }
  // ---------- Header folder button ----------
  function createFolderIcon(filled = false) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("fill", filled ? "#2D9AA5" : "none");

    const path = document.createElementNS(ns, "path");
    path.setAttribute(
      "d",
      "M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"
    );
    path.setAttribute("stroke", filled ? "#2D9AA5" : "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");

    svg.appendChild(path);
    return svg;
  }

  function findHeaderActionsContainer() {
    const header =
      document.querySelector("header") || document.querySelector("main header");
    if (!header) return null;

    const shareWords = [
      "share",
      "megoszt",
      "compart",
      "partager",
      "teilen",
      "condivid",
      "подел",
      "공유",
      "共有",
      "分享",
    ];
    const buttons = Array.from(
      header.querySelectorAll("button, a[role='button']")
    );
    const shareBtn = buttons.find((el) => {
      const label = (
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.textContent ||
        ""
      )
        .toLowerCase()
        .trim();
      return shareWords.some((w) => label.includes(w));
    });

    if (shareBtn?.parentElement)
      return { parent: shareBtn.parentElement, before: shareBtn };

    const groups = Array.from(header.querySelectorAll("div, nav")).filter((g) =>
      g.querySelector("button, a[role='button']")
    );
    const rightMost = groups.at(-1);
    return { parent: rightMost || header, before: null };
  }

  function dedupeHeaderButtons(preferredContainer) {
    const buttons = Array.from(
      document.querySelectorAll(`#${CSS.escape(HEADER_BTN_ID)}`)
    );
    if (buttons.length <= 1) return;
    let keep = preferredContainer
      ? buttons.find((b) => preferredContainer.contains(b))
      : null;
    if (!keep)
      keep = buttons.find((b) => b.offsetParent !== null) || buttons[0];
    buttons.forEach((b) => {
      if (b !== keep) b.remove();
    });
  }

  function moveOrCreateHeaderButton(mount) {
    let btn = document.getElementById(HEADER_BTN_ID);

    if (btn) {
      if (!mount.parent.contains(btn)) {
        btn.remove();
        btn = null;
      } else if (mount.before && btn !== mount.before.previousSibling) {
        mount.parent.insertBefore(btn, mount.before);
      } else if (!mount.before && btn.parentElement !== mount.parent) {
        mount.parent.appendChild(btn);
      }
    }

    if (!btn) {
      btn = document.createElement("button");
      btn.id = HEADER_BTN_ID;
      btn.className = "cgpt-bm-topbtn";
      btn.type = "button";
      btn.title = "Add to folder";
      btn.setAttribute("aria-label", "Add to folder");
      // Initial state "Add"
      btn.innerHTML = `<span class="cgpt-bm-icon"></span><span class="cgpt-bm-label">Add</span>`;

      (async () => {
        // Init icon immediately
        btn.querySelector(".cgpt-bm-icon").appendChild(createFolderIcon(false));
        
        // Then check state
        const id = getChatIdFromUrl();
        if (id) {
           await refreshHeaderButtonState();
        }
      })();

      btn.addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        // Show folder dropdown
        showFolderDropdown(btn);
      });

      if (mount.before) mount.parent.insertBefore(btn, mount.before);
      else mount.parent.appendChild(btn);
    }

    document.getElementById(MINI_FAB_ID)?.remove();
    dedupeHeaderButtons(mount.parent);
  }

  let headerEnsureScheduled = false;
  function ensureHeaderButton() {
    if (headerEnsureScheduled) return;
    headerEnsureScheduled = true;
    requestAnimationFrame(() => {
      headerEnsureScheduled = false;
      const mount = findHeaderActionsContainer();
      if (!mount) {
        ensureMiniFabFallback();
        return;
      }
      moveOrCreateHeaderButton(mount);
    });
  }

  // ---------- Mini floating fallback ----------
  let miniFabMounted = false;
  function ensureMiniFabFallback() {
    if (miniFabMounted || document.getElementById(MINI_FAB_ID)) return;
    if (
      document.querySelector("header") ||
      document.querySelector("main header")
    )
      return;

    const fab = document.createElement("button");
    fab.id = MINI_FAB_ID;
    fab.className = "cgpt-bm-mini-fab";
    fab.type = "button";
    fab.title = "Bookmark this chat";
    fab.setAttribute("aria-label", "Bookmark this chat");
    fab.innerHTML = `<span class="cgpt-bm-icon"></span>`;
    fab.querySelector(".cgpt-bm-icon").appendChild(createBookmarkIcon(false));
    fab.addEventListener("click", async (e) => {
      e.preventDefault();
      const id = getChatIdFromUrl();
      if (!id) return;
      const on = await isBookmarked(id);
      if (on) {
        await removeBookmark(id);
        fab.classList.remove("is-bookmarked");
        fab.querySelector(".cgpt-bm-icon").innerHTML = "";
        fab
          .querySelector(".cgpt-bm-icon")
          .appendChild(createBookmarkIcon(false));
      } else {
        await addBookmark();
        fab.classList.add("is-bookmarked");
        fab.querySelector(".cgpt-bm-icon").innerHTML = "";
        fab
          .querySelector(".cgpt-bm-icon")
          .appendChild(createBookmarkIcon(true));
        setCollapsed(false);
        renderSidebarList();
      }
    });
    document.body.appendChild(fab);
    miniFabMounted = true;
  }

  const headerWatch = new MutationObserver(() => {
    if (
      document.querySelector("header") ||
      document.querySelector("main header")
    ) {
      document.getElementById(MINI_FAB_ID)?.remove();
    }
  });
  headerWatch.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  // ---------- Sidebar: inject BEFORE "Projects" with gap from "GPTs" ----------
  function findSidebarNavContainer() {
    const aside = document.querySelector("aside");
    return aside?.querySelector("nav") || aside || null;
  }

  function findProjectsAnchor(navRoot) {
    // Look for a heading-like element whose text contains "Projects"
    const candidates = navRoot.querySelectorAll(
      "h3, div[role='heading'], button, a[role='button']"
    );
    for (const el of candidates) {
      const t = (el.textContent || "").trim().toLowerCase();
      if (t && /projects/.test(t)) {
        // container block is typically the parent of the heading
        return el.parentElement || el;
      }
    }
    return null;
  }

  function prevSiblingText(el) {
    let p = el?.previousElementSibling;
    while (p && !(p.textContent || "").trim()) p = p.previousElementSibling;
    return (p?.textContent || "").trim();
  }

  async function ensureSidebarSection() {
    if (document.getElementById(SECTION_ID)) return;
    const nav = findSidebarNavContainer();
    if (!nav) return;

    const projectsBlock = findProjectsAnchor(nav);

    const section = document.createElement("div");
    section.id = SECTION_ID;
    // default CLOSED
    section.className = "cgpt-bm-section is-collapsed";
    section.innerHTML = `
      <div class="cgpt-bm-header" role="button" tabindex="0" aria-expanded="false" aria-controls="cgpt-bm-panel">
        <span class="cgpt-bm-item-icon cgpt-bm-icon" aria-hidden="true">
          <svg width="100%" height="100%" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M5 7.8C5 6.11984 5 5.27976 5.32698 4.63803C5.6146 4.07354 6.07354 3.6146 6.63803 3.32698C7.27976 3 8.11984 3 9.8 3H14.2C15.8802 3 16.7202 3 17.362 3.32698C17.9265 3.6146 18.3854 4.07354 18.673 4.63803C19 5.27976 19 6.11984 19 7.8V21L12 17L5 21V7.8Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </span>
        <span class="cgpt-bm-title">Bookmarks</span>
        <span class="cgpt-bm-caret-down">
          <svg viewBox="0 0 24 24" width="16" height="16">
            <path
              d="M6 9l6 6 6-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
      </div>
      <div class="cgpt-bm-panel" id="cgpt-bm-panel" style="height:0">
        <div class="cgpt-bm-list" id="${LIST_ID}"></div>
      </div>
    `;

    //       <path
    //         d="M9 6l6 6-6 6"
    //         fill="none"
    //         stroke="currentColor"
    //         stroke-width="2"
    //         stroke-linecap="round"
    //         stroke-linejoin="round"
    //       />
    //     </svg>
    //   </span>
    //   <span class="cgpt-bm-caret-down">
    //     <svg viewBox="0 0 24 24" width="16" height="16">
    //       <path
    //         d="M6 9l6 6 6-6"
    //         fill="none"
    //         stroke="currentColor"
    //         stroke-width="2"
    //         stroke-linecap="round"
    //         stroke-linejoin="round"
    //       />
    //     </svg>
    //   </span>
    // </span>;

    if (projectsBlock) {
      projectsBlock.insertAdjacentElement("beforebegin", section);

      // If previous sibling looks like "GPTs", add a little gap
      const prevText = prevSiblingText(section);
      if (/^gpts?$/i.test(prevText) || /gpts/i.test(prevText)) {
        section.classList.add("cgpt-bm-gap-from-gpts");
      }
    } else {
      // Fallback: append near the top, else end
      const firstGroup = nav.firstElementChild || nav;
      firstGroup.insertAdjacentElement("afterend", section);
    }

    const header = section.querySelector(".cgpt-bm-header");
    header.addEventListener("click", toggleSection);
    header.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleSection();
      }
    });

    async function toggleSection() {
      const collapsed = section.classList.toggle("is-collapsed");
      header.setAttribute("aria-expanded", String(!collapsed));
      await sto.set({ [COLLAPSE_KEY]: collapsed });
      animatePanelHeight();
    }

    // Respect stored state, but default is collapsed=true
    const storedCollapsed = (await sto.get([COLLAPSE_KEY]))[COLLAPSE_KEY];
    const shouldCollapse =
      storedCollapsed === undefined ? true : !!storedCollapsed;
    section.classList.toggle("is-collapsed", shouldCollapse);
    header.setAttribute("aria-expanded", String(!shouldCollapse));

    animatePanelHeight();
    await renderSidebarList();
  }

  async function ensurePinsSection() {
    // Remove if exists
    const existing = document.getElementById(PIN_SECTION_ID);
    if (existing) existing.remove();
  }

  function animatePanelHeight() {
    const section = document.getElementById(SECTION_ID);
    const panel = section?.querySelector(".cgpt-bm-panel");
    if (!section || !panel) return;

    if (section.classList.contains("is-collapsed")) {
      panel.style.height = `${panel.getBoundingClientRect().height}px`;
      panel.getBoundingClientRect();
      panel.style.height = "0px";
    } else {
      panel.style.height = "auto";
      const target = panel.getBoundingClientRect().height;
      panel.style.height = "0px";
      panel.getBoundingClientRect();
      panel.style.height = `${target}px`;
      setTimeout(() => (panel.style.height = "auto"), 220);
    }
  }

  function animatePanelHeightById(sectionId) {
    const section = document.getElementById(sectionId);
    const panel = section?.querySelector(".cgpt-bm-panel");
    if (!section || !panel) return;
    if (section.classList.contains("is-collapsed")) {
      panel.style.height = `${panel.getBoundingClientRect().height}px`;
      panel.getBoundingClientRect();
      panel.style.height = "0px";
    } else {
      panel.style.height = "auto";
      const target = panel.getBoundingClientRect().height;
      panel.style.height = "0px";
      panel.getBoundingClientRect();
      panel.style.height = `${target}px`;
      setTimeout(() => (panel.style.height = "auto"), 220);
    }
  }

  function escapeHTML(s) {
    return (s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function renderSidebarList() {
    const listEl = document.getElementById(LIST_ID);
    if (!listEl) return;
    const data = await readBookmarks();
    listEl.innerHTML = "";

    if (!data.length) {
      const empty = document.createElement("div");
      empty.className = "cgpt-bm-empty";
      empty.textContent = "No bookmarks yet.";
      listEl.appendChild(empty);
      return;
    }
    const items = data
      .slice()
      .sort((a, b) => (a.createdISO < b.createdISO ? 1 : -1));
    for (const b of items) {
      const row = document.createElement("a");
      row.className = "cgpt-bm-item";
      row.href = b.url;
      row.title = b.title;
      row.setAttribute("data-chat-id", b.chatId);
      row.innerHTML = `
        <span class="cgpt-bm-item-text">${escapeHTML(b.title)}</span>
        <button class="cgpt-bm-del" type="button" aria-label="Remove bookmark" title="Remove">
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path d="M3 6h18M8 6l1-2h6l1 2m-1 0v12a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V6m3 4v6m4-6v6"
                  stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
          </svg>
        </button>
      `;
      row.querySelector(".cgpt-bm-del").addEventListener("click", async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await removeBookmark(b.chatId);
        await renderSidebarList();
        pulseSidebarAfterChange(false);
        const curr = getChatIdFromUrl();
        if (curr && curr === b.chatId) refreshHeaderButtonState();
      });
      listEl.appendChild(row);
    }
  }

  // ---------- Pins helpers ----------
  async function readPins() {
    const { pinned = [] } = await sto.get(["pinned"]);
    return Array.isArray(pinned) ? pinned : [];
  }

  function pulseSidebarAfterChange(added = true) {
    const sec = document.getElementById(SECTION_ID);
    if (!sec) return;
    sec.classList.remove("cgpt-bm-pulse-add", "cgpt-bm-pulse-del");
    void sec.offsetWidth;
    sec.classList.add(added ? "cgpt-bm-pulse-add" : "cgpt-bm-pulse-del");
    setTimeout(
      () => sec.classList.remove("cgpt-bm-pulse-add", "cgpt-bm-pulse-del"),
      500
    );
  }

  async function refreshHeaderButtonState() {
    const btn = document.getElementById(HEADER_BTN_ID);
    if (!btn) return;
    const id = getChatIdFromUrl();
    if (!id) {
       btn.querySelector(".cgpt-bm-label").textContent = "Add";
       btn.querySelector(".cgpt-bm-icon").innerHTML = "";
       btn.querySelector(".cgpt-bm-icon").appendChild(createFolderIcon(false));
       btn.classList.remove("is-bookmarked");
       return;
    }

    chrome.storage.local.get(['work_folders'], (res) => {
      const folders = res.work_folders || [];
      // Find if chat is in any folder
      // Recursion helper to find chat in folder tree
      const findChatInFolders = (folderList) => {
        for (const f of folderList) {
          if (f.chats && f.chats.some(c => c.id === id || c.url && c.url.includes(id))) {
            return f;
          }
        }
        return null;
      };

      const foundFolder = findChatInFolders(folders);
      const iconWrap = btn.querySelector(".cgpt-bm-icon");
      const label = btn.querySelector(".cgpt-bm-label");
      
      iconWrap.innerHTML = "";
      iconWrap.appendChild(createFolderIcon(!!foundFolder));
      
      if (foundFolder) {
        btn.classList.add("is-bookmarked");
        label.textContent = foundFolder.name;
      } else {
        btn.classList.remove("is-bookmarked");
        label.textContent = "Add";
      }
    });
  }

  function showFolderDropdown(btn) {
      const existing = document.getElementById("cgpt-folder-dropdown");
      if (existing) {
          existing.remove();
          return;
      }

      const dropdown = document.createElement("div");
      dropdown.id = "cgpt-folder-dropdown";
      dropdown.style.cssText = `
        position: absolute;
        top: 100%;
        left: 0;
        margin-top: 8px;
        background: var(--navgpt-bg, #1e1e1e);
        border: 1px solid rgba(255,255,255,0.1);
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        z-index: 1000;
        min-width: 200px;
        max-height: 300px;
        overflow-y: auto;
        padding: 6px;
        color: var(--navgpt-fg, #fff);
        font-size: 14px;
      `;

      // Loading
      dropdown.innerHTML = `<div style="padding:8px; opacity:0.7;">Loading folders...</div>`;
      
      // Ensure btn's parent is relative so absolute positioning works relative to it
      // But button might be in flex container. 
      // safer to append to body and use getBoundingClientRect if needed, but simplistic approach first:
      // Try to append to button's parent if it's "safe". 
      // The button is usually in a flex row.
      
      // Better approach: append to body, position absolute based on rect
      document.body.appendChild(dropdown);
      
      const rect = btn.getBoundingClientRect();
      const top = rect.bottom + window.scrollY + 8;
      const left = rect.left + window.scrollX;
      
      dropdown.style.top = `${top}px`;
      dropdown.style.left = `${left}px`;
      
      
      // Load folders
      chrome.storage.local.get(['work_folders'], (res) => {
          const folders = res.work_folders || [];
          renderFolderList(dropdown, folders, btn);
      });
      
      // Close on click outside
      const closeHandler = (e) => {
          if (!dropdown.contains(e.target) && !btn.contains(e.target)) {
              dropdown.remove();
              document.removeEventListener("click", closeHandler);
          }
      };
      setTimeout(() => document.addEventListener("click", closeHandler), 0);
  }

  function renderFolderList(container, folders, btn) {
      container.innerHTML = "";
      if (!folders.length) {
          container.innerHTML = `<div style="padding:8px; opacity:0.7;">No folders created</div>`;
          return;
      }

      const appendFolder = (folder, depth = 0) => {
          const item = document.createElement("div");
          item.style.cssText = `
            padding: 6px 10px;
            padding-left: ${10 + depth * 12}px;
            cursor: pointer;
            border-radius: 4px;
            display: flex; align-items: center; gap: 8px;
          `;
          item.innerHTML = `
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
            <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHTML(folder.name)}</span>
          `;
          item.addEventListener("mouseenter", () => item.style.backgroundColor = "rgba(255,255,255,0.1)");
          item.addEventListener("mouseleave", () => item.style.backgroundColor = "transparent");
          
          item.addEventListener("click", async () => {
              await addChatToFolder(folder);
              container.remove();
          });

          container.appendChild(item);

          // Subfolders
          const subs = folders.filter(f => f.parentId === folder.id);
          subs.forEach(s => appendFolder(s, depth + 1));
      };

      const roots = folders.filter(f => !f.parentId);
      roots.forEach(r => appendFolder(r, 0));
  }

  async function addChatToFolder(folder) {
      const chatId = getChatIdFromUrl();
      if (!chatId) {
          showToast("Open a chat first");
          return;
      }
      
      const chatTitle = getChatTitle();
      const chatUrl = getChatUrl();

      chrome.storage.local.get(['work_folders'], (res) => {
          const folders = res.work_folders || [];
          
          // First remove chat from any other folder? Or allow multiple?
          // User said "add chat to THAT folder". Implies move or unique.
          // Usually bookmarking implies one location or tagging. 
          // Let's assume unique for "Add to folder" header button to keep "Add" state consistent.
          // So we iterate and remove instance of this chat from all folders
          
          folders.forEach(f => {
              if (f.chats) {
                   f.chats = f.chats.filter(c => c.id !== chatId && (!c.url || !c.url.includes(chatId)));
              }
          });

          // Find target folder again in fresh list
          const target = folders.find(f => f.id === folder.id);
          if (target) {
              if (!target.chats) target.chats = [];
              target.chats.push({
                  id: chatId,
                  title: chatTitle,
                  url: chatUrl,
                  timestamp: Date.now()
              });
              
               chrome.storage.local.set({ work_folders: folders }, () => {
                   refreshHeaderButtonState();
                   showToast(`Added to "${folder.name}"`);
               });
          }
      });
  }

  function showToast(text) {
      const toast = document.createElement('div');
      // Blue tick icon
      toast.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;">
            <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        <span>${text}</span>
      `;
      toast.style.cssText = `
          position: fixed; top: 24px; left: 50%; transform: translateX(-50%) translateY(-10px);
          background: #ffffff; color: #171717; padding: 10px 18px; border-radius: 99px;
          font-size: 14px; font-weight: 500; box-shadow: 0 10px 30px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.05);
          z-index: 2147483647; opacity: 0; transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
          display: flex; align-items: center; gap: 10px; pointer-events: none;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      `;
      document.body.appendChild(toast);
      
      requestAnimationFrame(() => {
          toast.style.opacity = '1';
          toast.style.transform = 'translateX(-50%) translateY(0)';
      });

      setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(-50%) translateY(-10px)';
        setTimeout(() => toast.remove(), 200);
      }, 2000);
  }

  // ---------- Observers & timers ----------
  let observerScheduled = false;
  const rootObs = new MutationObserver(() => {
    if (observerScheduled) return;
    observerScheduled = true;
    requestAnimationFrame(() => {
      observerScheduled = false;
      ensureHeaderButton();
      ensureSidebarSection();
      ensurePinsSection();
    });
  });
  rootObs.observe(document.documentElement, { childList: true, subtree: true });

  let lastUrl = location.href;
  setInterval(async () => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      await refreshHeaderButtonState();
      ensureSidebarSection();
      ensurePinsSection();
      ensureHeaderButton();
    }
  }, URL_CHECK_MS);

  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area !== "sync") return;
    if (changes[STORAGE_KEY]) {
      renderSidebarList();
      refreshHeaderButtonState();
    }
    if (changes["pinned"]) {
      renderPinsSidebarList();
    }
    if (COLLAPSE_KEY in changes) {
      setCollapsed(changes[COLLAPSE_KEY].newValue);
      animatePanelHeight();
    }
  });

  // Also refresh pins list when background broadcasts updates
  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.action === 'pins_updated') {
        ensurePinsSection();
        setPinCollapsed(false);
        renderPinsSidebarList();
      }
    });
  } catch {}

  // Fallback: custom event to refresh pins
  try {
    window.addEventListener('navgpt:pins-updated', () => {
      ensurePinsSection();
      setPinCollapsed(false);
      renderPinsSidebarList();
      animatePanelHeightById(PIN_SECTION_ID);
    });
  } catch {}

  // ---------- Collapsed state helpers ----------
  async function isCollapsed() {
    const { [COLLAPSE_KEY]: v } = await sto.get([COLLAPSE_KEY]);
    return v === undefined ? true : !!v;
  }
  async function setCollapsed(v) {
    await sto.set({ [COLLAPSE_KEY]: !!v });
    const sec = document.getElementById(SECTION_ID);
    if (sec) sec.classList.toggle("is-collapsed", !!v);
  }

  async function isPinCollapsed() {
    const { [PIN_COLLAPSE_KEY]: v } = await sto.get([PIN_COLLAPSE_KEY]);
    return v === undefined ? true : !!v;
  }
  async function setPinCollapsed(v) {
    await sto.set({ [PIN_COLLAPSE_KEY]: !!v });
    const sec = document.getElementById(PIN_SECTION_ID);
    if (sec) sec.classList.toggle("is-collapsed", !!v);
  }

  // ---------- Init ----------
  ensureHeaderButton();
  ensureSidebarSection();
  ensurePinsSection();
  setTimeout(ensureMiniFabFallback, 1800);
})();
