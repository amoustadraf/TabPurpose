const NOTES_KEY = "notesByUrl";
const TAB_NOTES_KEY = "tabNotes";
const MESSAGE_CLEAR_NOTE = "TABPURPOSE_CLEAR_NOTE";
const MESSAGE_DELETE_NOTE = "TABPURPOSE_DELETE_NOTE";
const MESSAGE_GET_NOTE_FOR_URL = "TABPURPOSE_GET_NOTE_FOR_URL";
const MESSAGE_UPDATE_BADGE = "TABPURPOSE_UPDATE_BADGE";

chrome.runtime.onInstalled.addListener(() => {
  updateAllBadges();
});

chrome.runtime.onStartup.addListener(() => {
  updateAllBadges();
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  updateBadgeForTab(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.status === "complete") {
    updateBadgeForTab(tabId, tab);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  const tabNotes = result[TAB_NOTES_KEY] || {};
  delete tabNotes[String(tabId)];
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[NOTES_KEY]) {
    updateAllBadges();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === MESSAGE_GET_NOTE_FOR_URL) {
    getNoteForUrl(message.url)
      .then((noteRecord) => {
        sendResponse({ note: noteRecord?.note || "" });
      })
      .catch(() => {
        sendResponse({ note: "" });
      });
    return true;
  }

  if (message.type === MESSAGE_UPDATE_BADGE) {
    updateBadgeForTab(message.tabId || sender.tab?.id)
      .then(() => {
        sendResponse({ ok: true });
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message });
      });
    return true;
  }

  if (message.type === MESSAGE_DELETE_NOTE) {
    deleteNoteByUrl(message.normalizedUrl || normalizeUrl(message.url || ""))
      .then(() => {
        sendResponse({ ok: true });
      })
      .catch((error) => {
        sendResponse({ ok: false, error: error.message });
      });
    return true;
  }

  return false;
});

async function updateAllBadges() {
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => updateBadgeForTab(tab.id, tab)));
}

async function updateBadgeForTab(tabId, knownTab) {
  if (typeof tabId !== "number") {
    return;
  }

  const tab = knownTab || await safeGetTab(tabId);
  const hasNote = Boolean(tab?.url && await getNoteForUrl(tab.url));

  await chrome.action.setBadgeText({
    tabId,
    text: hasNote ? "N" : ""
  });
  await chrome.action.setBadgeBackgroundColor({
    tabId,
    color: hasNote ? "#176f66" : "#666666"
  });
  await chrome.action.setTitle({
    tabId,
    title: hasNote ? "TabPurpose: this tab has a note" : "TabPurpose"
  });
}

async function safeGetTab(tabId) {
  try {
    return await chrome.tabs.get(tabId);
  } catch {
    return null;
  }
}

async function getNoteForUrl(url) {
  if (!isSupportedPage(url)) {
    return null;
  }

  const notes = await getNotes();
  return notes[normalizeUrl(url)] || null;
}

async function getNotes() {
  const result = await chrome.storage.local.get(NOTES_KEY);
  return result[NOTES_KEY] || {};
}

async function deleteNoteByUrl(normalizedUrl) {
  if (!normalizedUrl) {
    return;
  }

  const notes = await getNotes();
  delete notes[normalizedUrl];
  await chrome.storage.local.set({ [NOTES_KEY]: notes });

  const tabNoteResult = await chrome.storage.local.get(TAB_NOTES_KEY);
  const tabNotes = tabNoteResult[TAB_NOTES_KEY] || {};
  for (const [tabId, record] of Object.entries(tabNotes)) {
    if (record?.normalizedUrl === normalizedUrl) {
      delete tabNotes[tabId];
    }
  }
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });

  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map(async (tab) => {
    if (normalizeUrl(tab.url || "") !== normalizedUrl) {
      return;
    }

    await sendClearMessage(tab.id);
    await updateBadgeForTab(tab.id, tab);
  }));
}

async function sendClearMessage(tabId) {
  if (typeof tabId !== "number") {
    return;
  }

  try {
    await chrome.tabs.sendMessage(tabId, { type: MESSAGE_CLEAR_NOTE });
  } catch {
    // The tab may not have a content script, for example restricted pages or pages loaded before install.
  }
}

function normalizeUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

function isSupportedPage(url) {
  return /^https?:\/\//i.test(url || "");
}
