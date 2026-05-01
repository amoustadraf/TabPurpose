const MESSAGE_APPLY_NOTE = "TABPURPOSE_APPLY_NOTE";
const MESSAGE_CLEAR_NOTE = "TABPURPOSE_CLEAR_NOTE";
const MESSAGE_GET_NOTE_FOR_URL = "TABPURPOSE_GET_NOTE_FOR_URL";
const PREFIX_PATTERN = /^\[[^\]]*TP[^\]]*\]\s*/u;
const PREFIX_LIMIT = 40;

let currentRecord = null;
let originalTitle = stripPurposePrefix(document.title);
let isApplyingTitle = false;
let titleObserver = null;
let reapplyTimer = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === MESSAGE_APPLY_NOTE) {
    currentRecord = {
      label: String(message.label || "").trim(),
      note: String(message.note || "").trim(),
      status: message.status || "active"
    };

    if (currentRecord.status === "archived") {
      currentRecord = null;
      stopTitleObserver();
      restoreTitle();
      sendResponse({ ok: true });
      return true;
    }

    applyPurposeTitle(currentRecord);
    startTitleObserver();
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === MESSAGE_CLEAR_NOTE) {
    currentRecord = null;
    stopTitleObserver();
    restoreTitle();
    sendResponse({ ok: true });
    return true;
  }

  return false;
});

init();

async function init() {
  try {
    const response = await chrome.runtime.sendMessage({
      type: MESSAGE_GET_NOTE_FOR_URL,
      url: window.location.href
    });

    if ((response?.record?.note || response?.note) && response?.record?.status !== "archived") {
      currentRecord = response.record || { note: response.note, label: "", status: "active" };
      applyPurposeTitle(currentRecord);
      startTitleObserver();
    }
  } catch (error) {
    console.info("TabPurpose could not load a note for this page.", error);
  }
}

function applyPurposeTitle(record) {
  const cleanNote = String(record?.note || "").trim();
  if (!cleanNote || record?.status === "archived") {
    restoreTitle();
    return;
  }

  const baseTitle = stripPurposePrefix(document.title) || originalTitle || document.title;
  originalTitle = baseTitle;
  const label = record.label ? `TP ${record.label}` : "TP";
  const status = record.status && record.status !== "active" ? `${record.status}: ` : "";
  const prefixText = truncate(`${status}${cleanNote}`, PREFIX_LIMIT);
  const nextTitle = `[${label}: ${prefixText}] ${baseTitle}`;

  if (document.title === nextTitle) {
    return;
  }

  isApplyingTitle = true;
  document.title = nextTitle;
  queueMicrotask(() => {
    isApplyingTitle = false;
  });
}

function restoreTitle() {
  const cleanTitle = stripPurposePrefix(document.title);
  const nextTitle = originalTitle || cleanTitle;

  if (document.title !== nextTitle) {
    isApplyingTitle = true;
    document.title = nextTitle;
    queueMicrotask(() => {
      isApplyingTitle = false;
    });
  }
}

function startTitleObserver() {
  const titleElement = document.querySelector("title");
  if (titleObserver || !titleElement) {
    return;
  }

  titleObserver = new MutationObserver(() => {
    if (isApplyingTitle || !currentRecord) {
      return;
    }

    clearTimeout(reapplyTimer);
    reapplyTimer = setTimeout(() => {
      applyPurposeTitle(currentRecord);
    }, 80);
  });

  titleObserver.observe(titleElement, {
    characterData: true,
    childList: true,
    subtree: true
  });
}

function stopTitleObserver() {
  if (titleObserver) {
    titleObserver.disconnect();
    titleObserver = null;
  }

  clearTimeout(reapplyTimer);
  reapplyTimer = null;
}

function truncate(value, maxLength) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
}

function stripPurposePrefix(title) {
  return String(title || "").replace(PREFIX_PATTERN, "");
}
