const NOTES_KEY = "notesByUrl";
const TAB_NOTES_KEY = "tabNotes";
const MAX_NOTE_LENGTH = 240;

const state = {
  activeTab: null,
  normalizedUrl: "",
  hasNote: false
};

const elements = {
  clearButton: document.getElementById("clearButton"),
  charCount: document.getElementById("charCount"),
  noteForm: document.getElementById("noteForm"),
  noteIndicator: document.getElementById("noteIndicator"),
  noteInput: document.getElementById("noteInput"),
  openNotesButton: document.getElementById("openNotesButton"),
  saveButton: document.getElementById("saveButton"),
  statusMessage: document.getElementById("statusMessage"),
  tabCard: document.getElementById("tabCard"),
  tabTitle: document.getElementById("tabTitle"),
  tabUrl: document.getElementById("tabUrl")
};

document.addEventListener("DOMContentLoaded", init);
elements.noteForm.addEventListener("submit", handleSave);
elements.clearButton.addEventListener("click", handleClear);
elements.noteInput.addEventListener("input", updateCharCount);
elements.openNotesButton.addEventListener("click", openAllNotes);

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
    elements.tabTitle.textContent = tab.title || "Untitled tab";
    elements.tabUrl.textContent = tab.url;
    elements.tabUrl.href = tab.url;

    if (!isSupportedPage(tab.url)) {
      showStatus("Notes are unavailable on this page.");
      elements.noteInput.placeholder = "Chrome pages and extension pages cannot be annotated.";
      return;
    }

    const notes = await getNotes();
    const existing = notes[state.normalizedUrl];
    elements.noteInput.value = existing?.note || "";
    renderNoteState(Boolean(existing?.note));
    updateCharCount();
    setControlsEnabled(true);
  } catch (error) {
    showUnavailable("Could not load this tab.");
    console.error(error);
  }
}

async function handleSave(event) {
  event.preventDefault();

  const note = elements.noteInput.value.trim();
  if (!state.activeTab || !state.normalizedUrl) {
    showStatus("No supported tab selected.");
    return;
  }

  if (!note) {
    await handleClear();
    return;
  }

  try {
    const notes = await getNotes();
    const now = new Date().toISOString();
    const previous = notes[state.normalizedUrl];

    notes[state.normalizedUrl] = {
      createdAt: previous?.createdAt || now,
      note,
      title: stripPurposePrefix(state.activeTab.title || ""),
      updatedAt: now,
      url: state.activeTab.url
    };

    await chrome.storage.local.set({ [NOTES_KEY]: notes });
    await rememberTabNote(state.activeTab.id, state.normalizedUrl, note);
    await notifyTab("TABPURPOSE_APPLY_NOTE", { note });
    await updateCurrentBadge();

    renderNoteState(true);
    showStatus("Saved.");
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

  try {
    const notes = await getNotes();
    delete notes[state.normalizedUrl];

    await chrome.storage.local.set({ [NOTES_KEY]: notes });
    await forgetTabNote(state.activeTab.id);
    await notifyTab("TABPURPOSE_CLEAR_NOTE");
    await updateCurrentBadge();

    elements.noteInput.value = "";
    updateCharCount();
    renderNoteState(false);
    showStatus("Cleared.");
  } catch (error) {
    console.error(error);
    showStatus("Clear failed.");
  }
}

async function openAllNotes() {
  await chrome.tabs.create({ url: chrome.runtime.getURL("notes.html") });
}

async function getNotes() {
  const result = await chrome.storage.local.get(NOTES_KEY);
  return result[NOTES_KEY] || {};
}

async function rememberTabNote(tabId, normalizedUrl, note) {
  if (typeof tabId !== "number") {
    return;
  }

  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  const tabNotes = result[TAB_NOTES_KEY] || {};
  tabNotes[String(tabId)] = {
    note,
    normalizedUrl,
    updatedAt: new Date().toISOString()
  };
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
}

async function forgetTabNote(tabId) {
  if (typeof tabId !== "number") {
    return;
  }

  const result = await chrome.storage.local.get(TAB_NOTES_KEY);
  const tabNotes = result[TAB_NOTES_KEY] || {};
  delete tabNotes[String(tabId)];
  await chrome.storage.local.set({ [TAB_NOTES_KEY]: tabNotes });
}

async function notifyTab(type, payload = {}) {
  if (!state.activeTab?.id || !isSupportedPage(state.activeTab.url)) {
    return;
  }

  try {
    await chrome.tabs.sendMessage(state.activeTab.id, { type, ...payload });
  } catch (error) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: state.activeTab.id },
        files: ["content.js"]
      });
      await chrome.tabs.sendMessage(state.activeTab.id, { type, ...payload });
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
  return title.replace(/^\[TP: [^\]]+\]\s*/u, "");
}
