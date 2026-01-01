// NavGPT - Navigation for ChatGPT
// Refactored modular structure

/**
 * Configuration and constants
 */
const CONFIG = {
  SELECTORS: {
    USER_MESSAGE: '[data-message-author-role="user"]',
    ASSISTANT_MESSAGE: '[data-message-author-role="assistant"]',
    MAIN_CONTENT: "main",
    HEADINGS: "h1, h2, h3, h4, h5, h6",
  },
  TIMING: {
    POLL_INTERVAL: 2000,
    SCROLL_DELAY: 500,
    HIGHLIGHT_DURATION: 2000,
  },
  DIMENSIONS: {
    SIDEBAR_WIDTH: 300,
    MOBILE_SIDEBAR_WIDTH: 280,
  },
  STYLES: {
    PRIMARY_COLOR: "#10a37f",
    HOVER_COLOR: "#0d8a6f",
    HIGHLIGHT_COLOR: "#ffeb3b",
    BACKGROUND_HIGHLIGHT: "#e3f2fd",
  },
};

/**
 * Error handling utility
 */
class ErrorHandler {
  static logError(error, context = "") {
    console.error(`[NavGPT${context ? ` - ${context}` : ""}]`, error);
  }

  static handleError(error, context = "", fallback = null) {
    this.logError(error, context);
    return fallback;
  }

  static safeExecute(fn, context = "", fallback = null) {
    try {
      return fn();
    } catch (error) {
      return this.handleError(error, context, fallback);
    }
  }
}

/**
 * Validation utilities
 */
class Validator {
  static isValidElement(element) {
    return element && element instanceof Element;
  }

  static isValidSelector(selector) {
    return typeof selector === "string" && selector.length > 0;
  }

  static isValidNumber(value) {
    return typeof value === "number" && !isNaN(value) && isFinite(value);
  }

  static isValidString(value) {
    return typeof value === "string" && value.trim().length > 0;
  }
}

/**
 * Theme management utility
 */
class ThemeManager {
  constructor() {
    this.isDarkMode = false;
    this.init();
  }

  init() {
    try {
      this.updateTheme();
      this.observeThemeChanges();
    } catch (error) {
      ErrorHandler.logError(error, "ThemeManager.init");
    }
  }

  detectDarkMode() {
    try {
      return (
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
      );
    } catch (error) {
      ErrorHandler.logError(error, "ThemeManager.detectDarkMode");
      return false;
    }
  }

  updateTheme() {
    try {
      const wasDarkMode = this.isDarkMode;
      this.isDarkMode = this.detectDarkMode();

      if (wasDarkMode !== this.isDarkMode) {
        this.notifyThemeChange();
      }
    } catch (error) {
      ErrorHandler.logError(error, "ThemeManager.updateTheme");
    }
  }

  observeThemeChanges() {
    try {
      if (window.matchMedia) {
        const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
        mediaQuery.addEventListener("change", () => this.updateTheme());
      }
    } catch (error) {
      ErrorHandler.logError(error, "ThemeManager.observeThemeChanges");
    }
  }

  notifyThemeChange() {
    try {
      document.dispatchEvent(
        new CustomEvent("themeChanged", {
          detail: { isDarkMode: this.isDarkMode },
        })
      );
    } catch (error) {
      ErrorHandler.logError(error, "ThemeManager.notifyThemeChange");
    }
  }
}

/**
 * Content extraction and parsing utilities
 */
class ContentExtractor {
  static extractResponseGroups() {
    return ErrorHandler.safeExecute(
      () => {
        if (
          !Validator.isValidSelector(CONFIG.SELECTORS.USER_MESSAGE) ||
          !Validator.isValidSelector(CONFIG.SELECTORS.ASSISTANT_MESSAGE)
        ) {
          throw new Error("Invalid selectors in configuration");
        }

        const userPrompts = document.querySelectorAll(
          CONFIG.SELECTORS.USER_MESSAGE
        );
        const assistantMessages = document.querySelectorAll(
          CONFIG.SELECTORS.ASSISTANT_MESSAGE
        );

        console.log(
          "[NavGPT] Found",
          userPrompts.length,
          "user prompts and",
          assistantMessages.length,
          "assistant messages"
        );

        if (!userPrompts || !assistantMessages) {
          throw new Error("Could not find message elements");
        }

        return Array.from(assistantMessages).map((message, messageIndex) => {
          if (!Validator.isValidElement(message)) {
            throw new Error(`Invalid message element at index ${messageIndex}`);
          }

          const promptElement =
            messageIndex < userPrompts.length
              ? userPrompts[messageIndex]
              : null;
          const promptText = promptElement
            ? promptElement.textContent.trim()
            : "";
          const prompt =
            promptText.length > 50
              ? promptText.substring(0, 200) + "..."
              : promptText;

          const headings = message.querySelectorAll(CONFIG.SELECTORS.HEADINGS);
          const messageText = message.textContent.trim();
          const preview =
            messageText.length > 50
              ? messageText.substring(0, 50) + "..."
              : messageText;

          console.log(
            `[NavGPT] Group ${messageIndex}: ${
              headings.length
            } headings, prompt: "${prompt.substring(0, 50)}..."`
          );

          return {
            messageIndex,
            messageElement: message,
            promptElement,
            headings: Array.from(headings),
            prompt,
            fullPrompt: promptText,
            preview,
          };
        });
      },
      "ContentExtractor.extractResponseGroups",
      []
    );
  }

