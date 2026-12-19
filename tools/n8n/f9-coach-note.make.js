/* F9: writes tools/n8n/f9-coach-note.json, the n8n job "LEA112 | App - coach note
   (on each exercise)" (n8n id KCqh1kWcFWG4IjPd since 18 Dec 2026: an unpublished draft, switched off,
   tested from n8n's editor that day).
   Run: node tools/n8n/f9-coach-note.make.js
   The rules block is copied from js/f9-engine.js (between its two "---- shared" lines), so the
   phone and n8n check the numbers and the note with the same code; tests/f9-rules.test.js fails
   when the JSON on disk is not what this file writes.

   Not published. Before it is (docs/004-f9-coach-notes-plan.md, "What waits"): the speed changes
   its test runs call for and the build checks every n8n change gets. The webhook path's real random ending is kept only in n8n: this repository is public, so
   the placeholder stays here. No key is in this file: the two credentials are named by their n8n
   ids, as in the jobs that already use them. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'js', 'f9-engine.js'), 'utf8');
const a = src.indexOf('// ---- shared (pasted into n8n) ----'), b = src.indexOf('// ---- shared (end) ----');
if (a < 0 || b < 0) throw new Error('shared block not found in js/f9-engine.js');
const SHARED = src.slice(a, b + '// ---- shared (end) ----'.length);

const SUPABASE = 'https://xoyatbnihfnbovnstewu.supabase.co';
const SB_CRED = { httpHeaderAuth: { id: 'j15CfxEN8NMd4qW6', name: 'LEA112 | Supabase | app accounts' } };
const KIE_CRED = { httpBearerAuth: { id: 'WBryz9tUETyY7MFG', name: 'ADZ | Kie | all ai billing' } };
/* 18 Dec 2026: Kie answered "Internal error, please try again later" to claude-haiku-5-5 on 4 test calls of 4
   (3 request shapes); claude-haiku-4-5 answered. Go back to 5-5 only after a test call shows it answering. */
const MODEL = 'claude-haiku-4-5';
const KIE_LIMIT_MS = 5000; /* 18 Dec 2026: Kie took 2.2 to 3.3 seconds on the test calls; the app's own wait is in js/f9.js */
const DAILY_CAP = 40; /* notes written by the AI model for one player in 24 hours; over it the app's own rules write the note */

const PROMPT = [
  'You are a friendly guitar coach in a practice app for adult beginners. A player has just finished one exercise.',
  'Write ONE short coach note about it from the facts below. The facts are numbers the app counted; you did not hear the player.',
  'Rules:',
  '- 1 to 3 short sentences, 280 characters at most, plain text, no line breaks, no lists, no emoji.',
  '- Use at least one number from the facts, and no number that is not in the facts or the gap between two of them.',
  '- Say what went well or what moved, then one small thing to do next. Warm and plain, never gushing.',
  '- Compare today with prev and best honestly. When today is lower than prev, say so kindly and plainly; never call a lower or equal score progress or an improvement.',
  '- When today is lower than prev (drill: v under prev; chordcheck: rings under prev; strum: pct under prev), the note must not contain any of these words: progress, improve, improved, improving, improvement, better, up, gain, higher, climb, rise, jump, "new best". A note with one of them is thrown away. Name the number and one thing to work on.',
  '- Never mention money, plans, memberships, health, pain or injury. Never promise a result. Never ask a question.',
  '- Never say you are an AI, and never say you heard or recorded anything.',
  'What the facts mean:',
  '- k "drill": the 1-minute chord-change drill. l is the chord pair. v = changes this minute; ear 1 = counted by the microphone; n = earlier scores for this pair; prev = the last one; best = the best one; avg = the average of the last 5.',
  '- k "chordcheck": the string-by-string chord check. l is the chord. strings = strings in the chord; rings = strings that rang; muted, wrong, missed = how many did not, and why; weak = the string that fails most often lately, as a number: 1 = low E, 2 = A, 3 = D, 4 = G, 5 = B, 6 = high E. Name that string by its letter ("the A string"), never by its number or position; n = earlier checks of this chord; prev = strings that rang last time; best = the most that rang; clean5 of of5 = fully clean checks among the latest.',
  '- k "strum": strumming with the live coach. on of of = strums on the beat; pct = that as a percentage; early, late, missed = the others; bpm = beats a minute; n = earlier runs; prev and best = earlier percentages.',
  '- days7 = days in the last 7 with a measured exercise, today included.',
  'Answer with the note only.',
].join('\n');

