/* F16: writes tools/n8n/f16-encouragement-emails.workflow.json, the DRAFT of the n8n job
   "LEA112 | App - encouragement emails (hourly)". Run: node tools/n8n/f16-build-workflow.js
   The rules and the words are pasted from tools/n8n/f16-encouragement.js (the block between its
   two "---- shared" lines), so the job file never drifts from the tested code;
   tests/f16-rules.test.js fails if the JSON is out of date.

   The JSON is a file for review. It is not in n8n. Nothing here saves, publishes or runs a job.
   It holds no key: logins are named by the id n8n gives them, as the live jobs do. */
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'f16-encouragement.js'), 'utf8');
const MARK = '// ---- shared (pasted into n8n) ----';
const parts = src.split(MARK);
if (parts.length !== 3) throw new Error('f16-encouragement.js must hold exactly two "---- shared" lines');
const SHARED = MARK + parts[1] + MARK + '\n';

const SUPA = 'https://xoyatbnihfnbovnstewu.supabase.co';
const HOOK = 'https://n8n.srv895579.hstgr.cloud/webhook';
const cred = { supa: { httpHeaderAuth: { id: 'j15CfxEN8NMd4qW6', name: 'LEA112 | Supabase | app accounts' } },
  ghl: { httpHeaderAuth: { id: 'vzOuOUWwodCfWos3', name: 'LEA112 | GHL | pit' } },
  resend: { httpHeaderAuth: { id: 'SjSEsZBDHqsxsjRu', name: 'LEA112 | Resend | practice reminders' } },
  run: { httpHeaderAuth: { id: 'sTHUGMiZSoyYaDMN', name: 'ADZ | webhooks | run key' } } };
const SENT_LOG = 'SY27pojzXfDKAiHB', STOP_LIST = 'jb6tg3ysuBkkX2z2', TAP_LINKS = '6YHrcwxgoRzurS6r';

const settings = `// LEA112 | App - encouragement emails. The switches (PRD section 5d, F16).
// PAUSED stays true until Cliff has approved every wording in the chat and the legal check has run
// (PRD row F16). While it is true an hourly run picks and sends nothing. The Run webhook still
// works: "report" (the default there) lists who would get what and sends nothing; "test" sends
// one of each email to a staff test address only; "run" does what the hourly run does.
// TEACHER_CHECK_LIVE: the coaching email offers the app's teacher check; keep it in step with AS_CFG.live.
return [{ json: {
  PAUSED: true,
  TEACHER_CHECK_LIVE: true
} }];
`;

