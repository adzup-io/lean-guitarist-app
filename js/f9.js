/* F9: coach notes after every exercise, and "what your coach has seen improve".
   The screen part. The rules are in js/f9-engine.js (loaded first); the plan is
   docs/004-f9-coach-notes-plan.md.

   How it joins the app without changing another feature's file: every measured
   exercise saves its numbers with msAdd (js/drill.js). This file wraps msAdd, so a
   note is written for each new measurement, whichever feature saved it (the chord
   drill, the chord check, and F8's live coach once it is merged). Load it after
   js/drill.js.

   The note card goes under the exercise's own result (F9_PLACES). Those screens redraw
   themselves, so an observer puts the card back while the result it belongs to is
   still showing.

   F9_CFG.url is the n8n job's address. Empty (the way to switch AI notes off for everyone),
   or for a player who has not said yes to AI notes, every note is written by the rules on the
   phone and nothing is sent. */
(function () {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (typeof f9Payload !== "function") return; /* js/f9-engine.js did not load */

  const F9_CFG = window.F9_CFG = Object.assign({
    url: "https://n8n.srv895579.hstgr.cloud/webhook/lea112-coach-note-4cb4bed0e782326d", /* the n8n webhook; empty = notes by the rules only */
    waitMs: 15000,    /* the rules note shows at once; an AI note that comes within this takes its place. 25 Dec 2026: the AI service took 6.5 to 10 seconds on 12 calls; 15 covers the job's own 12 second limit for it */
    keep: 60          /* notes kept on this device */
  }, window.F9_CFG || {});

  /* where each kind's note goes: the first of these on the page */
  const F9_PLACES = { drill: ["drResult"], chordcheck: ["ccResult"], strum: ["f8Trend", "f8Result"] };
  const F9_WATCH = ["drillBox", "checkBox", "f8Result"];
  const NOTES_KEY = "lg_f9_notes";
  const AI_KEY = "lg_f9_ai"; /* this device's answers about AI notes: {account number: "yes" | "no"} */
  const current = {}; /* kind -> {id, text, src: "ai" | "rules", wait: true while an AI note may still come} */

  const store = () => (typeof LS !== "undefined" ? LS : { get: (k, d) => d, set() {} });
  const h = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const signedIn = () => typeof plSignedIn === "function" && plSignedIn();
  const who = () => (signedIn() && typeof sbUser !== "undefined" && sbUser ? sbUser.id : "");
  /* ---------- AI notes only after a yes ----------
     Until the player taps Yes, nothing is sent and the rules on the phone write every note. The
     answer is kept per account on this device; the switch is on the "seen improve" card. */
  const aiAnswer = () => { const a = store().get(AI_KEY, {}), u = who(); return u && a && typeof a === "object" && (a[u] === "yes" || a[u] === "no") ? a[u] : ""; };
  const aiReady = () => !!F9_CFG.url && signedIn() && typeof sb !== "undefined" && !!sb;
  function aiSet(yes) {
    const u = who(); if (!u) return;
    const old = store().get(AI_KEY, {}), a = old && typeof old === "object" && !Array.isArray(old) ? old : {};
    a[u] = yes ? "yes" : "no"; store().set(AI_KEY, a);
    showAll(); renderImprove();
  }
  function ops(kind, task, x) { try { if (window.LGOps) { if (kind === "err") LGOps.logError(task, x); else LGOps.logCost(task, "n8n:call", 1); } } catch (_) {} }

  /* ---------- notes kept on this device ---------- */
  function notesLoad() { const a = store().get(NOTES_KEY, []); return Array.isArray(a) ? a : []; }
  function notesAdd(entry, text, src, u) {
    const a = notesLoad(), n = { id: entry.id, u, d: entry.d, k: entry.k, l: entry.l, text, src }, at = a.findIndex(x => x.id === entry.id);
    if (at >= 0) a[at] = n; else a.push(n); /* an AI note takes its own note's place: a late one is not the latest */
    store().set(NOTES_KEY, a.slice(-F9_CFG.keep));
  }
  /* this account's notes, newest first; signed out, only notes made signed out */
  function notesView() { const u = who(); return notesLoad().filter(n => (n.u || "") === u).reverse(); }

  /* ---------- the card ---------- */
  function place(kind) {
    const ids = F9_PLACES[kind] || [];
    for (let i = 0; i < ids.length; i++) { const el = document.getElementById(ids[i]); if (el && !el.hidden) return el; }
    return null;
  }
  function cardHtml(c) {
    return '<div class="k">Coach note' + (c.src === "ai" ? " &middot; written by AI" : "") + '</div><p class="f9-text">' + h(c.text) + "</p>" + (c.wait ? '<p class="f9-small f9-wait">AI is writing your note...</p>' : "");
  }
  /* the question, under the first notes until it is answered. ph-no-capture: the analytics tool does not record it */
  const ASK_HTML = '<p><b>Want AI to write your coach notes?</b> We\'d send the chords and your scores from the chord drill and chord check to an AI service, never your name, email or any sound. We keep the notes with your account. You can switch it off under "What your coach has seen improve". <a href="https://leanguitarist.com/privacy-policy" target="_blank" rel="noopener">Privacy policy</a></p>' +
    '<div class="f9-btns"><button type="button" class="btn" onclick="LGCoach.answer(true)">Yes</button><button type="button" class="btn ghost" onclick="LGCoach.answer(false)">Not now</button></div>';
  function showAsk(at) {
    const need = aiReady() && !aiAnswer() && !document.getElementById("udAsk"); /* one question at a time: the usage data one (js/activity.js) goes first */ let el = at.querySelector(".f9-ask");
    if (!need) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.className = "f9-ask ph-no-capture"; el.innerHTML = ASK_HTML; at.appendChild(el); }
  }
  function show(kind) {
    const c = current[kind]; if (!c) return;
    const at = place(kind); if (!at) return;
    let card = at.querySelector(".f9-note");
    if (!card) { card = document.createElement("div"); card.className = "f9-note"; card.setAttribute("role", "status"); card.setAttribute("aria-live", "polite"); at.appendChild(card); }
    const state = c.wait ? "wait" : c.src;
    if (card.dataset.id !== c.id || card.dataset.src !== state) { card.dataset.id = c.id; card.dataset.src = state; card.innerHTML = cardHtml(c); }
    showAsk(at);
  }
  function showAll() { Object.keys(current).forEach(show); }
  function settle(entry, text, src, u) {
    const c = current[entry.k];
    notesAdd(entry, text, src, u);
    if (c && c.id === entry.id) { c.text = text; c.src = src; c.wait = false; show(entry.k); }
    renderImprove();
  }

  /* ---------- asking the coach (n8n, then Kie) ---------- */
  async function ask(payload) {
    const ac = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), F9_CFG.waitMs) : 0;
    try {
      const s = await sb.auth.getSession();
      const tok = s && s.data && s.data.session && s.data.session.access_token; if (!tok) throw new Error("no session");
      ops("cost", "coach note: ask");
      const r = await fetch(F9_CFG.url, { method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer " + tok }, body: JSON.stringify(payload), signal: ac ? ac.signal : undefined });
      if (!r.ok) throw new Error("coach note " + r.status);
      const j = await r.json();
      const text = j && typeof j.note === "string" ? j.note.trim() : "";
      const bad = text ? f9NoteOk(text, payload) : "no note";
      if (bad) throw new Error("coach note refused: " + bad);
      return text;
    } finally { clearTimeout(timer); }
  }
  function onMeasurement(entry) {
    let all = []; try { all = typeof msView === "function" ? msView() : []; } catch (_) {}
    const payload = f9Payload(entry, all, entry.d);
    if (!payload) return;
    const rules = f9RuleNote(payload); if (!rules) return;
    /* in the routine a drill's result shows for 6 seconds (js/drill.js), too short for an AI note */
    const quick = entry.k === "drill" && typeof dr !== "undefined" && dr.fromRoutine && typeof drInRoutine === "function" && drInRoutine();
    const u = who(), canAsk = !quick && aiReady() && aiAnswer() === "yes" && navigator.onLine !== false;
    current[entry.k] = { id: entry.id, text: rules, src: "rules", wait: false };
    settle(entry, rules, "rules", u);
    if (!canAsk) return;
    current[entry.k].wait = true; show(entry.k);
    const done = () => { const c = current[entry.k]; if (c && c.id === entry.id) { c.wait = false; show(entry.k); } };
    /* switched off or signed out while it was being written: the rules note stays */
    ask(payload).then(text => { if (who() === u && aiAnswer() === "yes") settle(entry, text, "ai", u); else done(); },
      e => { if (!(e && e.name === "AbortError")) ops("err", "coach note", e); done(); });
  }

  /* ---------- what your coach has seen improve ---------- */
  function renderImprove() {
    const tab = document.getElementById("t-ready"); if (!tab) return;
    let box = document.getElementById("f9Improve");
    if (!box) { box = document.createElement("div"); box.id = "f9Improve"; box.className = "card f9-improve"; tab.appendChild(box); }
    let all = []; try { all = typeof msView === "function" ? msView() : []; } catch (_) {}
    const items = f9Improved(all), last = notesView()[0];
    box.innerHTML = '<div class="k">From your numbers</div><h3>What your coach has seen improve</h3>' +
      (items.length ? '<ul class="f9-list">' + items.map(x => "<li>" + h(f9ImprovedLine(x)) + "</li>").join("") + "</ul>"
        : '<p class="f9-empty">Nothing to show yet. Play the chord drill or the chord check on two different days and your improvements show here.</p>') +
      (last ? '<p class="f9-last"><b>Your latest coach note</b> ' + h(last.text) + "</p>" : "") +
      (aiReady() ? '<div class="f9-switch ph-no-capture"><span id="f9AiLbl">AI coach notes</span><button type="button" class="f9-sw ph-no-capture" id="f9AiSw" role="switch" aria-checked="' + (aiAnswer() === "yes") + '" aria-labelledby="f9AiLbl" onclick="LGCoach.toggle()"></button></div>' +
        '<p class="f9-small">On: the chords and your scores from the chord drill and chord check go to an AI service that writes your note, never your name, email or any sound. Off: the app writes your notes on this device. The switch is for this device only.</p>' : "") +
      '<p class="f9-small">Worked out from your scores only. Coach notes never record or send sound.</p>';
  }

  /* ---------- joining the app ---------- */
  if (typeof window.msAdd === "function" && !window.msAdd.f9) {
    const inner = window.msAdd;
    const wrapped = function (kind, label, numbers, tempo) {
      const e = inner.apply(this, arguments);
      if (e) { try { onMeasurement(e); } catch (x) { ops("err", "coach note", x); } }
      return e;
    };
    wrapped.f9 = true;
    window.msAdd = wrapped;
    try { msAdd = wrapped; } catch (_) {} /* callers use the global name */
  }
  if (typeof MutationObserver !== "undefined") {
    const mo = new MutationObserver(showAll);
    F9_WATCH.forEach(id => { const el = document.getElementById(id); if (el) mo.observe(el, { childList: true, subtree: true }); });
    const ready = document.getElementById("t-ready");
    if (ready) new MutationObserver(() => { if (ready.classList.contains("active")) renderImprove(); }).observe(ready, { attributes: true, attributeFilter: ["class"] });
  }
  renderImprove();

  window.LGCoach = { onMeasurement, notes: notesView, renderImprove, cfg: F9_CFG, answer: aiSet, toggle: () => aiSet(aiAnswer() !== "yes") };
})();
