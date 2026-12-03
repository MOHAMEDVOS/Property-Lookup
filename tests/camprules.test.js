// Price rule lines as typed in the sheet, read by the real script, judged by the real panel.
const test = require('node:test');
const assert = require('node:assert');
const { load, copy, google, campRow } = require('./fakes.js');

const judge = load(['sites.js', 'format.js', 'camprules.js'])('judge');

const campFor = (lines, row) => google({ rows: [row], lines: lines.map((l) => ({ Camp: 'X', 'Sheet wording': 'word', ...l })) }).camp();
const homes = (zillow, redfin, type = 'Single Family') => ({ zillow: { estimate: zillow, type }, redfin: { estimate: redfin, type } });
const run = ({ lines = [], row = campRow(), z = 214000, rf = 221500, type, asking = '', ...lead } = {}) => copy(judge({
  campaign: 'X', camp: campFor(lines, row), running: false, address: '1 A St, Akron, OH 44301', asking: String(asking),
  results: homes(z, rf, type), ...lead,
}));

test('price typing', () => {
  for (const asking of ['190000', '$190,000', '190k', ' 190K ']) assert.deepEqual([run({ asking }).percent, run({ asking }).error], [85.8, '']);
  assert.deepEqual([run().percent, run().error], [null, '']);
  for (const asking of ['190', 'abc', '190k-200k', '-5']) {
    const v = run({ asking });
    assert.equal(v.percent, null, asking);
    assert.match(v.error, /full amount/);
    assert.equal(v.status, 'amber');
  }
  assert.equal(run({ asking: 'abc', type: 'LOT' }).status, 'red'); // a broken rule outranks the typo
});

test('the market value comes from estimates, of the sites the line allows', () => {
  const basis = (source, extra) => run({ lines: source ? [{ 'Value source': source }] : [], ...extra }).basis;
  assert.equal(basis(''), 'Redfin $221,500');
  assert.equal(basis('Zillow only'), 'Zillow $214,000');
  assert.equal(basis('Redfin', { z: 900000 }), 'Redfin $221,500');
  assert.equal(basis('Zillow first'), 'Zillow $214,000');
  assert.equal(basis('Zillow first', { z: null }), 'Redfin $221,500');
  assert.equal(run({ lines: [{ 'Value source': 'Zillow only' }], z: null }).headline, 'No market value, check manually');
  assert.equal(run({ results: { zillow: { soldPrice: 9000, listPrice: 9000 } } }).headline, 'No market value, check manually');
});

test('an answer that does not say its price rules are sound is never green', () => {
  const camp = { status: 'ok', row: campRow(), rules: [], belowMvOnly: true };
  assert.equal(run({ camp, asking: 190000 }).headline, 'Check the price rule yourself');
});

test('plain below market value', () => {
  const v = run({ asking: 190000 });
  assert.deepEqual([v.status, v.headline, v.max], ['green', 'Price within limit', 'under $221,500']);
  assert.equal(run({ asking: 221500 }).status, 'red');
  assert.equal(run().status, 'none');
  assert.match(v.note, /^Not checked: /); // green must say what it left out
  assert.equal(run({ asking: 221500 }).note, '');
});

test('percent, dollar and fixed limits', () => {
  const v = run({ lines: [{ 'Max % of MV': '90%', 'Value source': 'Zillow only' }], z: 340000, rf: 355000, asking: 320000 });
  assert.deepEqual([v.status, v.max, v.basis], ['red', '$306,000', '90% of Zillow $340,000']);
  const over = (asking) => run({ lines: [{ 'Max $ over MV': '30k' }], z: 300000, rf: 290000, asking }).status;
  assert.equal(over(330000), 'green');
  assert.equal(over(330001), 'red');
  assert.equal(run({ lines: [{ 'Max asking price': '200k' }], asking: 205000 }).status, 'red');
});