const who = `// Who gets which encouragement email on this run. The rules are tools/n8n/f16-encouragement.js in
// adzup-io/lean-guitarist-app (tested by tests/f16-rules.test.js); the block below is pasted from it unchanged.
${SHARED}
const S = $('Settings').first().json;
// The schedule always does a real run. The Run webhook does only what it is told, and anything
// else (no mode, a mistyped mode) is a report, which sends nothing.
let byHand = false; try { byHand = $('Run').isExecuted; } catch (e) {}
let body = {}; if (byHand) { try { body = $('Run').first().json.body || {}; } catch (e) {} }
const mode = !byHand ? 'run' : (['report', 'test', 'run'].includes(body.mode) ? body.mode : 'report');
const rows = n => { try { return $(n).all().map(i => i.json).filter(r => r && Object.keys(r).length); } catch (e) { return []; } };
const facts = rows('Facts').filter(r => r.user_id && r.email);
const stats = rows('Player stats').filter(r => r.user_id);
const summary = { summary: true, mode, at: new Date().toISOString(), paused: S.PAUSED, teacher_check_live: S.TEACHER_CHECK_LIVE, players: facts.length, player_stats_rows: stats.length };
if (mode === 'test') {
  // A test sends one of each email to a staff inbox ("to"); its links sign in as the app's test buyer, never a customer.
  const to = String(body.to || '').trim().toLowerCase();
  if (!/^cliff\\+[a-z0-9-]+@storydriven\\.video$|^delivered(\\+[a-z0-9-]+)?@resend\\.dev$/.test(to)) throw new Error('test needs a staff test address (cliff+...@storydriven.video or delivered+...@resend.dev) in "to"');
  const as = 'delivered+lg-test-link@resend.dev';
  const sample = {
    milestone: { code: 'h10', title: F16_MS.h10.t, say: F16_MS.h10.say, next: '25 hours played: 14 hours 55 minutes to go' },
    goal: { minutes: 72, days: 6, goal: 70 }, bestweek: { minutes: 95, days: 5, goal: 70, before: 80 }, comeback: { away: 10 },
    summary: { minutes: 45, days: 3, goal: 70, bestDay: 'Thursday', bestMinutes: 25, next: '5 hours played: 55 minutes to go' },
    coaching: { reason: '12 practice days in the last 28 days' } };
  // at most one of each of the 6 emails a run, whatever the request says
  const kinds = Array.isArray(body.kinds) && body.kinds.length ? Object.keys(sample).filter(k => body.kinds.includes(k)) : Object.keys(sample);
  // the test buyer's own unsubscribe token, so the link in a test email is a real one
  const me = facts.find(f => String(f.email).toLowerCase() === as) || {};
  // no test buyer row, or no signed token: no test email is built, and the answer says why
  if (!me.user_id || !me.off_token) return [{ json: Object.assign(summary, { refused: 'the test buyer (' + as + ') has no row or no unsubscribe token in the facts; open the app test link once, then try again' }) }];
  summary.test_buyer_emails_on = me.encouragement_emails !== false;
  // a budget across runs: at most 30 test emails in any 24 hours, counted from the shared sent log
  const dayAgo = Date.now() - 864e5;
  const testsToday = rows('Sent log').filter(r => r.test === true && /^enc_/.test(String(r.kind)) && new Date(r.sent_at).getTime() > dayAgo).length;
  summary.test_emails_last_24h = testsToday;
  if (testsToday + kinds.length > 30) return [{ json: Object.assign(summary, { refused: 'test budget: ' + testsToday + ' test emails in the last 24 hours, and this run asks for ' + kinds.length + ' more (the limit is 30)' }) }];
  return [{ json: summary }].concat(kinds.map(k => ({ json: { kind: k, key: 'test', also: [], data: sample[k], user_id: me.user_id || '', email: as, send_to: to, test: true, today: new Date().toISOString().slice(0, 10), off_token: me.off_token || '' } })));
}
// A real run by hand is refused near the top of the hour, when the engagement job runs, so the two jobs never pick from the shared sent log at the same moment
if (byHand && mode === 'run') { const m = new Date(summary.at).getUTCMinutes(); if (m < 10 || m > 50) return [{ json: Object.assign(summary, { refused: 'a real run by hand is allowed only from 10 to 50 minutes past the hour; it is ' + m + ' past' }) }]; }
// Supabase answers with 1,000 rows at most: a full page means players may be missing, so stop and alert, never send to a part of the list
if (facts.length >= 1000 || stats.length >= 1000) throw new Error('LEA112 encouragement emails: a read came back with 1,000 rows (the limit). Nothing was sent. The job needs paging before it runs again.');
if (mode === 'run' && S.PAUSED) return [{ json: { ...summary, note: 'paused: nothing picked, nothing sent' } }];
const pick = f16Pick(facts, stats, rows('Sent log'), rows('Do-not-email list'), { now: summary.at, anyHour: mode !== 'run', teacherCheckLive: !!S.TEACHER_CHECK_LIVE });
summary.this_run = pick.send.reduce((a, s) => { a[s.kind] = (a[s.kind] || 0) + 1; return a; }, {});
summary.skipped = pick.skipped; summary.quiet = pick.quiet;
if (mode === 'report') return [{ json: { ...summary, would_send: pick.send.map(s => ({ email: s.email, kind: s.kind, key: s.key, data: s.data })) } }];
return [{ json: summary }].concat(pick.send.map(s => ({ json: { ...s, mode } })));
`;

