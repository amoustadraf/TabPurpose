const NOTES_KEY = "notesByUrl";
const TAB_NOTES_KEY = "tabNotes";
const WINDOW_PURPOSES_KEY = "windowPurposes";
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_PURPOSE_SAVE_DELAY = 600;

const elements = {
  emptyState: document.getElementById("emptyState"),
  exportCsvButton: document.getElementById("exportCsvButton"),
  exportJsonButton: document.getElementById("exportJsonButton"),
  filterInput: document.getElementById("filterInput"),
  importButton: document.getElementById("importButton"),
  importFile: document.getElementById("importFile"),
  refreshButton: document.getElementById("refreshButton"),
  searchInput: document.getElementById("searchInput"),
  summaryBar: document.getElementById("summaryBar"),
  windowsList: document.getElementById("windowsList")
};

let dashboardState = {
  notes: {},
  tabNotes: {},
  tabs: [],
  windows: [],
  windowPurposes: {}
};
const purposeTimers = new Map();

document.addEventListener("DOMContentLoaded", renderDashboard);
elements.refreshButton.addEventListener("click", renderDashboard);
elements.searchInput.addEventListener("input", renderDashboard);
elements.filterInput.addEventListener("change", renderDashboard);
elements.exportJsonButton.addEventListener("click", exportJson);
elements.exportCsvButton.addEventListener("click", exportCsv);
elements.importButton.addEventListener("click", () => elements.importFile.click());
elements.importFile.addEventListener("change", importJson);

async function renderDashboard() {
  dashboardState = await loadDashboardState();
  const rows = buildRows(dashboardState);
  const filteredRows = rows.filter(matchesFilter).filter(matchesSearch);
  const groups = groupRowsByWindow(filteredRows, dashboardState);

  elements.windowsList.replaceChildren();
  renderSummary(rows, filteredRows, dashboardState);
  elements.emptyState.hidden = filteredRows.length > 0;

  for (const group of groups) {
    elements.windowsList.appendChild(createWindowSection(group));
  }
}

async function loadDashboardState() {
  const [tabs, windows, stored] = await Promise.all([
    chrome.tabs.query({}),
    chrome.windows.getAll({ populate: false }),
    chrome.storage.local.get([NOTES_KEY, TAB_NOTES_KEY, WINDOW_PURPOSES_KEY])
  ]);

  const { notes, changed } = upgradeNotes(stored[NOTES_KEY] || {});
  const tabNotes = stored[TAB_NOTES_KEY] || {};
  const windowPurposes = stored[WINDOW_PURPOSES_KEY] || {};
  if (changed) {
    await chrome.storage.local.set({ [NOTES_KEY]: notes });
  }

  return { notes, tabNotes, tabs, windows, windowPurposes };
}

function buildRows({ notes, tabNotes, tabs }) {
  const rows = [];
  const seenUrls = new Set();

  for (const tab of tabs) {
    const normalizedUrl = normalizeUrl(tab.url || "");
    const noteRecord = notes[normalizedUrl] || null;
    const session = tabNotes[String(tab.id)] || {};
    seenUrls.add(normalizedUrl);
    rows.push({
      ageMs: session.firstSeenAt ? Date.now() - new Date(session.firstSeenAt).getTime() : 0,
      firstSeenAt: session.firstSeenAt || "",
      isOpen: true,
      note: noteRecord,
      normalizedUrl,
      supported: isSupportedPage(tab.url || ""),
      tab,
      title: stripPurposePrefix(tab.title || session.title || "Untitled tab"),
      url: tab.url || session.url || normalizedUrl,
      windowId: tab.windowId
    });
  }

  for (const [normalizedUrl, note] of Object.entries(notes)) {
    if (seenUrls.has(normalizedUrl) || !note.note) {
      continue;
    }

    rows.push({
      ageMs: 0,
      firstSeenAt: "",
      isOpen: false,
      note,
      normalizedUrl,
      supported: isSupportedPage(note.url || normalizedUrl),
      tab: null,
      title: stripPurposePrefix(note.title || note.originalTitle || "Closed tab"),
      url: note.url || normalizedUrl,
      windowId: "closed"
    });
  }

  return rows.sort((a, b) => {
    if (a.windowId !== b.windowId) {
      return String(a.windowId).localeCompare(String(b.windowId));
    }

    return (a.tab?.index ?? 9999) - (b.tab?.index ?? 9999);
  });
}

