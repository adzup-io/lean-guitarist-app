/* C2: the lesson cards the app copies (docs/002-ccf-course-in-app.md, sections 3 and 4).
   The master copy of the logic in the n8n job "LEA112 | App - lesson library from Baserow
   (every 30 min)" (X4nhFUO5j057yowI), node "Make the lesson list". The block between the two
   "---- shared" lines is pasted into that node unchanged, followed by the node's own lines (below);
   tests/c2-cards.test.js tests it.

   Source: Baserow table 876 (Lean Guitarist lesson cards), Brand LEA112. The job now reads every
   LEA112 card and decides here which are copied:
   - Course "G4 Senior Level 1": the club library, copied as before (no product);
   - Course "Core Chord Formula", "Finger Autopilot" or "Rhythm Range System": a product lesson. Its
     product key is the name in lower case with dashes (the same key as access.product_keys, C0);
   - any other Course (or none): not copied. A new product is added to C2_PRODUCTS on purpose.
   A product card also carries its Module, its words (the portal's HTML reduced to safe markup:
   paragraphs, headings, lists, bold, italic, links; the portal's embedded video, styles and scripts
   dropped, the app plays the lesson from Bunny), and, for the Bonus Vault card, its downloads
   (storage paths) and outside links, with no words (they link to public copies of the files). The database checks every one of these again. */

// ---- shared (pasted into n8n) ----
const C2_CLUB_COURSE = 'G4 Senior Level 1';
const C2_PRODUCTS = ['Core Chord Formula', 'Finger Autopilot', 'Rhythm Range System'];
const c2Key = name => String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/* the product key of a card's Course; null = the club library; undefined = not copied */
function c2Product(course) {
  const c = String(course || '').trim();
  if (c === C2_CLUB_COURSE) return null;
  const hit = C2_PRODUCTS.find(p => p.toLowerCase() === c.toLowerCase());
  return hit ? c2Key(hit) : undefined;
}
const C2_TAGS = new Set(['p', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'em', 'b', 'i', 'br', 'hr', 'a']);
/* The portal's lesson words as safe markup (a whitelist, no attributes but a link's address). */
function c2Words(html) {
  let s = String(html == null ? '' : html);
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|style|iframe|object|embed|svg|form|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<\/?(script|style|iframe|object|embed|svg|form|link|meta|img|input|button|template|noscript|video|audio|source)\b[^>]*>/gi, '');
  s = s.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (m, close, tag, attrs) => {
    tag = tag.toLowerCase();
    if (!C2_TAGS.has(tag)) return ''; /* div, span, section ...: the words stay, the wrapper goes */
    if (close) return (tag === 'br' || tag === 'hr') ? '' : '</' + tag + '>';
    if (tag === 'a') {
      const mm = String(attrs).match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const href = mm ? String(mm[1] != null ? mm[1] : mm[2]).replace(/&amp;/g, '&').trim() : '';
      if (/^(https:\/\/|mailto:)[^\s"'<>`]+$/i.test(href)) return '<a href="' + href.replace(/&/g, '&amp;') + '" target="_blank" rel="noopener noreferrer">';
      return '<a>';
    }
    return '<' + tag + '>';
  });
  s = s.replace(/(\son[a-z]+\s*)=/gi, '$1&#61;'); /* plain text that only looks like an event handler stays text */
  s = s.replace(/javascript:/gi, 'javascript&#58;');
  s = s.replace(/<p>\s*<\/p>/g, '').replace(/\s*\n\s*/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
  return s.length > 60000 ? s.slice(0, 60000) : (s || null);
}
/* The Downloads field: one storage path a line ("printables/core-chord-formula/x.pdf"); a line
   "LINK (not stored): https://... (Title)" is an outside link. */
function c2Downloads(text) {
  const files = [], links = [];
  for (const line of String(text == null ? '' : text).split(/\r?\n/)) {
    const l = line.trim();
    if (!l) continue;
    const f = l.match(/^printables\/([A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\.pdf)$/i);
    if (f) { files.push('printables/' + f[1]); continue; }
    const u = l.match(/^LINK\b[^:]*:\s*(https:\/\/[^\s)]+)\s*(?:\(([^)]+)\))?/i);
    if (u) links.push({ title: (u[2] || 'Open the link').trim(), url: u[1] });
  }
  return { files, links };
}
const c2Val = v => Array.isArray(v) ? v.map(x => (x && (x.value ?? x.name)) ?? x) : (v && typeof v === 'object' ? (v.value ?? v.name ?? null) : (v ?? null));
const c2One = v => { const x = c2Val(v); return Array.isArray(x) ? (x[0] ?? null) : x; };
const c2Txt = v => { const x = c2Val(v); const s = Array.isArray(x) ? x.join(', ') : (x == null ? '' : String(x)); return s.trim() || null; };
/* Baserow rows (results of table 876) -> {rows for public.lessons_sync, skipped: how many cards are not copied} */
function c2Cards(results) {
  const rows = []; let skipped = 0;
  for (const r of (results || [])) {
    if (String(c2One(r.Brand) || '') !== 'LEA112') continue;
    const product = c2Product(c2One(r.Course));
    if (product === undefined) { skipped++; continue; }
    const tools = c2Val(r['App tools']);
    const row = {
      id: r.id,
      order: r.Order == null ? null : Number(r.Order),
      title: c2Txt(r['Lesson title']),
      exercises: c2Txt(r.Exercises),
      seconds: r['Length (seconds)'] == null ? null : Math.round(Number(r['Length (seconds)'])),
      summary: c2Txt(r['What it teaches']),
      chords: c2Txt(r.Chords),
      skill_level: c2Txt(r['Skill level']),
      app_tools: Array.isArray(tools) ? tools.map(String) : (tools ? [String(tools)] : []),
      practice_tool: c2Txt(r['Practice tool']),
      practice_setting: c2Txt(r['Practice setting']),
      practice_bpm: r['Practice tempo (bpm)'] == null || r['Practice tempo (bpm)'] === '' ? null : Math.round(Number(r['Practice tempo (bpm)'])),
      book_pages: c2Txt(r['Book pages']),
      status: c2Txt(r.Status),
      video_id: c2Txt(r['Bunny video id']),
      link: c2Txt(r['Bunny link']), /* gives the video's Bunny library */
      shelf: 'course',
      songs: c2Txt(r['Songs named']) /* read only to hold a lesson naming Knockin' on Heaven's Door; not stored */
    };
    if (product) {
      const d = c2Downloads(r.Downloads);
      const module = c2Txt(r.Module);
      /* the Bonus Vault card's portal words point at public copies of the files: the app shows its own protected downloads instead */
      const words = /^bonus vault$/i.test(module || '') ? null : c2Words(r['Lesson words (portal)']);
      Object.assign(row, { product, module, words, downloads: d.files, links: d.links });
    }
    rows.push(row);
  }
  return { rows, skipped };
}
/* Two club lessons are held out of the library: exercises 121 to 123 and exercise 127A (Cliff, 29 Nov
   and 1 Dec 2026; adzup-framework LEA112_LGC_Product_Info.md, "Rights"). Added 23 Dec 2026: held by
   exercise, so every copy of a card is held, not only the rows listed in private.lesson_holds. A held
   card is sent as "Held": lessons_sync publishes a club card only when it is "Hosted", so it leaves the
   library and members' progress is kept. */
