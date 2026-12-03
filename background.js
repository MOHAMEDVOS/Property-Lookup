importScripts('config.js', 'sites.js');

function waitForLoad(tabId) {
  return new Promise((resolve) => {
    const timer = setTimeout(done, 30000);
    function done() { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(onUpd); setTimeout(resolve, 300); }
    function onUpd(id, info) { if (id === tabId && info.status === 'complete') done(); }
    chrome.tabs.onUpdated.addListener(onUpd);
  });
}

const needsRetry = (res) => res?.noMatch || (res && !res.follow && !res.blocked && !res.estimate && !res.listPrice);

async function extract(tabId, site, address) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['extract.js'] });
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (s, a) => extractListing(s, a),
    args: [site, address],
  });
  return result;
}

const humanCheckTabs = {};

async function lookupSite(site, address, windowId) {
  const startUrl = SITES[site].start(address);
  if (humanCheckTabs[site]) chrome.tabs.remove(humanCheckTabs[site]).catch(() => {});
  const tab = await chrome.tabs.create({ url: startUrl, active: false, windowId });
  try {
    await waitForLoad(tab.id);
    for (let hop = 0; hop < 3; hop++) {
      let res = await extract(tab.id, site, address);
      // Slow PCs load the page data late.
      for (const end = Date.now() + 15000; needsRetry(res) && Date.now() < end;) {
        await new Promise((r) => setTimeout(r, 500));
        res = await extract(tab.id, site, address);
      }
      if (res?.follow) {
        await chrome.tabs.update(tab.id, { url: res.follow });
        await waitForLoad(tab.id);
        continue;
      }
      const { url } = await chrome.tabs.get(tab.id);
      if (res?.blocked) {
        // The user must pass the site's check in this tab.
        humanCheckTabs[site] = tab.id;
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(windowId, { state: 'normal', focused: true });
        return { site, blocked: true, link: url };
      }
      await chrome.tabs.remove(tab.id);
      if (res?.noMatch) return { site, noMatch: true, link: url };
      return { site, ...res, link: res.url || url };
    }
    await chrome.tabs.remove(tab.id);
    return { site, noMatch: true, link: startUrl };
  } catch (e) {
    chrome.tabs.remove(tab.id).catch(() => {});
    return { site, error: String(e.message || e), link: startUrl };
  }
}

// A new window per lookup flashed a black screen on Windows.
let opening;
const lookupWindow = () => (opening ||= findOrOpenWindow().finally(() => { opening = null; }));

async function findOrOpenWindow() {
  const { lookupWin } = await chrome.storage.session.get('lookupWin'); // the worker forgets variables when it sleeps
  const win = lookupWin && await chrome.windows.get(lookupWin).catch(() => null);
  if (win) {
    if (win.state !== 'minimized') await chrome.windows.update(win.id, { state: 'minimized' });
    return win.id;
  }
  const { id } = await chrome.windows.create({ url: 'about:blank', state: 'minimized', focused: false });
  await chrome.windows.update(id, { state: 'minimized' }); // Chrome can ignore the state on create and open it visible
  await chrome.storage.session.set({ lookupWin: id });
  return id;
}

let current = 0;
let running;

async function startLookup(address, lead) {
  if (!(await session())) return;
  const id = ++current;
  const state = (running = { address, lead, running: true, results: {} });
  const save = (s) => id === current && chrome.storage.local.set({ last: s });
  save(state);
  let windowId;
  try {
    windowId = await lookupWindow();
    await Promise.all(Object.keys(SITES).map(async (site) => {
      state.results[site] = await lookupSite(site, address, windowId);
      await save(state);
    }));
  } catch (e) {
    for (const site of Object.keys(SITES)) state.results[site] ||= { site, error: String(e.message || e), link: SITES[site].start(address) };
  } finally {
    state.running = false;
    save(state);
    if (windowId) closeIfIdle(windowId);
  }
}

async function closeIfIdle(windowId) {
  const tabs = await chrome.tabs.query({ windowId }).catch(() => []);
  if (tabs.length && tabs.every((t) => t.url === 'about:blank' || t.pendingUrl === 'about:blank')) chrome.windows.remove(windowId).catch(() => {});
}

// A stale lead on the panel would end up in the lead form.
async function showLead({ type, address, ...lead }) {
  const { last } = await chrome.storage.local.get('last');
  const clear = (why) => {
    current++;
    return chrome.storage.local.set({ last: { address: '', running: false, results: {}, ...why } });
  };
  if (!(await session())) return clear({ lead, loggedOut: true });
  if (address !== last?.address && !(await autoOn())) return clear({ autoOff: true });
  if (!address) return clear({ lead });
  if (address !== last?.address) return startLookup(address, lead);
  const live = running?.address === address ? running : null; // `last` can be older than the lookup in progress
  if (live) live.lead = lead;
  return chrome.storage.local.set({ last: live || { ...last, lead } });
}

let leadTimer;
let lastCheckedKey;
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'lookup') startLookup(msg.address);
  if (msg.type === 'leadAddress') {
    clearTimeout(leadTimer);
    leadTimer = setTimeout(() => {
      showLead(msg);
      // ReadyMode fills in the campaign late: one call is logged once.
      const key = JSON.stringify([msg.address, msg.owner, msg.phone]);
      if (key !== lastCheckedKey) { lastCheckedKey = key; checkConnection(); }
    }, 700);
  }
});

// Chrome can't tell cable from Wi-Fi; install.bat's Windows helper can.
async function checkConnection() {
  if (!(await session())) return;
  let connection;
  try { ({ connection } = await chrome.runtime.sendNativeMessage('com.propertylookup.connection', {})); }
  catch { connection = 'No helper'; } // never let a missing helper read as cable
  await checkSession({ conn: connection });
}
// Re-creating the alarm on every worker wake-up would reset its 5 minutes.
chrome.alarms.get('connection').then((a) => a || chrome.alarms.create('connection', { periodInMinutes: 5 }));
chrome.alarms.onAlarm.addListener(checkConnection);
chrome.runtime.onStartup.addListener(checkConnection);
chrome.storage.onChanged.addListener(({ auth }) => {
  if (!auth?.newValue) return;
  checkConnection();
  if (!auth.oldValue) showOpenLead(); // ReadyMode never resends a lead that arrived while logged out
});

async function showOpenLead() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const lead = tab && await chrome.tabs.sendMessage(tab.id, { type: 'getLead' }).catch(() => null); // fails on any tab but ReadyMode
  if (lead) showLead(lead);
}

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
chrome.sidePanel.setOptions({ enabled: false });
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.setOptions({ tabId: tab.id, path: 'sidepanel.html', enabled: true });
  chrome.sidePanel.open({ tabId: tab.id }); // must run straight from the click, so no await before it
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel') return;
  checkConnection();
  showOpenLead();
  port.onDisconnect.addListener(() => { current++; chrome.storage.local.remove('last'); });
});
