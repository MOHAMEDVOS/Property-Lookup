let guideHtml, verdictHtml;

{
  const WIDE = ['Required information', 'Motivation', 'Notes'];
  const list = (items) => (items.length ? `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>` : '');

  // The sheet's own words and headers, nothing relabelled.
  guideHtml = (camp, broken = []) => {
    if (camp?.status !== 'ok') return '';
    const cell = (head) => {
      const text = camp.row[head] || '';
      const shown = head === 'Notes' ? list(text.split(/\n| \/ /).map((n) => n.trim()).filter(Boolean)) : escapeHtml(text);
      return `<div class="cell${WIDE.includes(head) ? ' wide' : ''}${broken.includes(head) ? ' broken' : ''}"><small>${escapeHtml(head)}</small>${shown}</div>`;
    };
    return `<div class="card camp"><div class="camp-h"><span>camp guide</span><span class="camp-name">${escapeHtml(camp.row.Camp)}</span></div>
      <div class="grid">${Object.keys(camp.row).filter((h) => h !== 'Camp').map(cell).join('')}</div></div>`;
  };

  const line = (cls, text) => (text ? `<div class="${cls}">${escapeHtml(text)}</div>` : '');
  const row = (label, value, cls = '') => (value ? `<div class="vrow${cls}"><span class="lbl">${label}</span><span>${escapeHtml(value)}</span></div>` : '');

  verdictHtml = (v) => [
    line('head', v.error),
    row('Max price', v.max, ' max'),
    row('Based on', v.basis),
    row('Asking is', v.percent == null ? '' : `${v.percent}% of market value`),
    line('head', v.headline),
    list([...v.problems, ...v.conditions, ...v.checks]),
    line('note', v.note),
  ].join('');
}
