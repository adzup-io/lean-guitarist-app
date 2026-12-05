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
   - an order refunded in full owns nothing; a part refund keeps the order (and is listed);
   - the club is not a product here: club access stays club_until;
   - a Same Day Guitarist order also gives Core Chord Formula: GHL tagged every such buyer "ccf
     sale" and opened the course to them, and C0 never takes away access a buyer has today;
   - a buyer whose app email differs from the order's email (a typo fixed in GHL) owns what the
     order's email owns: c0AddSameBuyer, with the pairs kept in the n8n node, never in this
     public repository. */

// ---- shared (pasted into n8n) ----
const C0_ALIASES = new Map([['ccf', 'core-chord-formula'], ['ccf - core chord formula', 'core-chord-formula']]);
const C0_NOT_PRODUCTS = new Set(['lean-guitarist-club']);
const C0_ALSO_GIVES = new Map([['same-day-guitarist', ['core-chord-formula']]]);
function c0ProductKey(part) {
  // only a bracket holding a price or price code is dropped ("($9FE)"); other brackets are part of the name
  let p = String(part || '').toLowerCase().replace(/\(\s*(?:us|a)?\$[^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  // a price needs a marker: "@ 47", "@ $12", "$34", "us$31.50", "47 usd". A bare number is part of
  // the name ("Guitar Level 2" stays guitar-level-2).
  p = p.replace(/\s*(?:@\s*(?:us|a)?\$?\s*\d+(?:\.\d+)?|(?:us|a)?\$\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:usd|aud))\s*(?:usd|aud)?$/, '').trim();
  if (C0_ALIASES.has(p)) return C0_ALIASES.get(p);
  const key = p.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return key || null;
}
function c0ProductKeys(name) {
  const keys = [];
  for (const part of String(name || '').split('+')) {
    const k = c0ProductKey(part);
    if (!k || C0_NOT_PRODUCTS.has(k)) continue;
    for (const x of [k, ...(C0_ALSO_GIVES.get(k) || [])]) if (!keys.includes(x)) keys.push(x);
  }
  return keys;
}
/* events: [{ email, kind: 'Purchase' | 'Refund', product, amount, order }]
   returns { owned: Map(email -> sorted keys), refunded: [{email, order, keys}], partial: [...] } */
function c0OwnedProducts(events) {
  const refundsByOrder = new Map();
  for (const e of events) {
    if (e.kind !== 'Refund' || !e.order) continue;
    refundsByOrder.set(e.order, (refundsByOrder.get(e.order) || 0) + Math.abs(Number(e.amount) || 0));
  }
  const owned = new Map(), refunded = [], partial = [];
  for (const e of events) {
    if (e.kind !== 'Purchase') continue;
    const email = String(e.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) continue;
    const keys = c0ProductKeys(e.product);
    const back = e.order ? (refundsByOrder.get(e.order) || 0) : 0;
    const paid = Math.abs(Number(e.amount) || 0);
    if (back > 0 && back + 0.005 >= paid) { refunded.push({ email, order: e.order, keys }); continue; }
    if (back > 0) partial.push({ email, order: e.order, keys, paid, back });
    if (!owned.has(email)) owned.set(email, new Set());
    for (const k of keys) owned.get(email).add(k);
  }
  const out = new Map();
  for (const [email, set] of owned) out.set(email, [...set].sort());
  return { owned: out, refunded, partial };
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
// ---- shared end ----

if (typeof module !== 'undefined') module.exports = { c0ProductKey, c0ProductKeys, c0OwnedProducts, c0AddSameBuyer, c0OrderId };
