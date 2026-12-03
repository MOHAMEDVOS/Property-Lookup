{
  const prettyType = (t) => String(t).replace(/[_-]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  chrome.runtime.connect({ name: 'panel' }); // lets the background see when the panel closes

  const $ = (s) => document.querySelector(s);
  const body = $('.body'), input = $('#search input'), btn = $('#search .pill');
  const priceBox = $('#price'), asking = $('#asking'), fillBtn = $('#fillForm');

  $('#search').addEventListener('submit', (e) => {
    e.preventDefault();
    const address = input.value.trim();
    if (address) chrome.runtime.sendMessage({ type: 'lookup', address });
  });

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return; } catch {} // refused when the panel lacks focus
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;';
    document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
  }

  const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

  const copyButton = (label, text) => `<button class="v" data-copy="${escapeHtml(text)}" title="Copy ${label}">${escapeHtml(text)}</button>`;
  const siteLink = (site, url, text = `Open on ${SITES[site].name} ↗`) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${text}</a>`;

  const priceName = (site, r) => (r.estimate || !priceOf(r) ? SITES[site].estimate : r.soldPrice ? 'Sold price' : 'List price');

  // Key order is the order "Copy all" pastes.
  const siteValues = (r) => ({
    bed: `${r.beds ?? '—'} bed · ${r.baths ?? '—'} bath`,
    price: priceOf(r) ? dollars(priceOf(r)) : '—',
    listed: r.listPrice ? 'Yes' : 'No',
    address: r.fullAddress || r.address || '—',
    type: r.type ? prettyType(r.type) : '-',
    zoning: r.zoning || '-',
    sqft: r.sqft ? `${r.sqft.toLocaleString()} sqft` : '—',
    link: r.link,
  });

  const TABLE_ROWS = [['price', 'Estimate'], ['bed', 'Bed / Bath'], ['listed', 'Listed'], ['type', 'Type'], ['zoning', 'Zoning'], ['sqft', 'Sqft'], ['link', 'Link'], ['address', 'Address']];

  function priceExtremes(results) {
    const price = (s) => priceOf(results[s]);
    const priced = Object.keys(results).filter(price);
    const only = (value) => { const hits = priced.filter((s) => price(s) === value); return hits.length === 1 ? hits[0] : null; };
    const top = only(Math.max(...priced.map(price)));
    return { top, low: top && priced.length > 1 ? only(Math.min(...priced.map(price))) : null };
  }

  function statusHtml(site, r) {
    const badge = (text, cls = '') => `<span class="badge ${cls}">${text}</span>`;
    if (!r) return `${badge('Searching')}<div class="skel"></div><div class="skel"></div>`;
    const link = r.link ? siteLink(site, r.link) : '';
    if (r.blocked) return `${badge('Check needed', 'warn')}<p class="warn">${SITES[site].name} asked for a human check. Finish it in the window that opened, then look up again.</p>${link}`;
    if (r.error) return `${badge('Error', 'warn')}<p class="warn">${escapeHtml(r.error)}</p>${link}`;
    return `${badge('No match')}<p>No exact match for this address.</p>${link}`;
  }

  function valueCell(site, r, [key, label], tint, span) {
    const value = siteValues(r)[key];
    if (key === 'link') {
      return `<td>${siteLink(site, value, 'Open ↗')}<button class="copy" data-copy="${escapeHtml(value)}" title="Copy Link" aria-label="Copy ${SITES[site].name} link">${ICON}</button></td>`;
    }
    if (key !== 'price') return `<td${span}>${copyButton(label, value)}</td>`;
    const name = priceName(site, r);
    const note = name === SITES[site].estimate ? '' : `<small>${name}</small>`;
    return `<td class="price ${tint}">${copyButton(name, value)}${note}</td>`;
  }

  function compareHtml(results) {
    const sites = Object.keys(SITES);
    const { top, low } = priceExtremes(results);
    const heads = sites.map((s) => {
      const all = hasData(results[s]) ? `<button class="pill" data-copy="${escapeHtml(Object.values(siteValues(results[s])).join('\n'))}">Copy all</button>` : '';
      return `<th scope="col" style="background:${SITES[s].brand}"><div class="site"><span>${SITES[s].name}</span>${all}</div></th>`;
    }).join('');
    const addresses = new Set(sites.map((s) => hasData(results[s]) && (results[s].fullAddress || results[s].address)));
    const rows = TABLE_ROWS.map((field, n) => {
      const [key, label] = field;
      const same = key === 'address' && sites.every((s) => hasData(results[s])) && addresses.size === 1;
      const cells = (same ? sites.slice(0, 1) : sites).map((s) => {
        const r = results[s];
        if (!hasData(r)) return n ? '' : `<td class="state" rowspan="${TABLE_ROWS.length}">${statusHtml(s, r)}</td>`;
        return valueCell(s, r, field, s === top ? 'hi' : s === low ? 'lo' : '', same ? ` colspan="${sites.length}"` : '');
      }).join('');
      return `<tr><th scope="row">${label}</th>${cells}</tr>`;
    }).join('');
    return `<div class="card"><table><colgroup><col class="k">${sites.map(() => '<col>').join('')}</colgroup>
      <thead><tr><th class="k"></th>${heads}</tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  function leadHtml(l) {
    if (!l || !(l.owner || l.phone)) return '';
    const campaign = l.campaign ? ` · ${escapeHtml(l.campaign)}` : '';
    return `<div class="card lead">${copyButton('Owner', l.owner || '—')}<span>${copyButton('Phone', l.phone || '—')}${campaign}</span></div>`;
  }

  const store = campStore(async (name) => {
    const auth = await session();
    if (!auth) return null;
    const tooLate = new Promise((_, reject) => setTimeout(reject, 20000)); // Apps Script can hang
    return Promise.race([authRequest(auth.id, { camp: name }).then((r) => r.camp), tooLate]);
  }, Date.now, () => draw());

  let last = null;
  let shownLead;
  const leadKey = (state) => JSON.stringify([state.address, state.lead?.owner, state.lead?.phone, state.lead?.campaign].map((v) => v || ''));

  function draw() {
    const campaign = last.lead?.campaign;
    const camp = campaign ? store.get(campaign) : undefined;
    const verdict = judge({ campaign, camp, results: last.results, running: last.running, address: last.address, asking: asking.value });
    priceBox.dataset.status = verdict.status;
    $('#verdict').innerHTML = verdictHtml(verdict);
    const noLookup = last.autoOff ? 'The lead changed and auto lookup is off.'
      : last.loggedOut ? 'This lead arrived while you were logged out.' : 'No price lookup: this lead has no house number or ZIP.';
    $('#compare').innerHTML = last.address ? compareHtml(last.results) : `<div class="msg">${noLookup}</div>`;
    $('#guide').innerHTML = campaign && !camp ? '<div class="card"><div class="skel"></div></div>' : guideHtml(camp, verdict.broken);
    $('#lead').innerHTML = leadHtml(last.lead);
    // Disabled while searching, so the form never opens before the higher value is in.
    fillBtn.disabled = !!last.running || !(last.address || last.lead);
  }

  function loadCamp() {
    if (last?.lead?.campaign) store.load(last.lead.campaign);
  }

  function render(state) {
    if (!state) return;
    last = state;
    if (leadKey(state) !== shownLead) { // a price typed for one lead must never judge the next
      shownLead = leadKey(state);
      asking.value = '';
      body.scrollTop = 0;
    }
    if (document.activeElement !== input) input.value = state.address;
    btn.disabled = !!state.running;
    btn.textContent = state.running ? 'Searching' : 'Look up';
    priceBox.hidden = false;
    draw();
    loadCamp();
  }

  asking.addEventListener('input', () => last && draw());

  fillBtn.addEventListener('click', async () => {
    if (!last) return;
    const { auth } = await chrome.storage.local.get('auth');
    chrome.tabs.create({ url: leadFormUrl({ ...last, agent: auth?.name }) });
  });

  body.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-copy]');
    if (!b) return;
    await copyText(b.dataset.copy);
    const old = b.innerHTML;
    b.classList.add('done');
    if (b.classList.contains('pill')) b.innerHTML = 'Copied';
    else if (b.classList.contains('copy')) b.innerHTML = CHECK;
    setTimeout(() => { b.classList.remove('done'); b.innerHTML = old; }, 1200);
  });

  const loginBox = $('#login');
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#loginMsg');
    msg.textContent = '';
    try {
      const { ok, reason } = await login($('#resId').value.trim());
      if (!ok) { msg.textContent = reason === 'in use' ? 'This RES-ID is already logged in on another profile or PC.' : 'RES-ID not allowed.'; return; }
      loginBox.hidden = true;
    } catch { msg.textContent = 'Could not reach the server. Try again.'; }
  });
  session().then((auth) => { loginBox.hidden = !!auth; });

  const autoBox = $('#auto');
  autoOn().then((on) => { autoBox.checked = on; });
  autoBox.addEventListener('change', () => chrome.storage.local.set({ auto: autoBox.checked }));

  chrome.storage.local.get('last').then(({ last }) => render(last));
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.last) render(ch.last.newValue);
    if (ch.auth && !ch.auth.newValue) loginBox.hidden = false; // logged out because another profile took the ID
    if (ch.auth?.newValue) loadCamp(); // the camp could not load while logged out
  });
  input.focus();
}