const C2_HELD_EXERCISES = ['121 to 123', '127a'];
function c2HoldLessons(rows) {
  for (const row of rows) {
    const ex = String(row.exercises || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!row.product && row.status === 'Hosted' && C2_HELD_EXERCISES.includes(ex)) row.status = 'Held';
  }
  return rows;
}
/* One of each club lesson. Many club lessons have two cards. When two or more club cards are "Hosted" with
   the same title, exercises and order, the lowest row number is shown and the others are sent as "Held", so
   each lesson shows once. If the first stops being "Hosted", the next one shows; if the database holds the
   first (private.lesson_holds), the lesson is not shown at all. Added 23 Dec 2026, after members' progress on
   the second cards was joined to the first. */
function c2OneOfEach(rows) {
  const first = new Set();
  const key = r => [r.title, r.exercises, r.order].map(x => String(x ?? '').trim().toLowerCase().replace(/\s+/g, ' ')).join('|');
  const club = rows.filter(r => !r.product && r.status === 'Hosted').sort((a, b) => a.id - b.id);
  for (const r of club) { const k = key(r); if (first.has(k)) r.status = 'Held'; else first.add(k); }
  return rows;
}
// ---- shared end ----

/* The node's own lines, after the shared block (its comments left out):
   const read = [];
   for (const it of $('Read lesson cards').all()) for (const r of (it.json.results || [])) read.push(r);
   const unknown = read.filter(r => String(c2One(r.Brand) || '') === 'LEA112' && c2Product(c2One(r.Course)) === undefined).map(r => r.id);
   if (unknown.length) throw new Error('Lesson cards with a Course that is neither "' + C2_CLUB_COURSE + '" nor ' + C2_PRODUCTS.join(', ') + ' (Baserow table 876 rows ' + unknown.join(', ') + '). Fix the Course, or add the product to C2_PRODUCTS; nothing was written.');
   const made = c2Cards(read);
   const rows = c2OneOfEach(c2HoldLessons(made.rows));
   const products = rows.filter(r => r.product).length;
   if (rows.length < 10) throw new Error('Only ' + rows.length + ' Lean Guitarist lesson cards read from Baserow table 876 (' + read.length + ' rows). Expected 10 or more, so nothing was written.');
   return [{ json: { p_rows: rows, cards: rows.length, read: read.length, products } }];
*/

if (typeof module !== 'undefined') module.exports = { c2Product, c2Words, c2Downloads, c2Cards, c2HoldLessons, c2OneOfEach, c2Key, C2_PRODUCTS, C2_CLUB_COURSE };
