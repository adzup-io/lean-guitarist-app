// Runs an n8n job's own JSON on this machine: its Code steps, expressions and branches, with every request
// answered by the test. Used by f11-real.mjs and f11-mux.mjs. It covers the step types tools/n8n/f11-teacher-check.json uses.
import crypto from 'node:crypto';
const AF = Object.getPrototypeOf(async () => {}).constructor;
export async function runJob(job, start, item, { net, hookSecret, playKey, only, mac, sign }) {
  const out = {}, faults = []; let reply = null, steps = 0;
  const ref = n => { if (!out[n]) throw new Error(`"${n}" has not run`); const a = out[n]; return { first: () => a[0], all: () => a, item: a[0] }; };
  const expr = (v, it, all) => {
    if (typeof v !== 'string' || v[0] !== '=') return v; v = v.slice(1);
    const ev = c => new Function('$json', '$', '$input', 'return (' + c + ')')(it.json, ref, { first: () => all[0], all: () => all });
    const whole = /^\{\{([\s\S]*)\}\}$/.exec(v.trim()); if (whole && !whole[1].includes('}}')) return ev(whole[1]);
    return v.replace(/\{\{([\s\S]*?)\}\}/g, (_, c) => String(ev(c)));
  };
  const queue = [[start, [item]]];
  while (queue.length) {
    const [name, items] = queue.shift(), n = job.nodes.find(x => x.name === name), p = n.parameters, t = n.type.split('.').pop(); if (++steps > 200) throw new Error('loop');
    let outs = [items];
    try {
      if (t === 'code') { const r = await new AF('$input', '$', p.jsCode).call({ helpers: { getBinaryDataBuffer: async i => items[i].raw } }, { first: () => items[0], all: () => items }, ref); outs = [r]; }
      else if (t === 'if') { const yes = [], no = []; for (const it of items) (expr(p.conditions.conditions[0].leftValue, it, items) === true ? yes : no).push(it); outs = [yes, no]; }
      else if (t === 'httpRequest') { const r = []; for (const it of items) { const headers = {}; for (const h of ((p.headerParameters || {}).parameters || [])) headers[h.name.toLowerCase()] = expr(h.value, it, items);
        const a = await net({ step: name, method: expr(p.method, it, items), url: expr(p.url, it, items), headers, cred: n.credentials && Object.values(n.credentials)[0].name, body: p.sendBody ? JSON.parse(expr(p.jsonBody, it, items)) : null }); r.push({ json: a instanceof Error ? { error: a.message } : { statusCode: a.status, headers: {}, body: a.body } }); } outs = [r]; }
      else if (t === 'crypto') outs = [items.map(it => ({ json: { ...it.json, [p.dataPropertyName]: mac || crypto.createHmac('sha256', hookSecret).update(expr(p.value, it, items)).digest(p.encoding) } }))];
      else if (t === 'jwt' && sign) outs = [await Promise.all(items.map(async it => ({ json: await sign(JSON.parse(expr(p.claimsJson, it, items)).sub) })))];
      else if (t === 'jwt') outs = [items.map(it => { const b = o => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url'), d = b({ alg: p.options.algorithm, typ: 'JWT', ...JSON.parse(p.headerClaims) }) + '.' + b(expr(p.claimsJson, it, items)); return { json: { token: d + '.' + crypto.sign('RSA-SHA256', Buffer.from(d), playKey).toString('base64url') } }; })];
      else if (t === 'respondToWebhook') reply = { status: Number(expr(p.options.responseCode, items[0], items)), body: JSON.parse(expr(p.responseBody, items[0], items)) };
      else if (t !== 'webhook' && t !== 'scheduleTrigger') throw new Error('step type not covered: ' + t);
    } catch (e) { faults.push(name + ': ' + e.message); break; }
    out[name] = outs.flat();
    ((job.connections[name] || {}).main || []).forEach((to, i) => { if (outs[i] && outs[i].length) for (const c of to) if (!only || only !== c.node) queue.push([c.node, outs[i]]); });
  }
  return { reply, faults, out };
}
