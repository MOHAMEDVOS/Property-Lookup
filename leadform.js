let leadFormUrl;

{
  // Re-adding a question to this Google Form changes its id (checked live 2026-12-01).
  const LEAD_FORM = 'https://docs.google.com/forms/d/e/YOUR_FORM_ID/viewform';

  // The form wants xxx-xxx-xxxx.
  const formPhone = (raw) => {
    const d = String(raw || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : '';
  };

  leadFormUrl = ({ address, lead = {}, results, agent }) => {
    const [best = {}] = Object.values(results).sort((a, b) => priceOf(b) - priceOf(a));
    const answers = {
      1152799263: agent, // dropdown: the sheet's name must match a choice exactly
      1806903927: lead.owner,
      484676410: formPhone(lead.phone),
      817028016: address,
      994016067: lead.campaign, // dropdown: Google ignores a value that isn't a choice
      141074488: priceOf(best) && dollars(priceOf(best)),
      1908361847: best.beds != null && best.baths != null && `${best.beds} bed, ${best.baths} bath`,
      1624552898: lead.dialer,
    };
    const q = new URLSearchParams({ usp: 'pp_url' });
    for (const [id, v] of Object.entries(answers)) if (v) q.set(`entry.${id}`, v);
    return `${LEAD_FORM}?${q}`;
  };
}
