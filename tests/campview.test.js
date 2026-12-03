const test = require('node:test');
const assert = require('node:assert');
const { load, campRow } = require('./fakes.js');

const page = load(['format.js', 'campview.js']);
const guideHtml = page('guideHtml'), verdictHtml = page('verdictHtml');
const verdict = (extra) => ({ status: 'amber', error: '', headline: '', max: '', basis: '', percent: null, problems: [], conditions: [], checks: [], broken: [], note: '', ...extra });
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('sheet text is shown, never run', () => {
  const html = guideHtml({ status: 'ok', row: { Camp: '<b>x', Motivation: '<img src=y>', Notes: 'a <img src=x onerror=1> / "b"' } });
  assert.ok(!html.includes('<img') && !html.includes('<b>x'));
  assert.equal((html.match(/<li>/g) || []).length, 2);
  assert.ok(!verdictHtml(verdict({ conditions: ['If <i>: max $1'] })).includes('<i>'));
});

test('every sheet header is shown, even when empty, and broken ones are marked', () => {
  const row = campRow({ 'Asking price': 'Below MV Only', Notes: '' });
  const html = guideHtml({ status: 'ok', row }, ['Asking price']);
  for (const head of Object.keys(row).slice(1)) assert.ok(text(html).includes(head), head);
  assert.equal((html.match(/\bbroken\b/g) || []).length, 1);
  for (const camp of [undefined, { status: 'error' }, { status: 'none' }]) assert.equal(guideHtml(camp), '');
});

test('the verdict shows its figures and its note', () => {
  const full = { headline: 'Price within limit', max: '$1', basis: 'Redfin $2', percent: 86.2, note: 'Not checked: notes' };
  assert.equal(text(verdictHtml(verdict(full))), 'Max price $1 Based on Redfin $2 Asking is 86.2% of market value Price within limit Not checked: notes');
});
