const test = require('node:test');
const assert = require('node:assert');
const { load, settle } = require('./fakes.js');

const campStore = load(['campstore.js'])('campStore');

test('answers stay with their camp, errors are retried', async () => {
  let calls = 0, time = 0;
  const store = campStore(async (name) => { calls++; if (name === 'bad') throw new Error(); return { status: 'ok', name }; }, () => time, () => {});
  const ask = async (name) => { store.load(name); await settle(); };
  await ask('A');
  assert.equal(store.get('B'), undefined);
  await ask('A');
  assert.equal(calls, 1);
  time = 300001;
  await ask('A');
  assert.equal(calls, 2);
  await ask('bad');
  assert.equal(store.get('bad').status, 'error');
  await ask('bad');
  assert.equal(calls, 4);
});

test('only a load error is fetched again at once', async () => {
  for (const status of ['none', 'duplicate', 'changed']) {
    let calls = 0;
    const store = campStore(async () => { calls++; return { status }; }, () => 0, () => {});
    store.load('A');
    await settle();
    store.load('A');
    await settle();
    assert.equal(calls, 1, status); // the same script serves login: do not hammer it
  }
});

test('one request at a time, and one signal when it is answered', async () => {
  let calls = 0, answered = 0, reply;
  const store = campStore(() => { calls++; return new Promise((r) => { reply = r; }); }, () => 0, () => answered++);
  store.load('A');
  store.load('A');
  await settle();
  assert.deepEqual([calls, answered], [1, 0]);
  reply(undefined);
  await settle();
  assert.equal(store.get('A').status, 'error');
  assert.equal(answered, 1);
});
