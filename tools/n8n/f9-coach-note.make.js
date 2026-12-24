/* F9: writes tools/n8n/f9-coach-note.json, the n8n job "LEA112 | App - coach note (on each exercise)".
   Run: node tools/n8n/f9-coach-note.make.js
   The rules block is copied from js/f9-engine.js (between its two "---- shared" lines), so the
   phone and n8n check the numbers and the note with the same code; tests/f9-rules.test.js fails
   when the JSON on disk is not what this file writes.

   The webhook's address is public (the app calls it from js/f9.js), so the address is not the lock:
   the player's own sign-in, checked by Supabase, and the buyer list are. No key is in this file: the
   credentials are named by their n8n ids, as in the jobs that already use them.

   THE MONTHLY STOP. Paid AI stops at MONTH_CAP_USD in a Brisbane calendar month, for all players
   together. The job counts it itself in the n8n data table SPEND_TABLE: one row per request, holding the
   month, US dollars and how it ended (no player, no score). Before Kie is asked, RESERVE_USD is set
   aside in a new row, then the whole month is added up, that row included. Over the cap: Kie is not asked and the row goes to 0.
   Setting aside before adding up means requests at the same moment see each other. After the answer the row takes what Kie
   says it charged, refused notes too; with no figure from Kie the set-aside amount stays. If the
   table cannot be written or read, Kie is not asked. */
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
const KIE_LIMIT_MS = 12000; /* 25 Dec 2026: Kie took 6.5 to 10 seconds on 12 calls (2.2 to 3.5 on 18 Dec); the player already reads the app's own note, and the app's own wait is in js/f9.js */
const DAILY_CAP = 40; /* notes written by the AI model for one player in 24 hours; over it the app's own rules write the note */

const MONTH_CAP_USD = 10;
const RESERVE_USD = 0.005; /* more than twice the dearest note measured (0.37 Kie credits, US$0.0019) */
const CREDIT_USD = 0.005; /* what one Kie credit costs */
const SPEND_TABLE = { __rl: true, mode: 'id', value: 'IPn259UZ1FBeiqaO', cachedResultName: 'LEA112 | App - coach note AI spend' };
const ERROR_JOB = 'fj3dnh1Et1QkJus1'; /* "Adzup | Global error handler" */
const WEBHOOK_PATH = 'lea112-coach-note-4cb4bed0e782326d';

