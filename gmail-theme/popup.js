const FALLBACK_POPUP_SERVICES = [
  { key: "gmail", label: "Gmail" },
  { key: "chat", label: "Chat" },
  { key: "meet", label: "Meet" },
  { key: "voice", label: "Voice" },
  { key: "youtube", label: "YouTube" },
  { key: "reddit", label: "Reddit" },
  { key: "calendar", label: "Calendar" },
  { key: "drive", label: "Drive" },
  { key: "docs", label: "Docs" },
  { key: "companion", label: "Keep" },
  { key: "search", label: "Search" },
];

const DEFAULTS = {
  enabled: true,
  bodyMode: "midnight",
  glow: "full",
  services: {},
};

const BODY_META = {
  midnight: {
    badge: "Dark canvas",
    desc: "Matches Gmail's dark navy surface for plain text and dark-friendly emails.",
  },
  crisp: {
    badge: "Light card",
    desc: "Keeps Gmail dark while rendering HTML newsletters on a soft #f3f7fd card.",
  },
  adaptive: {
    badge: "Smart invert",
    desc: "Inverts bright HTML emails into dark mode while keeping photos natural.",
  },
};

const enabledInput = document.getElementById("toggle-enabled");
const servicesGrid = document.getElementById("services-grid");
const serviceCount = document.getElementById("service-count");
const bodyButtons = Array.from(document.querySelectorAll("[data-body]"));
const glowButtons = Array.from(document.querySelectorAll("[data-glow]"));
const bodyHint = document.getElementById("body-hint");
const bodyDesc = document.getElementById("body-desc");
const updateStatus = document.getElementById("update-status");
const btnCheckUpdates = document.getElementById("btn-check-updates");
const btnApplyUpdate = document.getElementById("btn-apply-update");
const btnRestartChrome = document.getElementById("btn-restart-chrome");

const chromeThemeBadge = document.getElementById("chrome-theme-badge");
const chromeThemeName = document.getElementById("chrome-theme-name");
const btnChromeUpdate = document.getElementById("btn-chrome-update");
const btnChromeToggle = document.getElementById("btn-chrome-toggle");
const btnChromeAppearance = document.getElementById("btn-chrome-appearance");
const btnChromeInstall = document.getElementById("btn-chrome-install");

let currentState = structuredClone(DEFAULTS);
let popupServices = FALLBACK_POPUP_SERVICES;
let activeChromeTheme = null;
let latestUpdateInfo = {};

function renderServicesGrid() {
  const svcs = currentState.services || {};
  servicesGrid.innerHTML = "";
  let activeCount = 0;

  popupServices.forEach((svc) => {
    const isOn = svcs[svc.key] !== false;
    if (isOn) activeCount++;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "svc-btn" + (isOn ? " active" : "");
    btn.dataset.service = svc.key;
    btn.textContent = svc.label;
    btn.addEventListener("click", () => {
      const nextServices = { ...(currentState.services || {}) };
      nextServices[svc.key] = nextServices[svc.key] === false ? true : false;
      chrome.storage.sync.set({ services: nextServices });
      currentState = { ...currentState, services: nextServices };
      renderServicesGrid();
    });
    servicesGrid.appendChild(btn);
  });

  serviceCount.textContent =
    activeCount === popupServices.length
      ? "All active"
      : `${activeCount}/${popupServices.length} active`;
}

function render(state) {
  currentState = state;
  enabledInput.checked = state.enabled !== false;
  renderServicesGrid();

  bodyButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.body === state.bodyMode);
  });
  const meta = BODY_META[state.bodyMode] || BODY_META.midnight;
  bodyHint.textContent = meta.badge;
  bodyDesc.textContent = meta.desc;

  glowButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.glow === state.glow);
  });
}

function renderChromeThemeCard() {
  const info = latestUpdateInfo || {};
  if (!activeChromeTheme) return;

  const isHart = /hart|allenhart|midnight neon/i.test(activeChromeTheme.name || "");
  const ver = activeChromeTheme.version ? `v${activeChromeTheme.version}` : "";
  chromeThemeName.textContent = ver ? `${activeChromeTheme.name} (${ver})` : activeChromeTheme.name;

  if (isHart && info.chromeThemePendingRestart && info.chromeThemeStagedVersion) {
    chromeThemeBadge.textContent = `v${info.chromeThemeStagedVersion} staged`;
    chromeThemeBadge.classList.add("alert");
    btnChromeUpdate.style.display = "none";
  } else if (isHart && info.chromeThemeUpdateAvailable && info.chromeThemeLatestVersion) {
    chromeThemeBadge.textContent = `v${info.chromeThemeLatestVersion} available`;
    chromeThemeBadge.classList.add("alert");
    btnChromeUpdate.style.display = "inline-block";
    btnChromeUpdate.textContent = `Update to v${info.chromeThemeLatestVersion}`;
  } else {
    chromeThemeBadge.classList.remove("alert");
    chromeThemeBadge.textContent = activeChromeTheme.enabled
      ? (isHart ? (ver ? `Hart ${ver}` : "Hart Active") : "Custom")
      : "Disabled";
    btnChromeUpdate.style.display = "none";
  }
}