const build = `// Builds each encouragement email. The words are in f16Email below, pasted from
// tools/n8n/f16-encouragement.js. Do not change a word here: change it there, with Cliff's yes, and paste again.
// Skips anyone with email do-not-disturb in GHL.
${SHARED}
const TAP = '${HOOK}/lea112-app-in?t=';
const OFF = '${HOOK}/lea112-encouragement-off';
// a sign-in link is a key: made only from the system's secure random numbers, or not at all
const hex = n => { const a = new Uint8Array(n); if (!(globalThis.crypto && globalThis.crypto.getRandomValues)) throw new Error('LEA112 encouragement emails: no secure random numbers here, so no sign-in link was made and nothing was sent'); globalThis.crypto.getRandomValues(a); return Array.from(a, b => b.toString(16).padStart(2, '0')).join(''); };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const btn = (text, url) => \`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px;"><tr><td align="center" bgcolor="#d30e0f" style="border-radius:6px;"><a href="\${url}" style="display:inline-block;padding:14px 28px;font-family:'Open Sans',Arial,Helvetica,sans-serif;font-size:17px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:6px;">\${esc(text)}</a></td></tr></table><p style="margin:6px 0 22px;font-size:13px;line-height:1.5;color:#666666;">Or open this link: <a href="\${url}" style="color:#d30e0f;word-break:break-all;">\${url}</a></p>\`;
const ask = t => \`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px;"><tr><td class="askbox" bgcolor="#f3f3f3" style="background:#f3f3f3;border:1px solid #e3e3e3;border-radius:8px;padding:18px 20px;font-family:'Open Sans',Arial,Helvetica,sans-serif;font-size:17px;line-height:1.6;color:#111111;">\${t}</td></tr></table>\`;
const P = t => \`<p style="margin:0 0 18px;">\${t}</p>\`;
const sig = '<p style="margin:0 0 18px;">Joakim Groesvik<br>Head Teacher, Lean Guitarist<br><a href="mailto:info@leanguitarist.com" style="color:#222222;">info@leanguitarist.com</a></p>';
const page = (subject, pre, inner, unsub) => \`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>\${esc(subject)}</title><style>body{margin:0;padding:0;width:100%!important;-webkit-text-size-adjust:100%}a{color:#d30e0f}@media (max-width:620px){.wrap{width:100%!important}.pad{padding-left:20px!important;padding-right:20px!important}}@media (prefers-color-scheme: dark){.canvas{background:#111111!important}.card{background:#1c1c1c!important}.body-text,.body-text p{color:#eeeeee!important}.foot,.foot p{color:#aaaaaa!important}.askbox{background:#2a2a2a!important;border-color:#3a3a3a!important;color:#ffffff!important}.foot a{color:#ff6b6b!important}}</style></head><body style="margin:0;padding:0;background:#f2f2f2;"><div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">\${esc(pre)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div><table role="presentation" class="canvas" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f2f2f2" style="background:#f2f2f2;"><tr><td align="center" style="padding:24px 12px;"><table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;"><tr><td align="center" bgcolor="#000000" style="background:#000000;padding:20px 24px;border-radius:8px 8px 0 0;"><a href="https://leanguitarist.com" style="text-decoration:none;"><img src="https://offers.leanguitarist.com/lean-guitarist-logo.png" width="180" height="78" alt="Lean Guitarist" style="display:block;width:180px;height:auto;border:0;outline:none;"></a></td></tr><tr><td class="card pad body-text" bgcolor="#ffffff" style="background:#ffffff;padding:32px 40px 16px;font-family:'Open Sans',Arial,Helvetica,sans-serif;font-size:17px;line-height:1.6;color:#222222;">\${inner}</td></tr><tr><td class="card pad foot" bgcolor="#ffffff" style="background:#ffffff;padding:0 40px 28px;border-radius:0 0 8px 8px;font-family:'Open Sans',Arial,Helvetica,sans-serif;font-size:13px;line-height:1.55;color:#666666;"><div style="border-top:1px solid #e3e3e3;padding-top:18px;"><p style="margin:0 0 8px;">Lean Guitarist, sent by Adzup Pty Ltd. Questions: <a href="mailto:info@leanguitarist.com" style="color:#d30e0f;">info@leanguitarist.com</a></p><p style="margin:0 0 8px;">Lean Guitarist, 1 Ocean Street, Burleigh Heads, Queensland 4220, Australia</p><p style="margin:0;"><a href="\${unsub}" style="color:#d30e0f;text-decoration:underline;">Unsubscribe</a></p></div></td></tr></table></td></tr></table></body></html>\`;
const people = $('Only people').all(); const ups = $input.all();
const out = []; const skipped = [];
people.forEach((it, i) => {
  const p = it.json; const r = (ups[i] && ups[i].json) || {}; const c = (r.body && r.body.contact) || r.contact || {};
  const cid = c.id || '';
  if (!cid) { skipped.push({ email: p.email, kind: 'enc_' + p.kind, why: 'no GHL contact', test: !!p.test }); return; }
  const dnd = !!c.dnd || !!(c.dndSettings && c.dndSettings.Email && c.dndSettings.Email.status === 'active');
  if (dnd) { skipped.push({ email: p.email, kind: 'enc_' + p.kind, why: 'email do-not-disturb in GHL', test: !!p.test }); return; }
  // no unsubscribe link, no email: the token comes from the database with the player's facts
  if (!p.off_token && !p.test) { skipped.push({ email: p.email, kind: 'enc_' + p.kind, why: 'no unsubscribe token', test: false }); return; }
  const firstRaw = String(c.firstName || c.firstNameRaw || p.first_name || '').trim().split(/\\s+/)[0];
  const first = firstRaw && /^[A-Za-z][A-Za-z'\\-]{0,30}$/.test(firstRaw) ? firstRaw.charAt(0).toUpperCase() + firstRaw.slice(1) : 'there';
  const m = f16Email(p.kind, p.data); if (!m) return;
  const token = hex(20); const url = m.url || TAP + token;
  const unsub = p.off_token ? OFF + '?t=' + encodeURIComponent(p.off_token) : OFF;
  const list = m.list ? P(m.list.map((x, n) => (n + 1) + '. ' + esc(x)).join('<br>')) : '';
  const inner = P('Hi ' + esc(first) + ',') + m.paras.map(x => P(esc(x))).join('') + list + (m.after || []).map(x => P(esc(x))).join('') + btn(m.button, url) + ask('<b>' + esc(m.ask[0]) + '</b>' + esc(m.ask[1])) + sig;
  const text = ['Hi ' + first + ','].concat(m.paras, m.list ? [m.list.map((x, n) => (n + 1) + '. ' + x).join('\\n')] : [], m.after || [], [m.button + ': ' + url, m.ask.join(''), 'Joakim Groesvik\\nHead Teacher, Lean Guitarist\\ninfo@leanguitarist.com']).join('\\n\\n')
    + '\\n\\n--\\nLean Guitarist, sent by Adzup Pty Ltd. Questions: info@leanguitarist.com\\nLean Guitarist, 1 Ocean Street, Burleigh Heads, Queensland 4220, Australia\\nUnsubscribe: ' + unsub + '\\n';
  const send = { from: 'Joakim from Lean Guitarist <info@leanguitarist.com>', to: [p.send_to || p.email], reply_to: 'info@leanguitarist.com', subject: (p.test ? '[TEST] ' : '') + m.subject, html: page(m.subject, m.pre, inner, unsub), text,
    headers: { 'List-Unsubscribe': '<' + unsub + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }, tags: [{ name: 'category', value: 'app_encouragement' }, { name: 'kind', value: p.kind }] };
  out.push({ json: { kind: 'enc_' + p.kind, user_id: p.user_id || '', email: p.email, send_to: p.send_to || p.email, contact_id: cid, test: !!p.test, subject: m.subject, today: p.today, token, expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
    note_key: f16Note(p, 'resend to ' + (p.send_to || p.email)),
    // one send per player and key (a milestone, a week, a break), whatever the day: a second try of the same email is refused by Resend
    idem: p.test ? 'lea112-enc-test-' + Date.now() + '-' + p.kind : 'lea112-enc-' + p.user_id + '-' + (p.key === 'coach' ? 'coach:' + p.today : p.key), send } });
});
return out.concat(skipped.map(s => ({ json: { skip: true, ...s } })));
`;

