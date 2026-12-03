// Field ids checked on the live lead screen 2026-11-16 and 11-17.

function readLeadAddress(doc) {
  const v = (id) => (doc.getElementById(id)?.value || '').trim();
  const street = v('profile_address'), city = v('profile_city'), state = v('profile_state'), zip = v('profile_zip');
  // The sites can only be matched with a house number and a ZIP.
  if (!/^\d+/.test(street) || !/^\d{5}/.test(zip)) return null;
  return `${street}, ${city ? city + ', ' : ''}${state} ${zip.slice(0, 5)}`.replace(/\s+/g, ' ').trim();
}

// "Origin file" names the campaign family: Acme_NYI_List2026 -> Acme (checked live 2026-12-01).
function readCampaign(doc) {
  const text = (el) => (el?.textContent || '').trim();
  const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10);
  const label = [...doc.querySelectorAll('table.profile_custom_fields td')].find((td) => text(td) === 'Origin file:');
  const wanted = text(label?.nextElementSibling).split('_')[0].toLowerCase();
  const numbered = (name) => /\.\d+$/.test(name);
  const fits = (name) => name.replace(/\.\d+$/, '').toLowerCase() === wanted;

  // The profile holds a campaign id that the Call Log Report's filter list names.
  const phone = doc.querySelector('input[name$="@phone"]');
  const idBox = phone?.name && doc.querySelector(`input[name="${phone.name.replace(/phone$/, 'campaignId')}"]`);
  const options = [...(doc.getElementById('restrict_campaign')?.options || [])].filter((o) => o.value !== '0');
  const own = options.find((o) => o.value === idBox?.value)?.text.trim() || '';
  // Some profiles have no Origin file; their own tag is then all there is.
  if (!wanted) return own;
  if (numbered(own) && fits(own)) return own;

  const searched = [...doc.querySelectorAll('table.google-visualization-table-table')].flatMap((table) => {
    const heads = [...table.querySelectorAll('th')].map(text);
    const c = heads.indexOf('Campaign'), p = heads.indexOf('Phone Number');
    if (c < 0 || p < 0 || !digits(phone?.value)) return [];
    return [...table.querySelectorAll('tbody tr')].filter((r) => digits(text(r.cells[p])) === digits(phone.value)).map((r) => text(r.cells[c]));
  });

  // The dialer-wide campaign list says nothing about this lead.
  const same = [...new Set([own, ...searched].filter(fits))];
  const best = same.some(numbered) ? same.filter(numbered) : same;
  return best.length === 1 ? best[0] : '';
}

function readLeadContact(doc) {
  const v = (sel) => (doc.querySelector(sel)?.value || '').trim();
  // Some leads carry a tag on the name: "Smith-(1)--2023-11-03".
  const owner = [v('#profile_firstName'), v('#profile_lastName')].map((n) => n.replace(/\s*-\(\d+\)--\d{4}-\d{2}-\d{2}$/, '')).filter(Boolean).join(' ');
  const dialer = doc.location.hostname.split('.')[0].toUpperCase();
  return { owner, phone: v('input[name$="@phone"]'), campaign: readCampaign(doc), dialer };
}

// Empty between calls: null keeps the last lead so its form can still be filled.
function readLead(doc) {
  const lead = { address: readLeadAddress(doc), ...readLeadContact(doc) };
  return lead.address || lead.owner || lead.phone ? lead : null;
}

let sent = '';
chrome.runtime.onMessage.addListener((msg, _sender, reply) => { if (msg.type === 'getLead') reply(readLead(document)); });
const timer = setInterval(() => {
  const lead = readLead(document);
  if (!lead) return;
  const key = JSON.stringify(lead);
  if (key === sent) return;
  sent = key;
  try { chrome.runtime.sendMessage({ type: 'leadAddress', ...lead }); }
  catch { clearInterval(timer); } // extension was reloaded; this old script stops
}, 1000);
