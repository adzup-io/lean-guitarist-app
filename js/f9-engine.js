/* F9: coach notes after every exercise, and "what your coach has seen improve".
   The rules only: no page, no storage, no network. js/f9.js is the screen part.
   Plan: docs/004-f9-coach-notes-plan.md. Tests: node tests/f9-rules.test.js

   How a note is made:
   1. An exercise saves its numbers with msAdd (js/drill.js). F9 turns that entry and
      the player's earlier entries into FACTS: numbers and fixed codes only.
   2. The facts go to the n8n job (tools/n8n/f9-coach-note.json), which asks an AI model
      through Kie for one short note and checks the answer with f9NoteOk.
   3. When there is no answer in time, or the answer breaks a wording rule, the app
      shows f9RuleNote: a note written by the rules below from the same facts.

   ONLY NUMBERS ARE SENT. f9PayloadOk is the gate, on the phone before sending and
   again in n8n: a fixed list of keys per kind of exercise, every value a whole number
   in a set range, the label one of a fixed list of chord pairs or a chord name. No
   sound, no name, no email, no free text.

   The block between the two "---- shared" lines is pasted unchanged into the n8n node
   "Check the numbers" and "Check the note"; tests/f9-rules.test.js fails when the copy
   in tools/n8n/f9-coach-note.json differs from this file. */

// ---- shared (pasted into n8n) ----
const F9_V = 1;
const F9_PAIRS = ['G-C', 'G-D', 'C-D', 'G-Em', 'C-Em', 'D-Em'];
const F9_CHORD = /^[A-G][#b]?(?:m|maj|min|sus|dim|aug|add|[0-9]|[#b]){0,5}$/;
const F9_STRINGS = ['low E', 'A', 'D', 'G', 'B', 'high E'];
/* per kind: key -> [lowest, highest] (whole numbers), or a list of allowed codes */
const F9_KEYS = {
  drill: { v: [0, 400], ear: [0, 1], n: [0, 5000], prev: [0, 400], best: [0, 400], avg: [0, 400] },
  chordcheck: { strings: [1, 6], rings: [0, 6], muted: [0, 6], wrong: [0, 6], missed: [0, 6], weak: [1, 6],
    n: [0, 5000], prev: [0, 6], best: [0, 6], clean5: [0, 5], of5: [0, 5] },
  strum: { on: [0, 5000], of: [1, 5000], early: [0, 5000], late: [0, 5000], missed: [0, 5000], bpm: [20, 300],
    n: [0, 5000], prev: [0, 100], best: [0, 100], pct: [0, 100] },
};
const F9_NEEDS = { drill: ['v', 'n'], chordcheck: ['strings', 'rings', 'n'], strum: ['on', 'of', 'pct', 'n'] };
function f9Int(x, lo, hi) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x && x >= lo && x <= hi; }
function f9LabelOk(kind, l) {
  if (kind === 'drill') return F9_PAIRS.indexOf(l) >= 0;
  if (kind === 'chordcheck') return typeof l === 'string' && l.length <= 7 && F9_CHORD.test(l);
  if (kind === 'strum') return l === '';
  return false;
}
/* The gate. payload: { v, id, k, l, f }. Returns '' when it may be sent, else the reason. */
function f9PayloadOk(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  const top = Object.keys(p).sort().join(',');
  if (top !== 'f,id,k,l,v') return 'keys: ' + top;
  if (p.v !== F9_V) return 'version';
  if (typeof p.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.id)) return 'id';
  const keys = F9_KEYS[p.k];
  if (!keys) return 'kind';
  if (!f9LabelOk(p.k, p.l)) return 'label';
  if (!p.f || typeof p.f !== 'object' || Array.isArray(p.f)) return 'facts';
  for (const key of Object.keys(p.f)) {
    const r = keys[key];
    if (!r) return 'unknown key ' + String(key).slice(0, 20);
    if (!f9Int(p.f[key], r[0], r[1])) return 'value of ' + key;
  }
  for (const key of F9_NEEDS[p.k]) if (!(key in p.f)) return 'missing ' + key;
  if (p.k === 'chordcheck' && p.f.rings > p.f.strings) return 'rings above strings';
  if (p.k === 'strum' && p.f.on > p.f.of) return 'on above of';
  if (JSON.stringify(p).length > 600) return 'too long';
  return '';
}
/* Every number a note may mention: the facts, and the gaps between today and before. */
function f9Allowed(p) {
  const f = p.f, out = {};
  const add = x => { if (typeof x === 'number' && isFinite(x)) out[String(Math.abs(Math.round(x)))] = 1; };
  Object.keys(f).forEach(k => add(f[k]));
  if (p.k === 'drill') { add(f.v - (f.best == null ? f.v : f.best)); add(f.v - (f.prev == null ? f.v : f.prev)); add(f.v - (f.avg == null ? f.v : f.avg)); add(60); }
  if (p.k === 'chordcheck') { add(f.strings - f.rings); add(f.rings - (f.prev == null ? f.rings : f.prev)); }
  if (p.k === 'strum') { add(f.of - f.on); add(f.pct - (f.best == null ? f.pct : f.best)); add(f.pct - (f.prev == null ? f.pct : f.prev)); }
  add(1);
  return out;
}
const F9_BANNED = /\b(guarantee[ds]?|promise[ds]?|cure[ds]?|injur\w*|pain\w*|doctor|medical|therap\w*|refund\w*|buy|price[ds]?|subscri\w*|upgrade[ds]?|discount\w*|club|artificial|language model|chatbot|as an ai|i heard|i listened|recording)\b/i;
/* Words that say today went better than last time. A note may not use one when the facts show
   today's figure below the last one (drill: v under prev; chord check: rings under prev; strum:
   pct under prev). A level score is not "below", so the words are allowed there. */
