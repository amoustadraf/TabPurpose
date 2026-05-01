const NOTES_KEY = "notesByUrl";
const TAB_NOTES_KEY = "tabNotes";
const MAX_NOTE_LENGTH = 240;
const AUTOSAVE_DELAY = 700;

const state = {
  activeTab: null,
  autosaveTimer: null,
  hasNote: false,
  initialized: false,
  normalizedUrl: ""
};

const elements = {
  charCount: document.getElementById("charCount"),
  clearButton: document.getElementById("clearButton"),
  lastSaved: document.getElementById("lastSaved"),
  noteForm: document.getElementById("noteForm"),
  noteIndicator: document.getElementById("noteIndicator"),
  noteInput: document.getElementById("noteInput"),
  openDashboardButton: document.getElementById("openDashboardButton"),
  saveButton: document.getElementById("saveButton"),
  staleIndicator: document.getElementById("staleIndicator"),
  statusMessage: document.getElementById("statusMessage"),
  tabCard: document.getElementById("tabCard"),
  tabTitle: document.getElementById("tabTitle"),
  tabUrl: document.getElementById("tabUrl")
};

document.addEventListener("DOMContentLoaded", init);
elements.noteForm.addEventListener("submit", handleSave);
elements.clearButton.addEventListener("click", handleClear);
elements.noteInput.addEventListener("input", handleEditableInput);
elements.openDashboardButton.addEventListener("click", openDashboard);

async function init() {
  setControlsEnabled(false);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    state.activeTab = tab || null;

    if (!tab || !tab.url) {
      showUnavailable("No active tab found.");
      return;
    }

    state.normalizedUrl = normalizeUrl(tab.url);
    elements.tabTitle.textContent = stripPurposePrefix(tab.title || "Untitled tab");
    elements.tabUrl.textContent = tab.url;
    elements.tabUrl.href = tab.url;

    if (!isSupportedPage(tab.url)) {
      showStatus("Notes are unavailable on this page.");
      elements.noteInput.placeholder = "Chrome pages and extension pages cannot be annotated.";
      return;
    }

    await rememberTabSeen(tab);
    const notes = await getNotes();
    const existing = upgradeNote(notes[state.normalizedUrl], state.normalizedUrl, tab);

    elements.noteInput.value = existing.note || "";
    elements.lastSaved.textContent = existing.updatedAt ? `Saved ${formatShortDate(existing.updatedAt)}` : "Not saved";

    renderNoteState(Boolean(existing.note));
    await renderStaleState(tab.id);
    updateCharCount();
    setControlsEnabled(true);
    state.initialized = true;
  } catch (error) {
    showUnavailable("Could not load this tab.");
    console.error(error);
  }
}

async function handleSave(event) {
  event.preventDefault();
  await saveCurrentNote({ source: "manual" });
}

async function saveCurrentNote({ source = "autosave" } = {}) {
  clearTimeout(state.autosaveTimer);

  const note = elements.noteInput.value.trim();
  if (!state.activeTab || !state.normalizedUrl) {
    showStatus("No supported tab selected.");
    return;
  }

  if (!note) {
    if (source === "manual") {
      await handleClear();
    }
    return;
  }

  try {
    const notes = await getNotes();
    const now = new Date().toISOString();
    const previous = upgradeNote(notes[state.normalizedUrl], state.normalizedUrl, state.activeTab);
    const record = {
      id: previous.id,
      createdAt: previous.createdAt || now,
      note,
      normalizedUrl: state.normalizedUrl,
      originalTitle: previous.originalTitle || stripPurposePrefix(state.activeTab.title || ""),
      tabId: state.activeTab.id,
      title: stripPurposePrefix(state.activeTab.title || ""),
      updatedAt: now,
      url: state.activeTab.url,
      windowId: state.activeTab.windowId
    };

    notes[state.normalizedUrl] = record;
    await chrome.storage.local.set({ [NOTES_KEY]: notes });
    await rememberTabNote(state.activeTab.id, record);
    await notifyTab("TABPURPOSE_APPLY_NOTE", record);
    await updateCurrentBadge();

    elements.lastSaved.textContent = `Saved ${formatShortDate(record.updatedAt)}`;
    renderNoteState(true);
    showStatus(source === "manual" ? "Saved." : "Autosaved.");
  } catch (error) {
    console.error(error);
    showStatus("Save failed.");
  }
}