const checkNumbers = `${SHARED}
/* The request: the player's sign-in token in the Authorization header, the numbers in the body. */
const req = $input.first().json || {};
const auth = String((req.headers && (req.headers.authorization || req.headers.Authorization)) || '');
const token = /^Bearer [A-Za-z0-9._-]{20,4000}$/.test(auth) ? auth.slice(7) : '';
let body = req.body; try { if (typeof body === 'string') body = JSON.parse(body); } catch (e) { body = null; }
const why = !token ? 'no sign-in' : f9PayloadOk(body);
/* Who the token says it is. Not trusted: it only lets the reads below go out side by side, and
   their answers count only when Supabase's own answer names the same player. */
let claim = { sub: '', email: '' };
try {
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const c = JSON.parse(typeof Buffer !== 'undefined' ? Buffer.from(part, 'base64').toString('utf8') : atob(part));
  claim = { sub: String(c.sub || ''), email: String(c.email || '').toLowerCase() };
} catch (e) {}
return [{ json: { ok: !why, why, token, claim, payload: why ? null : body } }];`;

/* Four reads, sent together by one HTTP node (n8n sends the items of one node at the same time;
   nodes in a row wait for each other). 1: who the token belongs to. 2: the buyer list. 3: the
   player's notes in 24 hours. 4: a note already saved for this measurement. */
const whatToRead = `const c = $input.first().json;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uid = UUID.test(c.claim.sub) ? c.claim.sub : '00000000-0000-0000-0000-000000000000';
const email = /^[^\\s@,()"']{1,64}@[^\\s@,()"']{1,190}$/.test(c.claim.email) ? c.claim.email : 'nobody@invalid.invalid';
const R = '${SUPABASE}/rest/v1/', plain = { hname: 'Accept', hval: 'application/json' };
return [
  { json: { url: '${SUPABASE}/auth/v1/user', hname: 'Authorization', hval: 'Bearer ' + c.token } },
  { json: Object.assign({ url: R + 'access?select=buyer:email&limit=1&email=eq.' + encodeURIComponent(email) }, plain) },
  { json: Object.assign({ url: R + 'coach_notes?select=counted:id&source=eq.ai&user_id=eq.' + uid + '&created_at=gte.' + encodeURIComponent(new Date(Date.now() - 86400000).toISOString()) + '&limit=${DAILY_CAP + 1}' }, plain) },
  { json: Object.assign({ url: R + 'coach_notes?select=saved:note&id=eq.' + c.payload.id + '&user_id=eq.' + uid + '&limit=1' }, plain) },
];`;

const mayHave = `const claim = $('Check the numbers').first().json.claim || {};
const rs = $('Read from Supabase').all().map(i => i.json || {});
const body = r => { let b = r && r.body; try { if (typeof b === 'string') b = JSON.parse(b); } catch (e) { b = null; } return b; };
const rows = r => (r && r.statusCode === 200 && Array.isArray(body(r)) ? body(r) : null);
const who = (rs[0] && rs[0].statusCode === 200 && body(rs[0])) || {};
const buyer = rows(rs[1]), counted = rows(rs[2]), saved = rows(rs[3]);
/* the player is who Supabase says the token belongs to, and the reads were made for that player */
const me = /^[0-9a-f-]{36}$/.test(String(who.id || '')) && who.id === claim.sub && String(who.email || '').toLowerCase() === claim.email;
const note = saved && saved[0] && typeof saved[0].saved === 'string' && saved[0].saved ? saved[0].saved : null;
const why = !me ? 'not signed in' : !buyer || !counted || !saved ? 'could not check' : !buyer.some(r => r && r.buyer) ? 'not on the buyer list'
  : note ? '' : counted.filter(r => r && r.counted).length >= ${DAILY_CAP} ? 'daily cap' : '';
return [{ json: { ok: !why, why, saved: why ? null : note, who: me ? { id: who.id } : null } }];`;

