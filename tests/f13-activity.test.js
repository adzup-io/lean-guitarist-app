// F13: js/activity.js against a stand-in PostHog. node tests/f13-activity.test.js
// Checks: calls wait for the snippet, identify with the account number only, reset on sign-out,
// the events and their properties, emails and sign-in tokens taken out of every event, and
// recordings for 1 session in 5.
const fs = require("fs"), path = require("path"), vm = require("vm");
let fails = 0; const ok = (c, m, x = "") => { console.log((c ? "PASS " : "FAIL ") + m + (x ? "  " + x : "")); if (!c) fails++; };
const src = fs.readFileSync(path.join(__dirname, "..", "js", "activity.js"), "utf8");

function makeApp() {
  const calls = [], listeners = {};
  const ctx = {
    console, setTimeout: (f) => f(), setInterval: () => 0, clearInterval() {}, Date, Math, String, Number, Array, Object, JSON, RegExp,
    navigator: { standalone: false },
    document: { readyState: "loading", visibilityState: "visible", addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); } },
    matchMedia: () => ({ matches: false }),
    localStorage: (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })(),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // the app's own functions this file wraps (account.js and practice-log.js), as plain globals
  vm.runInContext(`
    var sbUser=null, accessOk=false;
    function startSession(user){ return Promise.resolve(user.email.indexOf("buyer")>=0 ? {status:"ok"} : {status:"notbuyer"}); }
    function clearSignedIn(){ sbUser=null; accessOk=false; }
    function onAuthChange(event,user){ }
    function plAdd(kind,seconds,day){ if(kind!=="tick" && seconds<1) return null; return {id:"x", d:"2026-12-09", k:kind, s:kind==="tick"?0:Math.round(seconds), r:day||null, u:null}; }
  `, ctx);
  vm.runInContext(src, ctx);
  const snippet = () => {
    let cfg = {}, sid = "", sidCbs = [];
    ctx.posthog = {
      capture: (e, p) => { const ev = cfg.before_send ? cfg.before_send({ event: e, properties: Object.assign({ $current_url: ctx.__url || "https://app.leanguitarist.com/" }, p) }) : { event: e, properties: p }; calls.push(["capture", ev.event, ev.properties]); },
      identify: (id, set) => calls.push(["identify", id, set]),
      reset: () => calls.push(["reset"]),
      set_config: (c) => { cfg = Object.assign(cfg, c); calls.push(["set_config", c]); },
      onSessionId: (cb) => { sidCbs.push(cb); if (sid) cb(sid); },
      startSessionRecording: () => calls.push(["rec", "start"]),
      stopSessionRecording: () => calls.push(["rec", "stop"]),
      _newSession: (id) => { sid = id; sidCbs.forEach((cb) => cb(id)); },
      _cfg: () => cfg,
    };
  };
  const fire = (n) => (listeners[n] || []).forEach((f) => f());
  return { ctx, calls, snippet, fire, run: (code) => vm.runInContext(code, ctx) };
}