async function handleClear() {
  if (!state.activeTab || !state.normalizedUrl) {
    showStatus("No supported tab selected.");
    return;
  }

  if (state.hasNote && !confirm("Remove this tab purpose note?")) {
    return;
  }

  try {
    const response = await chrome.runtime.sendMessage({
      type: "TABPURPOSE_DELETE_NOTE",
      normalizedUrl: state.normalizedUrl
    });

    if (response?.ok === false) {
      throw new Error(response.error || "Remove failed.");
    }

    elements.noteInput.value = "";
    elements.lastSaved.textContent = "Not saved";
    updateCharCount();
    renderNoteState(false);
    showStatus("Removed.");
  } catch (error) {
    console.error(error);
    showStatus("Remove failed.");
  }
}

function handleEditableInput() {
  updateCharCount();
  if (!state.initialized) {
    return;
  }

  showStatus("Unsaved changes.");
  clearTimeout(state.autosaveTimer);
  state.autosaveTimer = setTimeout(() => {
    saveCurrentNote({ source: "autosave" });
  }, AUTOSAVE_DELAY);
}

async function openDashboard() {
  await chrome.tabs.create({ url: chrome.runtime.getURL("notes.html") });
}

async function getNotes() {
  const result = await chrome.storage.local.get(NOTES_KEY);
  return result[NOTES_KEY] || {};
}

async function rememberTabSeen(tab) {
  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  const tabNotes = result[TAB_NOTES_KEY] || {};
  const key = String(tab.id);
  const now = new Date().toISOString();
  tabNotes[key] = {
    ...tabNotes[key],
    firstSeenAt: tabNotes[key]?.firstSeenAt || now,
    lastSeenAt: now,
    normalizedUrl: normalizeUrl(tab.url),
    title: stripPurposePrefix(tab.title || ""),
    url: tab.url,
    windowId: tab.windowId
  };
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
}

async function rememberTabNote(tabId, record) {
  if (typeof tabId !== "number") {
    return;
  }

  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  const tabNotes = result[TAB_NOTES_KEY] || {};
  tabNotes[String(tabId)] = {
    ...tabNotes[String(tabId)],
    note: record.note,
    normalizedUrl: record.normalizedUrl,
    updatedAt: record.updatedAt
  };
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
}

async function notifyTab(type, record = {}) {
  if (!state.activeTab?.id || !isSupportedPage(state.activeTab.url)) {
    return;
  }

  const payload = {
    type,
    note: record.note || ""
  };

  try {
    await chrome.tabs.sendMessage(state.activeTab.id, payload);
  } catch (error) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: state.activeTab.id },
        files: ["content.js"]
      });
      await chrome.tabs.sendMessage(state.activeTab.id, payload);
    } catch (injectionError) {
      console.info("TabPurpose content script unavailable for this tab.", error, injectionError);
    }
  }
}

async function updateCurrentBadge() {
  if (!state.activeTab?.id) {
    return;
  }

  try {
    await chrome.runtime.sendMessage({ type: "TABPURPOSE_UPDATE_BADGE", tabId: state.activeTab.id });
  } catch (error) {
    console.info("Badge update message failed.", error);
  }
}

async function renderStaleState(tabId) {
  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  const firstSeenAt = result[TAB_NOTES_KEY]?.[String(tabId)]?.firstSeenAt;
  const isStale = firstSeenAt && Date.now() - new Date(firstSeenAt).getTime() > 24 * 60 * 60 * 1000;
  elements.staleIndicator.hidden = !isStale;
}

function renderNoteState(hasNote) {
  state.hasNote = hasNote;
  elements.tabCard.classList.toggle("has-note", hasNote);
  elements.noteIndicator.hidden = !hasNote;
}

function setControlsEnabled(enabled) {
  elements.noteInput.disabled = !enabled;
  elements.saveButton.disabled = !enabled;
  elements.clearButton.disabled = !enabled;
}

function showUnavailable(message) {
  elements.tabTitle.textContent = message;
  elements.tabUrl.textContent = "";
  elements.tabUrl.removeAttribute("href");
  setControlsEnabled(false);
}

function showStatus(message) {
  elements.statusMessage.textContent = message;
}

function updateCharCount() {
  const length = elements.noteInput.value.length;
  elements.charCount.textContent = `${length}/${MAX_NOTE_LENGTH}`;
}

function upgradeNote(record, normalizedUrl, tab) {
  const now = new Date().toISOString();
  return {
    id: record?.id || createId(),
    createdAt: record?.createdAt || now,
    note: record?.note || "",
    normalizedUrl,
    originalTitle: record?.originalTitle || record?.title || stripPurposePrefix(tab?.title || ""),
    tabId: typeof record?.tabId === "number" ? record.tabId : tab?.id || null,
    title: record?.title || stripPurposePrefix(tab?.title || ""),
    updatedAt: record?.updatedAt || "",
    url: record?.url || tab?.url || normalizedUrl,
    windowId: typeof record?.windowId === "number" ? record.windowId : tab?.windowId || null
  };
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

function formatShortDate(value) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return value;
  }
}