const F9_UPWORDS = /\b(progress\w*|improv\w*|better|up|gain\w*|climb\w*|higher|rose|risen|ris(?:e|es|ing)|increas\w*|jump\w*|new (?:best|high|mark)|best yet|more than (?:last time|before|your last))\b/i;
const F9_UPSAFE = /\b(keep (?:it |that |this )?up|warm(?:ed|ing)? up|give up|up[- ]?(?:strum|stroke)s?|down[- ](?:and[- ])?up|up[- ]and[- ]down)\b/gi; /* "up" that says nothing about the score */
function f9Down(p) {
  const f = (p && p.f) || {}, today = p.k === 'drill' ? f.v : p.k === 'chordcheck' ? f.rings : p.k === 'strum' ? f.pct : null;
  return typeof today === 'number' && typeof f.prev === 'number' && today < f.prev;
}
/* Numbers written as words, from three up, read as digits, so they are checked like the others.
   "one" and "two" stay words: "one small thing", "the two chords". */
const F9_ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const F9_TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const F9_NUMWORD = new RegExp('\\b(?:(?:(' + F9_ONES.slice(1, 10).join('|') + ')[- ])?(hundred)|(' + F9_TENS.join('|') + ')(?:[- ](' + F9_ONES.slice(1, 10).join('|') + '))?|(' + F9_ONES.slice(3).join('|') + '))\\b', 'gi');
function f9Digits(t) {
  const at = w => w ? F9_ONES.indexOf(w.toLowerCase()) : 0;
  return t.replace(F9_NUMWORD, (m, times, hundred, ten, one, small) => String(hundred ? (at(times) || 1) * 100 : small ? at(small)
    : (F9_TENS.indexOf(ten.toLowerCase()) + 2) * 10 + at(one)));
}
const F9_BESTWORDS = /\b(?:new (?:personal |all[- ]time )?(?:best|high|mark|record)|best (?:yet|ever))\b/i;
const F9_PRESS = /\b(press\w*|push\w*|squeez\w*|firm\w*|harder)\b/i;
/* The wording rules for a note written by the AI model. Returns '' when it may be
   shown, else the rule it broke. */
