const NOTES_KEY = "notesByUrl";
const TAB_NOTES_KEY = "tabNotes";
const WINDOW_PURPOSES_KEY = "windowPurposes";


// Keep read-modify-write operations ordered, even after a failed write.
let pending = Promise.resolve();
function enqueue(task) {
  const result = pending.then(task);
  pending = result.catch(() => {});
  return result;
}

chrome.runtime.onInstalled.addListener(() => enqueue(() => refreshSessionTabs(false)));
chrome.runtime.onStartup.addListener(() => enqueue(() => refreshSessionTabs(true)));

chrome.commands.onCommand.addListener((command) => {
  if (command === "open-dashboard") {
    chrome.tabs.create({ url: chrome.runtime.getURL("notes.html") });
  }
});

chrome.tabs.onActivated.addListener(({tabId}) => {
  enqueue(async () => track(await safeGetTab(tabId)));
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url) chrome.tabs.sendMessage(tabId, {type: "refresh"}).catch(() => {});
  if (change.url || change.status === "complete") enqueue(() => track(tab));
});

async function forget(key, id) {
  const result = await chrome.storage.local.get(key);
  if (!result[key]?.[id]) return;
  delete result[key][id];
  await chrome.storage.local.set(result);
}

chrome.tabs.onRemoved.addListener(id => enqueue(() => forget(TAB_NOTES_KEY, id)));
chrome.windows.onRemoved.addListener(id => enqueue(() => forget(WINDOW_PURPOSES_KEY, id)));

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.tab && !sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  if (message.type === "flush") {
    pending.then(() => respond({ok: true}));
    return true;
  }
  if (!["saveNote", "purpose", "import"].includes(message.type)) return;
  enqueue(() => save(message))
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

async function refreshSessionTabs(newSession) {
  const tabs = await chrome.tabs.query({});
  const previous = newSession ? {} : await getTabNotes();
  const tabNotes = {};
  const now = new Date().toISOString();
  for (const tab of tabs) {
    if (isSupportedPage(tab.url)) {
      tabNotes[tab.id] = {firstSeenAt: previous[tab.id]?.firstSeenAt || now};
    }
  }
  await chrome.storage.local.set({tabNotes});
  await Promise.allSettled(tabs.map(tab => updateBadgeForTab(tab.id, tab)));
}

async function track(tab) {
  if (!tab) return;
  if (isSupportedPage(tab.url)) {
    const tabNotes = await getTabNotes();
    if (!tabNotes[tab.id]) {
      tabNotes[tab.id] = {firstSeenAt: new Date().toISOString()};
      await chrome.storage.local.set({tabNotes});
    }
  }
  await updateBadgeForTab(tab.id, tab);
}

async function updateBadgeForTab(tabId, knownTab) {
  if (typeof tabId !== "number") {
    return;
  }

  const tab = knownTab || await safeGetTab(tabId);
  const record = tab?.url ? await getNoteForUrl(tab.url) : null;
  const hasNote = Boolean(record?.note);
  const hasStaleTab = isSupportedPage(tab?.url) && await isTabStale(tabId);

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