const offPage = `// The unsubscribe link. GET (a click in the email) shows a page with one button and changes
// nothing, so a mail scanner or link preview that opens the link switches nothing off. POST (the
// page's button, or the mail app's own one-click button) asks the database to switch the player's
// encouragement emails off.
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const APP = 'https://app.leanguitarist.com';
const HOW = 'open the app, tap the account button at the top right and choose "Encouragement emails".';
const page = (title, inner) => \`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>\${esc(title)} | Lean Guitarist</title></head>
<body style="margin:0;background:#f4f2ef;font-family:Helvetica,Arial,sans-serif;color:#141414">
<div style="max-width:480px;margin:0 auto;padding:48px 20px">
<p style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#d30e0f;font-weight:bold;margin:0 0 10px">Lean Guitarist</p>
<h1 style="font-size:26px;line-height:1.25;margin:0 0 14px">\${esc(title)}</h1>
\${inner}
</div></body></html>\`;
const p = s => \`<p style="font-size:16px;line-height:1.5;margin:0 0 18px">\${s}</p>\`;
const btn = \`<a href="\${APP}" style="display:inline-block;background:#d30e0f;color:#fff;text-decoration:none;font-weight:bold;font-size:16px;padding:13px 22px;border-radius:10px">Open the app</a>\`;
const mode = $input.first().json.__mode;
let out;
if (mode === 'confirm') {
  const t = String(($input.first().json.query || {}).t || '').slice(0, 200);
  out = { status: 200, html: page('Unsubscribe from encouragement emails', \`<form method="post" action="${HOOK}/lea112-encouragement-off?t=\${encodeURIComponent(t)}">
\${p('Press the button to stop the encouragement emails from Lean Guitarist.')}
<button type="submit" style="background:#d30e0f;color:#fff;border:0;font-weight:bold;font-size:16px;padding:13px 22px;border-radius:10px;cursor:pointer">Unsubscribe</button>
</form>\`) };
} else {
  const r = $input.first().json;
  const ok = r.statusCode >= 200 && r.statusCode < 300;
  // the database answers with a JSON string ("off" or "invalid"), read as text
  const said = String(r.body !== undefined ? r.body : (r.data || '')).replace(/"/g, '').trim();
  if (ok && said === 'off') {
    out = { status: 200, html: page("You're unsubscribed", p("You won't get encouragement emails from Lean Guitarist any more.") + p('To turn them back on, ' + esc(HOW)) + btn) };
  } else if (ok && said === 'invalid') {
    out = { status: 400, html: page("This link didn't work", p('To stop the emails, ' + esc(HOW).replace(/\\.$/, '') + ' and switch it off. Or reply to any of our emails and we will do it for you.') + btn) };
  } else {
    out = { status: 500, failed: JSON.stringify(r.body || r.error || r.statusCode).slice(0, 300),
            html: page('Something went wrong', p('Your encouragement emails are still on. Please try the link again in a minute, or ' + esc(HOW).replace(/\\.$/, '') + ' and switch it off.') + btn) };
  }
}
return [{ json: out }];
`;

