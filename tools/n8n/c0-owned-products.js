/* C0: what each Lean Guitarist buyer owns (docs/002-ccf-course-in-app.md, sections 3 and 4).
   The master copy of the logic in the n8n job "LEA112 | App - buyer access list from Baserow
   (every 30 min)" (WvxWqs9KksQIG7fd), node "Make the list". The block between the two
   "---- shared" lines is pasted into that node unchanged; tests/c0-products.test.js tests it.

   Source: Baserow Events (table 858), Brand LEA112, Kind Purchase and Refund. Each purchase's
   Product is the GHL order's name, for example
   "Core Chord Formula + Rhythm Range System @ $12 + Finger Autopilot @ $32".
   Rules:
   - an order names one product per "+" part; a price at the end of a part (marked by @, $ or a
     currency) is dropped, a bare number stays part of the name;
   - the product key is the name in lower case with dashes ("Finger Autopilot" -> finger-autopilot);
   - an order refunded in full owns nothing; a part refund keeps the order (and is listed); a refund
     that cannot be matched or measured never removes anything: it is listed for a person;
   - the club is not a product here: club access stays club_until;
   - Same Day Guitarist is not a product in the app (Cliff, 22 Dec 2026: "Remove Same day guitarist
     from the app"): its order gives Core Chord Formula only, which GHL opened to every such buyer
     (tag "ccf sale"), so nobody loses the course;
   - a buyer whose app email differs from the order's email (a typo fixed in GHL) owns what the
     order's email owns: c0AddSameBuyer, with the pairs kept in the n8n node, never in this
     public repository;
   - a printable sold on its own does not open the app: the n8n node leaves out a buyer for whom
     c0PrintablesOnly is true, before the hand-given access and the club are added. */

