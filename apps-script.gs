// Paste into the Google Sheet's Apps Script editor.
const HOLD_MS = 15 * 60 * 1000;
const deviceKey = (id) => 'dev:' + id;

function doGet(e) {
  const id = String((e.parameter && e.parameter.id) || '').trim().toLowerCase();
  const device = String((e.parameter && e.parameter.device) || '').trim();
  const sheet = SpreadsheetApp.getActive().getSheets().find((s) => s.getName().trim() === 'agent allocation');
  const rows = sheet.getRange('A2:B').getValues(); // RES-ID, agent name
  const match = id && rows.find((r) => String(r[0]).trim().toLowerCase() === id);
  if (!match) return reply({ ok: false, name: '' });
  const name = String(match[1]).trim();
  if (e.parameter.camp) {
    return holdsId(id, device) ? reply({ ok: true, name, camp: campData(String(e.parameter.camp)) }) : reply({ ok: false, name: '' });
  }
  const held = claimId(id, device, e.parameter.login === '1');
  if (!held) return reply({ ok: false, name: '', reason: 'in use' });
  if (e.parameter.conn) logConnection(String(match[0]).trim(), name, e.parameter.conn);
  return reply({ ok: true, name });
}

const reply = (obj) => ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);

// Only an explicit login takes a free or expired ID: an old device's background check must not steal it back.
function claimId(id, device, isLogin) {
  if (!device) return false;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    const key = deviceKey(id);
    const cur = JSON.parse(props.getProperty(key) || 'null');
    const mine = cur && cur.device === device;
    const free = !cur || Date.now() - cur.seen > HOLD_MS;
    if (!mine && !(free && (isLogin || !cur))) return false;
    props.setProperty(key, JSON.stringify({ device, seen: Date.now() }));
    return true;
  } finally {
    lock.releaseLock();
  }
}

// Menu in the login spreadsheet: frees a RES-ID that another PC or Chrome profile still holds.
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Property Lookup').addItem('Free the selected RES-ID', 'freeSelectedId').addToUi();
}

function freeSelectedId() {
  const ui = SpreadsheetApp.getUi();
  const sheet = SpreadsheetApp.getActiveSheet();
  if (sheet.getName().trim() !== 'agent allocation') return ui.alert('Click a RES-ID row in "agent allocation" first.');
  const id = lower(sheet.getRange(SpreadsheetApp.getActiveRange().getRow(), 1).getValue());
  const props = PropertiesService.getScriptProperties();
  if (!id || !props.getProperty(deviceKey(id))) return ui.alert('That row has no locked RES-ID.');
  // Expired, not deleted: the old copy would take a deleted one back at its next background check.
  props.setProperty(deviceKey(id), JSON.stringify({ device: '', seen: 0 }));
  ui.alert(id + ' is free. Log in now on the PC you want.');
}

function logConnection(id, name, conn) {
  // The words sent by install.bat's helper, and by background.js when there is no helper.
  const COLORS = { 'Cable': null, 'Wi-Fi': '#f4cccc', 'Unknown': '#fff2cc', 'No helper': '#fff2cc' };
  if (!Object.prototype.hasOwnProperty.call(COLORS, conn)) return;
  const lock = LockService.getScriptLock(); // many agents report at once
  lock.waitLock(20000);
  try {
    const book = SpreadsheetApp.getActive();
    let log = book.getSheetByName('connections');
    if (!log) {
      log = book.insertSheet('connections');
      log.getRange('A:A').setNumberFormat('@'); // keeps leading zeros in IDs
      log.getRange('D:D').setNumberFormat('yyyy-mm-dd hh:mm');
      log.setFrozenRows(1);
    }
    const head = ['RES-ID', 'Name', 'Connection', 'Last checked'];
    if (log.getLastRow() === 0) log.appendRow(head); // also after someone clears the tab
    else if (log.getRange(1, 2).getValue() === 'Connection') { // a tab made by the version without names
      log.insertColumnAfter(1);
      log.getRange(1, 1, 1, 4).setValues([head]);
    }
    const ids = log.getRange(1, 1, log.getLastRow(), 1).getValues().map((r) => String(r[0]));
    const row = ids.indexOf(id, 1) + 1 || log.getLastRow() + 1;
    log.getRange(row, 1, 1, 4).setValues([[id, name, conn, new Date()]]);
    log.getRange(row, 1, 1, 4).setBackground(COLORS[conn]);
    SpreadsheetApp.flush(); // write before the lock is released
  } finally {
    lock.releaseLock();
  }
}

