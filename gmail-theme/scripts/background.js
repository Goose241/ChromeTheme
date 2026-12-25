const RELEASES_URL = "https://www.allenhart.com/extensions/releases.json";
const ALARM_NAME = "ah-check-updates";
const CHECK_INTERVAL_MINUTES = 360; // Every 6 hours
const NATIVE_HOST_NAME = "com.allenhart.midnight_neon";

function compareVersions(a, b) {
  const pa = String(a || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b || "0").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function getInstalledChromeTheme() {
  return new Promise((resolve) => {
    if (!chrome.management || typeof chrome.management.getAll !== "function") {
      resolve(null);
      return;
    }
    chrome.management.getAll((items) => {
      if (chrome.runtime.lastError || !Array.isArray(items)) {
        resolve(null);
        return;
      }
      const themes = items.filter((item) => item.type === "theme");
      const hartTheme = themes.find(
        (t) => t.enabled && /hart|allenhart|midnight neon/i.test(t.name || "")
      );
      const anyEnabled = themes.find((t) => t.enabled);
      resolve(hartTheme || anyEnabled || themes[0] || null);
    });
  });
}

function callNativeUpdater(payload) {
  return new Promise((resolve) => {
    if (!chrome.runtime || typeof chrome.runtime.sendNativeMessage !== "function") {
      resolve({ ok: false, unavailable: true, error: "Native messaging unsupported" });
      return;
    }
    try {
      chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME, payload, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({
            ok: false,
            unavailable: true,
            error: chrome.runtime.lastError.message || "Native helper not installed",
          });
          return;
        }
        resolve(resp || { ok: false, error: "Empty response from native helper" });
      });
    } catch (e) {
      resolve({ ok: false, unavailable: true, error: e && e.message ? e.message : "Native error" });
    }
  });
}

function requestNativeChromeUpdate() {
  return new Promise((resolve) => {
    if (!chrome.runtime || typeof chrome.runtime.requestUpdateCheck !== "function") {
      resolve({ status: "unsupported" });
      return;
    }
    try {
      chrome.runtime.requestUpdateCheck((status, details) => {
        if (chrome.runtime.lastError) {
          resolve({ status: "error", message: chrome.runtime.lastError.message });
          return;
        }
        resolve({ status, version: details && details.version ? details.version : "" });
      });
    } catch (e) {
      resolve({ status: "error", message: e && e.message ? e.message : "Failed" });
    }
  });
}

