let judge;

{
  const parsePrice = (text) => {
    const s = String(text || '').trim();
    if (!s) return { value: null, error: '' };
    const m = s.match(/^\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(k)?$/i);
    const value = m ? Math.round(Number(m[1].replace(/,/g, '')) * (m[2] ? 1000 : 1)) : 0;
    // A bare "190" could mean 190k or a typo: never guess.
    return value >= 1000 ? { value, error: '' } : { value: null, error: 'Type the full amount, like 190000 or 190k' };
  };

  // Keys are the "Value source" spellings in apps-script.gs.
  const SOURCES = {
    '': { sites: Object.keys(SITES), highest: true },
    'Zillow only': { sites: ['zillow'] },
    'Redfin': { sites: ['redfin'] },
    'Zillow first': { sites: ['zillow', 'redfin'] },
  };

  // Estimates only: a sold or list price is not a market value.
  const marketValue = (results, { sites, highest }) => {
    const found = sites.map((site) => ({ value: results?.[site]?.estimate, site })).filter((f) => f.value);
    if (highest) found.sort((a, b) => b.value - a.value);
    return found[0] || null;
  };

  const stateOf = (address) => {
    const hits = [...String(address || '').matchAll(/\b([a-z]{2})\.?\s+\d{5}\b/gi)];
    return hits.length ? hits[hits.length - 1][1].toUpperCase() : '';
  };

  const kindOf = (type) => {
    const t = String(type || '').toLowerCase().replace(/[_-]/g, ' ').trim();
    if (!t || /^(house|residence|residential)$/.test(t)) return ''; // the sites use these for any kind of home
    if (/single ?family/.test(t)) return 'single';
    if (/\b(lot|land)\b/.test(t)) return 'lot';
    return /commercial/.test(t) ? 'commercial' : 'other';
  };

  const homeKind = (results) => {
    const kinds = new Set(Object.values(results || {}).map((r) => kindOf(r?.type)).filter(Boolean));
    return kinds.size > 1 ? 'disagree' : [...kinds][0] || '';
  };

  // Guide cells are typed by hand.
  const plain = (s) => String(s || '').replace(/\s+/g, ' ').replace(/[‘’]/g, "'").trim().toLowerCase();
  const CLEAN_NO = ['no', 'does not accept vacant lots', "doesn't vacant lots", 'does not accept commercial', "doesn't accept commercial"];
  const cleanNo = (cell) => CLEAN_NO.includes(plain(cell).replace(/[.!,;]+$/, ''));
  const saysYes = (cell) => /^(yes|accept)/.test(plain(cell));
  const STATUS_TEXT = { none: 'No camp guide row for this camp', changed: 'Camp guide changed', error: 'Camp guide could not be loaded' };
  const UNSURE = 'Check the price rule yourself';
  const TYPE_RULES = [
    ['Vacant lots', 'lot', 'Vacant lot (camp takes none)'],
    ['Does it accept commercial?', 'commercial', 'Commercial (camp takes none)'],
  ];

  // "Below MV" is strictly lower; every other limit includes itself.
  const limitFor = (line, value, fixed) => {
    let limit = { max: value, strict: true };
    if (line?.maxOver != null) limit = { max: value + line.maxOver, strict: false };
    else if (line?.maxPct != null) limit = { max: Math.floor((value * line.maxPct) / 100), strict: false };
    return fixed != null && fixed < limit.max ? { max: fixed, strict: false } : limit;
  };
  const limitText = (l) => `${l.strict ? 'under ' : ''}${dollars(l.max)}`;
  const passes = (asking, l) => (l.strict ? asking < l.max : asking <= l.max);

  const emptyVerdict = () => ({ status: 'none', error: '', headline: '', max: '', basis: '', percent: null, problems: [], conditions: [], checks: [], broken: [], note: '' });
  const stop = (headline) => ({ ...emptyVerdict(), status: 'amber', headline });
  const broke = (verdict, header, text) => {
    verdict.problems.push(text);
    verdict.broken.push(header);
  };

  const judgeHome = (verdict, row, normal, source, value, results) => {
    const kind = homeKind(results);
    const found = Object.values(results || {});
    if (normal?.maxValue != null && value > normal.maxValue) broke(verdict, 'Notes', `Market value ${dollars(value)} is over the ${dollars(normal.maxValue)} cap`);
    if (normal?.minValue != null && value < normal.minValue) broke(verdict, 'Notes', `Market value ${dollars(value)} is under the ${dollars(normal.minValue)} minimum`);
    if (normal?.singleFamily && ['lot', 'commercial', 'other'].includes(kind)) broke(verdict, 'Notes', 'Not single family (camp takes single family only)');
    if (normal?.noListed && found.some((r) => r?.listPrice)) broke(verdict, 'Notes', 'Home is listed (camp takes no listed homes)');
    if (normal?.noListed && !found.some((r) => r?.estimate || r?.listPrice)) verdict.checks.push('Listed or not');
    // A missing site could hide a listing, a type or a higher value over the cap.
    for (const [site, { name }] of Object.entries(SITES)) {
      const r = results?.[site];
      if ((normal?.singleFamily || normal?.noListed) && !hasData(r)) verdict.checks.push(`${name}: no result`);
      else if (normal?.maxValue != null && source.highest && !r?.estimate) verdict.checks.push(`${name}: no estimate`);
    }
    let typeNeeded = !!normal?.singleFamily;
    for (const [header, wanted, text] of TYPE_RULES) {
      const cell = row[header];
      if (cleanNo(cell)) typeNeeded = true;
      if (kind !== wanted) continue;
      if (cleanNo(cell)) broke(verdict, header, text);
      else if (!saysYes(cell)) verdict.checks.push(`${header}: ${cell}`);
    }
    if (typeNeeded && (!kind || kind === 'disagree')) verdict.checks.push(kind ? 'Home type: the sites disagree' : 'Home type is unknown');
  };

  const judgePrice = (verdict, asking, value, limits) => {
    if (asking == null) return '';
    verdict.percent = Math.round((asking / value) * 1000) / 10;
    const within = limits.map((l) => passes(asking, l));
    if (within.every(Boolean)) return 'green';
    if (within.some(Boolean)) return 'amber';
    broke(verdict, 'Asking price', 'Asking price is over the limit');
    return 'red';
  };

  const conclude = (verdict, price) => {
    if (verdict.problems.length) {
      verdict.status = 'red';
      verdict.headline = `${verdict.problems.length} ${verdict.problems.length === 1 ? 'rule' : 'rules'} broken`;
    } else if (price) {
      verdict.status = price === 'green' && !verdict.checks.length ? 'green' : 'amber';
      verdict.headline = verdict.status === 'green' ? 'Price within limit' : price === 'amber' ? 'Depends on a condition' : 'Check yourself';
    }
    if (verdict.status === 'green') verdict.note = 'Not checked: motivation, closing timeline, market area, zip codes, notes';
    if (verdict.headline !== 'Check yourself') verdict.checks = verdict.checks.map((c) => `Check yourself: ${c}`);
    return verdict;
  };

  // Never green when something the verdict needs is missing, unreadable or changed.
  const judgeLead = ({ campaign, camp, results, running, address }, asking) => {
    if (!campaign) return stop('No camp for this lead');
    if (!camp) return emptyVerdict();
    if (camp.status === 'duplicate') return stop(`Check the sheet: ${camp.count} rows`);
    if (camp.status !== 'ok') return stop(STATUS_TEXT[camp.status] || STATUS_TEXT.error);
    if (running) return { ...emptyVerdict(), headline: 'Waiting for prices' };

    if (camp.rulesProblem === 'stale') return stop('Rule changed in camp guide, check manually');
    const state = stateOf(address);
    const stateMissed = !state && camp.rules.some((r) => r.state);
    if (camp.rulesProblem !== '' || stateMissed) return stop(UNSURE); // a script that says nothing is not "sound"
    const lines = camp.rules.filter((r) => !r.state || r.state === state);
    const normal = lines.find((r) => !r.when);
    if (!normal && !camp.belowMvOnly) return stop(UNSURE);
    const source = SOURCES[normal?.source || ''];
    if (!source) return stop(UNSURE);
    const market = marketValue(results, source);
    if (!market) return stop('No market value, check manually');

    const { value, site } = market;
    const base = limitFor(normal, value, normal?.maxAsk);
    const extras = lines.filter((r) => r.when).map((r) => ({ ...limitFor(r, value, normal?.maxAsk), when: r.when }));
    const verdict = emptyVerdict();
    verdict.max = limitText(base);
    verdict.basis = `${normal?.maxPct != null ? `${normal.maxPct}% of ` : ''}${SITES[site].name} ${dollars(value)}`;
    verdict.conditions = extras.map((l) => `If ${l.when}: max ${limitText(l)}`);
    judgeHome(verdict, camp.row, normal, source, value, results);
    return conclude(verdict, judgePrice(verdict, asking, value, [base, ...extras]));
  };

  judge = (lead) => {
    const price = parsePrice(lead.asking);
    const verdict = judgeLead(lead, price.value);
    if (price.error && verdict.status !== 'red') verdict.status = 'amber';
    return { ...verdict, error: price.error };
  };
}
