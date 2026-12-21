const NOTES_KEY = "notesByUrl";
const TAB_NOTES_KEY = "tabNotes";
const WINDOW_PURPOSES_KEY = "windowPurposes";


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
  if (changeInfo.url || changeInfo.status === "complete") {
    if (changeInfo.url) chrome.tabs.sendMessage(tabId, {type: "refresh"}).catch(() => {});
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


// Serialize edits from the popup and dashboard, including immediate popup dismissal.
let pending = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.tab && !sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  if (!["saveNote", "purpose", "import"].includes(message.type)) return;
  pending = pending.then(() => save(message))
    .then(() => respond({ok: true}), () => respond({ok: false}));
  return true;
});

async function save(message) {
  const {notesByUrl = {}, windowPurposes = {}} = await chrome.storage.local.get([NOTES_KEY, WINDOW_PURPOSES_KEY]);
  const {url, note, title, tabId, windowId, purpose} = message;
  const now = new Date().toISOString();
  if (message.type === "purpose") {
    if (purpose) windowPurposes[windowId] = {purpose, windowId, updatedAt: now};
    else delete windowPurposes[windowId];
    return chrome.storage.local.set({windowPurposes});
  }
  if (message.type === "import") {
    return chrome.storage.local.set({
      notesByUrl: {...notesByUrl, ...message.notes},
      windowPurposes: {...windowPurposes, ...message.purposes}
    });
  }
  if (!isSupportedPage(url)) throw new Error("Invalid URL");
  const key = normalizeUrl(url);
  const previous = notesByUrl[key];
  if (!note) delete notesByUrl[key];
  else notesByUrl[key] = {
    id: previous?.id || crypto.randomUUID(), createdAt: previous?.createdAt || now,
    updatedAt: now, url, normalizedUrl: key, title, originalTitle: previous?.originalTitle || title,
    note, tabId: tabId ?? null, windowId: windowId ?? null
  };
  await chrome.storage.local.set({notesByUrl});
}

chrome.storage.local.onChanged.addListener(async ({notesByUrl}) => {
  if (!notesByUrl) return;
  const {oldValue = {}, newValue = {}} = notesByUrl;
  for (const tab of await chrome.tabs.query({})) {
    const key = normalizeUrl(tab.url || "");
    if (oldValue[key]?.note === newValue[key]?.note) continue;
    chrome.tabs.sendMessage(tab.id, {type: "refresh"}).catch(() => {});
    updateBadgeForTab(tab.id, tab).catch(() => {});
  }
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
    color: hasNote ? "#222222" : "#777777"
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
  const {notesByUrl: notes = {}} = await chrome.storage.local.get(NOTES_KEY);
  return notes[normalizedUrl];
}

async function getTabNotes() {
  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  return result[TAB_NOTES_KEY] || {};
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