  static buildHeadingsTree(headings) {
    return ErrorHandler.safeExecute(
      () => {
        if (!Array.isArray(headings)) {
          throw new Error("Headings must be an array");
        }

        const tree = [];
        const stack = [];

        headings.forEach((heading, i) => {
          if (!Validator.isValidElement(heading)) {
            throw new Error(`Invalid heading element at index ${i}`);
          }

          const level = parseInt(heading.tagName.charAt(1));
          if (!Validator.isValidNumber(level) || level < 1 || level > 6) {
            throw new Error(`Invalid heading level: ${level}`);
          }

          const node = {
            index: i,
            level,
            text: heading.textContent.trim(),
            children: [],
            heading,
          };

          while (stack.length && stack[stack.length - 1].level >= node.level) {
            stack.pop();
          }

          if (stack.length) {
            stack[stack.length - 1].children.push(node);
          } else {
            tree.push(node);
          }

          stack.push(node);
        });

        return tree;
      },
      "ContentExtractor.buildHeadingsTree",
      []
    );
  }
}

/**
 * DOM utilities and helpers
 */
class DOMUtils {
  static createElement(tag, attributes = {}, content = "") {
    return ErrorHandler.safeExecute(
      () => {
        if (!Validator.isValidString(tag)) {
          throw new Error("Invalid tag name");
        }

        const element = document.createElement(tag);

        if (attributes && typeof attributes === "object") {
          Object.entries(attributes).forEach(([key, value]) => {
            if (key === "className") {
              element.className = value;
            } else if (key === "innerHTML") {
              element.innerHTML = value;
            } else {
              element.setAttribute(key, value);
            }
          });
        }

        // Only set textContent if innerHTML wasn't already set and content is provided
        if (
          content &&
          Validator.isValidString(content) &&
          !attributes.innerHTML
        ) {
          element.textContent = content;
        }

        return element;
      },
      "DOMUtils.createElement",
      null
    );
  }

  static addEventListeners(element, events) {
    return ErrorHandler.safeExecute(() => {
      if (!Validator.isValidElement(element)) {
        throw new Error("Invalid element for event listeners");
      }

      if (!events || typeof events !== "object") {
        throw new Error("Invalid events object");
      }

      Object.entries(events).forEach(([event, handler]) => {
        if (typeof handler === "function") {
          element.addEventListener(event, handler);
        }
      });
    }, "DOMUtils.addEventListeners");
  }

  static scrollToElement(element, options = {}) {
    return ErrorHandler.safeExecute(() => {
      if (!Validator.isValidElement(element)) {
        throw new Error("Invalid element for scrolling");
      }

      const defaultOptions = {
        behavior: "smooth",
        block: "start",
      };

      element.scrollIntoView({ ...defaultOptions, ...options });
    }, "DOMUtils.scrollToElement");
  }

  static highlightElement(
    element,
    duration = CONFIG.TIMING.HIGHLIGHT_DURATION
  ) {
    return ErrorHandler.safeExecute(() => {
      if (!Validator.isValidElement(element)) {
        throw new Error("Invalid element for highlighting");
      }

      if (!Validator.isValidNumber(duration) || duration < 0) {
        throw new Error("Invalid highlight duration");
      }

      const originalBg = element.style.backgroundColor;
      const originalTransition = element.style.transition;

      element.style.backgroundColor = CONFIG.STYLES.BACKGROUND_HIGHLIGHT;
      element.style.transition = "background-color 0.3s ease";

      setTimeout(() => {
        element.style.backgroundColor = originalBg;
        element.style.transition = originalTransition;
      }, duration);
    }, "DOMUtils.highlightElement");
  }
}

