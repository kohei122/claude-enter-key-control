const DEFAULT_SETTINGS = {
  enabled: true,
  mode: "shift"
};
const DEV_FORCE_MAC_PLATFORM_KEY = "devForceMacPlatform";
const FORCE_LANG_STORAGE_KEY = "forceLang";
const FORCE_LANGS = ["en", "ja", "ko", "zh_CN", "zh_TW", "es", "pt_BR", "fr", "de", "it", "ru",
  "hi", "id", "vi", "th", "tr", "ar", "nl", "pl", "uk"];
function sanitizeEnabled(enabled) {
  if (enabled === true || enabled === false) return enabled;
  if (enabled === "true") return true;
  if (enabled === "false") return false;
  return true;
}

function sanitizeMode(mode) {
  return mode === "ctrl" ||
    mode === "cmd" ||
    mode === "both" ||
    mode === "combo" ||
    mode === "shiftCmd"
    ? mode
    : "shift";
}

function sanitizeModeForPlatform(mode, isMac) {
  const sanitized = sanitizeMode(mode);
  if (!isMac && (sanitized === "cmd" || sanitized === "shiftCmd")) {
    return "shift";
  }
  return sanitized;
}

function getForcedLang() {
  const forcedLang = localStorage.getItem(FORCE_LANG_STORAGE_KEY);
  return FORCE_LANGS.includes(forcedLang) ? forcedLang : null;
}

async function loadForcedMessages(forceLang) {
  if (!forceLang) return null;

  try {
    const response = await fetch(chrome.runtime.getURL(`_locales/${forceLang}/messages.json`));
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function getMessage(key, forcedMessages) {
  const forcedMessage = forcedMessages?.[key]?.message;
  if (typeof forcedMessage === "string" && forcedMessage.length > 0) {
    return forcedMessage;
  }
  return chrome.i18n.getMessage(key);
}

function getModeOptionConfigs(isMac) {
  const baseOptions = [
    { value: "shift", labelKey: "modeShift" },
    { value: "ctrl", labelKey: "modeCtrl" },
    { value: "both", labelKey: "modeBoth" },
    { value: "combo", labelKey: "modeCombo" }
  ];

  if (!isMac) return baseOptions;

  return [
    { value: "shift", labelKey: "modeShift" },
    { value: "ctrl", labelKey: "modeCtrl" },
    { value: "cmd", labelKey: "modeCmd" },
    { value: "both", labelKey: "modeBothMac" },
    { value: "combo", labelKey: "modeCombo" },
    { value: "shiftCmd", labelKey: "modeShiftCmd" }
  ];
}

function inferMacFromNavigator() {
  const nav = globalThis.navigator;
  const hintsPlatform = nav?.userAgentData?.platform?.trim();
  if (hintsPlatform) return /^(macOS|Mac OS|Mac)$/i.test(hintsPlatform);
  return /^(MacIntel|MacPPC|Mac68K|Mac)$/i.test(nav?.platform?.trim() ?? "");
}

function getIsMacPlatform() {
  return new Promise((resolve) => {
    const fallback = inferMacFromNavigator();
    const runtime = globalThis.chrome?.runtime;
    // The content script's runtime API does not expose getPlatformInfo in Chrome.
    if (typeof runtime?.getPlatformInfo !== "function") {
      resolve(fallback);
      return;
    }

    try {
      runtime.getPlatformInfo((info) => {
        resolve(runtime.lastError || !info?.os ? fallback : info.os === "mac");
      });
    } catch {
      resolve(fallback);
    }
  });
}

function getDevForceMacPlatform() {
  return new Promise((resolve) => {
    chrome.storage.local.get({ [DEV_FORCE_MAC_PLATFORM_KEY]: false }, (stored) => {
      resolve(stored[DEV_FORCE_MAC_PLATFORM_KEY] === true);
    });
  });
}

async function resolveIsMacPlatform() {
  const devForceMacPlatform = await getDevForceMacPlatform();
  if (devForceMacPlatform) return true;
  return getIsMacPlatform();
}

function shouldSendByMode(mode, isShift, isCtrl, isAlt, isMeta, isMac) {
  if (isAlt) return false;

  if (mode === "shift") {
    return isShift && !isCtrl && !isMeta;
  }
  if (mode === "ctrl") {
    return isCtrl && !isShift && !isMeta;
  }
  if (mode === "cmd") {
    return isMac && isMeta && !isShift && !isCtrl;
  }
  if (mode === "both") {
    if (isMac) {
      return [isShift, isCtrl, isMeta].filter(Boolean).length === 1;
    }
    return (isShift && !isCtrl && !isMeta) || (isCtrl && !isShift && !isMeta);
  }
  if (mode === "shiftCmd") {
    return isMac && isShift && isMeta && !isCtrl;
  }
  return isShift && isCtrl && !isMeta;
}
