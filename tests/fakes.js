// Stand-ins for the outside world: Chrome, the page and Google. Scripts load as the extension loads them.
const fs = require('node:fs');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(`${__dirname}/../${file}`, 'utf8');
const panelScripts = () => [...read('sidepanel.html').matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);

// Returns a lookup for the names the scripts share.
function load(files, globals = {}) {
  const page = vm.createContext({ ...globals });
  for (const f of files) vm.runInContext(read(f), page, { filename: f });
  return (name) => vm.runInContext(name, page);
}

// Values made inside a script have their own prototypes.
const copy = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

const CAMP_HEADS = ['Camp', 'Market', 'Does it accept commercial?', 'Asking price', 'Vacant lots', 'Required information', 'Motivation', 'Notes'];
const RULE_HEADS = ['Camp', 'If', 'Max % of MV', 'Max $ over MV', 'Max asking price', 'Max market value', 'Min market value', 'State', 'Value source', 'Single family only', 'No listed homes', 'Sheet wording'];
const campRow = (extra = {}) => ({ Camp: 'X', Market: 'OH', 'Does it accept commercial?': 'NO', 'Asking price': 'Below MV Only',
  'Vacant lots': 'NO', 'Required information': '', Motivation: '', Notes: 'word', ...extra });
const cells = (heads, row) => heads.map((h) => row[h] || '');

// A fake Google around the real apps-script.gs. `lines` are price rule lines keyed by the tab's headers.
function google({ rows = [campRow()], lines = [], ruleTab, holder = 'dev1', broken = false, fullCache = false, selected } = {}) {
  const written = [], logs = [], alerts = [];
  const props = { 'dev:r1': holder && JSON.stringify({ device: holder, seen: Date.now() }) };
  const guide = [CAMP_HEADS, ...rows.map((r) => cells(CAMP_HEADS, r))];
  // A line for another camp keeps the tab non-empty.
  const other = campRow({ Camp: 'Other' });
  guide.push(cells(CAMP_HEADS, other));
  const tab = ruleTab || [RULE_HEADS, ...[...lines, { Camp: 'Other', 'Sheet wording': 'word' }].map((l) => cells(RULE_HEADS, l))];
  const sheet = (values) => ({ getName: () => 'camp guide', getDataRange: () => ({ getDisplayValues: () => values, getMergedRanges: () => [] }) });
  const context = {
    SpreadsheetApp: {
      getActive: () => ({ getSheets: () => [{ getName: () => 'agent allocation', getRange: () => ({ getValues: () => [['R1', 'Sara']] }) }], getSheetByName: () => sheet(tab) }),
      getActiveSheet: () => ({ getName: () => selected.tab, getRange: () => ({ getValue: () => selected.id }) }),
      getActiveRange: () => ({ getRow: () => 2 }),
      getUi: () => ({ alert: (m) => alerts.push(m) }),
      openById: () => {
        if (broken) throw new Error('no access');
        return { getSheets: () => [sheet(guide)] };
      },
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; written.push(k); } }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put: () => { if (fullCache) throw new Error('too large'); } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: { createTextOutput: (text) => ({ setMimeType: () => JSON.parse(text) }), MimeType: { JSON: 'json' } },
    console: { log: (m) => logs.push(m), error: () => {} },
  };
  const script = load(['apps-script.gs'], context);
  const get = (parameter) => script('doGet')({ parameter });
  return { script, get, written, logs, alerts, camp: (name = 'X') => get({ id: 'r1', device: 'dev1', camp: name }).camp };
}

function chromeStorage(data) {
  const listeners = [];
  const fire = (changes) => listeners.forEach((f) => f(changes));
  return {
    local: {
      get: async (k) => (k in data ? { [k]: copy(data[k]) } : {}),
      set: async (o) => { const ch = {}; for (const k in o) { ch[k] = { oldValue: data[k], newValue: copy(o[k]) }; data[k] = ch[k].newValue; } fire(ch); },
      remove: async (k) => { const oldValue = data[k]; delete data[k]; fire({ [k]: { oldValue } }); },
    },
    session: { get: async () => ({}), set: async () => {} },
    onChanged: { addListener: (f) => listeners.push(f) },
  };
}

