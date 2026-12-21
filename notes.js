const $ = selector => document.querySelector(selector);
const nav = $("nav");
const filter = $("#filter");
let notes = {}, purposes = {}, ages = {}, tabs = [], selected;
let version = 0;
let refreshTimer;
let needsRefresh = false;

function scheduleRefresh() {
  needsRefresh = true;
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    // Rebuilding the list while typing would reset the caret.
    if (document.hidden || document.activeElement.matches("#editor, nav input")) return;
    needsRefresh = false;
    load(false, true);
  }, 120);
}

for (const event of [chrome.tabs.onCreated, chrome.tabs.onRemoved, chrome.tabs.onMoved, chrome.tabs.onAttached]) {
  event.addListener(scheduleRefresh);
}
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.url || change.status === "complete") scheduleRefresh();
});
chrome.storage.local.onChanged.addListener(changes => {
  if (changes.notesByUrl || changes.windowPurposes || changes.tabNotes) scheduleRefresh();
});
document.addEventListener("focusout", () => {
  if (needsRefresh) scheduleRefresh();
});

async function load(initial = false, automatic = false) {
  const request = ++version;
  await write({type:"flush"});
  const [all, data] = await Promise.all([
    chrome.tabs.query({}),
    chrome.storage.local.get(["notesByUrl", "windowPurposes", "tabNotes"])
  ]);
  if (request !== version) return;
  if (automatic && document.activeElement.matches("#editor, nav input")) {
    needsRefresh = true;
    return;
  }
  tabs = all.filter(tab => tab.url && !tab.url.startsWith(chrome.runtime.getURL("")))
    .sort((a,b) => a.windowId - b.windowId || a.index - b.index);
  notes = data.notesByUrl || {};
  purposes = data.windowPurposes || {};
  ages = data.tabNotes || {};
  if (initial && !Object.keys(notes).length) filter.value = "open";
  render();
}

function render() {
  const mode = filter.value;
  const query = $("#search").value.toLowerCase().trim();
  const rows = [];
  const byUrl = new Map(tabs.map(tab => [keyFor(tab.url), tab]));
  const grouped = mode !== "notes" && mode !== "closed";
  if (grouped) {
    for (const tab of tabs) {
      const key = keyFor(tab.url);
      if (mode === "missing" && (notes[key] || !supported(tab.url))) continue;
      if (mode === "old" && !(Date.now() - Date.parse(ages[tab.id]?.firstSeenAt) >= 86400000)) continue;
      rows.push({tab, key, uid: tab.id});
    }
  } else {
    for (const [key, record] of Object.entries(notes).sort((a,b) => (b[1].updatedAt || "").localeCompare(a[1].updatedAt || ""))) {
      if (mode === "closed" && byUrl.has(key)) continue;
      rows.push({tab: byUrl.get(key) || {url:record.url || key, title:record.title}, key, uid:key});
    }
  }

  const previous = selected?.uid;
  const scroll = nav.scrollTop;
  nav.replaceChildren();
  let group;
  const visible = [];
  for (const row of rows) {
    const {tab, key} = row;
    const purpose = purposes[tab.windowId]?.purpose || "";
    const title = cleanTitle(tab.title) || tab.url;
    const note = notes[key]?.note || "";
    if (![title, tab.url, note, purpose].some(text => text.toLowerCase().includes(query))) continue;
    if (grouped && group !== tab.windowId) {
      group = tab.windowId;
      const input = document.createElement("input");
      input.placeholder = "Window " + (1 + [...new Set(tabs.map(t => t.windowId))].indexOf(group));
      input.setAttribute("aria-label", input.placeholder + " purpose");
      input.value = purpose;
      input.maxLength = 160;
      input.oninput = () => {
        ++version;
        const value = input.value.trim();
        purposes[tab.windowId] = {purpose:value};
        write({type:"purpose", windowId:tab.windowId, purpose:value}).catch(() => warn("Could not save window name."));
      };
      nav.append(input);
    }
    const button = document.createElement("button");
    const heading = document.createElement("strong");
    const preview = document.createElement("span");
    heading.textContent = title;
    preview.textContent = note || domain(tab.url);
    button.title = tab.url;
    button.append(heading, preview);
    row.button = button;
    button.onclick = () => {
      selectRow(row);
      document.body.classList.add("detail");
      if (!editor.hidden) editor.focus();
    };
    nav.append(button);
    visible.push(row);
  }
  if (!visible.length) {
    const empty = document.createElement("p");
    empty.textContent = query ? "No matches" : mode === "notes" ? "No notes yet" : "No tabs";
    nav.append(empty);
    document.body.classList.remove("detail");
  }
  selectRow(visible.find(row => row.uid === previous) || visible[0]);
  nav.scrollTop = scroll;
}

function domain(url) {
  try { return new URL(url).hostname || url; } catch { return url; }
}

