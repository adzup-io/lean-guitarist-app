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

   F9_CFG.url is the n8n job's address. While it is empty (the job is not built yet),
   every note is written by the rules on the phone and nothing is sent. */
(function () {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (typeof f9Payload !== "function") return; /* js/f9-engine.js did not load */

  const F9_CFG = window.F9_CFG = Object.assign({
    url: "",          /* the n8n webhook; empty = notes by the rules only */
    waitMs: 6000,     /* "a note appears within a few seconds": after this the rules write it. 18 Dec 2026: 6 test notes took 3.3 to 4.5 seconds; 6 covers the job's own 5 second limit for the AI service */
    keep: 60          /* notes kept on this device */
  }, window.F9_CFG || {});

  /* where each kind's note goes: the first of these on the page */
  const F9_PLACES = { drill: ["drResult"], chordcheck: ["ccResult"], strum: ["f8Trend", "f8Result"] };
  const F9_WATCH = ["drillBox", "checkBox", "f8Result"];
  const NOTES_KEY = "lg_f9_notes";
  const current = {}; /* kind -> {id, text, src: "wait" | "ai" | "rules"} */

  const store = () => (typeof LS !== "undefined" ? LS : { get: (k, d) => d, set() {} });
  const h = t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const signedIn = () => typeof plSignedIn === "function" && plSignedIn();
  const who = () => (signedIn() && typeof sbUser !== "undefined" && sbUser ? sbUser.id : "");
  function ops(kind, task, x) { try { if (window.LGOps) { if (kind === "err") LGOps.logError(task, x); else LGOps.logCost(task, "n8n:call", 1); } } catch (_) {} }

  /* ---------- notes kept on this device ---------- */
  function notesLoad() { const a = store().get(NOTES_KEY, []); return Array.isArray(a) ? a : []; }
  function notesAdd(entry, text, src) {
    const a = notesLoad().filter(n => n.id !== entry.id);
    a.push({ id: entry.id, u: who(), d: entry.d, k: entry.k, l: entry.l, text, src });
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
    return '<div class="k">Coach note</div><p class="f9-text' + (c.src === "wait" ? " f9-wait" : "") + '">' +
      (c.src === "wait" ? "Your coach is writing a note..." : h(c.text)) + "</p>";
  }
  function show(kind) {
    const c = current[kind]; if (!c) return;
    const at = place(kind); if (!at) return;
    let card = at.querySelector(".f9-note");
    if (!card) { card = document.createElement("div"); card.className = "f9-note"; card.setAttribute("role", "status"); card.setAttribute("aria-live", "polite"); at.appendChild(card); }
    if (card.dataset.id !== c.id || card.dataset.src !== c.src) { card.dataset.id = c.id; card.dataset.src = c.src; card.innerHTML = cardHtml(c); }
  }
  function showAll() { Object.keys(current).forEach(show); }
  function settle(entry, text, src) {
    const c = current[entry.k];
    notesAdd(entry, text, src);
    if (c && c.id === entry.id) { c.text = text; c.src = src; show(entry.k); }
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
    const canAsk = !!F9_CFG.url && signedIn() && typeof sb !== "undefined" && sb && navigator.onLine !== false;
    current[entry.k] = { id: entry.id, text: rules, src: canAsk ? "wait" : "rules" };
    show(entry.k);
    if (!canAsk) { settle(entry, rules, "rules"); return; }
    ask(payload).then(text => settle(entry, text, "ai"), e => { if (!(e && e.name === "AbortError")) ops("err", "coach note", e); settle(entry, rules, "rules"); });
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
      '<p class="f9-small">Worked out from your scores only. The app never records or sends sound.</p>';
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

  window.LGCoach = { onMeasurement, notes: notesView, renderImprove, cfg: F9_CFG };
})();