/**
 * Sidebar management
 */
class SidebarManager {
  constructor() {
    this.sidebar = null;
    this.isVisible = false;
    this.init();
  }

  init() {
    this.createSidebar();
    this.setupEventListeners();
    this.observeForRemoval();
  }

  createSidebar() {
    this.sidebar = DOMUtils.createElement("div", {
      id: "chatgpt-toc-sidebar",
      role: "dialog",
      "aria-labelledby": "toc-title",
      "aria-describedby": "toc-content",
      innerHTML: `
        <div class="toc-header">
          <h3 id="toc-title" class="toc-title">Navigate messages</h3>
          <button class="toc-close" id="toc-close" aria-label="Close table of contents">×</button>
        </div>
        <div class="toc-content" id="toc-content" role="region" aria-label="Table of contents navigation">
          <div class="toc-loading">Loading...</div>
        </div>
      `,
    });

    document.body.appendChild(this.sidebar);
    this.updateTheme();
  }

  setupEventListeners() {
    const closeButton = document.getElementById("toc-close");
    if (closeButton) {
      DOMUtils.addEventListeners(closeButton, {
        click: () => this.close(),
        keydown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            this.close();
          }
        },
      });

      // Add keyboard navigation
      AccessibilityManager.addKeyboardNavigation(
        closeButton,
        () => this.close(),
        () => this.close()
      );
    }

    // Listen for theme changes
    document.addEventListener("themeChanged", (e) => {
      this.updateTheme();
    });

    // Add escape key to close sidebar
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.isVisible) {
        this.close();
      }
    });

    // Monitor for external changes to sidebar (from floating menu)
    setInterval(() => {
      if (this.sidebar) {
        const transform = this.sidebar.style.transform;
        const shouldBeVisible = transform === "translateX(0)";
        
        // Sync internal state if it's out of sync
        if (shouldBeVisible !== this.isVisible) {
          this.isVisible = shouldBeVisible;
          this.updateAccessibility();
          if (shouldBeVisible) {
            this.handleFocus();
          }
        }
      }
    }, 100);

    // Global capture listener as a failsafe for close button
    document.addEventListener(
      "click",
      (e) => {
        const btn = e.target && e.target.closest && e.target.closest("#toc-close");
        if (btn) {
          e.preventDefault();
          e.stopPropagation();
          this.close();
        }
      },
      true
    );
  }

  toggle() {
    this.isVisible = !this.isVisible;
    this.sidebar.style.transform = this.isVisible
      ? "translateX(0)"
      : "translateX(100%)";

    this.updateAccessibility();
    this.handleFocus();
  }

  open() {
    if (!this.isVisible) {
      this.isVisible = true;
      this.sidebar.style.transform = "translateX(0)";
      this.sidebar.style.transition = "transform 0.3s ease";
      this.sidebar.style.display = "flex";
      this.sidebar.style.visibility = "visible";
      this.sidebar.style.opacity = "1";
      this.sidebar.style.pointerEvents = "auto";
      console.log("[NavGPT] SidebarManager.open applied styles", this.sidebar.style.cssText);
      this.updateAccessibility();
      this.handleFocus();
      try { document.dispatchEvent(new CustomEvent("navgpt:sidebar-opened")); } catch {}
    }
  }

  close() {
    this.isVisible = false;
    this.sidebar.style.transform = "translateX(100%)";
    this.sidebar.style.transition = "transform 0.3s ease";
    // Ensure it's truly non-interactive
    this.sidebar.style.pointerEvents = "none";
    this.sidebar.style.opacity = "1"; // keep opacity; transform moves it off-screen
    this.sidebar.style.visibility = "visible"; // remain visible but off-canvas per CSS pattern
    console.log("[NavGPT] SidebarManager.close applied styles", this.sidebar.style.cssText);
    this.updateAccessibility();
    try { document.dispatchEvent(new CustomEvent("navgpt:sidebar-closed")); } catch {}
  }

  observeForRemoval() {
    const ensure = () => {
      if (!this.sidebar || !this.sidebar.isConnected || !document.getElementById("toc-content")) {
        this.createSidebar();
        this.setupEventListeners();
        this.updateTheme();
        if (this.isVisible && this.sidebar) {
          this.sidebar.style.transform = "translateX(0)";
        }
      }
    };
    if (!this._removalObserver) {
      this._removalObserver = new MutationObserver(() => ensure());
      this._removalObserver.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
      });
    }
    clearInterval(this._heartbeat);
    this._heartbeat = setInterval(ensure, 1500);
  }

  updateAccessibility() {
    const toggleButton = document.getElementById("chatgpt-toc-toggle");
    if (toggleButton) {
      toggleButton.setAttribute("aria-expanded", this.isVisible.toString());
      toggleButton.style.display = this.isVisible ? "none" : "";
    }
  }

  handleFocus() {
    if (this.isVisible) {
      const closeButton = document.getElementById("toc-close");
      if (closeButton) {
        closeButton.focus();
      }

      // Trap focus within sidebar for better accessibility
      AccessibilityManager.trapFocus(this.sidebar);
    }
  }

  updateTheme() {
    if (this.sidebar) {
      // Get the current theme from the theme manager
      const isDarkMode =
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches;

      if (isDarkMode) {
        this.sidebar.classList.add("dark-mode");
      } else {
        this.sidebar.classList.remove("dark-mode");
      }
    }
  }
}