const ask = `const p = $('Check the numbers').first().json.payload;
const PROMPT = ${JSON.stringify(PROMPT)};
return [{ json: { body: JSON.stringify({ model: '${MODEL}', stream: false, max_tokens: 160,
  messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT + '\\nFacts: ' + JSON.stringify({ k: p.k, l: p.l, f: p.f }) }] }] }) } }];`;

const checkNote = `${SHARED}
const p = $('Check the numbers').first().json.payload;
const who = $('May this player have a note?').first().json.who || {};
let r = $input.first().json || {};
try { if (typeof r.data === 'string') r = JSON.parse(r.data); } catch (e) {}
let text = '';
try { text = (r.content || []).map(c => c.text || '').join('').trim().replace(/^["\\u201c]+|["\\u201d]+$/g, ''); } catch (e) { text = ''; }
const why = text ? f9NoteOk(text, p) : String((r.error && (r.error.message || r.error)) || r.msg || 'no answer').slice(0, 120);
const usage = r.usage || {};
return [{ json: { ok: !why, why, note: why ? null : text,
  row: why ? null : { id: p.id, user_id: who.id, day: new Date().toISOString().slice(0, 10), kind: p.k, label: p.l, note: text, source: 'ai', model: '${MODEL} (Kie)' },
  tokens_in: usage.input_tokens || 0, tokens_out: usage.output_tokens || 0 } }];`;

