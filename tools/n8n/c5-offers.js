/* C5: the offers the app shows (docs/002-ccf-course-in-app.md, feature C5).
   The master copy of the logic in the n8n job "LEA112 | App - offers from Baserow (every 30 min)",
   node "Make the offer list". The block between the two "---- shared" lines is pasted into that node
   unchanged, followed by the node's own lines (below); tests/c5-offers.test.js tests it.

   Source: Baserow Offers list (table 812). A row is copied when "In the app" is ticked, "Whose" is Ours
   and its "App key" is set. Every price comes from the row's own Price (and, for a trial, its Payment
   plan "Trial 1 for 7 days"): the row's "App button" and "App note" hold words with {price} and {trial}
   where the price goes, so no price is ever typed into the app or into this job
   (Framework/Product_Delivery/Members_Hub.md section 3). A row the job cannot fill is not copied, and
   is listed in the run's output so the gap is seen. The database checks every value again
   (docs/sql/008-c5-offers.sql). */

// ---- shared (pasted into n8n) ----
const C5_KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const C5_URL = /^https:\/\/[^\s"'<>`]+$/;
const c5Val = v => Array.isArray(v) ? v.map(x => (x && (x.value ?? x.name)) ?? x) : (v && typeof v === 'object' ? (v.value ?? v.name ?? null) : (v ?? null));
const c5Txt = v => { const x = c5Val(v); const s = Array.isArray(x) ? x.join(', ') : (x == null ? '' : String(x)); return s.trim(); };
/* 67 -> "$67", 19.5 -> "$19.50" */
function c5Money(n) {
  const x = Number(n);
  if (!isFinite(x) || x <= 0) return null;
  return '$' + (Math.round(x * 100) % 100 ? x.toFixed(2) : String(Math.round(x)));
}
/* the trial price in a Payment plan written "Trial <price> for <days> days" (Members_Hub.md section 11),
   such as "Trial 1 for 7 days | then monthly"; any other form gives no trial price */
function c5Trial(plan) {
  const m = String(plan || '').match(/\btrial\s+\$?(\d+(?:\.\d+)?)\s+for\s+\d+\s+days?\b/i);
  return m ? c5Money(m[1]) : null;
}
/* the words say this amount, and not a longer one that starts with it ("$19" is not in "$199" or "$19.50") */
function c5Says(words, amount) {
  if (!amount) return false;
  const esc = amount.replace(/[.$]/g, '\\$&');
  return new RegExp(esc + '(?![0-9]|[.,][0-9])').test(String(words || ''));
}
/* every dollar amount in the words is one of the allowed amounts (the row's price or its trial price) */
function c5OnlyThese(words, allowed) {
  const s = String(words || '');
  if (/dollar|\busd\b|＄|%|\d\s*k\b/i.test(s)) return false; /* a price written another way */
  const found = s.match(/\$\s*\d[\d,]*(?:\.\d+)?/g) || [];
  return found.every(a => allowed.indexOf(a.replace(/\s+/g, '')) >= 0);
}
/* "Get it · {price}" -> "Get it · $47"; null when a placeholder cannot be filled or one is unknown */
function c5Fill(words, price, trial) {
  const s = String(words || '').trim();
  if (!s) return '';
  let bad = false;
  const out = s.replace(/\{(\w+)\}/g, (m, k) => {
    if (k === 'price' && price) return price;
    if (k === 'trial' && trial) return trial;
    bad = true; return m;
  });
  return bad ? null : out;
}
/* a Baserow file field: the first file's address */
function c5Picture(v) {
  const f = Array.isArray(v) ? v[0] : null;
  const u = f && (f.url || (f.thumbnails && f.thumbnails.card_cover && f.thumbnails.card_cover.url));
  return u && C5_URL.test(String(u)) ? String(u) : null;
}
/* Baserow rows (results of table 812) -> {rows for public.offers_sync, skipped: [{row, why}]} */
function c5Offers(results) {
  const rows = [], skipped = [], seen = new Set();
  for (const r of (results || [])) {
    if (r['In the app'] !== true) continue;
    const why = m => skipped.push({ row: r.id, why: m });
    if (c5Txt(r.Whose) !== 'Ours') { why('not ours'); continue; }
    const key = c5Txt(r['App key']).toLowerCase();
    if (!C5_KEY.test(key)) { why('App key missing or not lower case with dashes'); continue; }
    if (seen.has(key)) { why('App key ' + key + ' used twice'); continue; }
    /* never in the app, whatever its key ("Remove Same day guitarist from the app", Cliff, 22 Dec 2026) */
    if (key === 'same-day-guitarist' || /same\s*-?\s*day\s*-?\s*guitarist/i.test(key + ' ' + c5Txt(r['App name']) + ' ' + c5Txt(r['Product name as shown']))) { why('never in the app'); continue; }
    const price = c5Money(r.Price);
    if (!price) { why('no price'); continue; }
    const currency = c5Txt(r.Currency) || 'USD';
    if (currency !== 'USD') { why('currency ' + currency); continue; }
    const trial = c5Trial(r['Payment plan']);
    const name = c5Txt(r['App name']) || c5Txt(r['Product name as shown']);
    const line = c5Txt(r['App line']);
    const button = c5Fill(r['App button'], price, trial);
    const note = c5Fill(r['App note'], price, trial);
    const checkout = c5Txt(r['App checkout']);
    if (!name || !line) { why('name or App line missing'); continue; }
    if (!button) { why('App button missing, or a {placeholder} it cannot fill'); continue; }
    if (note === null) { why('App note has a {placeholder} it cannot fill'); continue; }
    if (!C5_URL.test(checkout)) { why('App checkout missing or not https'); continue; }
    if (/[<>]/.test(name + line + button + note)) { why('markup in the words'); continue; }
    /* the offer check: the price a buyer reads on the button is the row's price (or, on a trial, the trial
       price with the row's price in the note) */
    if (!c5Says(button, price) && !(trial && c5Says(button, trial) && c5Says(note, price))) { why('the button does not say the row\'s price'); continue; }
    if (!c5OnlyThese(name + ' ' + line + ' ' + button + ' ' + (note || ''), [price, trial].filter(Boolean))) { why('the words name a dollar amount that is not the row\'s price'); continue; }
    seen.add(key);
    const order = Number(r['App order']);
    rows.push({ key, row_id: r.id, name, line, button, note: note || null, price: Number(r.Price), currency,
      checkout_url: checkout, picture_url: c5Picture(r['App picture']), sort: isFinite(order) && r['App order'] !== null && r['App order'] !== '' ? Math.round(order) : 100 });
  }
  return { rows, skipped };
}
// ---- shared end ----

/* The node's own lines, after the shared block:
   const read = [];
   for (const it of $('Read the offers').all()) for (const r of (it.json.results || [])) read.push(r);
   const { rows, skipped } = c5Offers(read);
   if (!rows.length) throw new Error('No offer with "In the app" ticked could be copied from Baserow table 812 (' + read.length + ' rows read). Nothing was written. Skipped: ' + JSON.stringify(skipped));
   return [{ json: { p_rows: rows, offers: rows.length, read: read.length, skipped } }];
*/

if (typeof module !== 'undefined') module.exports = { c5Offers, c5Money, c5Trial, c5Says, c5OnlyThese, c5Fill, c5Picture };
