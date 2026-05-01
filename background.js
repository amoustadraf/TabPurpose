const NOTES_KEY = "notesByUrl";
const TAB_NOTES_KEY = "tabNotes";
const WINDOW_PURPOSES_KEY = "windowPurposes";

const MESSAGE_CLEAR_NOTE = "TABPURPOSE_CLEAR_NOTE";
const MESSAGE_DELETE_NOTE = "TABPURPOSE_DELETE_NOTE";
const MESSAGE_GET_NOTE_FOR_URL = "TABPURPOSE_GET_NOTE_FOR_URL";
const MESSAGE_UPDATE_BADGE = "TABPURPOSE_UPDATE_BADGE";

chrome.runtime.onInstalled.addListener(() => {
  refreshSessionTabs();
  updateAllBadges();
});

chrome.runtime.onStartup.addListener(() => {
  refreshSessionTabs();
  updateAllBadges();
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "open-dashboard") {
    chrome.tabs.create({ url: chrome.runtime.getURL("notes.html") });
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await safeGetTab(tabId);
  await rememberTab(tab);
  await updateBadgeForTab(tabId, tab);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.url || changeInfo.title || changeInfo.status === "complete") {
    await rememberTab(tab);
    await updateBadgeForTab(tabId, tab);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  const tabNotes = result[TAB_NOTES_KEY] || {};
  delete tabNotes[String(tabId)];
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
});

chrome.windows.onRemoved.addListener(async (windowId) => {
  const result = await chrome.storage.local.get(WINDOW_PURPOSES_KEY);
  const purposes = result[WINDOW_PURPOSES_KEY] || {};
  delete purposes[String(windowId)];
  await chrome.storage.local.set({ [WINDOW_PURPOSES_KEY]: purposes });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[NOTES_KEY]) {
    updateAllBadges();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === MESSAGE_GET_NOTE_FOR_URL) {
    getNoteForUrl(message.url)
      .then((noteRecord) => sendResponse({ note: noteRecord?.note || "", record: noteRecord || null }))
      .catch(() => sendResponse({ note: "", record: null }));
    return true;
  }

  if (message.type === MESSAGE_UPDATE_BADGE) {
    updateBadgeForTab(message.tabId || sender.tab?.id)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message.type === MESSAGE_DELETE_NOTE) {
    deleteNoteByUrl(message.normalizedUrl || normalizeUrl(message.url || ""))
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  return false;
});

async function refreshSessionTabs() {
  const tabs = await chrome.tabs.query({});
  const tabNotes = await getTabNotes();
  const now = new Date().toISOString();
  let changed = false;

  for (const tab of tabs) {
    if (!isSupportedPage(tab.url)) {
      continue;
    }

    const key = String(tab.id);
    const previous = tabNotes[key] || {};
    tabNotes[key] = {
      ...previous,
      firstSeenAt: previous.firstSeenAt || now,
      lastSeenAt: now,
      normalizedUrl: normalizeUrl(tab.url),
      title: stripPurposePrefix(tab.title || ""),
      url: tab.url,
      windowId: tab.windowId
    };
    changed = true;
  }

  if (changed) {
    await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
  }
}

async function rememberTab(tab) {
  if (!tab?.id || !isSupportedPage(tab.url)) {
    return;
  }

  const tabNotes = await getTabNotes();
  const now = new Date().toISOString();
  const key = String(tab.id);
  const previous = tabNotes[key] || {};
  tabNotes[key] = {
    ...previous,
    firstSeenAt: previous.firstSeenAt || now,
    lastSeenAt: now,
    normalizedUrl: normalizeUrl(tab.url),
    title: stripPurposePrefix(tab.title || ""),
    url: tab.url,
    windowId: tab.windowId
  };
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
}

async function updateAllBadges() {
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((tab) => updateBadgeForTab(tab.id, tab)));
}

async function updateBadgeForTab(tabId, knownTab) {
  if (typeof tabId !== "number") {
    return;
  }

  const tab = knownTab || await safeGetTab(tabId);
  const record = tab?.url ? await getNoteForUrl(tab.url) : null;
  const hasNote = Boolean(record?.note);
  const hasStaleTab = await isTabStale(tabId);

  await chrome.action.setBadgeText({
    tabId,
    text: hasNote ? "N" : hasStaleTab ? "!" : ""
  });
  await chrome.action.setBadgeBackgroundColor({
    tabId,
    color: hasNote ? "#176f66" : "#b54708"
  });
  await chrome.action.setTitle({
    tabId,
    title: hasNote ? `TabPurpose: ${record.note}` : hasStaleTab ? "TabPurpose: older tab without a note" : "TabPurpose"
  });
}

async function isTabStale(tabId) {
  const tabNotes = await getTabNotes();
  const firstSeenAt = tabNotes[String(tabId)]?.firstSeenAt;
  if (!firstSeenAt) {
    return false;
  }

  return Date.now() - new Date(firstSeenAt).getTime() > 24 * 60 * 60 * 1000;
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

  const normalizedUrl = normalizeUrl(url);
  const notes = await getNotes();
  return notes[normalizedUrl] ? upgradeNote(notes[normalizedUrl], normalizedUrl) : null;
}

async function getNotes() {
  const result = await chrome.storage.local.get(NOTES_KEY);
  const notes = result[NOTES_KEY] || {};
  let changed = false;

  for (const [normalizedUrl, record] of Object.entries(notes)) {
    const upgraded = upgradeNote(record, normalizedUrl);
    if (!hasCurrentNoteShape(record)) {
      notes[normalizedUrl] = upgraded;
      changed = true;
    }
  }

  if (changed) {
    await chrome.storage.local.set({ [NOTES_KEY]: notes });
  }

  return notes;
}

async function getTabNotes() {
  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  return result[TAB_NOTES_KEY] || {};
}

async function deleteNoteByUrl(normalizedUrl) {
  if (!normalizedUrl) {
    return;
  }

  const notes = await getNotes();
  delete notes[normalizedUrl];
  await chrome.storage.local.set({ [NOTES_KEY]: notes });

  const tabNotes = await getTabNotes();
  for (const [tabId, record] of Object.entries(tabNotes)) {
    if (record?.normalizedUrl === normalizedUrl) {
      delete tabNotes[tabId].note;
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

function upgradeNote(record, normalizedUrl) {
  const now = new Date().toISOString();
  return {
    id: record?.id || createId(),
    createdAt: record?.createdAt || now,
    note: record?.note || "",
    normalizedUrl,
    originalTitle: record?.originalTitle || record?.title || "",
    tabId: typeof record?.tabId === "number" ? record.tabId : null,
    title: record?.title || "",
    updatedAt: record?.updatedAt || now,
    url: record?.url || normalizedUrl,
    windowId: typeof record?.windowId === "number" ? record.windowId : null
  };
}

function hasCurrentNoteShape(record) {
  const keys = ["id", "createdAt", "note", "normalizedUrl", "originalTitle", "tabId", "title", "updatedAt", "url", "windowId"];
  return Boolean(record)
    && Object.keys(record).length === keys.length
    && keys.every((key) => Object.prototype.hasOwnProperty.call(record, key));
}

function createId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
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

function stripPurposePrefix(title) {
  return String(title || "").replace(/^(?:\[TP(?::| [^\]]*:)[^\]]*\]\s*)+/u, "");
}