let y = 0;
const N = (id, name, type, typeVersion, x, yy, parameters, extra) => Object.assign({ id, name, type: 'n8n-nodes-base.' + type, typeVersion, position: [x, yy], parameters }, extra || {});
const get = (id, name, x, url, extra) => N(id, name, 'httpRequest', 4.2, x, 0, { url, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: {} }, Object.assign({ executeOnce: true, alwaysOutputData: true, credentials: cred.supa }, extra || {}));
const table = (id, name, x, tableId) => N(id, name, 'dataTable', 1.1, x, 0, { operation: 'get', dataTableId: { __rl: true, mode: 'id', value: tableId }, returnAll: true }, { executeOnce: true, alwaysOutputData: true });
const filt = (id, name, x, yy, left) => N(id, name, 'filter', 2.2, x, yy, { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [{ id: id + '1', leftValue: left, rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' }, options: {} });
const col = id => ({ id, displayName: id, required: false, defaultMatch: false, display: true, type: id === 'test' ? 'boolean' : id.endsWith('_at') ? 'dateTime' : id === 'used_count' ? 'number' : 'string', readOnly: false, removed: false });
const insert = (id, name, x, yy, tableId, value) => N(id, name, 'dataTable', 1.1, x, yy, { dataTableId: { __rl: true, mode: 'id', value: tableId }, columns: { mappingMode: 'defineBelow', value, matchingColumns: [], schema: Object.keys(value).map(col) }, options: {} });
const ghlHeaders = [{ name: 'Accept', value: 'application/json' }, { name: 'Version', value: '2021-07-28' }];
const OK = "($json.statusCode >= 200 && $json.statusCode < 300 && !!($json.body && $json.body.id))";

const nodes = [
  N('h', 'Every hour', 'scheduleTrigger', 1.2, -400, -144, { rule: { interval: [{ field: 'cronExpression', expression: '0 10 * * * *' }] } }),
  N('w', 'Run', 'webhook', 2, -400, 112, { httpMethod: 'POST', path: 'lea112-app-encourage-5c2e9a', authentication: 'headerAuth', responseMode: 'responseNode', options: {} }, { webhookId: 'f16e0c5a-2b7d-4c1e-9a3f-6d8b1e4c7a25', credentials: cred.run }),
  N('st', 'Settings', 'code', 2, -208, 0, { jsCode: settings }, { executeOnce: true }),
  // Supabase answers with 1,000 rows at most. The hourly run asks only for the players it is 6pm for
  // (a few at a time); a report by hand reads the first 1,000 players in a fixed order and says how many it read.
  get('fa', 'Facts', 0, "={{ '" + SUPA + "/rest/v1/encouragement_facts?select=*&order=user_id&limit=1000' + ($('Run').isExecuted ? '' : '&time_zone_known=is.true&local_hour=eq.18') }}"),
  get('ps', 'Player stats', 208, '', { parameters: { url: SUPA + '/rest/v1/player_stats?select=user_id,ready_for_coaching,ready_reason&ready_for_coaching=is.true&order=user_id&limit=1000', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { response: { response: { neverError: true } } } } }),
  table('dn', 'Do-not-email list', 400, STOP_LIST),
  table('sl', 'Sent log', 608, SENT_LOG),
  N('pn', 'Who gets what', 'code', 2, 800, 0, { jsCode: who }, { executeOnce: true }),
  N('rs', 'Run summary', 'filter', 2.2, 1008, -208, { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [
    { id: 'rs1', leftValue: "={{ $json.summary === true && $('Run').isExecuted }}", rightValue: true, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' }, options: {} }),
  N('ra', 'Answer the Run webhook', 'respondToWebhook', 1.1, 1200, -208, { respondWith: 'json', responseBody: '={{ JSON.stringify($json) }}', options: {} }),
  N('op', 'Only people', 'code', 2, 1008, 0, { jsCode: "// Drops the run summary; one item per person to email.\nreturn $input.all().filter(i => !i.json.summary);" }),
  N('gc', 'GHL contact', 'httpRequest', 4.2, 1200, 0, { method: 'POST', url: 'https://services.leadconnectorhq.com/contacts/upsert', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendHeaders: true, headerParameters: { parameters: ghlHeaders }, sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify({ locationId: 'tMXbUsls4sxBMSU2aCYm', email: $json.email }) }}", options: { batching: { batch: { batchSize: 1, batchInterval: 250 } }, response: { response: { neverError: true } } } }, { credentials: cred.ghl }),
  N('be', 'Build the emails', 'code', 2, 1408, 0, { jsCode: build }),
  filt('rd', 'Ready to send', 1600, 0, '={{ !!$json.send && !!$json.token }}'),
  // Read again, just before sending, who has switched the emails off since the run began (the app switch or the unsubscribe link)
  N('so', 'Switched off since', 'httpRequest', 4.2, 1808, 0, { url: "={{ '" + SUPA + "/rest/v1/player_settings?select=user_id&encouragement_emails=is.false&user_id=in.(' + $('Ready to send').all().map(i => i.json.user_id).filter(Boolean).join(',') + ')' }}", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: {} }, { executeOnce: true, alwaysOutputData: true, credentials: cred.supa }),
  N('sw', 'Still wanted', 'code', 2, 2000, 0, { jsCode: "// Drops anyone who switched the emails off after the run picked them (a staff test email always goes: it is for a staff inbox). If the read above failed, the run stopped there and nothing is sent.\nconst off = new Set($input.all().map(i => i.json.user_id).filter(Boolean));\nreturn $('Ready to send').all().filter(i => i.json.test === true || !off.has(i.json.user_id)).map(i => ({ json: i.json }));" }),
  insert('tk', 'Save the one-tap links', 2208, -208, TAP_LINKS, { token: '={{ $json.token }}', email: '={{ $json.email }}', kind: '={{ $json.kind }}', expires_at: '={{ $json.expires_at }}', used_count: '={{ 0 }}', test: '={{ $json.test }}' }),
  N('sr', 'Send with Resend', 'httpRequest', 4.2, 2208, 112, { method: 'POST', url: 'https://api.resend.com/emails', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendHeaders: true, headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Idempotency-Key', value: '={{ $json.idem }}' }] }, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.send) }}', options: { batching: { batch: { batchSize: 1, batchInterval: 700 } }, response: { response: { fullResponse: true, neverError: true } } } }, { credentials: cred.resend }),
  insert('lr', 'Log the send', 2400, 112, SENT_LOG, { email: "={{ $('Still wanted').item.json.email }}", kind: "={{ $('Still wanted').item.json.kind }}", sent_at: '={{ new Date().toISOString() }}', resend_id: "={{ ($json.body && $json.body.id) || '' }}", status: `={{ ${OK} ? 'sent' : 'failed' }}`, note: `={{ $('Still wanted').item.json.note_key + (${OK} ? '' : ' ' + JSON.stringify($json.body || $json.error || '').slice(0,300)) }}`, test: "={{ $('Still wanted').item.json.test }}" }),
  N('os', 'Only sent ones', 'filter', 2.2, 2608, 112, { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [
    { id: 'os1', leftValue: "={{ $json.status }}", rightValue: 'sent', operator: { type: 'string', operation: 'equals' } }], combinator: 'and' }, options: {} }),
  N('gn', 'Log a note on the contact', 'httpRequest', 4.2, 2800, 112, { method: 'POST', url: "=https://services.leadconnectorhq.com/contacts/{{ $('Still wanted').item.json.contact_id }}/notes", authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendHeaders: true, headerParameters: { parameters: ghlHeaders.concat([{ name: 'Content-Type', value: 'application/json' }]) }, sendBody: true, specifyBody: 'json',
    jsonBody: "={{ JSON.stringify({ body: '' + ($('Still wanted').item.json.test ? 'TEST: ' : '') + 'App encouragement email sent (' + $('Still wanted').item.json.today + '): ' + $('Still wanted').item.json.kind.replace('enc_', '') + ', subject \"' + $('Still wanted').item.json.subject + '\". Resend id ' + $json.resend_id + '.' }) }}", options: { response: { response: { neverError: true, fullResponse: true } } } }, { credentials: cred.ghl }),
  N('na', 'Alert if a note failed', 'code', 2, 3008, 112, { jsCode: "// The email went, but its note did not reach the GHL contact: tell the error handler. The email is never sent again to repair a note.\nconst bad = $input.all().filter(i => !(i.json.statusCode >= 200 && i.json.statusCode < 300));\nif (bad.length) throw new Error('LEA112 encouragement emails: ' + bad.length + ' sent email(s) have no note on the GHL contact (status ' + bad.map(i => i.json.statusCode).join(', ') + '). The emails went; add the notes by hand from the sent log.');\nreturn [];" }),
  filt('sk', 'Skipped', 1600, 304, '={{ $json.skip === true }}'),
  insert('ls', 'Log skip', 1808, 400, SENT_LOG, { email: '={{ $json.email }}', kind: '={{ $json.kind }}', sent_at: '={{ new Date().toISOString() }}', status: 'skipped', note: '={{ $json.why }}', test: '={{ $json.test }}' }),
  // the unsubscribe link
  N('offwh', 'Unsubscribe link', 'webhook', 2.1, -400, 620, { multipleMethods: true, httpMethod: ['GET', 'POST'], path: 'lea112-encouragement-off', responseMode: 'responseNode', options: {} }, { webhookId: 'f16e0c5a-7a41-4d2b-8c96-0b5e3f1d9a72' }),
  N('offc', 'Mark as confirm page', 'set', 3.4, -160, 520, { mode: 'manual', includeOtherFields: true, assignments: { assignments: [{ id: 'm1', name: '__mode', value: 'confirm', type: 'string' }] }, options: {} }),
  N('offdb', 'Turn off in the database', 'httpRequest', 4.2, -160, 720, { method: 'POST', url: SUPA + '/rest/v1/rpc/turn_off_encouragement', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } }, sendHeaders: true, headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] }, sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify({ p_token: String(($json.query && $json.query.t) || '').slice(0, 200) }) }}" }, { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, credentials: cred.supa }),
  N('offpg', 'Build the page', 'code', 2, 80, 620, { jsCode: offPage }),
  N('offrs', 'Show the page', 'respondToWebhook', 1.1, 320, 620, { respondWith: 'text', responseBody: '={{ $json.html }}', options: { responseCode: '={{ $json.status }}', responseHeaders: { entries: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }, { name: 'Cache-Control', value: 'no-store' }] } } }),
  N('offer', 'Alert if it failed', 'code', 2, 560, 620, { jsCode: "// A database failure on the unsubscribe link goes to the global error handler.\nconst j = $input.first().json;\nif (j.status === 500) throw new Error('LEA112 encouragement unsubscribe link: turn_off_encouragement failed: ' + j.failed);\nreturn [];\n" }),
];
const to = (...names) => ({ main: [names.map(node => ({ node, type: 'main', index: 0 }))] });
const connections = {
  'Every hour': to('Settings'), 'Run': to('Settings'), 'Settings': to('Facts'), 'Facts': to('Player stats'), 'Player stats': to('Do-not-email list'),
  'Do-not-email list': to('Sent log'), 'Sent log': to('Who gets what'), 'Who gets what': to('Run summary', 'Only people'), 'Run summary': to('Answer the Run webhook'), 'Only people': to('GHL contact'),
  'GHL contact': to('Build the emails'), 'Build the emails': to('Ready to send', 'Skipped'), 'Ready to send': to('Switched off since'), 'Switched off since': to('Still wanted'), 'Still wanted': to('Save the one-tap links', 'Send with Resend'), 'Log a note on the contact': to('Alert if a note failed'),
  'Send with Resend': to('Log the send'), 'Log the send': to('Only sent ones'), 'Only sent ones': to('Log a note on the contact'), 'Skipped': to('Log skip'),
  'Unsubscribe link': { main: [[{ node: 'Mark as confirm page', type: 'main', index: 0 }], [{ node: 'Turn off in the database', type: 'main', index: 0 }]] },
  'Mark as confirm page': to('Build the page'), 'Turn off in the database': to('Build the page'), 'Build the page': to('Show the page'), 'Show the page': to('Alert if it failed'),
};
const workflow = {
  name: 'LEA112 | App - encouragement emails (hourly)',
  active: false,
  nodes, connections,
  settings: { saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none', /* a finished run keeps no copy of its emails, links or practice figures; the sent log is the record. A failed run keeps its data so it can be fixed */ errorWorkflow: 'fj3dnh1Et1QkJus1', timezone: 'Australia/Brisbane', executionOrder: 'v1' },
  tags: [{ name: 'LEA112' }],
  meta: { draft: 'F16. Not in n8n. Built by tools/n8n/f16-build-workflow.js from tools/n8n/f16-encouragement.js. PAUSED is true in Settings.' },
};
const outFile = path.join(__dirname, 'f16-encouragement-emails.workflow.json');
const text = JSON.stringify(workflow, null, 2) + '\n';
if (require.main === module) { fs.writeFileSync(outFile, text); console.log('wrote ' + path.relative(process.cwd(), outFile) + ' (' + nodes.length + ' nodes)'); }
module.exports = { text, outFile, workflow, SHARED };