function selectRow(row) {
  if (selected && !notes[selected.key] && ["notes","closed"].includes(filter.value)) {
    selected.button.remove();
  }
  selected?.button.removeAttribute("aria-current");
  selected = row;
  for (const selector of ["#open","#remove","#close","#editor"]) $(selector).hidden = true;
  $("h2").textContent = "";
  if (!row) return;
  const {tab, key, button} = row;
  button.setAttribute("aria-current", "true");
  $("h2").textContent = cleanTitle(tab.title) || tab.url;
  $("#open").hidden = !tab.id && !supported(tab.url);
  $("#open span").textContent = domain(tab.url);
  $("#open").title = tab.url;
  $("#close").hidden = !tab.id;
  $("#remove").hidden = !notes[key];
  editor.hidden = !supported(tab.url);
  bindEditor(tab, notes[key]?.note || "");
  editor.scrollTop = 0;
}

editor.addEventListener("input", () => {
  ++version;
  const {key, tab} = selected;
  const note = editor.value.trim();
  if (note) notes[key] = {title:tab.title, url:tab.url, note, updatedAt:new Date().toISOString()};
  else delete notes[key];
  $("#remove").hidden = !note;
  if (["notes","closed"].includes(filter.value)) selected.button.hidden = !note;
  for (const button of nav.querySelectorAll("button")) {
    if (keyFor(button.title) === key) button.querySelector("span").textContent = note || domain(tab.url);
  }
});

$("#back").onclick = () => {
  document.body.classList.remove("detail");
  render();
};
$("#search").oninput = filter.onchange = () => { nav.scrollTop = 0; render(); };
$("#open").onclick = async () => {
  const {tab, key} = selected;
  const live = tab.id && await chrome.tabs.get(tab.id).catch(() => null);
  if (!live || keyFor(live.url || "") !== key) {
    if (supported(tab.url)) await chrome.tabs.create({url:tab.url});
    else await load();
    return;
  }
  const current = await chrome.tabs.update(tab.id, {active:true});
  await chrome.windows.update(current.windowId, {focused:true});
};
$("#remove").onclick = async () => {
  if (!confirm("Remove this note?")) return;
  await write({type:"saveNote", url:selected.tab.url, note:""});
  await load();
};
$("#close").onclick = async () => {
  const {tab} = selected;
  if (!confirm("Close this tab?")) return;
  const current = await chrome.tabs.get(tab.id);
  if (current.url === tab.url) await chrome.tabs.remove(tab.id);
  await load();
};

$("#menu").onclick = () => $("#menu").hidePopover();
$("#backup").onclick = async () => {
  await write({type:"flush"});
  const data = await chrome.storage.local.get(["notesByUrl","windowPurposes"]);
  downloadText("tabpurpose-" + dateStamp() + ".json", JSON.stringify({notesByUrl:{}, ...data}, null, 2), "application/json");
};
$("#csv").onclick = async () => {
  await write({type:"flush"});
  const {notesByUrl = {}} = await chrome.storage.local.get("notesByUrl");
  const columns = ["note","title","url","windowId","createdAt","updatedAt"];
  const rows = [columns, ...Object.values(notesByUrl).map(record => columns.map(key => record[key]))];
  downloadText("tabpurpose-" + dateStamp() + ".csv", rows.map(row => row.map(csvCell).join(",")).join("\n"), "text/csv");
};
$("#restore").onclick = () => $("#file").click();
$("#file").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  try {
    const {notesByUrl, windowPurposes = {}} = JSON.parse(await file.text());
    for (const map of [notesByUrl, windowPurposes]) {
      if (!map || typeof map !== "object" || Array.isArray(map)) throw Error();
    }
    for (const [key, record] of Object.entries(notesByUrl)) {
      if (!supported(key) || new URL(record.url).href.split("#")[0] !== key ||
          typeof record.note !== "string" || typeof (record.title ?? "") !== "string" ||
          typeof (record.updatedAt ?? "") !== "string") throw Error();
    }
    for (const [id, record] of Object.entries(windowPurposes)) {
      if (!/^\d+$/.test(id) || typeof record.purpose !== "string") throw Error();
    }
    if (!confirm("Import notes and replace matching entries?")) return;
    await write({type:"import", notes:notesByUrl, purposes:windowPurposes});
    filter.value = "notes";
    $("#search").value = "";
    await load();
  } catch { warn("Could not import this backup."); }
};

window.addEventListener("unhandledrejection", () => warn("Could not complete the action."));
document.addEventListener("visibilitychange", () => { if (!document.hidden) load(); });
load(true);

function csvCell(value) {
  return `"${String(value ?? "").replace(/^(?=\s*[=+@-])/, "'").replace(/"/g, '""')}"`;
}

function downloadText(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function dateStamp() {
  return new Date().toISOString().slice(0, 10);
}