function f9NoteOk(text, p) {
  if (typeof text !== 'string') return 'not text';
  const t = text.trim();
  if (t.length < 20 || t.length > 280) return 'length ' + t.length;
  if (/[\r\n\t]/.test(t)) return 'line break';
  if (/[<>{}\[\]*_#`|\\~^]/.test(t)) return 'markup';
  if (/https?:|www\.|\.com\b|@/i.test(t)) return 'link or address';
  if (/[$€£]|\bUS\b|\bAUD\b|\bUSD\b/.test(t)) return 'money';
  if (/[?]/.test(t)) return 'a question';
  if (/[^\x20-\x7E\u2019\u2014\u2013\u2194]/.test(t)) return 'a character outside plain text';
  if (F9_BANNED.test(t)) return 'a banned word';
  const sentences = t.split(/[.!]+(?:\s|$)/).filter(s => s.trim()).length;
  if (sentences < 1 || sentences > 3) return sentences + ' sentences';
  const ok = f9Allowed(p), said = /\d/.test(p.l) ? t.split(p.l).join(' ') : t, /* the 7 in "G7" is a name, not a score */
    nums = f9Digits(said).match(/\d+(?:\.\d+)?/g) || [];
  for (const n of nums) if (!ok[String(Math.round(Number(n)))]) return 'a number that is not in the facts: ' + n;
  if (!nums.length) return 'no number from the facts';
  if (f9Down(p) && F9_UPWORDS.test(t.replace(F9_UPSAFE, ''))) return 'says better when today is below last time';
  /* a claimed best needs today above the best before it; and the string that fails may be one that rings open, so no note says to press it */
  const f = p.f || {}, today = p.k === 'drill' ? f.v : p.k === 'chordcheck' ? f.rings : f.pct;
  if (F9_BESTWORDS.test(t) && typeof f.best === 'number' && !(today > f.best)) return 'claims a new best that is not one';
  if (p.k === 'chordcheck' && F9_PRESS.test(t)) return 'says to press a string that may ring open';
  return '';
}
// ---- shared (end) ----

/* ============ FROM A SAVED MEASUREMENT TO THE FACTS ============ */
/* Entries are the app's measurement entries (js/drill.js): {id, d, k, l, n, t, at}. */
function f9Sort(a) { return a.slice().sort((x, y) => String(x.at || x.d).localeCompare(String(y.at || y.d))); }
function f9AddDays(ymd, n) { const p = String(ymd).split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2]) + n * 86400000).toISOString().slice(0, 10); }
function f9Pct(on, of) { return of > 0 ? Math.round(100 * on / of) : 0; }
function f9Count(x) { return Array.isArray(x) ? x.length : (typeof x === 'number' && isFinite(x) ? Math.round(x) : 0); }
/* entry: the measurement just saved. all: every measurement the player has on this
   device (the new one may be in it; it is left out by id). Returns the payload, or
   null for a kind F9 writes no note for (tuning and takes save no numbers yet). */
