const FALLBACK_CONFIG = {
  themeVersion: "4.3.0",
  services: [
    { key: "chat", toggleKey: "chat", hosts: ["mail.google.com"], pathPrefixes: ["/chat"], normalize: true },
    { key: "meet", toggleKey: "meet", hosts: ["mail.google.com"], pathPrefixes: ["/meet"], normalize: true },
    { key: "gmail", toggleKey: "gmail", hosts: ["mail.google.com"], normalizeHashes: ["#chat", "#calls", "#meet", "#spaces"] },
    { key: "chat", toggleKey: "chat", hosts: ["chat.google.com"], normalize: true },
    { key: "meet", toggleKey: "meet", hosts: ["meet.google.com"], normalize: true },
    { key: "voice", toggleKey: "voice", hosts: ["voice.google.com"], normalize: true },
    { key: "calendar", toggleKey: "calendar", hosts: ["calendar.google.com"], normalize: true },
    { key: "drive", toggleKey: "drive", hosts: ["drive.google.com"], normalize: false },
    { key: "docs", toggleKey: "docs", hosts: ["docs.google.com"], normalize: false },
    { key: "keep", toggleKey: "companion", hosts: ["keep.google.com"], normalize: true },
    { key: "tasks", toggleKey: "companion", hosts: ["tasks.google.com"], normalize: true },
    { key: "contacts", toggleKey: "companion", hosts: ["contacts.google.com"], normalize: true },
    { key: "search", toggleKey: "search", hosts: ["www.google.com"], pathExact: ["/"], pathPrefixes: ["/search", "/webhp"], normalize: false },
    { key: "youtube", toggleKey: "youtube", hosts: ["www.youtube.com", "music.youtube.com"], normalize: false },
    { key: "reddit", toggleKey: "reddit", hosts: ["www.reddit.com", "old.reddit.com", "sh.reddit.com"], normalize: false },
  ],
};

const DEFAULTS = {
  enabled: true,
  bodyMode: "midnight",
  glow: "full",
  services: {},
};

const SHADOW_GUARD_CSS = `
[data-ah-bg="surface"] { background: #0f172b !important; background-image: none !important; }
[data-ah-bg="surface-alt"] { background: #16223d !important; background-image: none !important; }
[data-ah-fg="text"] { color: #eef4ff !important; }
[data-ah-fg="muted"] { color: #cedbf0 !important; }
[data-ah-fg="dark"] { color: #0f172a !important; }
`;

const IS_EMBEDDED = window.self !== window.top;
let activeConfig = FALLBACK_CONFIG;
let activeMatch = null;
let latestSettings = { ...DEFAULTS };
let currentEnabled = false;
let observer = null;
let rafPending = false;

function matchService(config) {
  const host = location.hostname.toLowerCase();
  const path = location.pathname.toLowerCase();
  const list = config && Array.isArray(config.services) ? config.services : FALLBACK_CONFIG.services;

  // Handle dynamically hydrated about:blank mini-chat iframes inside Gmail / Chat
  if (!host && location.protocol === "about:" && IS_EMBEDDED) {
    try {
      const parentHost = window.parent.location.hostname.toLowerCase();
      if (parentHost === "mail.google.com" || parentHost === "chat.google.com") {
        return { key: "chat", toggleKey: "chat", hosts: [parentHost], normalize: true };
      }
    } catch (_e) {
      if (document.referrer && /mail\.google\.com|chat\.google\.com/i.test(document.referrer)) {
        return { key: "chat", toggleKey: "chat", hosts: ["chat.google.com"], normalize: true };
      }
    }
  }

  for (let i = 0; i < list.length; i++) {
    const rule = list[i];
    if (!Array.isArray(rule.hosts) || !rule.hosts.includes(host)) continue;

    const hasExact = Array.isArray(rule.pathExact) && rule.pathExact.length > 0;
    const hasPrefix = Array.isArray(rule.pathPrefixes) && rule.pathPrefixes.length > 0;
    if (hasExact || hasPrefix) {
      const exactOk = hasExact && rule.pathExact.includes(path);
      const prefixOk = hasPrefix && rule.pathPrefixes.some((p) => path.startsWith(p));
      if (!exactOk && !prefixOk) continue;
    }
    return rule;
  }
  return null;
}