const PROMPT = [
  'You are a friendly guitar coach in a practice app for adult beginners. A player has just finished one exercise.',
  'Write ONE short coach note about it from the facts below. The facts are numbers the app counted; you did not hear the player.',
  'Rules:',
  '- 1 to 3 short sentences, 280 characters at most, plain text, no line breaks, no lists, no emoji.',
  '- Use at least one number from the facts, and no number that is not in the facts or the gap between two of them. Write numbers as digits: 5, not five.',
  '- Say what went well or what moved, then one small thing to do next. Warm and plain, never gushing.',
  '- Compare today with prev and best honestly. When today is lower than prev, say so kindly and plainly; never call a lower or equal score progress or an improvement.',
  '- When today is lower than prev (drill: v under prev; chordcheck: rings under prev; strum: pct under prev), the note must not contain any of these words: progress, improve, improved, improving, improvement, better, up, gain, higher, climb, rise, jump, "new best". A note with one of them is thrown away. Name the number and one thing to work on.',
  '- In a chordcheck note never tell the player to press, push or be firmer: the weak string may be one that rings open. Suggest picking that string on its own and checking that no other finger touches it.',
  '- Never mention money, plans, memberships, health, pain or injury. Never promise a result. Never ask a question.',
  '- Never say you are an AI, and never say you heard or recorded anything.',
  'What the facts mean:',
  '- k "drill": the 1-minute chord-change drill. l is the chord pair. v = changes this minute; ear 1 = counted by the microphone; n = earlier scores for this pair; prev = the last one; best = the best one; avg = the average of the last 5.',
  '- k "chordcheck": the string-by-string chord check. l is the chord. strings = strings in the chord; rings = strings that rang; muted, wrong, missed = how many did not, and why; weak = the string that fails most often lately, as a number: 1 = low E, 2 = A, 3 = D, 4 = G, 5 = B, 6 = high E. Name that string by its letter ("the A string"), never by its number or position; n = earlier checks of this chord; prev = strings that rang last time; best = the most that rang; clean5 of of5 = fully clean checks among the latest.',
  '- k "strum": strumming with the live coach. on of of = strums on the beat; pct = that as a percentage; early, late, missed = the others; bpm = beats a minute; n = earlier runs; prev and best = earlier percentages.',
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
/* our own service failing is not the player's fault: it gets its own reason, and the last step raises it */
const down = !buyer || !counted || !saved || !rs[0] || ![200, 401, 403].includes(rs[0].statusCode);
const fault = down ? 'Supabase did not answer (' + [0, 1, 2, 3].map(i => (rs[i] && rs[i].statusCode) || 'no answer').join(', ') + ')' : '';
const why = down ? 'could not check' : !me ? 'not signed in' : !buyer.some(r => r && r.buyer) ? 'not on the buyer list'
  : note ? '' : counted.filter(r => r && r.counted).length >= ${DAILY_CAP} ? 'daily cap' : '';
return [{ json: { ok: !why, why, fault, saved: why ? null : note, who: me ? { id: who.id } : null } }];`;

const setAside = `/* the month in Brisbane (UTC+10, no daylight saving) */
return [{ json: { month: new Date(Date.now() + 36000000).toISOString().slice(0, 7), usd: ${RESERVE_USD}, state: 'set aside' } }];`;

/* Fails closed: Kie is asked only when this request's own row is in the month's rows and every row holds an amount. */
const underCap = `const mine = $('Set aside the cost').first().json || {};
const month = $('This month').first().json.month;
const rows = $input.all().map(i => i.json || {});
const id = Number.isInteger(mine.id) ? mine.id : -1;
const sound = id > 0 && rows.some(r => r.id === id) && rows.every(r => r.month === month && typeof r.usd === 'number' && isFinite(r.usd) && r.usd >= 0);
const total = sound ? Math.round(rows.reduce((a, r) => a + r.usd, 0) * 1e6) / 1e6 : null;
const why = !sound ? 'could not count the spend' : total > ${MONTH_CAP_USD} ? 'monthly cap' : '';
return [{ json: { ok: !why, why, fault: sound ? '' : 'the AI spend this month could not be counted', total, rowId: id, usd: 0, state: why || 'set aside' } }];`;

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
const credits = r.credits_consumed;
const told = typeof credits === 'number' && isFinite(credits) && credits >= 0;
return [{ json: { ok: !why, why, fault: text ? '' : 'the AI service gave no note - ' + why, note: why ? null : text,
  row: why ? null : { id: p.id, user_id: who.id, day: new Date(Date.now() + 36000000).toISOString().slice(0, 10), kind: p.k, label: p.l, note: text, source: 'ai', model: '${MODEL} (Kie)' },
  rowId: $('Under the monthly cap?').first().json.rowId,
  usd: told ? Math.round(credits * ${CREDIT_USD} * 1e6) / 1e6 : ${RESERVE_USD}, state: (why ? 'refused: ' + why : 'sent').slice(0, 120) + (told ? '' : ' (cost not reported)'),
  tokens_in: usage.input_tokens || 0, tokens_out: usage.output_tokens || 0 } }];`;

/* The player already has an answer. A failed service (Supabase, the spend count, the AI) ends the run as failed, so the
   error handler records it. A bad sign-in, a non-buyer, a cap and a wording refusal are normal and end quietly. */
const alarm = `const fault = n => { try { return $(n).first().json.fault || ''; } catch (e) { return ''; } };
const faults = ['May this player have a note?', 'Under the monthly cap?', 'Check the note'].map(fault).filter(Boolean);
if (faults.length) throw new Error('Coach note - ' + faults.join('; ').replace(/:(\\s|$)/g, ' - ').slice(0, 300) + '. The player got the note the app writes itself.');
return [];`;

const N = (id, name, type, typeVersion, x, y, parameters, extra) => Object.assign({ id, name, type, typeVersion, position: [x, y], parameters }, extra || {});
const http = (id, name, x, y, parameters, extra) => N(id, name, 'n8n-nodes-base.httpRequest', 4.2, x, y, parameters, Object.assign({ onError: 'continueRegularOutput', alwaysOutputData: true }, extra || {}));
const respond = (id, name, x, y, code, body) => N(id, name, 'n8n-nodes-base.respondToWebhook', 1.1, x, y, { respondWith: 'json', responseBody: body, options: { responseCode: code } });
const iff = (id, name, x, y, left) => N(id, name, 'n8n-nodes-base.if', 2.2, x, y, { conditions: { options: { caseSensitive: true, typeValidation: 'loose', version: 2 }, combinator: 'and',
  conditions: [{ id: id + '-c', leftValue: left, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} });

const SOFT = { onError: 'continueRegularOutput', alwaysOutputData: true };
const TYPES = { month: 'string', usd: 'number', state: 'string' };
const cols = value => ({ mappingMode: 'defineBelow', value, matchingColumns: [], schema: Object.keys(value).map(id => ({ id, displayName: id, required: false, defaultMatch: false, display: true, type: TYPES[id], canBeUsedToMatch: true })) });
const table = (id, name, x, y, parameters, extra) => N(id, name, 'n8n-nodes-base.dataTable', 1.1, x, y, Object.assign({ resource: 'row', dataTableId: SPEND_TABLE }, parameters), extra);

const nodes = [
  N('f9-01', 'From the app', 'n8n-nodes-base.webhook', 2, 0, 0, { httpMethod: 'POST', path: WEBHOOK_PATH, responseMode: 'responseNode',
    options: { allowedOrigins: 'https://app.leanguitarist.com,https://leanguitar.netlify.app,https://deploy-preview-27--leanguitar.netlify.app' } }),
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
    sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify($('Check the note').first().json.row) }}", options: { timeout: 5000 } }, { credentials: SB_CRED, onError: 'stopWorkflow' }), /* a row that cannot be saved is a failed run, so the error handler sees it; the player already has the note */
];
nodes.push(
  N('f9-19', 'This month', 'n8n-nodes-base.code', 2, 1760, 0, { jsCode: setAside }),
  table('f9-20', 'Set aside the cost', 1980, 0, { operation: 'insert', columns: cols({ month: '={{ $json.month }}', usd: '={{ $json.usd }}', state: '={{ $json.state }}' }) }, SOFT),
  table('f9-21', 'Read the month', 2200, 0, { operation: 'get', matchType: 'allConditions', returnAll: true,
    filters: { conditions: [{ keyName: 'month', condition: 'eq', keyValue: "={{ $('This month').first().json.month }}" }, { keyName: 'usd', condition: 'gt', keyValue: '={{ 0 }}' }] } }, SOFT),
  N('f9-22', 'Under the monthly cap?', 'n8n-nodes-base.code', 2, 2420, 0, { jsCode: underCap }),
  iff('f9-23', 'Ask the AI?', 2640, 0, '={{ $json.ok }}'),
  respond('f9-24', 'No note (monthly cap)', 2860, 200, 200, '={{ { note: null, why: $json.why } }}'),
  table('f9-25', 'Write down the cost', 3960, 200, { operation: 'update', matchType: 'allConditions',
    filters: { conditions: [{ keyName: 'id', condition: 'eq', keyValue: '={{ $json.rowId }}' }] }, columns: cols({ usd: '={{ $json.usd }}', state: '={{ $json.state }}' }) }, { alwaysOutputData: true }),
  N('f9-26', 'Raise a failed service', 'n8n-nodes-base.code', 2, 4180, 200, { jsCode: alarm }),
);
/* the paid part sits to the right of the monthly cap */
const MOVE = { 'Ask': 2860, 'Write the note (Kie)': 3080, 'Check the note': 3300, 'Note passes the wording rules?': 3520, 'No note (rules write it)': 3740, 'Send the note': 3740, 'Save the note': 3960 };
nodes.forEach(n => { if (MOVE[n.name]) n.position[0] = MOVE[n.name]; });
const link = (from, to, out) => ({ from, to, out: out || 0 });
const links = [link('From the app', 'Check the numbers'), link('Check the numbers', 'Numbers only?'), link('Numbers only?', 'What to read', 0), link('Numbers only?', 'Refuse', 1),
  link('What to read', 'Read from Supabase'), link('Read from Supabase', 'May this player have a note?'),
  link('May this player have a note?', 'Allowed?'), link('Allowed?', 'Note already saved?', 0), link('Allowed?', 'No note', 1),
  link('Note already saved?', 'Send the saved note', 0), link('Note already saved?', 'This month', 1),
  link('This month', 'Set aside the cost'), link('Set aside the cost', 'Read the month'), link('Read the month', 'Under the monthly cap?'), link('Under the monthly cap?', 'Ask the AI?'),
  link('Ask the AI?', 'Ask', 0), link('Ask the AI?', 'No note (monthly cap)', 1), link('No note (monthly cap)', 'Write down the cost'), link('Ask', 'Write the note (Kie)'), link('Write the note (Kie)', 'Check the note'),
  link('Check the note', 'Note passes the wording rules?'), link('Note passes the wording rules?', 'Send the note', 0), link('Note passes the wording rules?', 'No note (rules write it)', 1),
  link('Send the note', 'Write down the cost'), link('Send the note', 'Save the note'), link('No note (rules write it)', 'Write down the cost'),
  link('No note', 'Raise a failed service'), link('Write down the cost', 'Raise a failed service')];
const connections = {};
links.forEach(l => { const c = (connections[l.from] = connections[l.from] || { main: [] }); while (c.main.length <= l.out) c.main.push([]); c.main[l.out].push({ node: l.to, type: 'main', index: 0 }); });

const workflow = { name: 'LEA112 | App - coach note (on each exercise)', nodes, connections,
  /* no run is kept, a failed one included: it would hold the player's sign-in. The error handler keeps the reason. */
  settings: { executionOrder: 'v1', saveDataSuccessExecution: 'none', saveDataErrorExecution: 'none', executionTimeout: 25, timezone: 'Australia/Brisbane', errorWorkflow: ERROR_JOB, availableInMCP: true }, tags: [{ name: 'LEA112' }] };
const out = JSON.stringify(workflow, null, 2) + '\n';
if (require.main === module) { fs.writeFileSync(path.join(__dirname, 'f9-coach-note.json'), out); console.log('wrote tools/n8n/f9-coach-note.json: ' + nodes.length + ' nodes'); }
module.exports = { out, workflow, SHARED, PROMPT, DAILY_CAP, MONTH_CAP_USD, RESERVE_USD, CREDIT_USD, WEBHOOK_PATH, MODEL, KIE_LIMIT_MS };
