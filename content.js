(() => {
  if (globalThis.tabPurposeLoaded) return;
  globalThis.tabPurposeLoaded = true;
  let prefix = "";
  let generation = 0;
  let timer;
  let key;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(apply, 200);
  });

  function apply() {
    observer.disconnect();
    clearTimeout(timer);
    if (location.href.split("#")[0] !== key) return refresh();
    const base = document.title.replace(/^(?:\[TP(?::| [^\]]*:)[^\]]*\]\s*)+/u, "");
    const next = (prefix + base).trim();
    if (document.title !== next) document.title = next;
    const title = document.querySelector("title");
    if (prefix && title) observer.observe(title, {childList:true, subtree:true, characterData:true});
  }

  async function refresh() {
    const request = ++generation;
    key = location.href.split("#")[0];
    const {notesByUrl = {}} = await chrome.storage.local.get("notesByUrl");
    if (request !== generation) return;
    const note = notesByUrl[key]?.note || "";
    if (!note && !prefix) return;
    const text = Array.from(note.replace(/\s+/g, " ").replaceAll("]", ")"));
    const preview = text.length > 40 ? text.slice(0, 39).join("") + "\u2026" : text.join("");
    prefix = note ? "[TP: " + preview + "] " : "";
    apply();
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.type === "refresh") refresh();
    reply(true);
  });
  window.addEventListener("pageshow", refresh);
  refresh();
})();