function parseRgb(str) {
  if (!str || str === "transparent" || str === "rgba(0, 0, 0, 0)") return null;
  const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (a < 0.15) return null;
  return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10), a];
}

function rgbLum(r, g, b) {
  return r * 0.299 + g * 0.587 + b * 0.114;
}

function hasLightGradient(bgImg) {
  if (!bgImg || bgImg === "none" || !bgImg.includes("gradient")) return false;
  return /rgba?\(\s*2[2-5]\d\s*,\s*2[2-5]\d\s*,\s*2[2-5]\d/.test(bgImg);
}

function shouldNormalize() {
  if (!currentEnabled || !activeMatch) return false;
  if (activeMatch.normalize) return true;
  if (Array.isArray(activeMatch.normalizeHashes)) {
    const h = location.hash.toLowerCase();
    return activeMatch.normalizeHashes.some((prefix) => h.startsWith(prefix));
  }
  return false;
}

const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "LINK", "META", "IMG", "VIDEO", "AUDIO", "CANVAS",
  "SVG", "PATH", "CIRCLE", "RECT", "LINE", "POLYGON", "POLYLINE", "G",
  "DEFS", "CLIPPATH", "USE", "IFRAME", "NOSCRIPT", "BR", "HR", "WBR",
]);

function ensureShadowGuard(shadowRoot) {
  if (!shadowRoot || shadowRoot.getElementById("ah-shadow-guard")) return;
  const st = document.createElement("style");
  st.id = "ah-shadow-guard";
  st.textContent = SHADOW_GUARD_CSS;
  shadowRoot.appendChild(st);
}

function collectTree(rootNode, out, limit = 6000) {
  if (!rootNode || out.length >= limit) return;
  if (rootNode.nodeType === 1 && !SKIP_TAGS.has(rootNode.tagName)) {
    out.push(rootNode);
    if (rootNode.shadowRoot) {
      ensureShadowGuard(rootNode.shadowRoot);
      collectTree(rootNode.shadowRoot, out, limit);
    }
  }
  const all = rootNode.querySelectorAll ? rootNode.querySelectorAll("*") : [];
  for (let i = 0; i < all.length && out.length < limit; i++) {
    const el = all[i];
    if (SKIP_TAGS.has(el.tagName)) continue;
    out.push(el);
    if (el.shadowRoot) {
      ensureShadowGuard(el.shadowRoot);
      collectTree(el.shadowRoot, out, limit);
    }
  }
}

function getEffectiveBgLum(el, defaultLum) {
  let cur = el;
  let hops = 0;
  while (cur && hops < 24) {
    if (cur.nodeType === 1) {
      const ahBg = cur.getAttribute("data-ah-bg");
      if (ahBg === "surface") return 23;
      if (ahBg === "surface-alt") return 34;

      const bg = parseRgb(getComputedStyle(cur).backgroundColor);
      if (bg && bg[3] >= 0.45) {
        return rgbLum(bg[0], bg[1], bg[2]);
      }
      if (cur.parentElement) {
        cur = cur.parentElement;
      } else {
        const root = cur.getRootNode && cur.getRootNode();
        cur = root && root.host ? root.host : null;
      }
    } else {
      break;
    }
    hops++;
  }
  return defaultLum;
}

