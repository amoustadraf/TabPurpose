const editor = document.querySelector("#editor");
const themeButton = document.querySelector("#theme");

function applyTheme(theme) {
  const dark = theme === "dark";
  document.documentElement.classList.toggle("dark", dark);
  themeButton.querySelector("img").src = dark ? "icons/sun.svg" : "icons/moon.svg";
  themeButton.title = dark ? "Switch to light mode" : "Switch to dark mode";
  themeButton.setAttribute("aria-label", themeButton.title);
}

chrome.storage.local.onChanged.addListener(({theme}) => {
  if (theme) applyTheme(theme.newValue);
});
chrome.storage.local.get("theme").then(({theme}) => applyTheme(theme));
themeButton.onclick = async () => {
  const theme = document.documentElement.classList.contains("dark") ? "light" : "dark";
  try {
    await chrome.storage.local.set({theme});
    applyTheme(theme);
  } catch {
    warn("Could not save theme.");
  }
};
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
