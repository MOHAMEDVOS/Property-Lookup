// The only API called is Redfin's own search box, from redfin.com.

function parseAddress(text) {
  const s = String(text || '').toLowerCase();
  const lead = s.match(/^\s*(\d+[a-z]?)\b/);
  const rest = lead ? s.slice(lead[0].length) : s; // house numbers can be 5 digits too
  const zips = rest.match(/\b\d{5}\b/g);
  return { num: lead ? lead[1] : null, zip: zips ? zips[zips.length - 1] : null };
}

// shortcut: other spellings ("MLK" / "Martin Luther King", "1st" / "First") read as no match, never as a wrong house.
function streetName(text) {
  const street = String(text || '').toLowerCase().replace(/^\s*\d+[a-z]?\b/, '').split(',')[0];
  const words = street.match(/[a-z0-9]+/g) || [];
  const dirs = { north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne', northwest: 'nw', southeast: 'se', southwest: 'sw' };
  const isDir = (w) => /^([nsew]|[ns][ew])$/.test(dirs[w] || w);
  if (words.length > 1 && isDir(words[0]) && !/^(st|street|ave|avenue|rd|road|dr|drive|blvd|ln|lane|ct|court)$/.test(words[1])) words.shift();
  let i = 0;
  while (/^(county|road|rd|cr|fm|rm|farm|ranch|to|market|hwy|highway|state|route|rr|us|sh)$/.test(words[i])) i++;
  if (i && /^\d+$/.test(words[i])) return words[i];
  const first = words[0] || '';
  return dirs[first] || { st: 'saint', mt: 'mount', ft: 'fort' }[first] || first;
}

function addressMatches(wanted, found) {
  const a = parseAddress(wanted), b = parseAddress(found);
  if (!a.num || !b.num || a.num !== b.num) return false;
  if (a.zip && b.zip && a.zip !== b.zip) return false;
  return streetName(wanted) === streetName(found);
}

// Plain functions (not const) so injecting this file twice into one page doesn't throw.
function num(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'object') return num(v.value ?? v.estimate ?? v.amount);
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function addressOf(o) {
  const a = o.address;
  if (typeof a === 'string') return a;
  if (a && typeof a === 'object') {
    const street = a.streetAddress ?? a.line ?? a.street ?? '';
    const zip = a.zipcode ?? a.postalCode ?? a.postal_code ?? a.zip ?? '';
    return `${street} ${zip}`.trim();
  }
  return o.streetAddress ? `${o.streetAddress} ${o.zipcode ?? ''}` : o.addressStreet ? `${o.addressStreet} ${o.addressZipcode ?? ''}` : '';
}

function pick(o) {
  const beds = num(o.bedrooms ?? o.beds ?? o.numberOfBedrooms ?? o.numberOfRooms);
  const baths = num(o.bathrooms ?? o.baths ?? o.numberOfBathroomsTotal);
  if (beds == null && baths == null) return null;
  return {
    address: addressOf(o),
    listPrice: num(o.unformattedPrice ?? o.listPrice ?? o.price ?? o.offers?.price),
    estimate: num(o.zestimate ?? o.estimate),
    beds, baths,
    sqft: num(o.livingArea ?? o.sqft ?? o.floorSize),
    type: o.resoFacts?.homeType ?? o.homeType ?? (/Residence$/.test(o['@type']) ? o['@type'].replace(/Residence$/, '') : null),
    zoning: o.resoFacts?.zoning ?? o.resoFacts?.zoningDescription ?? null,
    status: o.homeStatus ?? o.status ?? o.statusText ?? null,
    url: o.hdpUrl ?? o.detailUrl ?? o.href ?? o.url ?? null,
  };
}

function findListing(roots, wanted) {
  const seen = new Set(), hits = [];
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || seen.has(v) || depth > 40 || hits.length > 200) return;
    seen.add(v);
    if (!Array.isArray(v)) { const p = pick(v); if (p) hits.push(p); }
    for (const k in v) walk(v[k], depth + 1);
  };
  roots.forEach((r) => walk(r, 0));
  return hits.find((h) => h.address && addressMatches(wanted, h.address)) || null;
}

function pageJson(doc) {
  const roots = [];
  const tryParse = (t) => { try { return JSON.parse(t); } catch { return null; } };
  const next = doc.getElementById('__NEXT_DATA__');
  if (next) {
    const d = tryParse(next.textContent);
    if (d) {
      roots.push(d);
      const cache = d?.props?.pageProps?.componentProps?.gdpClientCache; // Zillow property page
      if (typeof cache === 'string') roots.unshift(tryParse(cache));
    }
  }
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => roots.push(tryParse(s.textContent)));
  return roots.filter(Boolean);
}