function groupRowsByWindow(rows, state) {
  const windowsById = new Map(state.windows.map((window) => [window.id, window]));
  const grouped = new Map();

  for (const row of rows) {
    const key = row.isOpen ? row.windowId : "closed";
    if (!grouped.has(key)) {
      grouped.set(key, {
        id: key,
        rows: [],
        windowInfo: windowsById.get(key) || null,
        purpose: state.windowPurposes[String(key)] || createWindowPurpose(key)
      });
    }
    grouped.get(key).rows.push(row);
  }

  return Array.from(grouped.values());
}

function createWindowSection(group) {
  const section = document.createElement("section");
  section.className = "window-section";

  const header = document.createElement("header");
  header.className = "window-header";

  const titleWrap = document.createElement("div");
  const title = document.createElement("h2");
  title.textContent = group.id === "closed" ? "Saved notes from closed tabs" : `Window ${group.id}`;

  const counts = document.createElement("p");
  counts.className = "window-counts";
  counts.textContent = buildWindowCounts(group.rows);

  titleWrap.append(title, counts);

  const purposeInput = document.createElement("input");
  purposeInput.className = "window-purpose-input";
  purposeInput.type = "text";
  purposeInput.maxLength = 160;
  purposeInput.placeholder = group.id === "closed" ? "Closed tabs" : "What is this window for?";
  purposeInput.value = group.purpose.purpose || "";
  purposeInput.disabled = group.id === "closed";
  purposeInput.addEventListener("input", () => scheduleWindowPurposeSave(group.id, purposeInput.value.trim()));

  header.append(titleWrap, purposeInput);
  section.appendChild(header);

  const list = document.createElement("div");
  list.className = "tab-list";
  for (const row of group.rows) {
    list.appendChild(createTabRow(row, group.purpose));
  }
  section.appendChild(list);

  return section;
}

function createTabRow(row, windowPurpose) {
  const item = document.createElement("article");
  item.className = "tab-row";
  if (row.ageMs > DAY_MS) {
    item.classList.add("is-stale");
  }

  const main = document.createElement("div");
  main.className = "tab-main";

  const titleLine = document.createElement("div");
  titleLine.className = "title-line";

  const title = document.createElement("h3");
  title.textContent = row.title;

  const badges = document.createElement("div");
  badges.className = "badges";
  if (row.note?.note) {
    badges.appendChild(createBadge("Note saved", "note"));
  }
  if (row.ageMs > DAY_MS) {
    badges.appendChild(createBadge(formatAge(row.ageMs), "stale"));
  }
  if (!row.isOpen) {
    badges.appendChild(createBadge("Closed", "closed"));
  }

  titleLine.append(title, badges);

  const noteText = document.createElement("p");
  noteText.className = "note-text";
  noteText.textContent = row.note?.note || (row.supported ? "No purpose note yet." : "Notes are unavailable on this page.");

  const url = document.createElement("a");
  url.className = "tab-url";
  url.href = row.url;
  url.target = "_blank";
  url.rel = "noreferrer";
  url.textContent = row.url;

  const meta = document.createElement("p");
  meta.className = "tab-meta";
  meta.textContent = buildMeta(row, windowPurpose);

  main.append(titleLine, noteText, url, meta);

  const actions = document.createElement("div");
  actions.className = "tab-actions";

  const primaryActions = document.createElement("div");
  primaryActions.className = "primary-actions";
  primaryActions.appendChild(createActionButton("Open", "secondary-button", () => openRow(row)));

  if (row.supported || row.note?.note) {
    primaryActions.appendChild(createActionButton(row.note?.note ? "Edit note" : "Add note", "primary-button", () => editRow(row)));
  }

  const secondaryActions = document.createElement("div");
  secondaryActions.className = "secondary-actions";

  if (row.note?.note) {
    secondaryActions.appendChild(createActionButton("Remove note", "link-danger-button", () => deleteRow(row)));
  }

  if (row.isOpen) {
    secondaryActions.appendChild(createActionButton("Close tab", "link-button", () => closeRowTab(row)));
  }

  actions.append(primaryActions, secondaryActions);

  item.append(main, actions);
  return item;
}

function createBadge(text, tone) {
  const badge = document.createElement("span");
  badge.className = `badge badge-${tone}`;
  badge.textContent = text;
  return badge;
}

function createActionButton(text, className, handler) {
  const button = document.createElement("button");
  button.className = className;
  button.type = "button";
  button.textContent = text;
  button.addEventListener("click", handler);
  return button;
}