const unescapeHtml = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The whole side panel on a fake page.
async function panel({ server = google(), data = {} } = {}) {
  const elements = {}, copied = [], opened = [];
  const element = () => ({ innerHTML: '', value: '', textContent: '', disabled: false, hidden: false, checked: false, dataset: {}, on: {},
    addEventListener(type, f) { this.on[type] = f; }, focus() {} });
  const $ = (selector) => (elements[selector] ||= element());
  const storage = chromeStorage({ device: 'dev1', auth: { id: 'r1', name: 'Sara', exp: 9e15 }, ...data });
  load(panelScripts(), {
    document: { querySelector: $, activeElement: null },
    navigator: { clipboard: { writeText: async (t) => { copied.push(t); } } },
    chrome: { storage, runtime: { connect: () => {}, sendMessage: () => {} }, tabs: { create: ({ url }) => opened.push(url) } },
    fetch: async (url) => ({ json: async () => server.get(Object.fromEntries(new URL(url).searchParams)) }),
    URL, URLSearchParams, setTimeout: () => 0,
  });
  await settle();
  return {
    $, copied, opened, storage,
    async show(lead) { await storage.local.set({ last: lead }); await settle(); },
    type(text) { $('#asking').value = text; $('#asking').on.input(); },
    async fill() { await $('#fillForm').on.click(); return new URL(opened.at(-1)); },
    // Clicks every copy button in an element and returns [title, copied text, label shown after].
    async copyAll(selector) {
      const out = [];
      for (const [, attributes] of $(selector).innerHTML.matchAll(/<button\b([^>]*)>/g)) {
        const a = Object.fromEntries([...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], unescapeHtml(m[2])]));
        const button = { dataset: { copy: a['data-copy'] }, innerHTML: '', classList: { add() {}, remove() {}, contains: (c) => a.class === c } };
        await $('.body').on.click({ target: { closest: () => button } });
        out.push([a.title || a.class, copied.at(-1), button.innerHTML]);
      }
      return out;
    },
  };
}

// The background worker with a fake browser. `page` is the ReadyMode tab's answer; undefined means another site.
async function worker({ data = {}, page, answer = { ok: true, name: 'Sara' }, noWindow = false } = {}) {
  const on = {}, tabsOpened = [], requests = [];
  const store = { device: 'dev1', auth: { id: 'r1', name: 'Sara', exp: 9e15 }, ...data };
  const event = (name) => ({ addListener: (f) => { on[name] = f; } });
  const storage = chromeStorage(store);
  const chrome = {
    storage,
    tabs: {
      query: async () => [{ id: 1 }],
      sendMessage: async () => { if (page === undefined) throw new Error('no receiver'); return page; },
      create: ({ url }) => { tabsOpened.push(url); return new Promise(() => {}); }, // the page never loads
      remove: async () => {},
    },
    windows: { create: async () => { if (noWindow) throw new Error('no window'); return { id: 7 }; }, get: async () => null, update: async () => {}, remove: async () => {} },
    runtime: { onMessage: event('message'), onConnect: event('connect'), onStartup: event('startup'), sendNativeMessage: async () => ({ connection: 'Cable' }) },
    alarms: { get: async () => true, onAlarm: event('alarm') },
    sidePanel: { setPanelBehavior() {}, setOptions() {} },
    action: { onClicked: event('click') },
  };
  const context = vm.createContext({
    chrome, URLSearchParams, clearTimeout: () => {}, setTimeout: (f) => setImmediate(f),
    fetch: async (url) => { requests.push(Object.fromEntries(new URL(url).searchParams)); return { json: async () => (typeof answer === 'function' ? answer(requests.at(-1)) : answer) }; },
  });
  context.importScripts = (...files) => files.forEach((file) => vm.runInContext(read(file), context, { filename: file }));
  vm.runInContext(read('background.js'), context, { filename: 'background.js' });
  await settle();
  return {
    store, tabsOpened, requests,
    async openPanel() { on.connect({ name: 'panel', onDisconnect: { addListener() {} } }); await settle(); },
    async readyMode(lead) { on.message({ type: 'leadAddress', ...lead }); await settle(); },
    async logIn(id = 'r1') { await storage.local.set({ auth: { id, exp: 9e15 } }); await settle(); },
  };
}

module.exports = { read, load, copy, settle, panel, worker, google, campRow, panelScripts, RULE_HEADS };