function renderUpdateStatus(info, justUpdated = false) {
  latestUpdateInfo = info || {};
  const coreVer = chrome.runtime.getManifest().version;
  const activeVer = (info && info.appliedLiveVersion) || coreVer;

  if (info && info.liveConfig && Array.isArray(info.liveConfig.popupServices)) {
    popupServices = info.liveConfig.popupServices;
    renderServicesGrid();
  }

  renderChromeThemeCard();

  const hasSuiteUpdate = Boolean(info && info.suiteUpdateAvailable);
  const hasThemeUpdate = Boolean(info && info.chromeThemeUpdateAvailable);
  const themeStaged = Boolean(info && info.chromeThemePendingRestart);
  const themeNeedsManual = Boolean(info && info.chromeThemeNeedsManualApply);

  if (themeStaged) {
    btnApplyUpdate.classList.add("hidden");
    btnRestartChrome.textContent = info.chromeThemeStagedVersion
      ? `Copy chrome://restart to Apply v${info.chromeThemeStagedVersion}`
      : "Copy chrome://restart to Apply Theme";
    btnRestartChrome.classList.remove("hidden");
    updateStatus.textContent = `Theme v${info.chromeThemeStagedVersion || ""} installed on disk — paste chrome://restart to apply (keeps all tabs)`;
    return;
  }

  btnRestartChrome.classList.add("hidden");

  if (themeNeedsManual) {
    btnApplyUpdate.textContent = "Open Chrome Theme Download";
    btnApplyUpdate.classList.remove("hidden");
    updateStatus.textContent = `Web v${activeVer} synced • Theme v${info.chromeThemeLatestVersion || ""} needs manual load`;
    return;
  }

  if ((hasSuiteUpdate || hasThemeUpdate) || (info && info.updateAvailable)) {
    if (hasSuiteUpdate && hasThemeUpdate) {
      updateStatus.textContent = `Web v${info.latestVersion} & Theme v${info.chromeThemeLatestVersion} available`;
      btnApplyUpdate.textContent = "Update Web & Chrome Theme Now";
    } else if (hasThemeUpdate) {
      updateStatus.textContent = `Web v${activeVer} • Chrome Theme v${info.chromeThemeLatestVersion} available`;
      btnApplyUpdate.textContent = `Update Chrome Theme to v${info.chromeThemeLatestVersion}`;
    } else {
      updateStatus.textContent = `v${activeVer} active • v${info.latestVersion} available`;
      btnApplyUpdate.textContent = `Update to v${info.latestVersion} Now`;
    }
    btnApplyUpdate.classList.remove("hidden");
  } else {
    btnApplyUpdate.classList.add("hidden");
    const themeTag = info && info.chromeThemeInstalledVersion ? ` • Theme v${info.chromeThemeInstalledVersion}` : "";
    if (info && info.lastError) {
      updateStatus.textContent = `v${activeVer} • Offline (${info.lastError})`;
    } else if (justUpdated) {
      updateStatus.textContent = `Updated to v${activeVer}${themeTag} • Applied live!`;
    } else if (info && info.lastChecked) {
      updateStatus.textContent = `v${activeVer}${themeTag} • Up to date`;
    } else {
      updateStatus.textContent = `v${activeVer}${themeTag} • Ready to sync`;
    }
  }
}