// ---- shared (pasted into n8n) ----
const C0_ALIASES = new Map([['ccf', 'core-chord-formula'], ['ccf - core chord formula', 'core-chord-formula']]);
const C0_NOT_PRODUCTS = new Set(['lean-guitarist-club']);
const C0_GIVES_INSTEAD = new Map([['same-day-guitarist', ['core-chord-formula']]]);
const C0_NUM = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?'; // 47, 31.50, 1,299.00
const C0_PRICE_END = new RegExp('\\s*(?:@\\s*(?:us|a)?\\$?\\s*' + C0_NUM + '|(?:us|a)?\\$\\s*' + C0_NUM + '|' + C0_NUM + '\\s*(?:usd|aud))\\s*(?:usd|aud)?$');
function c0ProductKey(part) {
  // only a bracket holding a price or price code is dropped ("($9FE)", "(US$31)"): a currency mark
  // followed by a digit. Other brackets are part of the name ("($ Edition)", "(Volume 2)").
  let p = String(part || '').toLowerCase().replace(/\(\s*(?:us|a)?\$\s*\d[^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  // a price needs a marker: "@ 47", "@ $12", "$34", "us$31.50", "@ $1,299.00", "47 usd". A bare number
  // is part of the name ("Guitar Level 2" stays guitar-level-2).
  p = p.replace(C0_PRICE_END, '').trim();
  if (C0_ALIASES.has(p)) return C0_ALIASES.get(p);
  const key = p.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return key || null;
}
function c0ProductKeys(name) {
  const keys = [];
  for (const part of String(name || '').split('+')) {
    const k = c0ProductKey(part);
    if (!k || C0_NOT_PRODUCTS.has(k)) continue;
    for (const x of (C0_GIVES_INSTEAD.get(k) || [k])) if (!keys.includes(x)) keys.push(x);
  }
  return keys;
}
/* events: [{ email, kind: 'Purchase' | 'Refund', product, amount, order }]
   returns { owned: Map(email -> sorted keys), refunded, partial, unclear, unmatched }:
   refunded = orders refunded in full (own nothing); partial = part refunds (keep the order);
   unclear = a refund whose order has no usable paid or refunded amount (kept, listed for a person);
   unmatched = a refund with no order id (cannot be tied to a purchase; listed for a person). */
function c0Money(v) {
  const s = String(v == null ? '' : v).replace(/[\s,$]/g, '').replace(/^-/, '');
  return /^\d+(?:\.\d+)?$/.test(s) ? Number(s) : null;
}
function c0OwnedProducts(events) {
  const refundsByOrder = new Map(), unmatched = [];
  for (const e of events) {
    if (e.kind !== 'Refund') continue;
    if (!e.order) { unmatched.push({ email: String(e.email || '').trim().toLowerCase(), amount: e.amount }); continue; }
    const amt = c0Money(e.amount), had = refundsByOrder.has(e.order) ? refundsByOrder.get(e.order) : 0;
    refundsByOrder.set(e.order, amt === null || Number.isNaN(had) ? NaN : had + amt);
  }
  const owned = new Map(), refunded = [], partial = [], unclear = [];
  for (const e of events) {
    if (e.kind !== 'Purchase') continue;
    const email = String(e.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) continue;
    const keys = c0ProductKeys(e.product);
    if (e.order && refundsByOrder.has(e.order)) {
      const back = refundsByOrder.get(e.order), paid = c0Money(e.amount);
      if (Number.isNaN(back) || paid === null || paid <= 0) unclear.push({ email, order: e.order, keys, paid: e.amount });
      else if (back + 0.005 >= paid) { refunded.push({ email, order: e.order, keys }); continue; }
      else if (back > 0) partial.push({ email, order: e.order, keys, paid, back });
    }
    if (!owned.has(email)) owned.set(email, new Set());
    for (const k of keys) owned.get(email).add(k);
  }
  const out = new Map();
  for (const [email, set] of owned) out.set(email, [...set].sort());
  return { owned: out, refunded, partial, unclear, unmatched };
}
/* pairs: { appEmail: orderEmail }. The app email owns the union of both. Returns owned. */
function c0AddSameBuyer(owned, pairs) {
  for (const [appEmail, orderEmail] of Object.entries(pairs || {})) {
    const a = String(appEmail).trim().toLowerCase(), o = String(orderEmail).trim().toLowerCase();
    const keys = new Set([...(owned.get(a) || []), ...(owned.get(o) || [])]);
    if (keys.size) owned.set(a, [...keys].sort());
  }
  return owned;
}
/* "GHL order 6a4aa64e...; ..." or "Refund of GHL transaction ...; order 6a4b..." -> the order id */
function c0OrderId(details) {
  const m = String(details || '').match(/order ([0-9a-f]{24})/i);
  return m ? m[1].toLowerCase() : null;
}
/* The four printables. Sold on their own they give just the printable, never the app (Cliff, 25 Dec 2026:
   "a printable gives just the printable. The app comes with any course or the Club."). */
const C0_PRINTABLES = ['sore-finger-survival-kit', 'daily-practice-tracker', 'campfire-ready-checklist', 'strumming-pattern-guide', 'lg-printables'];
/* The printable's own name, or the name of its access offer ("Sore Finger Survival Kit access (buyers)"). */
function c0IsPrintable(key) {
  return C0_PRINTABLES.some(p => key === p || key === p + '-access' || key === p + '-access-buyers');
}
/* productsOwned: every purchase on the buyer's record, orders joined by ", ", refunded ones included.
   ownedKeys: what c0OwnedProducts says they own (empty when purchases could not be read).
   True only when there is at least one product and every one is a printable. A name we do not know, no name
   at all, or any course or Club payment on the record, refunded or not: false, so they keep the app as before. */
function c0PrintablesOnly(productsOwned, ownedKeys) {
  const keys = [...(ownedKeys || [])];
  for (const part of String(productsOwned || '').split(/,\s+|\+/)) { const k = c0ProductKey(part); if (k) keys.push(k); }
  return keys.length > 0 && keys.every(c0IsPrintable);
}
// ---- shared end ----

if (typeof module !== 'undefined') module.exports = { c0ProductKey, c0ProductKeys, c0OwnedProducts, c0AddSameBuyer, c0OrderId, c0PrintablesOnly };