async function openRow(row) {
  if (row.isOpen && row.tab?.id) {
    await chrome.tabs.update(row.tab.id, { active: true });
    await chrome.windows.update(row.tab.windowId, { focused: true });
    return;
  }

  await chrome.tabs.create({ url: row.url });
}

async function editRow(row) {
  if (!row.supported && !row.note?.note) {
    return;
  }

  const nextNote = prompt("Purpose note", row.note?.note || "");
  if (nextNote === null) {
    return;
  }

  const note = nextNote.trim();
  if (!note) {
    if (row.note?.note) {
      await deleteRow(row);
    }
    return;
  }

  const notes = await getNotes();
  const now = new Date().toISOString();
  const previous = row.note || upgradeNote(null, row.normalizedUrl);
  notes[row.normalizedUrl] = {
    id: previous.id,
    createdAt: previous.createdAt || now,
    note,
    normalizedUrl: row.normalizedUrl,
    originalTitle: previous.originalTitle || row.title,
    tabId: row.tab?.id || previous.tabId || null,
    title: row.title,
    updatedAt: now,
    url: row.url,
    windowId: row.windowId === "closed" ? previous.windowId : row.windowId
  };
  await chrome.storage.local.set({ [NOTES_KEY]: notes });

  if (row.isOpen && row.tab?.id) {
    await chrome.tabs.sendMessage(row.tab.id, {
      type: "TABPURPOSE_APPLY_NOTE",
      note
    }).catch(() => {});
    await chrome.runtime.sendMessage({ type: "TABPURPOSE_UPDATE_BADGE", tabId: row.tab.id });
  }

  await renderDashboard();
}

async function deleteRow(row) {
  if (!row.note?.note || !confirm("Remove this purpose note?")) {
    return;
  }

  await chrome.runtime.sendMessage({
    type: "TABPURPOSE_DELETE_NOTE",
    normalizedUrl: row.normalizedUrl
  });
  await renderDashboard();
}

async function closeRowTab(row) {
  if (!row.tab?.id || !confirm("Close this tab?")) {
    return;
  }

  await chrome.tabs.remove(row.tab.id);
  await renderDashboard();
}

function scheduleWindowPurposeSave(windowId, purpose) {
  clearTimeout(purposeTimers.get(String(windowId)));
  purposeTimers.set(String(windowId), setTimeout(async () => {
    await saveWindowPurpose(windowId, purpose);
  }, WINDOW_PURPOSE_SAVE_DELAY));
}

async function saveWindowPurpose(windowId, purpose) {
  if (windowId === "closed") {
    return;
  }

  const result = await chrome.storage.local.get(WINDOW_PURPOSES_KEY);
  const purposes = result[WINDOW_PURPOSES_KEY] || {};
  const now = new Date().toISOString();

  if (!purpose) {
    delete purposes[String(windowId)];
  } else {
    purposes[String(windowId)] = {
      createdAt: purposes[String(windowId)]?.createdAt || now,
      purpose,
      updatedAt: now,
      windowId
    };
  }

  await chrome.storage.local.set({ [WINDOW_PURPOSES_KEY]: purposes });
}

async function exportJson() {
  const stored = await chrome.storage.local.get([NOTES_KEY, TAB_NOTES_KEY, WINDOW_PURPOSES_KEY]);
  downloadText(`tabpurpose-backup-${dateStamp()}.json`, JSON.stringify({
    exportedAt: new Date().toISOString(),
    notesByUrl: stored[NOTES_KEY] || {},
    tabNotes: stored[TAB_NOTES_KEY] || {},
    windowPurposes: stored[WINDOW_PURPOSES_KEY] || {}
  }, null, 2), "application/json");
}

async function exportCsv() {
  const notes = await getNotes();
  const rows = [["note", "title", "url", "windowId", "createdAt", "updatedAt"]];
  for (const note of Object.values(notes)) {
    rows.push([note.note, note.title, note.url, note.windowId, note.createdAt, note.updatedAt]);
  }

  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
  downloadText(`tabpurpose-notes-${dateStamp()}.csv`, csv, "text/csv");
}