function refreshChromeThemeStatus() {
  if (!chrome.management || typeof chrome.management.getAll !== "function") {
    chromeThemeBadge.textContent = "Settings";
    chromeThemeName.textContent = "Manage Chrome frame & toolbar theme in Appearance.";
    btnChromeToggle.style.display = "none";
    btnChromeInstall.style.display = "inline-block";
    return;
  }

  chrome.management.getAll((items) => {
    const themes = (items || []).filter((item) => item.type === "theme");
    const enabledTheme = themes.find((t) => t.enabled) || themes[0] || null;
    activeChromeTheme = enabledTheme;

    if (!enabledTheme) {
      chromeThemeBadge.textContent = "Default";
      chromeThemeName.textContent = "Chrome Default theme is active.";
      btnChromeToggle.style.display = "none";
      btnChromeUpdate.style.display = "none";
      btnChromeInstall.style.display = "inline-block";
      return;
    }

    const isHart = /hart|allenhart|midnight neon/i.test(enabledTheme.name || "");
    btnChromeToggle.style.display = "inline-block";
    btnChromeToggle.textContent = enabledTheme.enabled ? "Reset to Default" : "Enable Theme";
    btnChromeInstall.style.display = isHart ? "none" : "inline-block";
    renderChromeThemeCard();
  });
}

function runApplyUpdate(forceChromeTheme = false) {
  if (latestUpdateInfo && latestUpdateInfo.chromeThemeNeedsManualApply) {
    chrome.tabs.create({ url: latestUpdateInfo.downloadPageUrl || "https://www.allenhart.com/extensions/" });
    return;
  }
  btnApplyUpdate.disabled = true;
  btnChromeUpdate.disabled = true;
  btnApplyUpdate.textContent = "Updating…";
  chrome.runtime.sendMessage({ type: "AH_APPLY_UPDATE", forceChromeTheme }, (resp) => {
    btnApplyUpdate.disabled = false;
    btnChromeUpdate.disabled = false;
    if (chrome.runtime.lastError) {
      renderUpdateStatus({ lastError: chrome.runtime.lastError.message });
      return;
    }
    renderUpdateStatus(resp || {}, Boolean(resp && resp.ok));
  });
}

btnChromeUpdate.addEventListener("click", () => {
  runApplyUpdate(true);
});

btnChromeToggle.addEventListener("click", () => {
  if (!activeChromeTheme || !chrome.management) return;
  const targetEnabled = !activeChromeTheme.enabled;
  chrome.management.setEnabled(activeChromeTheme.id, targetEnabled, () => {
    if (chrome.runtime.lastError) {
      chrome.tabs.create({ url: "chrome://settings/appearance" });
    } else {
      refreshChromeThemeStatus();
    }
  });
});

btnChromeAppearance.addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://settings/appearance" });
});

chrome.storage.sync.get(DEFAULTS, (stored) => {
  render({
    ...DEFAULTS,
    ...stored,
    services: { ...(stored.services || {}) },
  });
});

chrome.storage.local.get(
  [
    "appliedLiveVersion",
    "latestVersion",
    "suiteUpdateAvailable",
    "updateAvailable",
    "chromeThemeInstalledVersion",
    "chromeThemeLatestVersion",
    "chromeThemeUpdateAvailable",
    "chromeThemePendingRestart",
    "chromeThemeStagedVersion",
    "chromeThemeNeedsManualApply",
    "downloadPageUrl",
    "liveConfig",
    "lastChecked",
    "lastError",
  ],
  (local) => renderUpdateStatus(local || {})
);

refreshChromeThemeStatus();

enabledInput.addEventListener("change", () => {
  const enabled = enabledInput.checked;
  chrome.storage.sync.set({ enabled });
  render({ ...currentState, enabled });
});

bodyButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const bodyMode = btn.dataset.body;
    chrome.storage.sync.set({ bodyMode });
    render({ ...currentState, bodyMode });
  });
});

glowButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const glow = btn.dataset.glow;
    chrome.storage.sync.set({ glow });
    render({ ...currentState, glow });
  });
});

btnCheckUpdates.addEventListener("click", () => {
  btnCheckUpdates.disabled = true;
  btnCheckUpdates.textContent = "Checking…";
  chrome.runtime.sendMessage({ type: "AH_CHECK_UPDATES" }, (resp) => {
    btnCheckUpdates.disabled = false;
    btnCheckUpdates.textContent = "Check";
    if (chrome.runtime.lastError) {
      renderUpdateStatus({ lastError: chrome.runtime.lastError.message });
      return;
    }
    renderUpdateStatus(resp || {});
  });
});

btnApplyUpdate.addEventListener("click", () => {
  runApplyUpdate(false);
});

btnRestartChrome.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText("chrome://restart");
    btnRestartChrome.textContent = "Copied! Paste in Address Bar & Press Enter";
    updateStatus.textContent = "Paste chrome://restart in the URL bar to reload all windows & apply the new theme";
  } catch (_e) {
    updateStatus.textContent = "Type chrome://restart in the URL bar and press Enter (keeps all windows & tabs)";
  }
});
