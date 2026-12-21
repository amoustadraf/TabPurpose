const editor = document.querySelector("#editor");
const warn = message => document.querySelector("small").textContent = message;
const cleanTitle = title => (title || "").replace(/^(?:\[TP(?::| [^\]]*:)[^\]]*\]\s*)+/u, "");
const keyFor = url => url.split("#")[0];
const supported = url => /^https?:\/\//i.test(url);

async function write(message) {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) throw new Error("Save failed");
}

function bindEditor({id, windowId, title, url}, value) {
  editor.value = value;
  editor.disabled = false;
  editor.oninput = () => {
    warn("");
    write({type: "saveNote", tabId: id, windowId, title: cleanTitle(title), url, note: editor.value.trim()})
      .catch(() => warn("Could not save changes."));
  };
}
