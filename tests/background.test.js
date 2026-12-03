const test = require('node:test');
const assert = require('node:assert');
const { worker, load, copy, settle } = require('./fakes.js');

const caller = { address: '1 A St, Akron, OH 44301', owner: 'Ann', phone: '1', campaign: 'X', dialer: 'R' };
const { address, ...person } = caller;

test('opening the panel re-checks the ID and fills in the name', async () => {
  const w = await worker({ data: { auth: { id: 'r1', exp: 9e15 } } });
  await w.openPanel();
  assert.equal(w.store.auth.name, 'Sara');
  assert.equal(w.requests[0].conn, 'Cable');
});

test('a refused ID is logged out, an unreachable server is not', async () => {
  const refused = await worker({ answer: { ok: false } });
  await refused.openPanel();
  assert.equal(refused.store.auth, undefined);
  const offline = await worker({ answer: null });
  await offline.openPanel();
  assert.ok(offline.store.auth);
});

test('a late answer about an old ID never touches the new login', async () => {
  for (const late of [{ ok: false }, { ok: true, name: 'Old Name' }]) {
    let release;
    const held = new Promise((r) => { release = r; });
    const w = await worker({ answer: (request) => (request.id === 'r1' ? held : new Promise(() => {})) });
    await w.openPanel();
    await w.logIn('r2');
    release(late);
    await settle();
    assert.deepEqual(w.store.auth, { id: 'r2', exp: 9e15 }, JSON.stringify(late));
  }
});

test('opening the panel on ReadyMode looks up the lead on screen', async () => {
  const w = await worker({ page: caller });
  await w.openPanel();
  assert.equal(w.store.last.address, address);
  assert.deepEqual(w.store.last.lead, person);
  assert.ok(w.tabsOpened.length > 0);
});

test('a lead the sites cannot match, and auto lookup off', async () => {
  const w = await worker();
  await w.readyMode({ ...caller, address: null });
  assert.deepEqual(w.store.last, { address: '', running: false, results: {}, lead: person });
  w.store.auto = false;
  await w.readyMode(caller);
  assert.deepEqual(w.store.last, { address: '', running: false, results: {}, autoOff: true });
  assert.equal(w.tabsOpened.length, 0);
});

test('logged out, the previous lead goes away, and logging in looks up the one on screen', async () => {
  const before = { address: '9 Old Rd', running: false, results: {}, lead: { owner: 'Old' } };
  for (const auth of [undefined, { id: 'r1', exp: 1 }]) {
    const w = await worker({ data: { auth, last: before }, page: caller });
    await w.readyMode(caller);
    assert.deepEqual(w.store.last, { address: '', running: false, results: {}, lead: person, loggedOut: true });
    assert.equal(w.store.auth, undefined); // an expired login is removed, so the panel asks again
    assert.equal(w.tabsOpened.length, 0);
    await w.logIn();
    assert.equal(w.store.last.address, address);
    assert.ok(w.tabsOpened.length > 0);
  }
});

test('a lookup window that cannot open is an error on every site, not an endless search', async () => {
  const w = await worker({ noWindow: true });
  await w.readyMode(caller);
  assert.equal(w.store.last.running, false);
  assert.deepEqual(Object.values(w.store.last.results).map((r) => r.error), ['no window', 'no window']);
});

test('the connection is logged once per lead, not once per screen change', async () => {
  const w = await worker();
  await w.readyMode({ ...caller, campaign: '' });
  await w.readyMode(caller);
  assert.equal(w.requests.filter((r) => r.conn).length, 1);
});

test('auto lookup off: a searched address stays for its own lead and goes for the next', async () => {
  const w = await worker({ data: { auto: false, last: { address: '9 Old Rd', running: false, results: {} } } });
  await w.readyMode({ ...caller, address: '9 Old Rd' });
  assert.deepEqual([w.store.last.address, w.store.last.lead], ['9 Old Rd', person]);
  await w.readyMode(caller);
  assert.deepEqual(w.store.last, { address: '', running: false, results: {}, autoOff: true });
  assert.equal(w.tabsOpened.length, 0);
});

test('between calls the dialer sends nothing', () => {
  const fields = {};
  const doc = { location: { hostname: 'resva6.readymode.com' }, getElementById: (id) => (id in fields ? { value: fields[id] } : null), querySelector: () => null, querySelectorAll: () => [] };
  let asked, sent = [];
  const page = load(['readymode.js'], { document: doc, setInterval: (f) => { asked = f; }, chrome: { runtime: { onMessage: { addListener() {} }, sendMessage: (m) => sent.push(copy(m)) } } });
  asked();
  assert.equal(page('readLead')(doc), null);
  assert.equal(sent.length, 0);
  fields.profile_address = '12 Oak St';
  fields.profile_state = 'OH';
  fields.profile_zip = '44301';
  asked();
  asked();
  assert.deepEqual(sent.map((m) => m.address), ['12 Oak St, OH 44301']);
});
