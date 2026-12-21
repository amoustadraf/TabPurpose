const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const script = name => readFileSync(require.resolve("../" + name), "utf8");

function event() {
  return {addListener(fn) { this.emit = fn; }};
}

test("parallel tab loads, rapid edits, and deletion preserve unrelated data", async () => {
  const data = {};
  const local = {
    get: async keys => Object.fromEntries([keys].flat().map(k => [k, structuredClone(data[k])])),
    set: async values => Object.assign(data, values),
    onChanged: event()
  };
  const chrome = {
    tabs: {onUpdated:event(), onActivated:event(), onRemoved:event()},
    windows: {onRemoved:event()}, commands:{onCommand:event()},
    runtime: {onStartup:event(), onInstalled:event(), onMessage:event()},
    action: {setBadgeText() {}, setBadgeBackgroundColor() {}, setTitle() {}},
    storage: {local}
  };
  vm.runInNewContext(script("background.js"), {chrome, URL, crypto:require("node:crypto")});
  const send = message => new Promise(resolve => chrome.runtime.onMessage.emit(message, {}, resolve));
  const url = "https://example.org/";
  for (const id of [1,2]) chrome.tabs.onUpdated.emit(id, {status:"complete"}, {id,url});
  await send({type:"flush"});
  assert.deepEqual(Object.keys(data.tabNotes), ["1","2"]);
  assert.deepEqual(Object.keys(data.tabNotes[1]), ["firstSeenAt"]);
  const save = (url,note) => send({type:"saveNote",url,note});
  const results = await Promise.all([save(url,"A"), save(url+"b","B"), save(url+"#part","ABC"), send({type:"flush"})]);
  assert.ok(results.every(result => result.ok));
  assert.equal(data.notesByUrl[url].note, "ABC");
  await save(url,"");
  assert.equal(data.notesByUrl[url], undefined);
  assert.equal(data.notesByUrl[url+"b"].note, "B");
});

test("prefix stays single and clears on navigation", async () => {
  const url = "https://example.org/";
  const location = {href:url};
  const document = {title:"[TP: old] [TP: older] Page", querySelector:()=>null};
  const runtime = {onMessage:event()};
  const local = {get:async () => ({notesByUrl:{[url]:{note:"check ] later"}}})};
  vm.runInNewContext(script("content.js"), {
    chrome:{runtime,storage:{local}}, document, location, clearTimeout,
    window:{addEventListener(){}}, MutationObserver:class {disconnect(){}}
  });
  const refresh = async () => {
    runtime.onMessage.emit({type:"refresh"}, {}, () => {});
    await new Promise(setImmediate);
  };
  await refresh();
  await refresh();
  assert.equal(document.title, "[TP: check ) later] Page");
  location.href += "next";
  await refresh();
  assert.equal(document.title, "Page");
});