/**
 * Toggle button management
 */
class ToggleButtonManager {
  constructor(sidebarManager) {
    this.sidebarManager = sidebarManager;
    this.button = null;
    this.init();
  }

  init() {
    this.createButton();
    this.setupEventListeners();
  }

  createButton() {
    this.button = DOMUtils.createElement("button", {
      id: "chatgpt-toc-toggle",
      title: "Navigate Messages",
      "aria-label": "Toggle message navigation sidebar",
      "aria-expanded": "false",
      "aria-controls": "chatgpt-toc-sidebar",
      innerHTML: "🧭 Navigate",
    });

    this.applyStyles();
    document.body.appendChild(this.button);
  }

  applyStyles() {
    this.button.style.cssText = `
      position: fixed;
      top: 80px;
      right: 20px;
      z-index: 10000;
      background: ${CONFIG.STYLES.PRIMARY_COLOR};
      color: white;
      border: none;
      border-radius: 8px;
      padding: 8px 12px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
      transition: all 0.2s ease;
    `;
  }

  setupEventListeners() {
    DOMUtils.addEventListeners(this.button, {
      click: () => this.handleToggle(),
      keydown: (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          this.handleToggle();
        }
      },
      mouseenter: PerformanceOptimizer.throttle(() => {
        this.button.style.background = CONFIG.STYLES.HOVER_COLOR;
      }, 100),
      mouseleave: PerformanceOptimizer.throttle(() => {
        this.button.style.background = CONFIG.STYLES.PRIMARY_COLOR;
      }, 100),
    });

    // Add keyboard navigation
    AccessibilityManager.addKeyboardNavigation(
      this.button,
      () => this.handleToggle(),
      () => this.handleToggle()
    );
  }

  handleToggle() {
    this.sidebarManager.toggle();

    if (!this.sidebarManager.isVisible) {
      setTimeout(() => {
        document.dispatchEvent(new CustomEvent("tocRefreshRequested"));
      }, CONFIG.TIMING.SCROLL_DELAY);
    }
  }
}

/**
 * Table of Contents renderer
 */
