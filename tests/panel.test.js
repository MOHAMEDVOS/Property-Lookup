const test = require('node:test');
const assert = require('node:assert');
const { panel, settle } = require('./fakes.js');

const home = (extra) => ({ estimate: 214000, beds: 3, baths: 2, sqft: 1500, type: 'SINGLE_FAMILY', zoning: 'R1', fullAddress: '1 A St', link: 'https://x.test/a?b=1&c="2"', ...extra });
const lead = (extra = {}, results = { zillow: home(), redfin: home({ estimate: null, listPrice: 199000, type: null }) }) => ({
  address: '1 A St, Akron, OH 44301', running: false, results, lead: { owner: 'Ann', phone: '330-555-0101', campaign: 'X', dialer: 'R', ...extra },
});

test('a lead is priced against its camp', async () => {
  const p = await panel();
  await p.show(lead());
  p.type('150000');
  assert.equal(p.$('#price').dataset.status, 'green');
  assert.ok(p.$('#guide').innerHTML.includes('Below MV Only'));
  assert.ok(p.$('#verdict').innerHTML.includes('Price within limit'));
});

test('a typed price never moves to another lead', async () => {
  const p = await panel();
  for (const next of [lead({ owner: 'Ben' }), lead({ phone: '1' }), lead({ campaign: 'Y' }), { ...lead(), address: '2 B St' }]) {
    await p.show(lead());
    p.type('150000');
    await p.show(lead({}, {}));
    assert.equal(p.$('#asking').value, '150000');
    await p.show(next);
    assert.equal(p.$('#asking').value, '', JSON.stringify(next.lead));
  }
});

test('values copy as shown, and Copy all pastes them in the form order', async () => {
  const p = await panel();
  await p.show(lead());
  const table = await p.copyAll('#compare');
  assert.deepEqual(table.slice(0, 3).map(([title, value, after]) => [title, value, after]), [
    ['pill', '3 bed · 2 bath\n$214,000\nNo\n1 A St\nSingle Family\nR1\n1,500 sqft\nhttps://x.test/a?b=1&c="2"', 'Copied'],
    ['pill', '3 bed · 2 bath\n$199,000\nYes\n1 A St\n-\nR1\n1,500 sqft\nhttps://x.test/a?b=1&c="2"', 'Copied'],
    ['Copy Zestimate', '$214,000', ''],
  ]);
  assert.ok(table.some(([title, value]) => title === 'Copy List price' && value === '$199,000'));
  assert.ok(table.some(([title, value, after]) => title === 'Copy Link' && value.startsWith('https') && after.startsWith('<svg')));
  assert.deepEqual((await p.copyAll('#lead')).map((c) => c[1]), ['Ann', '330-555-0101']);
  await p.show(lead({ owner: 'O"Brien <b> &amp;' }));
  assert.equal((await p.copyAll('#lead'))[0][1], 'O"Brien <b> &amp;');
});

test('the lead form waits for the search, then takes the higher price', async () => {
  const p = await panel();
  await p.show({ ...lead(), running: true });
  assert.equal(p.$('#fillForm').disabled, true);
  await p.show(lead());
  assert.equal(p.$('#fillForm').disabled, false);
  const form = (await p.fill()).searchParams;
  assert.deepEqual(['entry.1152799263', 'entry.484676410', 'entry.141074488', 'entry.1908361847'].map((k) => form.get(k)), ['Sara', '330-555-0101', '$214,000', '3 bed, 2 bath']);
});

test('why there is no price lookup', async () => {
  const p = await panel();
  await p.show({ address: '', running: false, results: {}, lead: { owner: 'Bob' } });
  assert.ok(p.$('#compare').innerHTML.includes('no house number or ZIP'));
  await p.show({ address: '', running: false, results: {}, loggedOut: true });
  assert.ok(p.$('#compare').innerHTML.includes('while you were logged out'));
  await p.show({ address: '', running: false, results: {}, autoOff: true });
  assert.ok(p.$('#compare').innerHTML.includes('auto lookup is off'));
  assert.equal(p.$('#fillForm').disabled, true);
});

test('a logout shows the login box, and a login loads the camp', async () => {
  const p = await panel({ data: { auth: undefined } });
  await p.show(lead());
  await p.storage.local.set({ auth: { id: 'r1', exp: 9e15 } });
  await settle();
  assert.ok(p.$('#guide').innerHTML.includes('Below MV Only'));
  p.$('#login').hidden = true;
  await p.storage.local.remove('auth');
  assert.equal(p.$('#login').hidden, false);
});

test('no login, no camp data', async () => {
  const p = await panel({ data: { auth: undefined } });
  assert.equal(p.$('#login').hidden, false);
  await p.show(lead());
  assert.ok(!p.$('#guide').innerHTML.includes('Below MV Only'));
});
