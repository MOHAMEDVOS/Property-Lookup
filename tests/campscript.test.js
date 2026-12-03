const test = require('node:test');
const assert = require('node:assert');
const { copy, google, campRow, RULE_HEADS } = require('./fakes.js');

const HEAD = ['Camp', 'Market', 'Does it accept commercial?', 'Asking price', 'Vacant lots', 'Required information', 'Motivation', 'Notes'];
const line = (name, market = 'OH') => [name, market, 'No', 'Below MV only', 'No', '', '', ''];
const { script } = google();

test('merged cells reach every camp', () => {
  const values = copy(script('fillMerged')([HEAD, line('AB1to5'), ['AB5to10', '', '', '', '', '', '', '']],
    Array.from({ length: 7 }, (_, i) => ({ row: 1, col: i + 1, rows: 2, cols: 1 }))));
  assert.equal(script('findCamp')(values, 'ab5to10.3').row.Market, 'OH');
});

test('finding a camp', () => {
  const find = (name, values) => copy(script('findCamp')(values, name));
  const values = [HEAD, line('Maple '), line('Willow.CC'), line('Fines'), line('Fines'), line('Stiff'), line('Stiff', 'Lake County')];
  for (const name of ['maple.2', 'Willow.CC', 'Fines']) assert.equal(find(name, values).status, 'ok', name);
  assert.deepEqual(find('Stiff', values), { status: 'duplicate', count: 2 });
  assert.equal(find('Nobody', values).status, 'none');
  assert.equal(find('', values).status, 'none');
  assert.equal(find('Maple', [['Camp'], ['Maple']]).status, 'changed');
});

const answer = (...lines) => google({ lines: lines.map((l) => ({ Camp: 'X', 'Sheet wording': 'word', ...l })) }).camp();

test('reading limit lines', () => {
  const [r] = answer({ 'Max % of MV': '90%', 'Max asking price': '$450,000', 'Max market value': '300k', 'Single family only': 'Yes' }).rules;
  assert.deepEqual([r.maxPct, r.maxAsk, r.maxValue, r.maxOver, r.singleFamily, r.noListed], [90, 450000, 300000, null, true, false]);
  assert.equal(answer({ 'Value source': 'zillow first' }).rules[0].source, 'Zillow first');
  assert.equal(answer({}).rulesProblem, '');
  for (const bad of [{ 'Max % of MV': 'ninety' }, { 'Max % of MV': '0.9' }, { 'Max % of MV': '9000%' }, { 'Value source': 'Zilow' }, { 'No listed homes': 'maybe' }, { State: 'Ohio' }, { 'Max market value': '600' }, { If: 'cash reasons' }]) {
    assert.equal(answer(bad).rulesProblem, 'bad', JSON.stringify(bad));
  }
});

test('a price rules tab that cannot be read is an error, not "no limits"', () => {
  for (const ruleTab of [[['Camp'], ['X']], [RULE_HEADS]]) assert.equal(google({ ruleTab }).camp().status, 'error', ruleTab[0].join());
});

test('a numbered camp name in price rules still applies', () => {
  assert.equal(answer({ Camp: 'X.2' }).rules.length, 1);
});

test('a price rules line that matches no guide camp stops every camp', () => {
  for (const stray of [{ Camp: 'Cashbak' }, { Camp: '', 'Max % of MV': '90%' }]) {
    assert.equal(answer({}, stray).rulesProblem, 'bad', JSON.stringify(stray));
  }
  assert.equal(answer({}, { Camp: '', 'Sheet wording': '' }).rulesProblem, ''); // an empty row is not a line
});

test('the editor check lists everything that needs fixing', () => {
  const server = google({
    rows: [campRow(), campRow({ Camp: 'Twice' }), campRow({ Camp: 'Twice', Market: 'CA' }), { Camp: 'Hollow' }],
    lines: [{ Camp: 'X', 'Sheet wording': 'old words' }, { Camp: 'X', 'Max % of MV': 'lots', 'Sheet wording': 'word' }, { Camp: 'Typo' }],
  });
  server.script('checkAllCamps')();
  const log = server.logs.join('\n');
  for (const problem of ['Twice: duplicate', 'Hollow: empty row', 'no guide camp named "Typo"', 'bad line for X', 'two lines without "If" for X', 'the guide no longer says "old words" for X']) {
    assert.ok(log.includes(problem), `${problem} in:\n${log}`);
  }
  const clean = google();
  clean.script('checkAllCamps')();
  assert.deepEqual(clean.logs, []);
});

test('a full cache does not lose the answer', () => {
  assert.equal(google({ fullCache: true }).camp().status, 'ok');
});

test('camp data only for the device that holds the RES-ID', () => {
  const server = google();
  assert.equal(server.camp('X.2').status, 'ok');
  assert.equal(server.written.length, 0);
  for (const stranger of [{ id: 'r1', device: 'dev2' }, { id: 'nobody', device: 'dev1' }, { id: 'r1', device: '' }]) {
    const refused = server.get({ ...stranger, camp: 'X', login: '1' });
    assert.equal(refused.camp, undefined);
    assert.equal(refused.ok, false);
  }
});

test('one device holds a RES-ID', () => {
  const server = google({ holder: 'dev1' });
  assert.deepEqual(copy(server.get({ id: 'r1', device: 'dev2', login: '1' })), { ok: false, name: '', reason: 'in use' });
  assert.equal(server.get({ id: ' R1 ', device: 'dev1' }).ok, true);
  const free = google({ holder: null });
  assert.equal(free.get({ id: 'r1', device: 'dev2', login: '1' }).ok, true);
  assert.equal(free.camp(), undefined); // dev1 no longer holds it
});

test('the sheet menu frees a held RES-ID, and only a real login takes it next', () => {
  const server = google({ holder: 'dev1', selected: { tab: 'agent allocation', id: ' R1 ' } });
  server.script('freeSelectedId')();
  assert.equal(server.get({ id: 'r1', device: 'dev1', conn: 'Cable' }).ok, false); // the old copy's background check
  assert.equal(server.get({ id: 'r1', device: 'dev2', login: '1' }).ok, true);
  assert.match(server.alerts[0], /r1 is free/);
});

test('the sheet menu changes nothing away from a locked RES-ID', () => {
  for (const selected of [{ tab: 'price rules', id: 'R1' }, { tab: 'agent allocation', id: 'nobody' }, { tab: 'agent allocation', id: '' }]) {
    const server = google({ holder: 'dev1', selected });
    server.script('freeSelectedId')();
    assert.equal(server.written.length, 0, JSON.stringify(selected));
    assert.equal(server.alerts.length, 1);
  }
});

test('a camp failure does not fail the login', () => {
  const server = google({ broken: true });
  const reply = server.get({ id: 'r1', device: 'dev1', camp: 'X' });
  assert.equal(reply.ok, true);
  assert.equal(reply.camp.status, 'error');
  assert.equal(server.get({ id: 'r1', device: 'dev1' }).ok, true);
});
