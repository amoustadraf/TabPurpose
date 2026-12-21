async function init() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  const title = document.querySelector("#title");
  title.textContent = cleanTitle(tab.title) || tab.url;
  title.title = tab.url;
  if (!supported(tab.url)) {
    editor.placeholder = "Notes are unavailable on this page.";
    return;
  }
  await write({type:"flush"});
  const {notesByUrl = {}} = await chrome.storage.local.get("notesByUrl");
  bindEditor(tab, notesByUrl[keyFor(tab.url)]?.note || "");
  editor.focus();
  editor.setSelectionRange(editor.value.length, editor.value.length);

  // Pages open before installation may lack the declared content script.
  chrome.tabs.sendMessage(tab.id, {type: "ping"}).catch(() =>
    chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["content.js"]})
  ).catch(() => {});
}

init().catch(() => warn("Could not load this tab."));