class TOCRenderer {
  constructor() {
    this.responseGroups = [];
    this.collapsedHeadings = new Set();
    this.collapsedGroups = new Set();
    this.selectedGroups = new Set();
    this.compareButton = null;
    this.arrowIcons = {
      right:
        '<svg width="12" height="12" viewBox="0 0 12 12" style="vertical-align:middle"><polyline points="4,3 8,6 4,9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      down: '<svg width="12" height="12" viewBox="0 0 12 12" style="vertical-align:middle"><polyline points="3,4 6,8 9,4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    };
  }

  updateResponseGroups(groups) {
    this.responseGroups = groups;
    this.render();
  }

  render() {
    const tocContent = document.getElementById("toc-content");
    if (!tocContent) {
      console.error("[NavGPT] TOC content element not found");
      // Retry shortly in case React remounted and our observer is recreating the sidebar
      setTimeout(() => this.render(), 200);
      return;
    }

    if (this.responseGroups.length === 0) {
      tocContent.innerHTML = '<div class="toc-empty">No responses found</div>';
      return;
    }

    console.log(
      "[NavGPT] Rendering TOC with",
      this.responseGroups.length,
      "response groups"
    );
    const html = this.buildTOCHTML();
    tocContent.innerHTML = html;
    this.setupEventListeners();
  }

  buildTOCHTML() {
    let html = "";

    this.responseGroups.forEach((group, groupIndex) => {
      const isGroupCollapsed = this.collapsedGroups.has(groupIndex);

      html += `
        <div class="toc-group-header toc-group-header-clickable" data-group="${groupIndex}">
          <div class="toc-group-text">
            <span class="toc-group-title">Prompt ${groupIndex + 1}</span>
            <span class="toc-group-prompt">${group.prompt}</span>
          </div>
          <label class="toc-compare-label" onclick="event.stopPropagation()">
            <input type="checkbox" class="toc-compare-checkbox" data-group="${groupIndex}" ${this.selectedGroups.has(groupIndex) ? 'checked' : ''}>
            <span class="toc-compare-text">Compare</span>
          </label>
          <span class="toc-group-collapse-icon">${
            isGroupCollapsed ? this.arrowIcons.right : this.arrowIcons.down
          }</span>
        </div>
      `;

      html += `<div class="toc-group-content" data-group="${groupIndex}" style="display:${
        isGroupCollapsed ? "none" : "block"
      };">${this.renderHeadingsTree(group.headings, groupIndex)}</div>`;

      if (groupIndex < this.responseGroups.length - 1) {
        html += '<div class="toc-group-separator"></div>';
      }
    });

    return html;
  }

  renderHeadingsTree(headings, groupIndex) {
    const tree = ContentExtractor.buildHeadingsTree(headings);
    return this.renderTreeNodes(tree, groupIndex);
  }

  renderTreeNodes(nodes, groupIndex, parentIndex = null) {
    let html = "";

    nodes.forEach((node) => {
      const collapseKey = `${groupIndex}-${node.index}`;
      const isCollapsed = this.collapsedHeadings.has(collapseKey);
      const hasSub = node.children.length > 0;

      html += `<div class="toc-item toc-h${node.level}${
        isCollapsed ? " collapsed" : ""
      }" data-group="${groupIndex}" data-heading="${
        node.index
      }" style="padding-left: ${(node.level - 1) * 16}px;">
        <span class="toc-text">${node.text}</span>
        ${
          hasSub
            ? `<span class="toc-collapse-icon">${
                isCollapsed ? this.arrowIcons.right : this.arrowIcons.down
              }</span>`
            : ""
        }
      </div>`;

      if (hasSub) {
        html += `<div class="toc-children" style="display:${
          isCollapsed ? "none" : "block"
        };">${this.renderTreeNodes(
          node.children,
          groupIndex,
          node.index
        )}</div>`;
      }
    });

    return html;
  }

  setupEventListeners() {
    const tocContent = document.getElementById("toc-content");
    if (!tocContent) return;

    // Group header clicks
    const groupHeaders = tocContent.querySelectorAll(
      ".toc-group-header-clickable"
    );
    groupHeaders.forEach((header) => {
      header.addEventListener("click", (e) => {
        if (e.target.closest(".toc-group-collapse-icon")) return;

        const groupIndex = parseInt(header.getAttribute("data-group"));
        this.scrollToResponse(groupIndex);
      });
    });

    // Collapse icon clicks
    const collapseIcons = tocContent.querySelectorAll(
      ".toc-group-collapse-icon"
    );
    collapseIcons.forEach((icon) => {
      icon.addEventListener("click", (e) => {
        e.stopPropagation();
        const groupHeader = icon.closest(".toc-group-header");
        const groupIndex = parseInt(groupHeader.getAttribute("data-group"));
        this.toggleGroupCollapse(groupIndex);
      });
    });

    // Checkbox clicks
    const checkboxes = tocContent.querySelectorAll(".toc-compare-checkbox");
    checkboxes.forEach((cb) => {
      cb.addEventListener("change", (e) => {
        const groupIndex = parseInt(e.target.getAttribute("data-group"));
        if (e.target.checked) {
          this.selectedGroups.add(groupIndex);
        } else {
          this.selectedGroups.delete(groupIndex);
        }
        this.updateCompareButton();
      });
    });

    // TOC item clicks and collapse handling
    tocContent.addEventListener("click", (e) => {
      const collapseIcon = e.target.closest(".toc-collapse-icon");
      if (collapseIcon) {
        const tocItem = collapseIcon.closest(".toc-item");
        if (!tocItem) return;

        const groupIndex = parseInt(tocItem.getAttribute("data-group"));
        const headingIndex = parseInt(tocItem.getAttribute("data-heading"));
        this.toggleHeadingCollapse(groupIndex, headingIndex, tocItem);
        return;
      }

      const tocItem = e.target.closest(".toc-item");
      if (tocItem) {
        const groupIndex = parseInt(tocItem.getAttribute("data-group"));
        const headingIndex = parseInt(tocItem.getAttribute("data-heading"));
        this.scrollToHeading(groupIndex, headingIndex);
      }
    });

    this.updateCompareButton();
  }

  createCompareButton() {
    if (this.compareButton) return;
    this.compareButton = document.createElement("button");
    this.compareButton.className = "toc-compare-float-btn";
    this.compareButton.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="2" y="3" width="20" height="18" rx="2" ry="2"></rect>
        <line x1="12" y1="3" x2="12" y2="21"></line>
      </svg>
      <span>Compare (<span id="toc-compare-count">0</span>)</span>
    `;
    this.compareButton.addEventListener("click", () => this.showComparisonOverlay());
    document.body.appendChild(this.compareButton);
  }

  updateCompareButton() {
    if (!this.compareButton) this.createCompareButton();
    const count = this.selectedGroups.size;
    const countSpan = this.compareButton.querySelector("#toc-compare-count");
    if (countSpan) countSpan.textContent = count;
    
    if (count > 1) {
      this.compareButton.classList.add("visible");
    } else {
      this.compareButton.classList.remove("visible");
    }
  }

  resetComparisonState() {
    this.selectedGroups.clear();
    const checkboxes = document.querySelectorAll(".toc-compare-checkbox");
    checkboxes.forEach(cb => cb.checked = false);
    this.updateCompareButton();
    
    const overlay = document.querySelector(".toc-compare-overlay");
    if (overlay) overlay.classList.remove("visible");
  }

  showComparisonOverlay() {
    let overlay = document.querySelector(".toc-compare-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "toc-compare-overlay";
      overlay.innerHTML = `
        <div class="toc-compare-header">
          <div class="toc-compare-title">Compare Responses</div>
          <button class="toc-compare-close">×</button>
        </div>
        <div class="toc-compare-container"></div>
      `;
      document.body.appendChild(overlay);
      
      overlay.querySelector(".toc-compare-close").addEventListener("click", () => {
        this.resetComparisonState();
      });
      
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) this.resetComparisonState();

        // Handle prompt toggle
        const toggle = e.target.closest(".toc-compare-prompt-toggle");
        if (toggle) {
          const col = toggle.closest(".toc-compare-column");
          const index = parseInt(col.dataset.index);
          const group = this.responseGroups[index];
          
          if (toggle.classList.contains("expanded")) {
            toggle.classList.remove("expanded");
            toggle.textContent = group.fullPrompt.length > 50 ? group.fullPrompt.substring(0, 50) + "..." : group.fullPrompt;
          } else {
            toggle.classList.add("expanded");
            toggle.textContent = group.fullPrompt;
          }
        }
      });
    }

    const container = overlay.querySelector(".toc-compare-container");
    container.innerHTML = "";

    const sortedIndices = Array.from(this.selectedGroups).sort((a, b) => a - b);
    
    sortedIndices.forEach(index => {
      const group = this.responseGroups[index];
      if (!group) return;

      const col = document.createElement("div");
      col.className = "toc-compare-column";
      col.dataset.index = index;
      
      // Clone the message content
      const contentClone = group.messageElement.cloneNode(true);
      
      const shortPrompt = group.fullPrompt.length > 50 ? group.fullPrompt.substring(0, 50) + "..." : group.fullPrompt;

      col.innerHTML = `
        <div class="toc-compare-col-header">
          <div class="toc-compare-prompt-toggle" title="Click to expand/collapse">
            ${shortPrompt}
          </div>
        </div>
        <div class="toc-compare-col-content markdown-prose">
          ${contentClone.innerHTML}
        </div>
      `;
      
      container.appendChild(col);
    });

    // Apply dark mode if needed
    if (document.body.classList.contains("dark-mode") || 
        (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
      overlay.classList.add("dark-mode");
    }

    // Force reflow
    overlay.offsetHeight;
    overlay.classList.add("visible");
  }



  toggleHeadingCollapse(groupIndex, headingIndex, tocItem) {
    const collapseKey = `${groupIndex}-${headingIndex}`;

    if (this.collapsedHeadings.has(collapseKey)) {
      this.collapsedHeadings.delete(collapseKey);
    } else {
      this.collapsedHeadings.add(collapseKey);
    }

    tocItem.classList.toggle("collapsed");
    this.toggleSubheadings(tocItem);

    const icon = tocItem.querySelector(".toc-collapse-icon");
    if (icon) {
      icon.innerHTML = tocItem.classList.contains("collapsed")
        ? this.arrowIcons.right
        : this.arrowIcons.down;
    }
  }

  toggleSubheadings(tocItem) {
    const children = tocItem.nextElementSibling;
    if (children && children.classList.contains("toc-children")) {
      children.style.display =
        children.style.display === "none" ? "block" : "none";
    }
  }

  toggleGroupCollapse(groupIndex) {
    if (this.collapsedGroups.has(groupIndex)) {
      this.collapsedGroups.delete(groupIndex);
    } else {
      this.collapsedGroups.add(groupIndex);
    }

    const groupHeader = document.querySelector(
      `[data-group="${groupIndex}"].toc-group-header`
    );
    const groupContent = document.querySelector(
      `.toc-group-content[data-group="${groupIndex}"]`
    );
    const collapseIcon = groupHeader?.querySelector(".toc-group-collapse-icon");

    if (groupContent && collapseIcon) {
      const isCollapsed = this.collapsedGroups.has(groupIndex);
      groupContent.style.display = isCollapsed ? "none" : "block";
      collapseIcon.innerHTML = isCollapsed
        ? this.arrowIcons.right
        : this.arrowIcons.down;
    }
  }

  scrollToResponse(groupIndex) {
    const group = this.responseGroups[groupIndex];
    if (!group) return;

    const targetElement = group.promptElement || group.messageElement;
    if (targetElement) {
      DOMUtils.scrollToElement(targetElement);
      DOMUtils.highlightElement(targetElement);
    }
  }

  scrollToHeading(groupIndex, headingIndex) {
    const group = this.responseGroups[groupIndex];
    if (!group || !group.headings[headingIndex]) return;

    const heading = group.headings[headingIndex];
    DOMUtils.scrollToElement(heading);

    // Highlight the heading
    heading.style.backgroundColor = CONFIG.STYLES.HIGHLIGHT_COLOR;
    heading.style.transition = "background-color 0.3s ease";

    setTimeout(() => {
      heading.style.backgroundColor = "";
    }, CONFIG.TIMING.HIGHLIGHT_DURATION);
  }
}

/**
 * Performance optimization utilities
 */
class PerformanceOptimizer {
  static debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }

  static throttle(func, limit) {
    let inThrottle;
    return function (...args) {
      if (!inThrottle) {
        func.apply(this, args);
        inThrottle = true;
        setTimeout(() => (inThrottle = false), limit);
      }
    };
  }

  static requestAnimationFrame(callback) {
    if (window.requestAnimationFrame) {
      return window.requestAnimationFrame(callback);
    } else {
      return setTimeout(callback, 16); // ~60fps fallback
    }
  }
}

/**
 * Accessibility utilities
 */
class AccessibilityManager {
  static announceToScreenReader(message) {
    const announcement = document.createElement("div");
    announcement.setAttribute("aria-live", "polite");
    announcement.setAttribute("aria-atomic", "true");
    announcement.style.position = "absolute";
    announcement.style.left = "-10000px";
    announcement.style.width = "1px";
    announcement.style.height = "1px";
    announcement.style.overflow = "hidden";

    document.body.appendChild(announcement);
    announcement.textContent = message;

    setTimeout(() => {
      document.body.removeChild(announcement);
    }, 1000);
  }

  static trapFocus(element) {
    const focusableElements = element.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const firstElement = focusableElements[0];
    const lastElement = focusableElements[focusableElements.length - 1];

    element.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            lastElement.focus();
            e.preventDefault();
          }
        } else {
          if (document.activeElement === lastElement) {
            firstElement.focus();
            e.preventDefault();
          }
        }
      }
    });
  }

  static addKeyboardNavigation(element, onEnter, onEscape) {
    element.addEventListener("keydown", (e) => {
      switch (e.key) {
        case "Enter":
        case " ":
          e.preventDefault();
          if (onEnter) onEnter();
          break;
        case "Escape":
          e.preventDefault();
          if (onEscape) onEscape();
          break;
      }
    });
  }
}

/**
 * Content observer for dynamic updates
 */
class ContentObserver {
  constructor(tocRenderer) {
    this.tocRenderer = tocRenderer;
    this.lastContentHash = "";
    this.isObserving = false;
    this.observer = null;
    this.init();
  }

  init() {
    this.setupMutationObserver();
    document.addEventListener("tocRefreshRequested", () => {
      this.checkForUpdates();
    });
  }

  setupMutationObserver() {
    if (window.MutationObserver) {
      this.observer = new MutationObserver(
        PerformanceOptimizer.throttle(() => {
          this.checkForUpdates();
        }, 500)
      );

      const targetNode = document.body;
      if (targetNode) {
        this.observer.observe(targetNode, {
          childList: true,
          subtree: true,
          attributes: false,
          characterData: true,
        });
        this.isObserving = true;
      }
    } else {
      // Fallback to polling for older browsers
      this.startPolling();
    }
  }

  startPolling() {
    setInterval(() => {
      this.checkForUpdates();
    }, CONFIG.TIMING.POLL_INTERVAL);
  }

  checkForUpdates() {
    try {
      const assistantMessages = document.querySelectorAll(
        CONFIG.SELECTORS.ASSISTANT_MESSAGE
      );
      if (assistantMessages.length === 0) return;

      const lastMsg = assistantMessages[assistantMessages.length - 1];
      const currentText = lastMsg ? lastMsg.textContent : "";

      if (currentText !== this.lastContentHash) {
        this.lastContentHash = currentText;
        this.updateTOC();
      }
    } catch (error) {
      ErrorHandler.logError(error, "ContentObserver.checkForUpdates");
    }
  }

  updateTOC() {
    try {
      const groups = ContentExtractor.extractResponseGroups();
      if (groups && groups.length > 0) {
        this.tocRenderer.updateResponseGroups(groups);
        AccessibilityManager.announceToScreenReader(
          "Table of contents updated"
        );
      }
    } catch (error) {
      ErrorHandler.logError(error, "ContentObserver.updateTOC");
    }
  }

  destroy() {
    if (this.observer) {
      this.observer.disconnect();
      this.isObserving = false;
    }
  }
}

/**
 * Main application controller
 */
class NavGPTApp {
  constructor() {
    try {
      this.themeManager = new ThemeManager();
      this.sidebarManager = new SidebarManager();
      // Removed toggle button - using floating menu instead
      // this.toggleButtonManager = new ToggleButtonManager(this.sidebarManager);
      this.tocRenderer = new TOCRenderer();
      this.contentObserver = new ContentObserver(this.tocRenderer);

      this.init();
      // Expose globally for controlled integration (e.g., floating menu)
      window.NavGPTApp = this;
    } catch (error) {
      ErrorHandler.logError(error, "NavGPTApp.constructor");
    }
  }

  init() {
    try {
      this.waitForChatGPT();
      this.setupInitialContent();
    } catch (error) {
      ErrorHandler.logError(error, "NavGPTApp.init");
    }
  }

  waitForChatGPT() {
    try {
      const checkInterval = setInterval(() => {
        try {
          const mainContent = document.querySelector(
            CONFIG.SELECTORS.MAIN_CONTENT
          );
          if (mainContent) {
            clearInterval(checkInterval);
            this.extractAndUpdateHeadings();
          }
        } catch (error) {
          ErrorHandler.logError(error, "NavGPTApp.waitForChatGPT.polling");
        }
      }, 1000);
    } catch (error) {
      ErrorHandler.logError(error, "NavGPTApp.waitForChatGPT");
    }
  }

  setupInitialContent() {
    try {
      document.addEventListener("tocRefreshRequested", () => {
        this.extractAndUpdateHeadings();
      });
    } catch (error) {
      ErrorHandler.logError(error, "NavGPTApp.setupInitialContent");
    }
  }

  extractAndUpdateHeadings() {
    try {
      console.log("[NavGPT] Extracting headings...");
      const groups = ContentExtractor.extractResponseGroups();
      console.log(
        "[NavGPT] Found",
        groups ? groups.length : 0,
        "response groups"
      );

      if (groups && groups.length > 0) {
        this.tocRenderer.updateResponseGroups(groups);
      } else {
        console.log("[NavGPT] No response groups found, showing empty state");
        this.tocRenderer.updateResponseGroups([]);
      }
    } catch (error) {
      ErrorHandler.logError(error, "NavGPTApp.extractAndUpdateHeadings");
    }
  }
}

// Initialize the application
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    new NavGPTApp();
  });
} else {
  new NavGPTApp();
}