const N = (id, name, type, typeVersion, x, y, parameters, extra) => Object.assign({ id, name, type, typeVersion, position: [x, y], parameters }, extra || {});
const http = (id, name, x, y, parameters, extra) => N(id, name, 'n8n-nodes-base.httpRequest', 4.2, x, y, parameters, Object.assign({ onError: 'continueRegularOutput', alwaysOutputData: true }, extra || {}));
const respond = (id, name, x, y, code, body) => N(id, name, 'n8n-nodes-base.respondToWebhook', 1.1, x, y, { respondWith: 'json', responseBody: body, options: { responseCode: code } });
const iff = (id, name, x, y, left) => N(id, name, 'n8n-nodes-base.if', 2.2, x, y, { conditions: { options: { caseSensitive: true, typeValidation: 'loose', version: 2 }, combinator: 'and',
  conditions: [{ id: id + '-c', leftValue: left, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} });

const nodes = [
  N('f9-01', 'From the app', 'n8n-nodes-base.webhook', 2, 0, 0, { httpMethod: 'POST', path: 'lea112-coach-note-SET-A-RANDOM-ENDING', responseMode: 'responseNode',
    options: { allowedOrigins: 'https://app.leanguitarist.com,https://leanguitar.netlify.app' } }),
  N('f9-02', 'Check the numbers', 'n8n-nodes-base.code', 2, 220, 0, { jsCode: checkNumbers }),
  iff('f9-03', 'Numbers only?', 440, 0, '={{ $json.ok }}'),
  respond('f9-04', 'Refuse', 660, 200, 400, '={{ { note: null, why: $json.why } }}'),
  N('f9-05', 'What to read', 'n8n-nodes-base.code', 2, 660, 0, { jsCode: whatToRead }),
  http('f9-06', 'Read from Supabase', 880, 0, { method: 'GET', url: '={{ $json.url }}', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendHeaders: true, headerParameters: { parameters: [{ name: '={{ $json.hname }}', value: '={{ $json.hval }}' }] },
    options: { timeout: 5000, response: { response: { neverError: true, fullResponse: true, responseFormat: 'json' } } } }, { credentials: SB_CRED }),
  N('f9-07', 'May this player have a note?', 'n8n-nodes-base.code', 2, 1100, 0, { jsCode: mayHave }),
  iff('f9-08', 'Allowed?', 1320, 0, '={{ $json.ok }}'),
  respond('f9-09', 'No note', 1540, 200, 200, '={{ { note: null, why: $json.why } }}'),
  iff('f9-10', 'Note already saved?', 1540, 0, '={{ !!$json.saved }}'),
  respond('f9-11', 'Send the saved note', 1760, -200, 200, '={{ { note: $json.saved } }}'),
  N('f9-12', 'Ask', 'n8n-nodes-base.code', 2, 1760, 0, { jsCode: ask }),
  http('f9-13', 'Write the note (Kie)', 1980, 0, { method: 'POST', url: 'https://api.kie.ai/claude/v1/messages', authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth',
    sendHeaders: true, headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] }, sendBody: true, specifyBody: 'json', jsonBody: '={{ $json.body }}',
    options: { timeout: KIE_LIMIT_MS, response: { response: { neverError: true, fullResponse: false, responseFormat: 'json' } } } }, { credentials: KIE_CRED }),
  N('f9-14', 'Check the note', 'n8n-nodes-base.code', 2, 2200, 0, { jsCode: checkNote }),
  iff('f9-15', 'Note passes the wording rules?', 2420, 0, '={{ $json.ok }}'),
  respond('f9-16', 'No note (rules write it)', 2640, 200, 200, '={{ { note: null, why: $json.why } }}'),
  /* the app gets its answer first; the row is saved after it, so the save costs the player no time */
  respond('f9-17', 'Send the note', 2640, 0, 200, "={{ { note: $('Check the note').first().json.note } }}"),
  http('f9-18', 'Save the note', 2860, 0, { method: 'POST', url: SUPABASE + '/rest/v1/coach_notes', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
    sendHeaders: true, headerParameters: { parameters: [{ name: 'Prefer', value: 'resolution=ignore-duplicates,return=minimal' }, { name: 'Content-Type', value: 'application/json' }] },
    sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify($('Check the note').first().json.row) }}", options: { timeout: 5000 } }, { credentials: SB_CRED }),
];
const link = (from, to, out) => ({ from, to, out: out || 0 });
const links = [link('From the app', 'Check the numbers'), link('Check the numbers', 'Numbers only?'), link('Numbers only?', 'What to read', 0), link('Numbers only?', 'Refuse', 1),
  link('What to read', 'Read from Supabase'), link('Read from Supabase', 'May this player have a note?'),
  link('May this player have a note?', 'Allowed?'), link('Allowed?', 'Note already saved?', 0), link('Allowed?', 'No note', 1),
  link('Note already saved?', 'Send the saved note', 0), link('Note already saved?', 'Ask', 1), link('Ask', 'Write the note (Kie)'), link('Write the note (Kie)', 'Check the note'),
  link('Check the note', 'Note passes the wording rules?'), link('Note passes the wording rules?', 'Send the note', 0), link('Note passes the wording rules?', 'No note (rules write it)', 1),
  link('Send the note', 'Save the note')];
const connections = {};
links.forEach(l => { const c = (connections[l.from] = connections[l.from] || { main: [] }); while (c.main.length <= l.out) c.main.push([]); c.main[l.out].push({ node: l.to, type: 'main', index: 0 }); });

const workflow = { name: 'LEA112 | App - coach note (on each exercise)', nodes, connections,
  settings: { executionOrder: 'v1', saveDataSuccessExecution: 'none', saveDataErrorExecution: 'all', executionTimeout: 20 }, tags: [{ name: 'LEA112' }] };
const out = JSON.stringify(workflow, null, 2) + '\n';
if (require.main === module) { fs.writeFileSync(path.join(__dirname, 'f9-coach-note.json'), out); console.log('wrote tools/n8n/f9-coach-note.json: ' + nodes.length + ' nodes'); }
module.exports = { out, SHARED, PROMPT, DAILY_CAP, MODEL, KIE_LIMIT_MS };