function normalizeElementList(elements, options = {}) {
  const { skipEmailBodies = false, bgLumFloor = 180, maxSpread = 85 } = options;

  // Pass 1: Convert white / pale-tinted Material & HTML table surfaces to midnight navy
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (SKIP_TAGS.has(el.tagName)) continue;
    if (skipEmailBodies && el.closest && el.closest(".ii.gt, .a3s")) continue;

    const cs = getComputedStyle(el);
    const bg = parseRgb(cs.backgroundColor);

    if (bg) {
      const [r, g, b] = bg;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const lum = rgbLum(r, g, b);
      if (lum >= bgLumFloor && max - min <= maxSpread) {
        const target = lum >= 242 ? "surface" : "surface-alt";
        if (el.getAttribute("data-ah-bg") !== target) {
          el.setAttribute("data-ah-bg", target);
        }
      }
    } else if (hasLightGradient(cs.backgroundImage)) {
      if (el.getAttribute("data-ah-bg") !== "surface") {
        el.setAttribute("data-ah-bg", "surface");
      }
    }
  }

  // Pass 2: Dual-direction contrast failsafe — prevents BOTH black-on-dark AND white-on-white!
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (SKIP_TAGS.has(el.tagName)) continue;
    if (skipEmailBodies && el.closest && el.closest(".ii.gt, .a3s")) continue;

    const cs = getComputedStyle(el);
    const fg = parseRgb(cs.color);
    if (!fg) continue;

    const fgLum = rgbLum(fg[0], fg[1], fg[2]);
    const fgSpread = Math.max(fg[0], fg[1], fg[2]) - Math.min(fg[0], fg[1], fg[2]);
    const effBgLum = getEffectiveBgLum(el, 23);

    if (effBgLum < 128) {
      // Dark effective background: dark text must become readable light text
      if (fgLum < 120 && fgSpread <= 42) {
        const targetFg = fgLum < 72 ? "text" : "muted";
        if (el.getAttribute("data-ah-fg") !== targetFg) {
          el.setAttribute("data-ah-fg", targetFg);
        }
      } else if (el.getAttribute("data-ah-fg") === "dark") {
        el.removeAttribute("data-ah-fg");
      }
    } else if (effBgLum >= 165) {
      // Bright/white effective background: light/white text MUST flip dark so it's never invisible!
      if (fgLum >= 145) {
        if (el.getAttribute("data-ah-fg") !== "dark") {
          el.setAttribute("data-ah-fg", "dark");
        }
      } else if (el.getAttribute("data-ah-fg") === "text" || el.getAttribute("data-ah-fg") === "muted") {
        el.removeAttribute("data-ah-fg");
      }
    }
  }
}

function clearEmailBodyAttrs(rootNode) {
  if (!rootNode || !rootNode.querySelectorAll) return;
  const marked = rootNode.querySelectorAll(".ii.gt [data-ah-bg], .ii.gt [data-ah-fg], .a3s [data-ah-bg], .a3s [data-ah-fg]");
  for (let i = 0; i < marked.length; i++) {
    marked[i].removeAttribute("data-ah-bg");
    marked[i].removeAttribute("data-ah-fg");
  }
}

function normalizeSubtree(rootNode) {
  if (!currentEnabled || !activeMatch || !rootNode) return;
  const fullNormalize = shouldNormalize();

  if (fullNormalize) {
    const elements = [];
    collectTree(rootNode, elements, 6000);
    normalizeElementList(elements, {
      skipEmailBodies: activeMatch.key === "gmail",
      bgLumFloor: 180,
      maxSpread: 85,
    });
  } else if (activeMatch.key === "gmail" && rootNode.querySelectorAll) {
    // 1. Floating Chat/Meet popouts & bottom dock while viewing Gmail
    const chatEls = [];
    const chatContainers = rootNode.querySelectorAll(
      "[role='log'], [data-message-id], .byY, .bJy, .a98, .dw .AD, .dw .nH.Hd, .dw [role='dialog'], .dw .HM"
    );
    for (let i = 0; i < chatContainers.length; i++) {
      collectTree(chatContainers[i], chatEls, 3000);
    }
    if (chatEls.length > 0) {
      normalizeElementList(chatEls, { skipEmailBodies: true, bgLumFloor: 180, maxSpread: 85 });
    }
  }

  // 2. Gmail Email Body Contrast Pass (when bodyMode is "midnight")
  if (activeMatch.key === "gmail" && rootNode.querySelectorAll) {
    const bodyMode = latestSettings.bodyMode || DEFAULTS.bodyMode;
    if (bodyMode === "midnight") {
      const emailEls = [];
      const bodies = rootNode.querySelectorAll(".ii.gt, .a3s");
      for (let i = 0; i < bodies.length; i++) {
        collectTree(bodies[i], emailEls, 4000);
      }
      if (emailEls.length > 0) {
        normalizeElementList(emailEls, { skipEmailBodies: false, bgLumFloor: 185, maxSpread: 75 });
      }
    } else {
      clearEmailBodyAttrs(rootNode);
    }
  }
}