function f9Payload(entry, all, today) {
  if (!entry || !entry.n || typeof entry.n !== 'object') return null;
  const day = today || entry.d, n = entry.n;
  const before = f9Sort((all || []).filter(e => e && e.id !== entry.id && e.k === entry.k && e.n && typeof e.n === 'object'));
  const f = {};
  let label = '';
  if (entry.k === 'drill') {
    if (!isFinite(n.changes)) return null;
    const s = before.filter(e => e.l === entry.l && isFinite(e.n.changes)).map(e => Math.round(e.n.changes));
    label = entry.l; f.v = Math.round(n.changes); f.ear = n.by_ear ? 1 : 0; f.n = s.length;
    if (s.length) { f.prev = s[s.length - 1]; f.best = Math.max.apply(null, s); const last = s.slice(-5); f.avg = Math.round(last.reduce((a, b) => a + b, 0) / last.length); }
  } else if (entry.k === 'chordcheck') {
    if (!isFinite(n.strings) || !isFinite(n.rings)) return null;
    const s = before.filter(e => e.l === entry.l && isFinite(e.n.strings) && isFinite(e.n.rings));
    label = entry.l; f.strings = Math.round(n.strings); f.rings = Math.round(n.rings);
    f.muted = f9Count(n.muted); f.wrong = f9Count(n.wrong); f.missed = f9Count(n.missed); f.n = s.length;
    /* the string that did not ring most often in this check and the 4 before it (1 = low E ... 6 = high E) */
    const tally = [0, 0, 0, 0, 0, 0];
    s.slice(-4).concat([entry]).forEach(e => ['muted', 'wrong', 'missed'].forEach(key => (Array.isArray(e.n[key]) ? e.n[key] : []).forEach(name => { const i = F9_STRINGS.indexOf(name); if (i >= 0) tally[i]++; })));
    const top = Math.max.apply(null, tally); if (top > 0) f.weak = tally.indexOf(top) + 1;
    if (s.length) {
      f.prev = Math.round(s[s.length - 1].n.rings); f.best = Math.max.apply(null, s.map(e => Math.round(e.n.rings)));
      const last = s.slice(-4).concat([entry]); f.of5 = last.length; f.clean5 = last.filter(e => Math.round(e.n.rings) === Math.round(e.n.strings)).length;
    }
  } else if (entry.k === 'strum') {
    /* F8's numbers (PR #16, js/f8.js flushRun): on, of, e (early), l (late), m (missed), with the tempo */
    if (!isFinite(n.on) || !isFinite(n.of) || !(n.of > 0)) return null;
    const s = before.filter(e => isFinite(e.n.on) && e.n.of > 0).map(e => f9Pct(e.n.on, e.n.of));
    f.on = Math.round(n.on); f.of = Math.round(n.of); f.pct = f9Pct(n.on, n.of);
    f.early = f9Count(n.e); f.late = f9Count(n.l); f.missed = f9Count(n.m); f.n = s.length;
    if (entry.t >= 20 && entry.t <= 300) f.bpm = Math.round(entry.t);
    if (s.length) { f.prev = s[s.length - 1]; f.best = Math.max.apply(null, s); }
  } else return null;
  const p = { v: F9_V, id: String(entry.id || ''), k: entry.k, l: label, f };
  return f9PayloadOk(p) === '' ? p : null;
}

/* ============ THE NOTE WRITTEN BY THE RULES (no AI) ============ */
function f9PairName(l) { return String(l).split('-').join(' and '); }
function f9Plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
function f9RuleNote(p) {
  if (!p || f9PayloadOk(p) !== '') return '';
  const f = p.f;
  if (p.k === 'drill') {
    const pair = f9PairName(p.l), ch = f9Plural(f.v, 'change', 'changes');
    if (!f.n) return f.v ? `${ch} between ${pair} in your first minute. That is your starting line for this pair.` : `No changes counted between ${pair} this time. Slow, clean changes count, so take the next minute slowly.`;
    if (f.v > f.best) return `${ch} between ${pair}, up ${f.v - f.best} on your best of ${f.best}. Your hands are learning this change.`;
    if (f.v === f.best) return `${ch} between ${pair}, level with your best. One more clean change next time sets a new mark.`;
    if (f.v >= f.avg) return `${ch} between ${pair} today, and your best is ${f.best}. You are holding your recent level, so keep the changes clean.`;
    return `${ch} between ${pair} today, and your best is ${f.best}. A slower minute is normal, so keep the changes clean and build the speed again.`;
  }
  if (p.k === 'chordcheck') {
    const clean = f.rings === f.strings, weak = f.weak ? F9_STRINGS[f.weak - 1] : '';
    if (clean) {
      if (f.of5 >= 3 && f.clean5 >= 2) return `All ${f.strings} strings rang on ${p.l}. That is ${f.clean5} clean checks in your last ${f.of5}.`;
      if (!f.n) return `All ${f.strings} strings rang on ${p.l} in your first check. A clean chord.`;
      return f.prev < f.rings ? `All ${f.strings} strings rang on ${p.l}, up from ${f.prev} last time. A clean chord.` : `All ${f.strings} strings rang on ${p.l} again. A clean chord.`;
    }
    const base = `${f.rings} of ${f.strings} strings rang on ${p.l}`;
    if (f.n && f.rings > f.prev) return `${base}, up from ${f.prev} last time.${weak ? ` The ${weak} string is the one to watch.` : ''}`;
    if (weak) return `${base}. The ${weak} string is the one to watch: pick it on its own and check no other finger touches it.`;
    return `${base}. Pick each string slowly and listen for the ones that do not ring.`;
  }
  if (p.k === 'strum') {
    const base = `On the beat for ${f.on} of ${f.of} strums${f.bpm ? ` at ${f.bpm} beats a minute` : ''}`;
    if (f.n && f.pct > f.best) return `${base}. That is your best timing so far.`;
    if ((f.early || 0) > (f.late || 0) && f.early > 0) return `${base}. Most of the others came early, so let the click lead you.`;
    if ((f.late || 0) > (f.early || 0) && f.late > 0) return `${base}. Most of the others came late, so keep your hand moving between strums.`;
    return `${base}. Keep your hand moving like a pendulum and the beat gets easier to find.`;
  }
  return '';
}