async function fetchReleases() {
  const now = Date.now();
  const res = await fetch(`${RELEASES_URL}?t=${now}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function updateBadge(hasUpdate) {
  if (hasUpdate) {
    chrome.action.setBadgeText({ text: "NEW" });
    chrome.action.setBadgeBackgroundColor({ color: "#ff2a85" });
  } else {
    chrome.action.setBadgeText({ text: "" });
  }
}

async function checkForUpdates() {
  const coreVersion = chrome.runtime.getManifest().version;
  const now = Date.now();

  try {
    const [data, installedTheme, stored] = await Promise.all([
      fetchReleases(),
      getInstalledChromeTheme(),
      chrome.storage.local.get([
        "appliedLiveVersion",
        "liveCssHash",
        "liveConfigHash",
        "chromeThemePendingRestart",
        "chromeThemeStagedVersion",
      ]),
    ]);

    const pkg = data.googleSuite || {};
    const ct = data.chromeTheme || {};

    const currentVersion = stored.appliedLiveVersion || coreVersion;
    const latestVersion = pkg.liveThemeVersion || pkg.version || coreVersion;
    const minCoreVersion = pkg.minCoreVersion || coreVersion;

    const versionNewer = compareVersions(latestVersion, currentVersion) > 0;
    const cssChanged = Boolean(pkg.liveCssHash && stored.liveCssHash && pkg.liveCssHash !== stored.liveCssHash);
    const configChanged = Boolean(pkg.liveConfigHash && stored.liveConfigHash && pkg.liveConfigHash !== stored.liveConfigHash);
    const suiteUpdateAvailable = versionNewer || cssChanged || configChanged;
    const coreUpdateNeeded = compareVersions(minCoreVersion, coreVersion) > 0;

    const isHartTheme = Boolean(
      installedTheme && /hart|allenhart|midnight neon/i.test(installedTheme.name || "")
    );
    const chromeThemeInstalledVersion = isHartTheme ? installedTheme.version || "" : "";
    const chromeThemeLatestVersion = ct.version || "";
    const chromeThemeAlreadyStaged = Boolean(
      stored.chromeThemePendingRestart &&
      stored.chromeThemeStagedVersion &&
      chromeThemeLatestVersion &&
      compareVersions(stored.chromeThemeStagedVersion, chromeThemeLatestVersion) >= 0 &&
      chromeThemeInstalledVersion &&
      compareVersions(chromeThemeLatestVersion, chromeThemeInstalledVersion) > 0
    );
    const chromeThemeUpdateAvailable = Boolean(
      isHartTheme &&
      chromeThemeLatestVersion &&
      chromeThemeInstalledVersion &&
      compareVersions(chromeThemeLatestVersion, chromeThemeInstalledVersion) > 0 &&
      !chromeThemeAlreadyStaged
    );

    const updateAvailable = suiteUpdateAvailable || chromeThemeUpdateAvailable;

    const state = {
      coreVersion,
      appliedLiveVersion: currentVersion,
      latestVersion,
      suiteUpdateAvailable,
      updateAvailable,
      coreUpdateNeeded,
      chromeThemeInstalledVersion,
      chromeThemeLatestVersion,
      chromeThemeUpdateAvailable,
      chromeThemeInstallType: installedTheme ? installedTheme.installType || "" : "",
      chromeThemeZipUrl: ct.zipUrl || "https://www.allenhart.com/extensions/allenhart-chrome-theme.zip",
      chromeThemeNotes: ct.notes || "",
      chromeThemePendingRestart: chromeThemeAlreadyStaged,
      chromeThemeStagedVersion: chromeThemeAlreadyStaged ? stored.chromeThemeStagedVersion : "",
      chromeThemeNeedsManualApply: false,
      releaseNotes: pkg.notes || "",
      downloadPageUrl: data.pageUrl || "https://www.allenhart.com/extensions/",
      lastChecked: now,
      lastError: "",
    };

    await chrome.storage.local.set(state);
    updateBadge(updateAvailable);

    return { ok: true, ...state };
  } catch (err) {
    const errMsg = err && err.message ? err.message : "Network error";
    await chrome.storage.local.set({ lastChecked: now, lastError: errMsg });
    return { ok: false, error: errMsg, coreVersion };
  }
}

async function applySelfUpdate(options = {}) {
  const coreVersion = chrome.runtime.getManifest().version;
  const now = Date.now();
  const forceChromeTheme = Boolean(options && options.forceChromeTheme);

  try {
    const [data, installedTheme] = await Promise.all([
      fetchReleases(),
      getInstalledChromeTheme(),
    ]);
    const pkg = data.googleSuite || {};
    const ct = data.chromeTheme || {};
    const latestVersion = pkg.liveThemeVersion || pkg.version || coreVersion;
    const minCoreVersion = pkg.minCoreVersion || coreVersion;
    const coreUpdateNeeded = compareVersions(minCoreVersion, coreVersion) > 0;

    let liveCssText = "";
    let liveCssHash = pkg.liveCssHash || String(now);
    let liveConfig = null;
    let liveConfigHash = pkg.liveConfigHash || String(now);

    if (pkg.liveCssUrl) {
      const cssRes = await fetch(`${pkg.liveCssUrl}?v=${encodeURIComponent(liveCssHash)}&t=${now}`, {
        cache: "no-store",
      });
      if (!cssRes.ok) throw new Error(`CSS HTTP ${cssRes.status}`);
      liveCssText = await cssRes.text();
    }

    if (pkg.liveConfigUrl) {
      const cfgRes = await fetch(`${pkg.liveConfigUrl}?v=${encodeURIComponent(liveConfigHash)}&t=${now}`, {
        cache: "no-store",
      });
      if (cfgRes.ok) {
        liveConfig = await cfgRes.json();
      }
    }

    let nativeCheck = null;
    if (coreUpdateNeeded) {
      nativeCheck = await requestNativeChromeUpdate();
    }

    // Check if Chrome Browser Theme also needs updating
    const isHartTheme = Boolean(
      installedTheme && /hart|allenhart|midnight neon/i.test(installedTheme.name || "")
    );
    const chromeThemeInstalledVersion = isHartTheme ? installedTheme.version || "" : "";
    const chromeThemeLatestVersion = ct.version || "";
    const shouldUpdateChromeTheme =
      forceChromeTheme ||
      Boolean(
        isHartTheme &&
        chromeThemeLatestVersion &&
        chromeThemeInstalledVersion &&
        compareVersions(chromeThemeLatestVersion, chromeThemeInstalledVersion) > 0
      );

    let chromeThemePendingRestart = false;
    let chromeThemeStagedVersion = "";
    let chromeThemeNeedsManualApply = false;
    let chromeThemeUpdateResult = null;

    if (shouldUpdateChromeTheme && ct.zipUrl) {
      chromeThemeUpdateResult = await callNativeUpdater({
        action: "update_chrome_theme",
        zipUrl: ct.zipUrl,
        version: chromeThemeLatestVersion,
      });
      if (chromeThemeUpdateResult && chromeThemeUpdateResult.ok) {
        chromeThemePendingRestart = true;
        chromeThemeStagedVersion = chromeThemeLatestVersion;
      } else {
        chromeThemeNeedsManualApply = true;
      }
    }

    const nextState = {
      coreVersion,
      appliedLiveVersion: latestVersion,
      latestVersion,
      suiteUpdateAvailable: false,
      updateAvailable: chromeThemeNeedsManualApply,
      coreUpdateNeeded: coreUpdateNeeded && !(nativeCheck && nativeCheck.status === "update_available"),
      chromeThemeInstalledVersion,
      chromeThemeLatestVersion,
      chromeThemeUpdateAvailable: chromeThemeNeedsManualApply,
      chromeThemeInstallType: installedTheme ? installedTheme.installType || "" : "",
      chromeThemeZipUrl: ct.zipUrl || "https://www.allenhart.com/extensions/allenhart-chrome-theme.zip",
      chromeThemeNotes: ct.notes || "",
      chromeThemePendingRestart,
      chromeThemeStagedVersion,
      chromeThemeNeedsManualApply,
      liveCssText,
      liveCssHash,
      liveConfigHash,
      releaseNotes: pkg.notes || "",
      downloadPageUrl: data.pageUrl || "https://www.allenhart.com/extensions/",
      lastChecked: now,
      lastUpdated: now,
      lastError: "",
    };
    if (liveConfig) {
      nextState.liveConfig = liveConfig;
    }

    await chrome.storage.local.set(nextState);
    updateBadge(chromeThemeNeedsManualApply);

    return {
      ok: true,
      updated: true,
      nativeCheck,
      chromeThemeUpdateResult,
      ...nextState,
    };
  } catch (err) {
    const errMsg = err && err.message ? err.message : "Update failed";
    await chrome.storage.local.set({ lastChecked: now, lastError: errMsg });
    return { ok: false, error: errMsg, coreVersion };
  }
}

async function restartChromeToApplyTheme() {
  const resp = await callNativeUpdater({ action: "restart_chrome" });
  if (resp && resp.ok) {
    await chrome.storage.local.set({
      chromeThemePendingRestart: false,
      chromeThemeStagedVersion: "",
      chromeThemeUpdateAvailable: false,
      updateAvailable: false,
    });
    updateBadge(false);
  }
  return resp;
}

function refreshToolbarIcon() {
  try {
    chrome.action.setIcon({
      path: {
        16: "icons/heart-full-16.png",
        48: "icons/heart-full-48.png",
        128: "icons/heart-full-128.png",
      },
    });
  } catch (_e) {}
}

chrome.runtime.onInstalled.addListener(() => {
  refreshToolbarIcon();
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });
  // Pull latest live styles & config right on install/reload (do not force-download theme on install)
  applySelfUpdate({ forceChromeTheme: false });
});

chrome.runtime.onStartup.addListener(() => {
  refreshToolbarIcon();
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: CHECK_INTERVAL_MINUTES });
  // Clear pending restart flag on fresh Chrome launch and check versions
  chrome.storage.local.set({ chromeThemePendingRestart: false, chromeThemeStagedVersion: "" }, () => {
    checkForUpdates();
  });
});

refreshToolbarIcon();

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    checkForUpdates();
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return;
  if (msg.type === "AH_CHECK_UPDATES") {
    checkForUpdates().then(sendResponse);
    return true;
  }
  if (msg.type === "AH_APPLY_UPDATE") {
    applySelfUpdate({ forceChromeTheme: Boolean(msg.forceChromeTheme) }).then(sendResponse);
    return true;
  }
  if (msg.type === "AH_RESTART_CHROME") {
    restartChromeToApplyTheme().then(sendResponse);
    return true;
  }
});