// The camp sheet belongs to someone else: never write to it.
const CAMP_SHEET_ID = 'YOUR_CAMP_GUIDE_SHEET_ID';
const CAMP_HEADS = ['Camp', 'Market', 'Does it accept commercial?', 'Asking price', 'Vacant lots', 'Required information', 'Motivation', 'Notes'];
const RULE_HEADS = ['Camp', 'If', 'Max % of MV', 'Max $ over MV', 'Max asking price', 'Max market value', 'Min market value', 'State', 'Value source', 'Single family only', 'No listed homes', 'Sheet wording'];
const SOURCES = ['', 'Zillow only', 'Zillow first', 'Redfin']; // camprules.js has the same spellings

function holdsId(id, device) {
  const current = JSON.parse(PropertiesService.getScriptProperties().getProperty(deviceKey(id)) || 'null');
  return !!device && !!current && current.device === device;
}

function lower(text) {
  return String(text || '').trim().toLowerCase();
}

// The sheets are typed by hand.
function plain(text) {
  return lower(text).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ');
}

function filled(row, heads) {
  return heads.some((h) => row[h]);
}

// ReadyMode numbers a camp ("Maple.2"); the sheet does not.
function campFamily(name) {
  return lower(String(name || '').trim().replace(/\.\d+$/, ''));
}

// Sheets keeps a merged block's text in its top-left cell only.
function fillMerged(values, merges) {
  const out = values.map((r) => r.slice());
  merges.forEach((m) => {
    for (let r = m.row; r < Math.min(m.row + m.rows, out.length); r++) {
      for (let c = m.col; c < Math.min(m.col + m.cols, out[r].length); c++) out[r][c] = values[m.row][m.col];
    }
  });
  return out;
}

function table(values, heads) {
  const found = (values[0] || []).map((h) => String(h).trim());
  const at = heads.map((h) => found.indexOf(h));
  if (at.indexOf(-1) >= 0) return null;
  return values.slice(1).map((r) => {
    const row = {};
    heads.forEach((h, i) => { row[h] = String(r[at[i]] || '').trim(); });
    return row;
  });
}

function findCamp(values, name) {
  const rows = table(values, CAMP_HEADS);
  if (!rows) return { status: 'changed' };
  const family = campFamily(name);
  const matches = family ? rows.filter((r) => lower(r.Camp) === family) : [];
  if (!matches.length) return { status: 'none' };
  const different = new Set(matches.map((r) => JSON.stringify(CAMP_HEADS.slice(1).map((h) => r[h]))));
  return different.size > 1 ? { status: 'duplicate', count: matches.length } : { status: 'ok', row: matches[0] };
}

// Under 1000 is a typo, like "600" for 600k.
function amount(text) {
  if (!text) return null;
  const m = String(text).replace(/[$,\s]/g, '').match(/^(\d+(?:\.\d+)?)(k?)$/i);
  const value = m ? Math.round(Number(m[1]) * (m[2] ? 1000 : 1)) : NaN;
  return value >= 1000 ? value : NaN;
}

// 10 to 150: below that is a fraction typed as 0.9, above it a typed 90 shown as 9000%.
function percent(text) {
  if (!text) return null;
  const m = String(text).match(/^(\d+(?:\.\d+)?)\s*%?$/);
  const value = m ? Number(m[1]) : NaN;
  return value >= 10 && value <= 150 ? value : NaN;
}

function readRule(line) {
  const source = SOURCES.find((s) => lower(s) === lower(line['Value source']));
  const state = line.State.toUpperCase();
  const flags = [line['Single family only'], line['No listed homes']].map(lower);
  const numbers = {
    maxPct: percent(line['Max % of MV']),
    maxOver: amount(line['Max $ over MV']),
    maxAsk: amount(line['Max asking price']),
    maxValue: amount(line['Max market value']),
    minValue: amount(line['Min market value']),
  };
  const stateOk = !state || /^[A-Z]{2}$/.test(state);
  const singleFamily = flags[0] === 'yes';
  const noListed = flags[1] === 'yes';
  // camprules.js reads only the price limit of an "If" line.
  const ignored = line.If && (numbers.maxAsk !== null || numbers.maxValue !== null || numbers.minValue !== null || source || singleFamily || noListed);
  const noLimit = line.If && numbers.maxPct === null && numbers.maxOver === null;
  const bad = source === undefined || !stateOk || flags.some((f) => ['', 'yes', 'no'].indexOf(f) < 0)
    || Object.values(numbers).some((n) => Number.isNaN(n)) || !!ignored || !!noLimit || (numbers.maxPct !== null && numbers.maxOver !== null);
  return {
    when: line.If,
    ...numbers,
    state,
    source: source || '',
    singleFamily,
    noListed,
    wording: line['Sheet wording'],
    bad,
  };
}

