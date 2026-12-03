const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const page = { chrome: { runtime: { onMessage: { addListener() {} } } }, setInterval() {} };
vm.runInNewContext(fs.readFileSync(`${__dirname}/../readymode.js`, 'utf8'), page);

// A lead screen with only what readCampaign looks at.
function screen({ origin, tag }) {
  const label = { textContent: 'Origin file:', nextElementSibling: { textContent: origin } };
  const options = [{ value: '0', text: 'All campaigns' }, { value: '3', text: 'Birch' }, { value: '17', text: 'Birch.4' }];
  return {
    querySelectorAll: (s) => (s.includes('custom_fields') && origin ? [label] : []),
    querySelector: (s) => (s.includes('$="@phone"') ? { name: 'Profile,1@phone', value: '3175550100' } : { value: tag }),
    getElementById: () => ({ options }),
  };
}

test('a profile with no Origin file uses its own campaign tag', () => {
  assert.equal(page.readCampaign(screen({ tag: '3' })), 'Birch');
  assert.equal(page.readCampaign(screen({ tag: '0' })), '');
});

test('a tag that disagrees with the Origin file is not used', () => {
  assert.equal(page.readCampaign(screen({ origin: 'Acme_NYI_List2026', tag: '3' })), '');
  assert.equal(page.readCampaign(screen({ origin: 'Birch_NYI_List2026', tag: '17' })), 'Birch.4');
});
