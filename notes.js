const NOTES_KEY = "notesByUrl";

const elements = {
  emptyState: document.getElementById("emptyState"),
  notesList: document.getElementById("notesList"),
  refreshButton: document.getElementById("refreshButton")
};

document.addEventListener("DOMContentLoaded", renderNotes);
elements.refreshButton.addEventListener("click", renderNotes);

async function renderNotes() {
  const notes = await getNotes();
  const entries = Object.entries(notes)
    .filter(([, record]) => record?.note)
    .sort(([, a], [, b]) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));

  elements.notesList.replaceChildren();
  elements.emptyState.hidden = entries.length > 0;

  for (const [normalizedUrl, record] of entries) {
    elements.notesList.appendChild(createNoteItem(normalizedUrl, record));
  }
}

function createNoteItem(normalizedUrl, record) {
  const item = document.createElement("article");
  item.className = "note-item";

  const main = document.createElement("div");
  main.className = "note-main";

  const note = document.createElement("p");
  note.className = "note-text";
  note.textContent = record.note;

  const url = document.createElement("a");
  url.className = "note-url";
  url.href = record.url || normalizedUrl;
  url.target = "_blank";
  url.rel = "noreferrer";
  url.textContent = record.url || normalizedUrl;

  const meta = document.createElement("p");
  meta.className = "note-meta";
  meta.textContent = record.updatedAt ? `Updated ${formatDate(record.updatedAt)}` : "Saved note";

  main.append(note, url, meta);

  const actions = document.createElement("div");
  actions.className = "note-actions";

  const openButton = document.createElement("button");
  openButton.className = "primary-button";
  openButton.type = "button";
  openButton.textContent = "Open";
  openButton.addEventListener("click", () => {
    chrome.tabs.create({ url: record.url || normalizedUrl });
  });

  const deleteButton = document.createElement("button");
  deleteButton.className = "danger-button";
  deleteButton.type = "button";
  deleteButton.textContent = "Delete";
  deleteButton.addEventListener("click", async () => {
    await deleteNote(normalizedUrl);
    await renderNotes();
  });

  actions.append(openButton, deleteButton);
  item.append(main, actions);
  return item;
}

async function getNotes() {
  const result = await chrome.storage.local.get(NOTES_KEY);
  return result[NOTES_KEY] || {};
}

async function deleteNote(normalizedUrl) {
  await chrome.runtime.sendMessage({
    type: "TABPURPOSE_DELETE_NOTE",
    normalizedUrl
  });
}

function formatDate(value) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(value));
  } catch {
    return value;
  }
}