test('conditions give amber', () => {
  const v = run({ lines: [{ If: 'low motivation', 'Max % of MV': '90%' }], z: 250000, rf: 262000, asking: 250000 });
  assert.equal(v.status, 'amber');
  assert.deepEqual(v.conditions, ['If low motivation: max $235,800']);
  const looser = [{ If: 'high motivation', 'Max % of MV': '110%' }, { If: 'cash reasons', 'Max % of MV': '90%' }];
  assert.equal(run({ lines: looser, z: 100000, rf: 100000, asking: 105000 }).status, 'amber');
  assert.equal(run({ lines: looser, z: 100000, rf: 100000, asking: 120000 }).status, 'red');
});

test('never green when something is wrong', () => {
  const asking = 1000;
  assert.equal(run({ lines: [{ 'Sheet wording': 'gone' }], asking }).headline, 'Rule changed in camp guide, check manually');
  assert.equal(run({ lines: [{ 'Sheet wording': '' }], asking }).status, 'amber');
  assert.equal(run({ lines: [{ 'Max % of MV': 'ninety' }], asking }).headline, 'Check the price rule yourself');
  assert.equal(run({ row: campRow({ 'Asking price': 'Accepts 15% above MV' }), asking }).headline, 'Check the price rule yourself');
  assert.equal(run({ row: campRow({ 'Asking price': ' Below  MV only ' }), asking }).status, 'green');
  assert.equal(run({ z: null, rf: null, asking }).headline, 'No market value, check manually');
  assert.equal(run({ type: null, asking }).status, 'amber');
  for (const [status, headline] of [['none', 'No camp guide row for this camp'], ['changed', 'Camp guide changed'], ['error', 'Camp guide could not be loaded'], ['new', 'Camp guide could not be loaded']])
    assert.deepEqual([run({ camp: { status }, asking }).headline, run({ camp: { status }, asking }).status], [headline, 'amber']);
  assert.equal(run({ camp: { status: 'duplicate', count: 2 }, asking }).headline, 'Check the sheet: 2 rows');
  // An answer from a script that knows a source this panel does not.
  const camp = campFor([{}], campRow());
  camp.rules[0].source = 'Realtor only';
  assert.equal(run({ camp, asking }).headline, 'Check the price rule yourself');
});

test('nothing to judge yet is not a warning, no campaign is', () => {
  assert.deepEqual([run({ running: true }).status, run({ running: true }).headline], ['none', 'Waiting for prices']);
  assert.equal(run({ camp: undefined }).status, 'none');
  assert.deepEqual([run({ campaign: '' }).status, run({ campaign: '' }).headline], ['amber', 'No camp for this lead']);
});

test('a state line applies to its state, and is never dropped because the state is unknown', () => {
  const lines = [{ State: 'oh', 'Max asking price': '100k' }, { State: 'CA', 'Max asking price': '200k' }];
  assert.equal(run({ lines, address: '1 a st akron oh 44301' }).max, '$100,000');
  assert.equal(run({ lines, address: '1 A St, Fresno, CA 93701' }).max, '$200,000');
  const unknown = run({ lines, address: '1 A St, Fresno', asking: 1000 });
  assert.deepEqual([unknown.status, unknown.headline], ['amber', 'Check the price rule yourself']);
});

test('two lines without "If" for the same lead are never guessed between', () => {
  for (const lines of [[{}, { 'Max % of MV': '90%' }], [{}, { State: 'OH' }], [{ State: 'OH' }, { State: 'OH' }]]) {
    assert.equal(run({ lines, asking: 1000 }).headline, 'Check the price rule yourself', JSON.stringify(lines));
  }
});

test('every phrase a line comes from must still be in the guide', () => {
  const lines = [{ 'Max market value': '300k', 'Sheet wording': 'Single family only | Market Cap: 300k' }];
  assert.equal(run({ lines, row: campRow({ Notes: 'Single family only / Market Cap: 300k' }), asking: 1000 }).status, 'green');
  assert.equal(run({ lines, row: campRow({ Notes: 'Single family only / Market Cap: 250k' }), asking: 1000 }).headline, 'Rule changed in camp guide, check manually');
  const curly = campRow({ Notes: 'Owner’s  “cash” offer' });
  assert.equal(run({ lines: [{ 'Sheet wording': 'owner\'s "cash" offer' }], row: curly, asking: 1000 }).status, 'green');
});