async function importJson(event) {
  const file = event.target.files?.[0];
  if (!file) {
    return;
  }

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const existing = await chrome.storage.local.get([NOTES_KEY, TAB_NOTES_KEY, WINDOW_PURPOSES_KEY]);
    const notes = {
      ...(existing[NOTES_KEY] || {}),
      ...(parsed.notesByUrl || parsed[NOTES_KEY] || {})
    };
    const windowPurposes = {
      ...(existing[WINDOW_PURPOSES_KEY] || {}),
      ...(parsed.windowPurposes || parsed[WINDOW_PURPOSES_KEY] || {})
    };
    const tabNotes = {
      ...(existing[TAB_NOTES_KEY] || {}),
      ...(parsed.tabNotes || parsed[TAB_NOTES_KEY] || {})
    };
    const upgraded = upgradeNotes(notes);
    await chrome.storage.local.set({
      [NOTES_KEY]: upgraded.notes,
      [TAB_NOTES_KEY]: tabNotes,
      [WINDOW_PURPOSES_KEY]: windowPurposes
    });
    await renderDashboard();
  } catch (error) {
    alert(`Import failed: ${error.message}`);
  } finally {
    event.target.value = "";
  }
}

function renderSummary(rows, filteredRows, state) {
  const openTabs = rows.filter((row) => row.isOpen);
  const withNotes = rows.filter((row) => row.note?.note);
  const stale = openTabs.filter((row) => row.ageMs > DAY_MS);
  const noWindowPurpose = state.windows.filter((window) => !state.windowPurposes[String(window.id)]?.purpose).length;

  elements.summaryBar.replaceChildren(
    createSummaryItem("Open tabs", openTabs.length),
    createSummaryItem("Purpose notes", withNotes.length),
    createSummaryItem("Older than 24h", stale.length),
    createSummaryItem("Windows without purpose", noWindowPurpose),
    createSummaryItem("Showing", filteredRows.length)
  );
}

function createSummaryItem(label, value) {
  const item = document.createElement("div");
  item.className = "summary-item";

  const count = document.createElement("strong");
  count.textContent = value;
  const text = document.createElement("span");
  text.textContent = label;

  item.append(count, text);
  return item;
}

function matchesFilter(row) {
  const filter = elements.filterInput.value;
  if (filter === "all") return true;
  if (filter === "with-notes") return row.isOpen && Boolean(row.note?.note);
  if (filter === "without-notes") return row.isOpen && !row.note?.note;
  if (filter === "older-24h") return row.isOpen && row.ageMs > DAY_MS;
  if (filter === "closed") return !row.isOpen && Boolean(row.note?.note);
  return true;
}

function matchesSearch(row) {
  const query = elements.searchInput.value.trim().toLowerCase();
  if (!query) {
    return true;
  }

  const windowPurpose = dashboardState.windowPurposes[String(row.windowId)]?.purpose || "";
  return [
    row.title,
    row.url,
    row.note?.note,
    windowPurpose
  ].some((value) => String(value || "").toLowerCase().includes(query));
}

function buildWindowCounts(rows) {
  const notes = rows.filter((row) => row.note?.note).length;
  const stale = rows.filter((row) => row.ageMs > DAY_MS).length;
  return `${rows.length} tabs, ${notes} notes${stale ? `, ${stale} older than 24h` : ""}`;
}

function buildMeta(row, windowPurpose) {
  const parts = [];
  if (row.firstSeenAt) {
    parts.push(`Seen ${formatAge(row.ageMs)} ago`);
  }
  if (row.note?.updatedAt) {
    parts.push(`Updated ${formatShortDate(row.note.updatedAt)}`);
  }
  if (windowPurpose?.purpose) {
    parts.push(`Window: ${windowPurpose.purpose}`);
  }
  return parts.join(" | ") || "Saved purpose";
}

async function getNotes() {
  const result = await chrome.storage.local.get(NOTES_KEY);
  return upgradeNotes(result[NOTES_KEY] || {}).notes;
}

function upgradeNotes(notes) {
  const upgraded = {};
  let changed = false;

  for (const [normalizedUrl, record] of Object.entries(notes)) {
    upgraded[normalizedUrl] = upgradeNote(record, normalizedUrl);
    if (!hasCurrentNoteShape(record)) {
      changed = true;
    }
  }

  return { notes: upgraded, changed };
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

function createWindowPurpose(windowId) {
  return {
    createdAt: "",
    purpose: "",
    updatedAt: "",
    windowId
  };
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

function createId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatAge(ms) {
  if (!ms || ms < 0) {
    return "0m";
  }

  const hours = Math.floor(ms / (60 * 60 * 1000));
  if (hours >= 24) {
    return `${Math.floor(hours / 24)}d`;
  }
  if (hours >= 1) {
    return `${hours}h`;
  }
  return `${Math.max(1, Math.floor(ms / (60 * 1000)))}m`;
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

function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}