function fromMeta(doc) {
  const t = doc.querySelector('meta[name="description"]')?.content || doc.querySelector('meta[property="og:description"]')?.content || '';
  const m = (re) => num((t.match(re) || [])[1]);
  const beds = m(/([\d.]+)\s*(?:beds?|bd)\b/i), baths = m(/([\d.]+)\s*(?:baths?|ba)\b/i);
  if (beds == null && baths == null) return null;
  // A "$" in an off-market description is an old sale price, not a list price.
  const listed = metaIsListed(t);
  return { beds, baths, sqft: m(/([\d,]+)\s*sq\.?\s*ft/i), listPrice: listed ? m(/\$([\d,]+)/) : null, estimate: null, status: listed ? 'FOR_SALE' : null };
}

// Redfin's meta description starts "For Sale: ..." only on listed homes.
function metaIsListed(text) { return /^\s*(for sale|pending|contingent)/i.test(text); }

function isForSale(status) {
  return /for_?\s?sale|active|pending|contingent|coming/i.test(status || '') && !/not/i.test(status || '');
}

function isBlocked(doc) {
  return /denied|robot|verification|captcha|could not be satisfied|blocked/i.test(doc.title);
}

async function extractListing(site, wanted) {
  if (isBlocked(document)) return { blocked: true };

  if (site === 'redfin' && !/\/home\/\d+/.test(location.pathname)) {
    const r = await fetch(`/stingray/do/location-autocomplete?location=${encodeURIComponent(wanted)}&v=2`);
    const body = JSON.parse((await r.text()).replace(/^\{\}&&/, ''));
    const p = body.payload || {};
    const rows = [p.exactMatch, ...(p.sections || []).flatMap((s) => s.rows || [])].filter(Boolean);
    const row = rows.find((x) => x.url && addressMatches(wanted, `${x.name || ''} ${x.subName || ''}`)) || rows.find((x) => x.url && /\/home\//.test(x.url));
    return row ? { follow: new URL(row.url, location.origin).href } : { noMatch: true };
  }

  const roots = pageJson(document);
  const hit = findListing(roots, wanted);
  if (hit) {
    const onDetail = /homedetails|\/home\/\d+/.test(location.pathname);
    if (!onDetail && hit.url) return { follow: new URL(hit.url, location.origin).href };
    if (site === 'redfin') {
      // Redfin keeps price and estimate outside its JSON-LD (checked live 2026-11-16).
      const text = document.body?.innerText || '';
      const meta = document.querySelector('meta[name="description"]')?.content || '';
      hit.status = metaIsListed(meta) ? 'FOR_SALE' : 'NOT_FOR_SALE';
      if (hit.status === 'FOR_SALE') hit.listPrice ??= num((document.querySelector('[data-rf-test-id="abp-price"]')?.innerText.match(/\$[\d,]+/) || [])[0]);
      // Redfin prints the value above its label; it is more specific than the JSON-LD type.
      hit.type = (text.match(/([^\n]{2,40})\n\s*Property Type\b/i) || [])[1]?.trim() || hit.type;
      hit.zoning ??= (text.match(/Zoning(?: Description| Code)?\s*[:\n]\s*([^\n]{1,60})/i) || [])[1]?.trim().match(/^(?=.*\d).+$/)?.[0] || null; // real codes have a digit (SF-3); "Beds" is a stray label
      hit.estimate ??= num((text.match(/Redfin Estimate(?: for[^\n]*)?\n\s*\$([\d,]+)/) || [])[1]);
      // Closed homes show the sold price where the estimate would be.
      const sold = num((text.match(/(?:^|\n)[^\w\n]*(?:Closed|Sold)\s*\n\s*\$([\d,]+)/) || [])[1]);
      if (sold && !/Redfin Estimate/.test(text)) { hit.soldPrice = sold; hit.estimate = null; }
    }
    // On off-market homes Zillow puts the Zestimate in "price".
    if (!isForSale(hit.status)) hit.listPrice = null;
    // Page titles on both sites start with the full address.
    const titleAddr = document.title.split('|')[0].trim();
    if (addressMatches(wanted, titleAddr)) hit.fullAddress = titleAddr;
    return { ...hit, url: location.href };
  }

  const titleMatches = addressMatches(wanted, document.title.replace(/\s*[|-].*$/, '')) ||
    addressMatches(wanted, (document.title.match(/^[^|]*/) || [''])[0]);
  const meta = titleMatches ? fromMeta(document) : null;
  if (meta) return { ...meta, address: document.title, url: location.href };

  return { noMatch: true };
}