test('a condition line may only change the price limit', () => {
  for (const extra of [{ 'Max asking price': '200k' }, { 'Max market value': '200k' }, { 'Min market value': '200k' }, { 'Value source': 'Redfin' }, { 'Single family only': 'yes' }, { 'No listed homes': 'yes' }]) {
    const v = run({ lines: [{ 'Max % of MV': '90%' }, { If: 'cash offer', ...extra }], asking: 1000 });
    assert.equal(v.headline, 'Check the price rule yourself', JSON.stringify(extra));
  }
});

test('a line with both a percent and a dollar limit is not guessed at', () => {
  assert.equal(run({ lines: [{ 'Max % of MV': '90%', 'Max $ over MV': '30k' }], asking: 1000 }).headline, 'Check the price rule yourself');
});

test('a rule that needs both sites is never green with one missing', () => {
  const zillow = { estimate: 200000, type: 'SINGLE_FAMILY' };
  const one = (line, redfin = { noMatch: true }) => run({ lines: [line], results: { zillow, redfin }, asking: 150000 });
  const cap = one({ 'Max market value': '300k' });
  assert.equal(cap.status, 'amber');
  assert.deepEqual(cap.checks, ['Redfin: no estimate']); // under the headline "Check yourself", so not said twice
  for (const redfin of [{ blocked: true }, { error: 'x' }, undefined]) {
    assert.deepEqual(one({ 'Single family only': 'yes' }, redfin).checks, ['Redfin: no result']);
    assert.equal(one({ 'No listed homes': 'yes' }, redfin).status, 'amber');
  }
  // One site is enough for a plain limit, a floor (a missing site can only raise the value) or a named source.
  for (const line of [{}, { 'Min market value': '75k' }, { 'Max market value': '300k', 'Value source': 'Zillow only' }]) assert.equal(one(line).status, 'green');
});

test('a check names itself under any other headline', () => {
  const v = run({ type: null, lines: [{ If: 'cash', 'Max % of MV': '10%' }], asking: 150000 });
  assert.equal(v.headline, 'Depends on a condition');
  assert.deepEqual(v.checks, ['Check yourself: Home type is unknown']);
});

test('home type and caps', () => {
  const single = (a, b) => run({ lines: [{ 'Single family only': 'yes' }], results: { zillow: { estimate: 200000, type: a }, redfin: { estimate: 200000, type: b } }, asking: 1000 });
  assert.equal(single('SINGLE_FAMILY', 'Single-family').status, 'green');
  assert.equal(single('SingleFamily', null).status, 'green');
  assert.deepEqual(single('MULTI_FAMILY', 'Multi-family').problems, ['Not single family (camp takes single family only)']);
  assert.deepEqual(single('SINGLE_FAMILY', 'Multi-family').checks, ['Home type: the sites disagree']);
  for (const vague of [null, 'Residence']) assert.deepEqual(single(vague, null).checks, ['Home type is unknown']);
  assert.equal(run({ lines: [{ 'Max market value': '200k', 'Single family only': 'yes' }], type: 'Multi Family', asking: 1000 }).problems.length, 2);
  assert.deepEqual(run({ lines: [{ 'Min market value': '300k' }], asking: 1000 }).problems, ['Market value $221,500 is under the $300,000 minimum']);
  const lot = run({ type: 'Vacant Land', asking: 1000 });
  assert.deepEqual([lot.status, lot.problems, lot.broken], ['red', ['Vacant lot (camp takes none)'], ['Vacant lots']]);
  assert.equal(run({ row: campRow({ 'Vacant lots': 'Only Over 1 Acre' }), type: 'LOT', asking: 1000 }).status, 'amber');
  const listed = { zillow: { estimate: 214000, listPrice: 220000, type: 'Single Family' } };
  assert.equal(run({ lines: [{ 'No listed homes': 'yes' }], results: listed, asking: 1000 }).status, 'red');
});