function readRules(values, name) {
  const rows = table(values, RULE_HEADS);
  const lines = rows && rows.filter((r) => r.Camp);
  if (!lines || !lines.length) return null;
  return lines.filter((r) => campFamily(r.Camp) === campFamily(name)).map(readRule);
}

// A typo or a renamed camp would silently lose a line's limit.
function strayRules(ruleValues, guideValues) {
  const camps = table(guideValues, CAMP_HEADS).map((r) => campFamily(r.Camp));
  return (table(ruleValues, RULE_HEADS) || []).filter((r) => filled(r, RULE_HEADS) && (!r.Camp || camps.indexOf(campFamily(r.Camp)) < 0));
}

// "Sheet wording" holds guide phrases split by "|".
function isStale(rule, row) {
  const cells = CAMP_HEADS.map((h) => plain(row[h]));
  const phrases = rule.wording.split('|').map(plain).filter(Boolean);
  return !phrases.length || phrases.some((p) => !cells.some((c) => c.indexOf(p) >= 0));
}

function clash(rules) {
  const normals = rules.filter((r) => !r.when);
  return normals.some((a, i) => normals.slice(i + 1).some((b) => !a.state || !b.state || a.state === b.state));
}

// camprules.js reads these codes.
function rulesProblem(row, rules, strays) {
  if (strays.length || clash(rules) || rules.some((r) => r.bad)) return 'bad';
  return rules.some((r) => isStale(r, row)) ? 'stale' : '';
}

function readGuide() {
  const tab = SpreadsheetApp.openById(CAMP_SHEET_ID).getSheets().find((s) => s.getName().trim() === 'camp guide');
  const range = tab.getDataRange();
  const merges = range.getMergedRanges().map((m) => ({ row: m.getRow() - 1, col: m.getColumn() - 1, rows: m.getNumRows(), cols: m.getNumColumns() }));
  return fillMerged(range.getDisplayValues(), merges);
}

function readRuleTab() {
  const tab = SpreadsheetApp.getActive().getSheetByName('price rules');
  return tab ? tab.getDataRange().getDisplayValues() : [];
}

// Never throws: a camp problem must not break the login that shares this script.
function campData(name) {
  try {
    const cache = CacheService.getScriptCache();
    const key = 'camp:' + campFamily(name).slice(0, 200);
    const saved = cache.get(key);
    if (saved) return JSON.parse(saved);
    const guide = readGuide();
    const found = findCamp(guide, name);
    if (found.status === 'ok') {
      const tab = readRuleTab();
      found.rules = readRules(tab, name);
      if (!found.rules) return { status: 'error' };
      found.rulesProblem = rulesProblem(found.row, found.rules, strayRules(tab, guide));
      found.belowMvOnly = plain(found.row['Asking price']) === 'below mv only';
    }
    try {
      cache.put(key, JSON.stringify(found), 300);
    } catch (err) {
      console.error(err); // too big or cache down: answer anyway
    }
    return found;
  } catch (err) {
    console.error(err);
    return { status: 'error' };
  }
}

// Run from the editor.
function checkAllCamps() {
  const guide = readGuide();
  const rows = table(guide, CAMP_HEADS);
  if (!rows) return console.log('Camp guide headers changed');
  rows.forEach((r, i) => {
    if (!filled(r, CAMP_HEADS)) return;
    if (!r.Camp) return console.log('Row ' + (i + 2) + ' has no camp name');
    if (!filled(r, CAMP_HEADS.slice(1))) console.log(r.Camp + ': empty row');
    const status = findCamp(guide, r.Camp).status;
    if (status !== 'ok') console.log(r.Camp + ': ' + status);
  });
  const tab = readRuleTab();
  const rules = table(tab, RULE_HEADS);
  if (!rules) return console.log('price rules tab is missing or its headers are wrong');
  strayRules(tab, guide).forEach((r) => console.log('price rules: no guide camp named "' + r.Camp + '". Every verdict stays off until this is fixed'));
  const camps = rules.filter((r) => r.Camp).map((r) => r.Camp);
  Array.from(new Set(camps)).forEach((name) => {
    const lines = readRules(tab, name);
    if (lines.some((l) => l.bad)) console.log('price rules: bad line for ' + name);
    if (clash(lines)) console.log('price rules: two lines without "If" for ' + name);
    const camp = findCamp(guide, name);
    if (camp.status !== 'ok') return;
    lines.filter((l) => isStale(l, camp.row)).forEach((l) => console.log('price rules: the guide no longer says "' + l.wording + '" for ' + name));
  });
}