(async () => {
  const a = makeApp();
  // events before PostHog is there wait in a queue
  a.run(`plAdd("timer", 125)`);
  ok(a.calls.length === 0 && a.ctx.LGActivity._state().queued === 1, "before the snippet: nothing sent, the event waits");
  a.snippet(); a.ctx.posthog._newSession("0194aaaa-0000-7000-8000-000000000001");
  a.fire("DOMContentLoaded");
  const cfg = a.ctx.posthog._cfg();
  ok(typeof cfg.before_send === "function" && cfg.session_recording.maskAllInputs === true && /#loginGate/.test(cfg.session_recording.maskTextSelector), "on start: every event checked before sending, typed input and email text masked in recordings");
  const caps = () => a.calls.filter((c) => c[0] === "capture");
  ok(caps()[0][1] === "practice_logged" && caps()[0][2].kind === "timer" && caps()[0][2].seconds === 125, "the waiting event is sent once PostHog is there: practice_logged, timer, 125 s", JSON.stringify(caps()[0]));
  ok(caps()[1] && caps()[1][1] === "app_opened" && caps()[1][2].signed_in === false, "app_opened on load", JSON.stringify(caps()[1]));

  // sign-in: identify with the account number only, once the buyer check passed
  const uid = "6f1c2d3e-4b5a-4c6d-8e7f-0123456789ab";
  await a.run(`startSession({id:"${uid}", email:"buyer@example.com"})`); await new Promise((r) => setImmediate(r));
  const ids = a.calls.filter((c) => c[0] === "identify");
  ok(ids.length === 1 && ids[0][1] === uid && ids[0][2] === undefined, "sign-in: identify with the account number, no person properties (no email, no name)", JSON.stringify(ids));
  await a.run(`startSession({id:"${uid}", email:"buyer@example.com"})`); await new Promise((r) => setImmediate(r));
  ok(a.calls.filter((c) => c[0] === "identify").length === 1, "the same player again: no second identify");
  await a.run(`startSession({id:"11111111-2222-4333-8444-555555555555", email:"stranger@example.com"})`); await new Promise((r) => setImmediate(r));
  ok(a.calls.filter((c) => c[0] === "identify").length === 1, "not a buyer: no identify");

  // the events
  a.run(`plAdd("tick", 0, 4)`); a.run(`plAdd("routine", 300.4, 4)`); a.run(`plAdd("drill", 0.3)`);
  a.run(`LGActivity.lessonDone(12,"watched")`); a.run(`LGActivity.milestone("streak3")`);
  a.run(`LGActivity.track("board_joined",{name_style:"nickname", nickname:"Rocker Sam"})`); a.run(`LGActivity.track("points_switched",{on:true})`);
  ok(a.run(`LGActivity.track("something_else",{x:1})`) === false, "an event not on the list is refused");
  const ev = Object.fromEntries(caps().slice(2).map((c) => [c[1], c[2]]));
  ok(ev.plan_day_ticked && ev.plan_day_ticked.day === 4, "plan_day_ticked with the plan day", JSON.stringify(ev.plan_day_ticked));
  ok(ev.practice_logged && ev.practice_logged.kind === "routine" && ev.practice_logged.seconds === 300 && ev.practice_logged.plan_day === 4, "practice_logged with kind and seconds", JSON.stringify(ev.practice_logged));
  ok(caps().filter((c) => c[1] === "practice_logged").length === 2, "under a second is not logged, so not sent");
  ok(ev.lesson_done && ev.lesson_done.lesson === 12 && ev.lesson_done.how === "watched", "lesson_done with the lesson and how", JSON.stringify(ev.lesson_done));
  ok(ev.milestone_earned && ev.milestone_earned.code === "streak3", "milestone_earned with the code", JSON.stringify(ev.milestone_earned));
  ok(ev.board_joined && ev.board_joined.name_style === "nickname" && !("nickname" in ev.board_joined), "board_joined carries the name style, never the nickname", JSON.stringify(ev.board_joined));
  ok(ev.points_switched && ev.points_switched.on === true, "points_switched with on or off", JSON.stringify(ev.points_switched));

  // nothing personal leaves the phone
  a.ctx.__url = "https://app.leanguitarist.com/#access_token=eyJhbGciOi.abc.def&refresh_token=r3fr3sh&type=magiclink";
  a.run(`LGActivity.track("practice_logged",{kind:"me@mail.com", seconds:5})`);
  const last = caps().pop()[2];
  ok(!/eyJhbGciOi|r3fr3sh/.test(JSON.stringify(last)) && /access_token=\[removed\]/.test(last.$current_url), "a sign-in token in the address is taken out", last.$current_url);
  ok(last.kind === "[email]", "an email in any property is taken out", last.kind);
  const bs = a.ctx.LGActivity._beforeSend({ event: "$identify", properties: { $set: { email: "x@y.com", name: "Sam", plan: "club" } }, $set_once: { first_name: "Sam" } });
  ok(!("email" in bs.properties.$set) && !("name" in bs.properties.$set) && bs.properties.$set.plan === "club" && !("first_name" in bs.$set_once), "person properties: email and name are dropped");
  ok(a.ctx.LGActivity._clean("Signed in as SAM.Smith+lg@Example.co.uk today") === "Signed in as [email] today", "an email inside text is taken out");

  // sign-out: reset
  a.run(`clearSignedIn()`);
  ok(a.calls.filter((c) => c[0] === "reset").length === 1, "sign-out on this device: reset");
  a.run(`clearSignedIn()`);
  ok(a.calls.filter((c) => c[0] === "reset").length === 1, "already signed out: no second reset");
  await a.run(`startSession({id:"${uid}", email:"buyer@example.com"})`); await new Promise((r) => setImmediate(r));
  ok(a.calls.filter((c) => c[0] === "identify").length === 2, "signing in again after a sign-out identifies again");
  a.run(`onAuthChange("SIGNED_OUT", null)`);
  ok(a.calls.filter((c) => c[0] === "reset").length === 2, "signed out from another tab or the session ended: reset");
  a.run(`onAuthChange("INITIAL_SESSION", null)`);
  ok(a.calls.filter((c) => c[0] === "reset").length === 2, "starting offline with no session read yet: no reset");

  // a new page on the same phone, signed out before its account check finished: still reset
  const c = makeApp(); c.ctx.localStorage = a.ctx.localStorage; c.snippet(); c.fire("DOMContentLoaded");
  a.ctx.localStorage.setItem("lg_ph_who", "1");
  c.run(`clearSignedIn()`);
  ok(c.calls.filter((x) => x[0] === "reset").length === 1, "a stored identity from an earlier visit: reset on sign-out");

  // recordings: 1 session in 5
  let on = 0; const n = 5000; const one = a.ctx.LGActivity._oneIn;
  for (let i = 0; i < n; i++) if (one("0194" + i.toString(16).padStart(8, "0") + "-0000-7000-8000-" + (i * 7919).toString(16).padStart(12, "0"), 5)) on++;
  ok(on > n * 0.17 && on < n * 0.23, "recordings: about 1 session in 5 is recorded", `${on} of ${n}`);
  const recs = a.calls.filter((c) => c[0] === "rec");
  ok(recs.length === 1, "one recording decision for the session", JSON.stringify(recs));
  a.ctx.posthog._newSession("0194aaaa-0000-7000-8000-000000000001");
  ok(a.calls.filter((c) => c[0] === "rec").length === 1, "the same session: no new decision");
  a.ctx.posthog._newSession("0194aaaa-0000-7000-8000-000000000002");
  ok(a.calls.filter((c) => c[0] === "rec").length === 2, "a new session: decided again");
  const same = one("abc", 5) === one("abc", 5);
  ok(same, "the same session id always gets the same answer (every device and tab agree)");

  // no PostHog at all: nothing breaks
  const b = makeApp(); b.fire("DOMContentLoaded");
  let threw = false; try { b.run(`plAdd("timer",60); LGActivity.track("app_opened",{}); clearSignedIn();`); } catch (e) { threw = true; }
  ok(!threw && b.run(`plAdd("timer",60)`).s === 60, "PostHog blocked or missing: the app works the same, plAdd still returns its entry");

  // the sign-in link's token in a person property ($initial_current_url, found on the preview 17 Dec 2026)
  {
    const b = makeApp();
    const tok = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig";
    const ev = b.ctx.LGActivity._beforeSend({ event: "$pageview", properties: { $current_url: "https://x/#access_token=" + tok + "&type=magiclink" },
      $set_once: { $initial_current_url: "https://x/#access_token=" + tok + "&refresh_token=abc" }, $set: { $current_url: "https://x/?code=123" } });
    const all = JSON.stringify(ev);
    ok(all.indexOf(tok) < 0 && all.indexOf("refresh_token=abc") < 0 && all.indexOf("code=123") < 0 && /access_token=\[removed\]/.test(ev.$set_once.$initial_current_url),
      "sign-in tokens taken out of person properties too ($set_once $initial_current_url, $set)", ev.$set_once.$initial_current_url);
  }
  // the snippet's own posthog.init gets before_send and the masks, so its first $pageview is cleaned
  {
    const c = makeApp(); let got = null;
    c.ctx.posthog = []; c.ctx.posthog.init = function (k, cfg) { got = cfg; };   // the snippet's stub, made after activity.js loaded
    c.run(`posthog.init("phc_test", { api_host: "https://us.i.posthog.com", person_profiles: "identified_only", session_recording: { recordCrossOriginIframes: true } })`);
    ok(got && typeof got.before_send === "function" && got.api_host === "https://us.i.posthog.com" && got.person_profiles === "identified_only"
      && got.session_recording.maskAllInputs === true && got.session_recording.recordCrossOriginIframes === true && /#loginGate/.test(got.session_recording.maskTextSelector) && got.mask_all_element_attributes === true && got.advanced_disable_flags === true,
      "the snippet's own init keeps its settings, gets the cleaning and masks from the first event, and sends no /flags request");
  }
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