/* ============ WHAT YOUR COACH HAS SEEN IMPROVE ============ */
/* From every measurement the player has: one line per thing that got better between
   their first tries and their latest ones. Needs tries on at least 2 different days.
   Returns [{k, l, from, to, since, gain}], the biggest gain first, at most 5. */
function f9Mean(a) { return a.reduce((x, y) => x + y, 0) / a.length; }
function f9Improved(all) {
  const groups = {};
  f9Sort((all || []).filter(e => e && e.n && typeof e.n === 'object')).forEach(e => {
    let v = null, key = e.k + '|' + e.l;
    if (e.k === 'drill' && F9_PAIRS.indexOf(e.l) >= 0 && isFinite(e.n.changes)) v = Math.round(e.n.changes);
    else if (e.k === 'chordcheck' && isFinite(e.n.rings) && e.n.strings > 0) v = f9Pct(e.n.rings, e.n.strings);
    else if (e.k === 'strum' && isFinite(e.n.on) && e.n.of > 0) { v = f9Pct(e.n.on, e.n.of); key = 'strum|'; }
    if (v == null) return;
    (groups[key] = groups[key] || { k: e.k, l: e.k === 'strum' ? '' : e.l, pts: [] }).pts.push({ d: e.d, v });
  });
  const out = [];
  Object.keys(groups).forEach(key => {
    const g = groups[key], days = {}; g.pts.forEach(p => { days[p.d] = 1; });
    if (g.pts.length < 2 || Object.keys(days).length < 2) return;
    const span = Math.min(3, Math.floor(g.pts.length / 2));
    const from = Math.round(f9Mean(g.pts.slice(0, span).map(p => p.v))), to = Math.round(f9Mean(g.pts.slice(-span).map(p => p.v)));
    if (to <= from) return;
    out.push({ k: g.k, l: g.l, from, to, since: g.pts[0].d, gain: from > 0 ? (to - from) / from : to });
  });
  return out.sort((a, b) => b.gain - a.gain || String(a.l).localeCompare(String(b.l))).slice(0, 5);
}
const F9_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function f9DateText(ymd) { const p = String(ymd).split('-').map(Number); return p.length === 3 ? p[2] + ' ' + F9_MONTHS[p[1] - 1] : ''; }
function f9ImprovedLine(x) {
  const since = f9DateText(x.since);
  if (x.k === 'drill') return `${String(x.l).split('-').join(' \u2194 ')} changes: ${x.from} to ${x.to} a minute since ${since}.`;
  if (x.k === 'chordcheck') return `${x.l} chord: ${x.from}% to ${x.to}% of strings ringing since ${since}.`;
  return `Strum timing: ${x.from}% to ${x.to}% of strums on the beat since ${since}.`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { F9_V, F9_PAIRS, F9_STRINGS, F9_KEYS, f9PayloadOk, f9Allowed, f9NoteOk, f9Payload, f9RuleNote, f9Improved, f9ImprovedLine };
}