function scheduleNormalize() {
  if (rafPending || !currentEnabled || !activeMatch) return;
  if (!shouldNormalize() && activeMatch.key !== "gmail") return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    if (document.body) normalizeSubtree(document.body);
  });
}

function scheduleDelayedNormalize() {
  scheduleNormalize();
  setTimeout(scheduleNormalize, 120);
  setTimeout(scheduleNormalize, 380);
}

function startObserver() {
  if (observer || !document.documentElement) return;
  observer = new MutationObserver((mutations) => {
    if (!currentEnabled || !activeMatch) return;
    if (!shouldNormalize() && activeMatch.key !== "gmail") return;
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === "childList" && m.addedNodes.length > 0) {
        scheduleNormalize();
        return;
      }
      if (m.type === "attributes" && (m.attributeName === "class" || m.attributeName === "style")) {
        scheduleNormalize();
        return;
      }
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style"],
  });
}

function applyLiveCss(cssText) {
  const existing = document.getElementById("ah-live-styles");
  if (!cssText) {
    if (existing) existing.remove();
    return;
  }
  const styleEl = existing || document.createElement("style");
  styleEl.id = "ah-live-styles";
  styleEl.textContent = cssText;
  if (!existing) {
    (document.head || document.documentElement).appendChild(styleEl);
  }
}

function applySettings() {
  const root = document.documentElement;
  if (!root) return;

  activeMatch = matchService(activeConfig);
  if (!activeMatch) {
    currentEnabled = false;
    root.removeAttribute("data-ah-service");
    root.setAttribute("data-ah-theme", "off");
    return;
  }

  const services = latestSettings.services || {};
  const toggleKey = activeMatch.toggleKey || activeMatch.key;
  const serviceEnabled = services[toggleKey] !== false;
  currentEnabled = latestSettings.enabled !== false && serviceEnabled;

  root.setAttribute("data-ah-service", activeMatch.key);
  if (IS_EMBEDDED) {
    root.setAttribute("data-ah-embedded", "true");
  }

  if (!currentEnabled) {
    root.setAttribute("data-ah-theme", "off");
  } else {
    root.removeAttribute("data-ah-theme");
  }

  root.setAttribute("data-ah-body", latestSettings.bodyMode || DEFAULTS.bodyMode);
  root.setAttribute("data-ah-glow", latestSettings.glow || DEFAULTS.glow);

  if (currentEnabled) {
    startObserver();
    scheduleDelayedNormalize();
  }
}

// Initial immediate evaluation so known services paint with zero white flash
applySettings();

chrome.storage.sync.get(DEFAULTS, (stored) => {
  latestSettings = { ...DEFAULTS, ...stored, services: { ...(stored.services || {}) } };
  applySettings();
});

chrome.storage.local.get(["liveCssText", "liveConfig"], (local) => {
  if (local && local.liveConfig) {
    activeConfig = local.liveConfig;
    applySettings();
  }
  if (local && local.liveCssText) {
    applyLiveCss(local.liveCssText);
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync") {
    chrome.storage.sync.get(DEFAULTS, (stored) => {
      latestSettings = { ...DEFAULTS, ...stored, services: { ...(stored.services || {}) } };
      applySettings();
    });
  } else if (area === "local") {
    if (changes.liveConfig && changes.liveConfig.newValue) {
      activeConfig = changes.liveConfig.newValue;
      applySettings();
    }
    if (changes.liveCssText) {
      applyLiveCss(changes.liveCssText.newValue || "");
    }
  }
});

window.addEventListener("DOMContentLoaded", scheduleDelayedNormalize);
window.addEventListener("load", scheduleDelayedNormalize);
window.addEventListener("hashchange", scheduleDelayedNormalize);
window.addEventListener("popstate", scheduleDelayedNormalize);
window.addEventListener("focus", scheduleDelayedNormalize);
window.addEventListener("resize", scheduleDelayedNormalize);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) scheduleDelayedNormalize();
});
document.addEventListener("click", scheduleDelayedNormalize, true);
