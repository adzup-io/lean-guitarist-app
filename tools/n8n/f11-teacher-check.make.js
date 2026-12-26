/* F11, the video teacher check: writes the three n8n jobs in tools/n8n/f11-teacher-check.json.
   Run: node tools/n8n/f11-teacher-check.make.js      Test: node tests/click/f11-real.mjs
   ALL THREE STAY OFF until Cliff's yes (docs/005-f11-video-teacher-check.md, "Switching it on").
   1. videos: the app's requests (is it paid, start, upload again, the teacher's reply, a play link) and
      Mux's own messages (a video is ready, or failed).
   2. clean-up, hourly: deletes from Mux what the database says must go, and raises a late review once a day.
   3. emails, every 10 minutes.
   LIVE=false: only GoHighLevel TEST payments count, Mux makes test videos (free, a watermark, 10 seconds,
   gone in 24 hours) and every email goes to Resend's test inbox. No key is in this file: the credentials
   are named, and the Mux ones have no id until Cliff has made the account.
   The webhook's address is public. The lock is the person's own sign-in, checked by Supabase, then the
   database's rules (docs/sql/012-f11-teacher-check.sql). Mux's messages are checked by their signature. */
const fs = require('fs'), path = require('path');
const LIVE = false;
const SUPABASE = 'https://xoyatbnihfnbovnstewu.supabase.co', ANON = 'sb_publishable_GYbkCWBZGaTBjsRzyVhwgA_xPHX-jPD';
const APP = 'https://app.leanguitarist.com', LOC = 'tMXbUsls4sxBMSU2aCYm';
const PRODUCT = '6af3ee89315d976d476ca4c6', PRICE = '6af4c7a829bb57c15298d12b'; /* GoHighLevel: "Teacher check", its $47 price */
const KEY_ID = 'bAdkKpLZpBDE92frDq00sLdW01ZY00f3ozXxVZQ3nBDnvY'; /* the Mux signing key's public name; the private key is only in the n8n login */
const PLAY_HOURS = 6;
const C = { sb: { httpHeaderAuth: { id: 'j15CfxEN8NMd4qW6', name: 'LEA112 | Supabase | app accounts' } }, ghl: { httpHeaderAuth: { id: 'vzOuOUWwodCfWos3', name: 'LEA112 | GHL | pit' } }, resend: { httpHeaderAuth: { id: 'SjSEsZBDHqsxsjRu', name: 'LEA112 | Resend | practice reminders' } },
  mux: { httpBasicAuth: { id: 'cQl7ynfStvK2K6fM', name: 'LEA112 | Mux | teacher check videos' } }, muxKey: { jwtAuth: { id: 'HikNqkgZ5m6RKlCZ', name: 'LEA112 | Mux | teacher check play links' } }, muxHook: { crypto: { id: '1QB0s6LwuxIMEJ8e', name: 'LEA112 | Mux | teacher check webhook' } } };
const ERROR_JOB = 'fj3dnh1Et1QkJus1'; /* "Adzup | Global error handler" */

/* ---------- small builders ---------- */
let nodes, links, x;
const add = (name, type, v, parameters, extra) => { nodes.push(Object.assign({ id: 'n' + (nodes.length + 1), name, type: 'n8n-nodes-base.' + type, typeVersion: v, position: [(x = x + 1) * 220, (extra && extra.y) || 0], parameters }, extra && extra.more)); return name; };
const link = (a, b, out = 0) => { const m = (links[a] = links[a] || { main: [] }).main; while (m.length <= out) m.push([]); m[out].push({ node: b, type: 'main', index: 0 }); };
const chain = (...n) => n.reduce((a, b) => (link(a, b), b));
/* n8n cuts a thrown message at a colon and a space, so no message here has one */
const code = (name, jsCode, y) => add(name, 'code', 2, { jsCode }, { y });
const http = (name, method, url, cred, o = {}) => add(name, 'httpRequest', 4.2, Object.assign({ method, url }, cred ? { authentication: 'genericCredentialType', genericAuthType: Object.keys(cred)[0] } : {},
  o.headers ? { sendHeaders: true, headerParameters: { parameters: Object.entries(o.headers).map(([name, value]) => ({ name, value })) } } : {},
  o.body ? { sendBody: true, specifyBody: 'json', jsonBody: o.body } : {}, { options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true, ...(o.text ? { responseFormat: 'text' } : {}) } } } }),
  { y: o.y, more: Object.assign({ onError: 'continueRegularOutput' }, cred ? { credentials: cred } : {}) });
const rpc = (name, y) => http(name, 'POST', `={{ '${SUPABASE}/rest/v1/rpc/' + $json.fn }}`, C.sb, { body: '={{ JSON.stringify($json.args) }}', y });
const iff = (name, left, y) => add(name, 'if', 2.2, { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, combinator: 'and', conditions: [{ id: 'c' + nodes.length, leftValue: `={{ ${left} }}`, rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} }, { y });
const answer = (name, y) => add(name, 'respondToWebhook', 1.1, { respondWith: 'json', responseBody: '={{ JSON.stringify($json.body) }}', options: { responseCode: '={{ $json.status }}', responseHeaders: { entries: [{ name: 'Cache-Control', value: 'no-store' }] } } }, { y });
const job = (name, f) => { nodes = []; links = {}; x = -1; f(); return { name, nodes, connections: links, settings: { executionOrder: 'v1', errorWorkflow: ERROR_JOB, timezone: 'Australia/Brisbane', saveDataSuccessExecution: 'none', saveDataErrorExecution: 'all' } }; };
/* what every Code step shares: a database answer is its body on a 200 or 204, or a fault */
const HELP = `const out = (status, body, fault) => [{ json: { next: 'answer', status, body, fault: fault || '' } }];
const read = r => { let b = r && r.body; if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) {} } return { ok: !!r && (r.statusCode === 200 || r.statusCode === 201 || r.statusCode === 204), code: (r && r.statusCode) || 0, body: b, why: (b && b.message) || '' }; };
const down = what => out(503, { ok: false, error: 'try_later' }, what);
`;

/* ---------- 1. videos ---------- */
const videos = job('LEA112 | App - teacher check: videos (app requests and Mux) DRAFT, off until Cliff\'s yes', () => {
  add('Request from the app', 'webhook', 2.1, { httpMethod: 'POST', path: 'lea112-teacher-check-5e1c7b93d40a', responseMode: 'responseNode', options: { allowedOrigins: '*' } }, { more: { webhookId: '5e1c7b93-d40a-4c1e-9a57-11f0c2e5b7a1' } });
  http('Check the sign-in', 'GET', SUPABASE + '/auth/v1/user', null, { headers: { Authorization: "={{ $json.headers.authorization || 'Bearer none' }}", apikey: ANON } });
  code('Check the request', HELP + `const r = read($input.first().json), req = $('Request from the app').first().json, b = req.body || {};
/* the person is whoever Supabase says the sign-in belongs to; nothing they post can change that */
if (r.code !== 200 && r.code !== 401 && r.code !== 403) return down('Supabase sign-in answered ' + r.code);
const uid = r.ok && r.body && r.body.id, email = String((r.ok && r.body && r.body.email) || '').trim().toLowerCase();
if (!uid || !email) return out(401, { ok: false, error: 'signed_out' });
const action = String(b.action || ''), check = String(b.check || ''), which = b.which === 'reply' ? 'reply' : 'video';
if (!['status', 'start', 'again', 'reply', 'play'].includes(action)) return out(400, { ok: false, error: 'bad_action' });
if (['again', 'reply', 'play'].includes(action) && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(check)) return out(400, { ok: false, error: 'bad_check' });
if (action === 'start' && (b.adult !== true || b.send !== true)) return out(400, { ok: false, error: 'no_consent' });
/* only our own pages may use the upload address this makes */
const from = String((req.headers && req.headers.origin) || '');
const origin = /^https:\\/\\/deploy-preview-\\d+--leanguitar\\.netlify\\.app$/.test(from)${LIVE ? '' : " || /^http:\\/\\/(127\\.0\\.0\\.1|localhost)(:\\d+)?$/.test(from)"} ? from : '${APP}';
const ask = action === 'reply' ? ['tc_can_reply_video', { p_email: email, p_check: check }] : action === 'play' ? ['tc_playable', { p_user: uid, p_email: email, p_check: check, p_which: which }] : ['tc_waiting_upload', { p_user: uid }];
return [{ json: { next: 'ask', uid, email, action, check, which, origin, name: String(b.name || '').trim().slice(0, 60), note: String(b.note || '').trim().slice(0, 500), fn: ask[0], args: ask[1] } }];`);
  iff('Can we go on?', "$json.next === 'ask'");
  rpc('Ask the database');
  code('What next', HELP + `const q = $('Check the request').first().json, r = read($input.first().json);
if (!r.ok) return down(q.fn + ' answered ' + r.code + ' ' + r.why);
const no = () => out(403, { ok: false, error: 'not_yours' });
if (q.action === 'play') return r.body ? [{ json: { next: 'sign', playback: String(r.body) } }] : no();
if (q.action === 'reply') return r.body === true ? [{ json: { next: 'upload', check: q.check, which: 'reply' } }] : no();
if (q.action === 'again') return r.body === q.check ? [{ json: { next: 'upload', check: q.check, which: 'video' } }] : out(409, { ok: false, error: 'has_video' });
/* start, with a paid check still waiting for its video: carry on with that one, no new payment */
if (q.action === 'start' && r.body) return [{ json: { next: 'upload', check: r.body, which: 'video' } }];
return [{ json: { next: 'pay' } }];`);
  iff('Look for a payment?', "$json.next === 'pay'");
  const G = { Accept: 'application/json', Version: '2021-07-28' }, y = -200;
  http('Find the student in GHL', 'POST', 'https://services.leadconnectorhq.com/contacts/search', C.ghl, { y, headers: G, body: `={{ JSON.stringify({ locationId: '${LOC}', pageLimit: 5, filters: [{ field: 'email', operator: 'eq', value: $('Check the request').first().json.email }] }) }}` });
  code('Pick the student', HELP + `const r = read($input.first().json), q = $('Check the request').first().json;
const c = ((r.body && r.body.contacts) || []).find(k => String(k.email || '').trim().toLowerCase() === q.email);
return [{ json: { contactId: c ? c.id : 'none', fault: r.ok ? '' : 'GHL contacts answered ' + r.code } }];`, y);
  http('Read their payments', 'GET', `={{ 'https://services.leadconnectorhq.com/payments/transactions?altId=${LOC}&altType=location&limit=100&paymentMode=${LIVE ? 'live' : 'test'}&contactId=' + encodeURIComponent($json.contactId) }}`, C.ghl, { y, headers: G });
  code('Paid orders', HELP + `const r = read($input.first().json), p = $('Pick the student').first().json;
const fault = p.fault || (r.ok || p.contactId === 'none' ? '' : 'GHL payments answered ' + r.code);
/* only money that arrived and was not given back, in the right mode */
const ids = [...new Set(((r.body && r.body.data) || []).filter(t => p.contactId !== 'none' && t.contactId === p.contactId && t.status === 'succeeded' && !!t.liveMode === ${LIVE}
  && Number(t.amountRefunded || 0) === 0 && t.entityType === 'order' && t.entityId).map(t => t.entityId))];
return (ids.length ? ids : ['none']).map(id => ({ json: { id, fault } }));`, y);
  http('Read each order', 'GET', `={{ 'https://services.leadconnectorhq.com/payments/orders/' + $json.id + '?altId=${LOC}&altType=location' }}`, C.ghl, { y, headers: G });
  code('Orders for a teacher check', HELP + `const asked = $('Paid orders').all().map(i => i.json), got = $input.all().map(i => read(i.json));
const fault = asked[0].fault || (asked[0].id === 'none' || got.every(r => r.ok) ? '' : 'GHL orders answered ' + got.map(r => r.code).join(', '));
const has = o => { const s = JSON.stringify(o || {}); return s.includes('${PRODUCT}') && s.includes('${PRICE}'); };
return [{ json: { fault, fn: 'tc_unused', args: { p_payments: got.filter(r => r.ok && has(r.body)).map(r => r.body._id || r.body.id).filter(Boolean) } } }];`, y);
  rpc('Which are unused', y);
  code('Is it paid?', HELP + `const q = $('Check the request').first().json, p = $('Orders for a teacher check').first().json, r = read($input.first().json);
/* GoHighLevel not answering must never read as "you haven't paid" */
if (p.fault) return down(p.fault);
if (!r.ok) return down('tc_unused answered ' + r.code);
const free = Array.isArray(r.body) ? r.body : [];
if (q.action === 'status') return out(200, { ok: true, paid: free.length });
if (!free.length) return out(402, { ok: false, error: 'not_paid' });
return [{ json: { next: 'start', fn: 'tc_start', args: { p_user: q.uid, p_name: q.name, p_note: q.note, p_payment: free[0], p_adult: true, p_send: true } } }];`, y);
  iff('Start a check?', "$json.next === 'start'", y);
  rpc('Start the check', y);
  code('Started', HELP + `const r = read($input.first().json);
if (!r.ok) return /not open yet/.test(r.why) ? out(403, { ok: false, error: 'closed' }) : down('tc_start answered ' + r.code + ' ' + r.why);
return [{ json: { next: 'upload', check: r.body.id, which: 'video' } }];`, y);
  iff('Upload?', "$json.next === 'upload'");
  http('Make the upload address', 'POST', 'https://api.mux.com/video/v1/uploads', C.mux, { body: `={{ JSON.stringify({ cors_origin: $('Check the request').first().json.origin, timeout: 86400, test: ${!LIVE}, new_asset_settings: { playback_policies: ['signed'], video_quality: 'basic', passthrough: $json.check + ':' + $json.which } }) }}` });
  code('Address made', HELP + `const u = $('Upload?').first().json, r = read($input.first().json), d = r.body && r.body.data;
if (!r.ok || !d || !d.id || !d.url) return down('Mux uploads answered ' + r.code);
return [{ json: { next: 'save', url: d.url, fn: 'tc_upload_set', args: { p_check: u.check, p_which: u.which, p_upload: d.id } } }];`);
  iff('Address there?', "$json.next === 'save'");
  rpc('Keep the upload id');
  code('Upload answer', HELP + `const m = $('Address made').first().json, r = read($input.first().json);
if (!r.ok) return /already has its video/.test(r.why) ? out(409, { ok: false, error: 'has_video' }) : down('tc_upload_set answered ' + r.code);
return out(200, { ok: true, id: m.args.p_check, upload: m.url });`);
  iff('Sign a play link?', "$json.next === 'sign'", 200);
  add('Sign the link', 'jwt', 1, { operation: 'sign', useJson: true, claimsJson: `={{ JSON.stringify({ sub: $json.playback, aud: 'v', exp: Math.floor(Date.now() / 1000) + ${PLAY_HOURS * 3600}, kid: '${KEY_ID}' }) }}`, headerClaims: JSON.stringify({ kid: KEY_ID }), options: { algorithm: 'RS256' } }, { y: 200, more: { credentials: C.muxKey, onError: 'continueRegularOutput' } });
  code('Link answer', HELP + `const t = $input.first().json.token, p = $('Sign a play link?').first().json.playback;
if (!t) return down('The play link could not be signed');
return out(200, { ok: true, url: 'https://stream.mux.com/' + p + '.m3u8?token=' + t });`, 200);
  answer('Answer', 400);
  code('Raise a fault', `const f = $input.first().json.fault; if (f) throw new Error('Teacher check - ' + String(f).replace(/:(\\s|$)/g, ' - ')); return [];`, 400);
  chain('Request from the app', 'Check the sign-in', 'Check the request', 'Can we go on?', 'Ask the database', 'What next', 'Look for a payment?', 'Find the student in GHL', 'Pick the student', 'Read their payments', 'Paid orders', 'Read each order', 'Orders for a teacher check', 'Which are unused', 'Is it paid?', 'Start a check?', 'Start the check', 'Started', 'Upload?', 'Make the upload address', 'Address made', 'Address there?', 'Keep the upload id', 'Upload answer', 'Answer', 'Raise a fault');
  link('Can we go on?', 'Answer', 1); link('Look for a payment?', 'Upload?', 1); link('Start a check?', 'Answer', 1); link('Address there?', 'Answer', 1); link('Upload?', 'Sign a play link?', 1); link('Sign a play link?', 'Sign the link'); link('Sign a play link?', 'Answer', 1); chain('Sign the link', 'Link answer', 'Answer');

  x = -1; const z = 760;
  add('Message from Mux', 'webhook', 2.1, { httpMethod: 'POST', path: 'lea112-teacher-check-mux-c80d41e7a92f', responseMode: 'responseNode', options: { rawBody: true } }, { y: z, more: { webhookId: 'c80d41e7-a92f-4b36-8d0c-6a3f5e9b1d20' } });
  code('Read the message', `const i = $input.first(), h = (i.json.headers || {})['mux-signature'] || '';
let raw = ''; try { raw = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8'); } catch (e) {}
const t = (/(?:^|,)t=(\\d+)/.exec(h) || [])[1] || '', v1 = (/(?:^|,)v1=([0-9a-f]{64})/.exec(h) || [])[1] || '';
return [{ json: { t, v1, raw, signed: t + '.' + raw } }];`, z);
  add('Work out the signature', 'crypto', 2, { action: 'hmac', type: 'SHA256', value: '={{ $json.signed }}', dataPropertyName: 'mac', encoding: 'hex' }, { y: z, more: { credentials: C.muxHook } });
  code('Really from Mux?', HELP + `const m = $input.first().json;
const same = (a, b) => { if (a.length !== 64 || b.length !== 64) return false; let d = 0; for (let i = 0; i < 64; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
if (!same(String(m.v1), String(m.mac || '')) || Math.abs(Date.now() / 1000 - Number(m.t)) > 300) return out(401, { ok: false });
let e; try { e = JSON.parse(m.raw); } catch (_) { return out(400, { ok: false }); }
const d = e.data || {}, ready = e.type === 'video.asset.ready', bad = e.type === 'video.asset.errored' || e.type === 'video.upload.errored';
const upload = e.type === 'video.upload.errored' ? d.id : d.upload_id;
if ((!ready && !bad) || !upload) return out(200, { ok: true });
const r = /^(\\d+):(\\d+)$/.exec(String(d.aspect_ratio || '')), pic = (d.tracks || []).some(t => t.type === 'video');
const play = (d.playback_ids || []).find(p => p.policy === 'signed');
const why = bad ? 'not_readable' : !pic ? 'no_picture' : !play ? 'no_play_link' : null;
return [{ json: { next: 'save', fn: 'tc_video_ready', args: { p_upload: upload, p_asset: e.type === 'video.upload.errored' ? null : d.id, p_playback: play ? play.id : null, p_secs: Number(d.duration) || 0, p_ratio: r ? Math.round(r[1] / r[2] * 1000) / 1000 : 1.778, p_error: why } } }];`, z);
  iff('Something to save?', "$json.next === 'save'", z);
  rpc('Save the video', z);
  code('Saved', HELP + `const r = read($input.first().json); /* anything but a 200 makes Mux send it again */
return r.ok ? out(200, { ok: true }) : down('tc_video_ready answered ' + r.code + ' ' + r.why);`, z);
  answer('Answer Mux', z); code('Raise a Mux fault', `const f = $input.first().json.fault; if (f) throw new Error('Teacher check, Mux message - ' + String(f).replace(/:(\\s|$)/g, ' - ')); return [];`, z);
  chain('Message from Mux', 'Read the message', 'Work out the signature', 'Really from Mux?', 'Something to save?', 'Save the video', 'Saved', 'Answer Mux', 'Raise a Mux fault'); link('Something to save?', 'Answer Mux', 1);
});

/* ---------- 2. clean-up ---------- */
const cleanup = job('LEA112 | App - teacher check: delete old videos (hourly) DRAFT, off until Cliff\'s yes', () => {
  add('Every hour', 'scheduleTrigger', 1.2, { rule: { interval: [{ field: 'hours', hoursInterval: 1, triggerAtMinute: 20 }] } });
  code('Ask what must go', `return [{ json: { fn: 'tc_to_delete', args: {} } }];`);
  rpc('What must go');
  code('One line each', HELP + `const r = read($input.first().json); if (!r.ok) throw new Error('Teacher check clean-up - the database answered ' + r.code);
const L = [], put = (kind, id, owner) => { if (id && /^[A-Za-z0-9]{6,80}$/.test(id)) L.push({ json: { kind, id, owner, method: kind === 'asset' ? 'DELETE' : 'PUT', url: 'https://api.mux.com/video/v1/' + (kind === 'asset' ? 'assets/' + id : 'uploads/' + id + '/cancel') } }); };
for (const c of r.body.checks) { c.assets.forEach(a => put('asset', a, 'c' + c.id)); if (!c.assets.length) c.uploads.forEach(u => put('upload', u, 'c' + c.id)); if (!c.assets.length && !c.uploads.length) L.push({ json: { kind: 'none', id: '', owner: 'c' + c.id, method: 'GET', url: 'https://api.mux.com/video/v1/uploads?limit=1' } }); }
for (const t of r.body.trash) { if (t.asset) put('asset', t.asset, 't' + t.id); else put('upload', t.upload, 't' + t.id); }
return L;`);
  http('Delete it at Mux', '={{ $json.method }}', '={{ $json.url }}', C.mux, { text: true });
  code('What is gone', `/* gone: Mux deleted it, or no longer has it. An upload that can't be cancelled (403) already became a video:
   Mux's own message about that video brings it back here to be deleted. Anything else is tried again next hour. */
const asked = $('One line each').all().map(i => i.json), got = $input.all().map(i => i.json), owners = {};
asked.forEach((a, n) => { const s = got[n] && got[n].statusCode, ok = a.kind === 'asset' ? [200, 204, 404].includes(s) : a.kind === 'upload' ? [200, 201, 403, 404].includes(s) : s === 200; owners[a.owner] = (owners[a.owner] !== false) && ok; });
const done = Object.entries(owners).filter(o => o[1]);
if (!done.length && asked.length) throw new Error('Teacher check clean-up - nothing could be deleted at Mux. It tries again next hour.');
return done.map(([o]) => ({ json: o[0] === 'c' ? { fn: 'tc_deleted', args: { p_check: o.slice(1) } } : { fn: 'tc_trash_done', args: { p_id: Number(o.slice(1)) } } }));`);
  rpc('Record it');
  code('Raise what failed', `const n = $('What is gone').all().length, bad = $input.all().filter(i => ![200, 204].includes(i.json.statusCode)).length;
const all = new Set($('One line each').all().map(i => i.json.owner)).size;
if (bad || n < all) throw new Error('Teacher check clean-up - ' + (all - n + bad) + ' of ' + all + ' could not be deleted. It tries again next hour.'); return [];`);
  chain('Every hour', 'Ask what must go', 'What must go', 'One line each', 'Delete it at Mux', 'What is gone', 'Record it', 'Raise what failed');
  code('Late reviews, once a day', HELP + `const r = read($input.first().json), h = new Date(Date.now() + 36000000).getUTCHours();
if (h === 8 && r.ok && r.body.late.length) throw new Error('Teacher check - ' + r.body.late.length + ' paid review(s) are late, numbers ' + r.body.late.join(', ')); return [];`, 240);
  link('What must go', 'Late reviews, once a day');
});

/* ---------- 3. emails ---------- */
const emails = job('LEA112 | App - teacher check: emails (every 10 min) DRAFT, off until Cliff\'s yes', () => {
  add('Every 10 minutes', 'scheduleTrigger', 1.2, { rule: { interval: [{ field: 'minutes', minutesInterval: 10 }] } });
  code('Ask what is due', `return [{ json: { fn: 'tc_mail', args: {} } }];`);
  rpc('Emails due');
  code('Write them', HELP + `const LIVE = ${LIVE}; /* false: every email goes to Resend's test inbox, never to a person */
const r = read($input.first().json); if (!r.ok) throw new Error('Teacher check emails - the database answered ' + r.code);
const E = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const day = d => new Date(d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
const clean = s => String(s || '').replace(/[\\r\\n]+/g, ' ').trim();
return r.body.map(m => {
  const who = clean(m.name) || 'A student', T = m.kind.startsWith('teacher'), go = T ? '${APP}/teacher.html' : '${APP}/#teacher-check';
  const has = m.comments ? m.comments + (m.comments === 1 ? ' comment' : ' comments') + ' on your video' + (m.reply ? ' and a video reply' : '') : 'a video reply';
  const w = { teacher_new: ['A new video to review from ' + who, ['A new video is ready for you to review.', 'It is due by ' + day(m.due_at) + '.'], 'Open the video'],
    teacher_due: [who + "'s video is due by " + day(m.due_at), ['This one is still waiting for your feedback.'], 'Open the video'],
    student_ready: ['Your personalized teacher check is ready', ['Hi ' + (clean(m.name) || 'there') + ',', String(m.message || ''), 'Your teacher left ' + has + '.', 'Your videos are deleted on ' + day(m.delete_after) + '. Your written comments stay in the app.'], 'See my feedback'],
    student_warn: ['Your teacher check videos are deleted on ' + day(m.delete_after), ['Hi ' + (clean(m.name) || 'there') + ',', "Watch your feedback again before then if you'd like to. Your teacher's written comments stay in the app."], 'See my feedback'] }[m.kind];
  const html = '<div style="font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#141414;max-width:560px">' + w[1].map(p => '<p style="white-space:pre-wrap">' + E(p) + '</p>').join('') + '<p><a href="' + go + '" style="display:inline-block;background:#d30e0f;color:#fff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:8px">' + w[2] + '</a></p><p style="font-size:13px;color:#6b6258">Lean Guitarist. Questions? Email info@leanguitarist.com.</p></div>';
  return { json: { check: m.check, kind: m.kind, idem: 'lea112-tc-' + m.kind + '-' + m.check, body: { from: 'Lean Guitarist <app@leanguitarist.com>', to: LIVE ? m.to : ['delivered+teacher-check@resend.dev'], reply_to: 'info@leanguitarist.com', subject: (LIVE ? '' : '[TEST] ') + w[0].slice(0, 180), html, text: w[1].join('\\n\\n') + '\\n\\n' + w[2] + ': ' + go, tags: [{ name: 'category', value: 'teacher_check' }, { name: 'send', value: 'tc-' + m.kind.replace('_', '-') }] } } };
});`);
  http('Send it', 'POST', 'https://api.resend.com/emails', C.resend, { headers: { 'Idempotency-Key': '={{ $json.idem }}' }, body: '={{ JSON.stringify($json.body) }}' });
  code('Which went', `const w = $('Write them').all().map(i => i.json), sent = $input.all().map((i, n) => ({ ok: [200, 201].includes(i.json.statusCode), m: w[n] })).filter(s => s.ok);
if (!sent.length && w.length) throw new Error('Teacher check emails - none of ' + w.length + ' could be sent. It tries again in 10 minutes.');
return sent.map(s => ({ json: { fn: 'tc_mailed', args: { p_check: s.m.check, p_kind: s.m.kind } } }));`);
  rpc('Record it');
  code('Raise what failed', `const w = $('Write them').all().length, ok = $input.all().filter(i => [200, 204].includes(i.json.statusCode)).length;
if (ok < w) throw new Error('Teacher check emails - ' + (w - ok) + ' of ' + w + ' not sent or not recorded. It tries again in 10 minutes; the same email is never sent twice.'); return [];`);
  chain('Every 10 minutes', 'Ask what is due', 'Emails due', 'Write them', 'Send it', 'Which went', 'Record it', 'Raise what failed');
});

const text = JSON.stringify([videos, cleanup, emails], null, 1) + '\n';
if (require.main === module) { fs.writeFileSync(path.join(__dirname, 'f11-teacher-check.json'), text); console.log('written: ' + [videos, cleanup, emails].map(j => j.nodes.length + ' steps').join(', ')); }
module.exports = { text };
