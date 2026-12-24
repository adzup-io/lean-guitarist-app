// F13 and S2: js/activity.js against a stand-in PostHog and a stand-in account. node tests/f13-activity.test.js
// Checks: PostHog's library is loaded only for a signed-in buyer whose "Usage data" switch is on;
// signed out or switched off, nothing is loaded or sent; identify with the account number only; reset
// on sign-out; the events and their properties (F13's and S2's); emails and sign-in tokens taken out
// of every event; recordings for 1 session in 5; the switch saved on the phone and in the account.
const fs = require("fs"), path = require("path"), vm = require("vm");
let fails = 0; const ok = (c, m, x = "") => { console.log((c ? "PASS " : "FAIL ") + m + (x ? "  " + x : "")); if (!c) fails++; };
const src = fs.readFileSync(path.join(__dirname, "..", "js", "activity.js"), "utf8");
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

// opts: lib "ok" (the library loads) or "blocked" (an ad blocker); usage: what the account holds
// (true, false, undefined = no row); readError / saveError: what the database answers
function makeApp(opts = {}) {
  const calls = [], listeners = {}, wl = {}, scripts = [];
  const els = {};
  const srv = { usage: 'usage' in opts ? opts.usage : true,   /* true: a player who said yes; undefined: never asked */ readError: opts.readError || null, saveError: opts.saveError || null, saved: [] };
  const fake = () => {
    let cfg = {}, sid = "0194aaaa-0000-7000-8000-000000000001", sidCbs = [], out = !!opts.optedOut;
    const p = {
      __loaded: false,
      init: (k, c) => { p.__loaded = true; cfg = Object.assign({}, c); calls.push(["init", k, c]); },
      capture: (e, pr, o) => { if (out) return; const ev = cfg.before_send ? cfg.before_send({ event: e, properties: Object.assign({ $current_url: ctx.__url || "https://app.leanguitarist.com/" }, pr) }) : { event: e, properties: pr }; calls.push(["capture", ev.event, ev.properties, o]); },
      identify: (id, set) => calls.push(["identify", id, set]),
      register: (r) => calls.push(["register", r]),
      reset: (dev) => calls.push(["reset", dev]),
      opt_out_capturing: () => { out = true; calls.push(["opt_out"]); },
      opt_in_capturing: (o) => { out = false; calls.push(["opt_in", o]); },
      has_opted_out_capturing: () => out,
      get_property: (k) => (k === "$user_id" ? opts.storedId : undefined),
      rateLimiter: { isServerRateLimited: () => false },
      sentReq: [],
      _send_request: (o) => { p.sentReq.push(o.id); },
      Hf: { retriableRequest: (o) => { p._send_request(Object.assign({}, o)); } },   /* the library's own queue of failed requests */
      onSessionId: (cb) => { sidCbs.push(cb); if (sid) cb(sid); },
      startSessionRecording: () => calls.push(["rec", "start"]),
      stopSessionRecording: () => calls.push(["rec", "stop"]),
      _newSession: (id) => { sid = id; sidCbs.forEach((cb) => cb(id)); },
      _cfg: () => cfg,
    };
    return p;
  };
  const mainEl = { style: {} };   // the page the question card sits over
  const ctx = {
    __main: mainEl, console, setTimeout: (f) => f(), setInterval: () => 0, clearInterval() {}, Date, Math, String, Number, Array, Object, JSON, RegExp, Promise, Error,
    navigator: { standalone: false },
    document: {
      readyState: "loading", visibilityState: "visible",
      addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
      querySelector: (q) => (q === ".tab.active" ? { id: "t-" + (ctx.__tab || "home") } : q === "main" ? mainEl : null),
      getElementById: (id) => (id === "smNow" ? { textContent: ctx.__part || "" } : (els[id] || null)),
      createElement: () => ({ style: {}, offsetHeight: 172, setAttribute() {} }),
      body: { appendChild(el) { els[el.id] = el; el.parentNode = this; }, removeChild(el) { delete els[el.id]; el.parentNode = null; } },
      head: { appendChild: (s) => { scripts.push(s.src);
        if (opts.lib === "blocked") s.onerror(); else { if (!ctx.__real) ctx.__real = fake(); ctx.posthog = ctx.__real; s.onload(); } } },
    },
    addEventListener: (n, f) => { (wl[n] = wl[n] || []).push(f); },
    matchMedia: () => ({ matches: false }),
    localStorage: opts.storage || (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })(),
    __srv: srv,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // the app's own functions and state this file wraps or reads, as the app declares them
  vm.runInContext(`
    var sbUser=null, accessOk=false;
    var sb={ from(t){ return {
      select(){ return { eq(){ return { maybeSingle(){ if(__srv.hold){ const v=__srv.hold.value; __srv.hold=null; return new Promise(r=>{ __srv.release=()=>r({data:{usage_data:v},error:null}); }); } return Promise.resolve(__srv.readError?{data:null,error:__srv.readError}:{data:__srv.usage===undefined?null:{usage_data:__srv.usage},error:null}); } }; } }; },
      upsert(row){ __srv.saved.push(row); if(!__srv.saveError) __srv.usage=row.usage_data; return Promise.resolve({error:__srv.saveError}); } }; } };
    function startSession(user){ const good=user.email.indexOf("buyer")>=0; if(good){ sbUser=user; accessOk=true; } return Promise.resolve(good ? {status:"ok"} : {status:"notbuyer"}); }
    function clearSignedIn(){ sbUser=null; accessOk=false; }
    function onAuthChange(event,user){ }
    function showSignin(screen){ }
    function plAdd(kind,seconds,day){ if(kind!=="tick" && seconds<1) return null; return {id:"x", d:"2026-12-09", k:kind, s:kind==="tick"?0:Math.round(seconds), r:day||null, u:null}; }
    function switchTab(id){ if(id==="lesson" && !window.__lessonOpen) id="lessons"; window.__tab=id; }
    const LGLadder={ _c:{lesson:4, ex:"12", bpm:52, t:60}, current(){ return this._c; } };
    function fmNotYet(){ }
    const dr={pair:"G-C", phase:"ready", result:null};
    function drFinish(){ if(dr.phase!=="run") return; dr.phase="done"; dr.result={n:23, prevBest:21, byEar:true}; }
    const CC_FINGERS=["","index finger","middle finger","ring finger","little finger"];
    const cc={chord:"C", res:{}};
    function ccShape(){ return {frets:[null,3,2,0,1,0], fingers:[0,3,2,0,1,0]}; }
    function ccStringName(s){ return ["low E","A","D","G","B","high E"][s]; }
    function ccSave(){ }
    const RT_STEPS=[{id:"tune",secs:60},{id:"change",secs:180},{id:"strum",secs:120},{id:"song",secs:240}];
    let rt=null;
    function rtState(run,now){ return {step:run.step, counted:run.counted.slice(), done:false}; }
    function rtPause(){ if(rt) rt.stepAt=null; }
    function rtClose(){ rt=null; }
    function rtFinish(){ if(rt) rt.done=true; }
    let pa={playing:false, song:null, bpm:80, started:0};
    function paStop(){ pa.playing=false; }
    function smDraw(info){ if(info.end) paStop(); }
    const LGLessons={ progress(id){ return {position_s:184.4}; }, share(id){ return 0.4267; }, _cur(){ return window.__lessonOpen?{id:7, player:{}}:null; } };
  `, ctx);
  vm.runInContext(src, ctx);
  const fire = (n) => (listeners[n] || []).forEach((f) => f());
  const fireWin = (n) => (wl[n] || []).forEach((f) => f());
  const caps = () => calls.filter((c) => c[0] === "capture");
  const count = (k) => calls.filter((c) => c[0] === k).length;
  return { els, ctx, calls, srv, scripts, fire, fireWin, caps, count, run: (code) => vm.runInContext(code, ctx) };
}
const UID = "6f1c2d3e-4b5a-4c6d-8e7f-0123456789ab", UID2 = "22222222-3333-4444-8555-666666666666";
const signIn = async (a, id = UID, email = "buyer@example.com") => { await a.run(`startSession({id:"${id}", email:"${email}"})`); await tick(); };

(async () => {
  // ---------- before sign-in: nothing is loaded and nothing is sent ----------
  const a = makeApp();
  ok(a.ctx.posthog && a.ctx.posthog.__lgBlock === 1 && a.ctx.posthog.__SV === 1, "at start a stand-in sits where PostHog would be, so an injected snippet cannot start it");
  a.run(`posthog.init("phc_other",{api_host:"x"}); posthog.register({a:1}); posthog.capture("x");`);
  a.run(`plAdd("timer", 125)`);
  a.fire("DOMContentLoaded");
  ok(a.scripts.length === 0 && a.calls.length === 0, "signed out: PostHog's library is not loaded and nothing is sent", JSON.stringify(a.scripts));
  ok(a.ctx.LGActivity._state().queued === 0, "and nothing done before sign-in is kept for later", String(a.ctx.LGActivity._state().queued));

  // ---------- sign-in with the switch on (no row yet = on) ----------
  await signIn(a);
  ok(a.scripts.length === 1 && /us-assets\.i\.posthog\.com\/static\/1\.467\.5\/array\.js$/.test(a.scripts[0]), "a signed-in buyer with Usage data on: the library is loaded, once", JSON.stringify(a.scripts));
  const init = a.calls.find((c) => c[0] === "init"), cfg = init && init[2];
  ok(init && /^phc_/.test(init[1]) && cfg.api_host === "https://us.i.posthog.com" && cfg.person_profiles === "identified_only" && typeof cfg.before_send === "function"
    && cfg.session_recording.maskAllInputs === true && cfg.session_recording.maskTextSelector === "*" && cfg.mask_all_text === true && cfg.mask_all_element_attributes === true && cfg.advanced_disable_flags === true && cfg.cross_subdomain_cookie === false && cfg.persistence_name === "lg_app" && cfg.disable_session_recording === true,
    "it starts with every event checked before sending, typed input and every piece of text hidden in recordings, taps recorded without their text, and the flags setting off");
  const reg = a.calls.find((c) => c[0] === "register");
  ok(reg && reg[1].brand === "LEA112" && reg[1].site === "member-toolkit", "every event carries the brand and the site", JSON.stringify(reg));
  const ids = a.calls.filter((c) => c[0] === "identify");
  ok(ids.length === 1 && ids[0][1] === UID && ids[0][2] === undefined, "sign-in: identify with the account number, no person properties (no email, no name)", JSON.stringify(ids));
  const order = a.calls.map((c) => c[0]);
  ok(order.indexOf("identify") < order.indexOf("capture"), "the player is identified before the first event is sent");
  const first = a.caps().map((c) => c[1]);
  ok(first.length === 2 && first[0] === "app_opened" && a.caps()[0][2].signed_in === true && first[1] === "screen_opened" && a.caps()[1][2].screen === "home", "the visit starts for PostHog at sign-in: app_opened (signed in) and the Home screen; the practice from before sign-in is not sent", JSON.stringify(first));
  a.run(`plAdd("timer", 125)`);
  ok(a.caps()[2][1] === "practice_logged" && a.caps()[2][2].kind === "timer" && a.caps()[2][2].seconds === 125, "practice_logged, timer, 125 s", JSON.stringify(a.caps()[2][2]));
  await signIn(a);
  ok(a.count("identify") === 1 && a.scripts.length === 1, "the same player again: no second identify, no second load");
  ok(JSON.parse(a.ctx.localStorage.getItem("lg_usage:" + UID)).on === true, "the choice read from the account is kept on the phone");

  // ---------- the events ----------
  const from = a.caps().length;
  a.run(`plAdd("tick", 0, 4)`); a.run(`plAdd("routine", 300.4, 4)`); a.run(`plAdd("drill", 0.3)`);
  a.run(`LGActivity.lessonDone(12,"watched")`); a.run(`LGActivity.milestone("streak3")`);
  a.run(`LGActivity.track("board_joined",{name_style:"nickname", nickname:"Rocker Sam"})`); a.run(`LGActivity.track("points_switched",{on:true})`);
  ok(a.run(`LGActivity.track("something_else",{x:1})`) === false, "an event not on the list is refused");
  let ev = Object.fromEntries(a.caps().slice(from).map((c) => [c[1], c[2]]));
  ok(ev.plan_day_ticked && ev.plan_day_ticked.day === 4, "plan_day_ticked with the plan day", JSON.stringify(ev.plan_day_ticked));
  ok(ev.practice_logged && ev.practice_logged.kind === "routine" && ev.practice_logged.seconds === 300 && ev.practice_logged.plan_day === 4, "practice_logged with kind and seconds", JSON.stringify(ev.practice_logged));
  ok(a.caps().filter((c) => c[1] === "practice_logged").length === 2, "under a second is not logged, so not sent");
  ok(ev.lesson_done && ev.lesson_done.lesson === 12 && ev.lesson_done.how === "watched", "lesson_done with the lesson and how", JSON.stringify(ev.lesson_done));
  ok(ev.milestone_earned && ev.milestone_earned.code === "streak3", "milestone_earned with the code", JSON.stringify(ev.milestone_earned));
  ok(ev.board_joined && ev.board_joined.name_style === "nickname" && !("nickname" in ev.board_joined), "board_joined carries the name style, never the nickname", JSON.stringify(ev.board_joined));
  ok(ev.points_switched && ev.points_switched.on === true, "points_switched with on or off", JSON.stringify(ev.points_switched));

  // ---------- S2: the new events ----------
  const lastOf = (name) => { const c = a.caps().filter((x) => x[1] === name).pop(); if (!c) return null; const o = Object.assign({}, c[2]); delete o.$current_url; delete o.$geoip_disable; return o; };
  const n = (name) => a.caps().filter((x) => x[1] === name).length;
  // screens
  a.run(`switchTab("drill")`);
  ok(lastOf("screen_left").screen === "home" && typeof lastOf("screen_left").seconds === "number" && lastOf("screen_opened").screen === "drill", "a tab change: screen_left for the old screen with its seconds, screen_opened for the new one", JSON.stringify([lastOf("screen_left"), lastOf("screen_opened")]));
  const so = n("screen_opened"); a.run(`switchTab("drill")`);
  ok(n("screen_opened") === so, "the same screen again: no second screen_opened");
  a.run(`switchTab("lesson")`);
  ok(lastOf("screen_opened").screen === "lessons", "a tab that sends the player on counts as the screen they land on", JSON.stringify(lastOf("screen_opened")));
  a.ctx.document.visibilityState = "hidden"; a.fire("visibilitychange");
  const leftHidden = a.caps().filter((x) => x[1] === "screen_left").pop();
  ok(leftHidden[2].screen === "lessons" && leftHidden[3] && leftHidden[3].transport === "sendBeacon", "the app hidden: screen_left, sent at once so it is not lost", JSON.stringify(leftHidden));
  a.ctx.document.visibilityState = "visible"; a.fire("visibilitychange");
  ok(lastOf("screen_opened").screen === "lessons" && n("screen_opened") === so + 2, "back in the app: screen_opened for the same screen again");
  // lessons
  a.run(`LGActivity.lessonPaused(7)`);
  ok(lastOf("lesson_paused").lesson === 7 && lastOf("lesson_paused").position_s === 184 && lastOf("lesson_paused").share === 0.43, "lesson_paused with the lesson, the position in seconds and the share watched", JSON.stringify(lastOf("lesson_paused")));
  a.run(`LGActivity.lessonLeft(7)`);
  ok(lastOf("lesson_left").lesson === 7 && lastOf("lesson_left").position_s === 184 && lastOf("lesson_left").share === 0.43, "lesson_left the same way", JSON.stringify(lastOf("lesson_left")));
  a.ctx.__lessonOpen = true; const ll = n("lesson_left"); a.fireWin("pagehide");
  ok(n("lesson_left") === ll + 1 && a.caps().filter((x) => x[1] === "lesson_left").pop()[3].transport === "sendBeacon", "the page closed with a lesson open: lesson_left, sent at once");
  a.ctx.__lessonOpen = false;
  // tempo ladder
  a.run(`fmNotYet()`);
  ok(JSON.stringify(lastOf("exercise_retried")) === JSON.stringify({ lesson: 4, exercise: "12", tempo: 52, target: 60 }), "Not yet on the tempo ladder: exercise_retried with lesson, exercise, tempo and target tempo", JSON.stringify(lastOf("exercise_retried")));
  // drill
  a.run(`drFinish()`);
  ok(n("drill_done") === 0, "the drill not running: no drill_done");
  a.run(`dr.phase="run"; drFinish()`);
  ok(JSON.stringify(lastOf("drill_done")) === JSON.stringify({ pair: "G-C", changes: 23, best_before: 21, by_ear: true }), "a finished minute: drill_done with the chord pair, the changes and the best before", JSON.stringify(lastOf("drill_done")));
  // chord check: C with the D string muted (middle finger) and the B string wrong
  a.run(`cc.res={1:{result:"rings"},2:{result:"muted"},3:{result:"rings"},4:{result:"wrong"},5:{result:"rings"}}; ccSave()`);
  ok(JSON.stringify(lastOf("chord_check_done")) === JSON.stringify({ chord: "C", strings: 5, ringing: 3, muted: "D", wrong: "B", finger: "middle finger" }), "a finished chord check: the chord, strings ringing, muted, wrong and the finger named", JSON.stringify(lastOf("chord_check_done")));
  a.run(`cc.res={1:{result:"rings"},2:{result:"rings"},3:{result:"muted"},4:{result:"rings"},5:{result:"rings"}}; ccSave()`);
  ok(lastOf("chord_check_done").muted === "G" && lastOf("chord_check_done").finger === "middle finger", "a muted open string names the finger leaning on it", JSON.stringify(lastOf("chord_check_done")));
  // routine
  a.run(`rt={step:1, stepAt:Date.now(), counted:[60,45,0,0], prior:0, day:6, done:false}; rtPause()`);
  ok(JSON.stringify(lastOf("routine_stopped")) === JSON.stringify({ step: "changes", seconds: 105, plan_day: 6 }), "the routine paused: routine_stopped with the step reached and the seconds in", JSON.stringify(lastOf("routine_stopped")));
  const rs = n("routine_stopped"); a.run(`rtPause()`);
  ok(n("routine_stopped") === rs, "paused already: no second routine_stopped");
  a.run(`rt.step=3; rt.counted=[60,180,120,30]; rtClose()`);
  ok(lastOf("routine_stopped").step === "song" && lastOf("routine_stopped").seconds === 390, "the routine closed before its end: the step and seconds", JSON.stringify(lastOf("routine_stopped")));
  a.run(`rt={step:3, stepAt:null, counted:[60,180,120,240], prior:0, day:6, done:true}; rtClose()`);
  ok(n("routine_stopped") === rs + 1, "a finished routine closed: no routine_stopped");
  // song
  a.run(`paStop()`);
  ok(n("song_stopped") === 0, "no play-along running: no song_stopped");
  a.ctx.__part = "Chorus 1";
  a.run(`pa={playing:true, song:{title:"Knockin' on Heaven's Door", artist:"Bob Dylan"}, bpm:68, started:Date.now()-42000}; var SONGS=[pa.song]; var songKey=function(x){ return x.title; }; paStop()`);
  const ss = lastOf("song_stopped");
  ok(ss.song === "Knockin' on Heaven's Door" && ss.part === "Chorus 1" && ss.tempo === 68 && ss.seconds >= 41 && ss.seconds <= 43, "a play-along stopped: the song, the part of the song map reached and the tempo", JSON.stringify(ss));

  a.run(`var SB_SONGS=[{title:"Amazing Grace"}]; songKey=function(x){ return x.title+"|"+x.artist+"|"+x.style; }; pa={playing:true, tune:{}, song:{title:"Amazing Grace", artist:"Traditional (1779)"}, bpm:80, started:Date.now()-9000}; paStop()`);
  ok(lastOf("song_stopped").song === "Amazing Grace|Traditional (1779)", "a Songbook song has no style: its name is sent without |undefined", lastOf("song_stopped").song);

  // ---------- nothing personal leaves the phone ----------
  a.ctx.__url = "https://app.leanguitarist.com/#access_token=eyJhbGciOi.abc.def&refresh_token=r3fr3sh&type=magiclink";
  a.run(`LGActivity.track("practice_logged",{kind:"me@mail.com", seconds:5})`);
  const last = a.caps().pop()[2];
  ok(!/eyJhbGciOi|r3fr3sh/.test(JSON.stringify(last)) && /access_token=\[removed\]/.test(last.$current_url), "a sign-in token in the address is taken out", last.$current_url);
  ok(last.kind === "[email]", "an email in any property is taken out", last.kind);
  const bs = a.ctx.LGActivity._beforeSend({ event: "$identify", properties: { $set: { email: "x@y.com", name: "Sam", plan: "club" } }, $set_once: { first_name: "Sam" } });
  ok(!("email" in bs.properties.$set) && !("name" in bs.properties.$set) && bs.properties.$set.plan === "club" && !("first_name" in bs.$set_once), "person properties: email and name are dropped");
  ok(bs.properties.$geoip_disable === true && a.caps().length > 0 && a.caps().every((c) => c[2].$geoip_disable === true) && a.ctx.LGActivity._beforeSend({ event: "$pageview" }).properties.$geoip_disable === true, "every event tells PostHog not to work out a location from the IP address");
  {
    const place = { $timezone: "Australia/Brisbane", $timezone_offset: -600, $browser_language: "en-AU", $browser_language_prefix: "en" }, init = { $initial_timezone: "Australia/Brisbane", $initial_browser_language: "en-AU" };
    const e = a.ctx.LGActivity._beforeSend({ event: "$pageview", properties: Object.assign({ $os: "iOS", $set: Object.assign({ plan: "club" }, place) }, place), $set: Object.assign({}, place), $set_once: Object.assign({ $initial_os: "iOS" }, init) });
    ok(!/timezone|language|Brisbane/.test(JSON.stringify(e)) && e.properties.$os === "iOS" && e.properties.$set.plan === "club" && e.$set_once.$initial_os === "iOS", "the phone's time zone and language are taken off every event, the rest stays", JSON.stringify(e));
  }
  ok(a.ctx.LGActivity._config().request_batching === false, "no event waits in a queue that could be sent after the switch goes off");
  ok(a.ctx.LGActivity._clean("Signed in as SAM.Smith+lg@Example.co.uk today") === "Signed in as [email] today", "an email inside text is taken out");
  {
    const tok = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.sig";
    const e2 = a.ctx.LGActivity._beforeSend({ event: "$pageview", properties: { $current_url: "https://x/#access_token=" + tok + "&type=magiclink" },
      $set_once: { $initial_current_url: "https://x/#access_token=" + tok + "&refresh_token=abc" }, $set: { $current_url: "https://x/?code=123" } });
    const all = JSON.stringify(e2);
    ok(all.indexOf(tok) < 0 && all.indexOf("refresh_token=abc") < 0 && all.indexOf("code=123") < 0 && /access_token=\[removed\]/.test(e2.$set_once.$initial_current_url),
      "sign-in tokens taken out of person properties too ($set_once $initial_current_url, $set)", e2.$set_once.$initial_current_url);
  }
  ok(a.caps().every((c) => !/@/.test(JSON.stringify(c[2]).replace("[email]", ""))), "no event sent in this run holds an email address");

  // ---------- recordings: 1 session in 5 ----------
  let on = 0; const N = 5000; const one = a.ctx.LGActivity._oneIn;
  for (let i = 0; i < N; i++) if (one("0194" + i.toString(16).padStart(8, "0") + "-0000-7000-8000-" + (i * 7919).toString(16).padStart(12, "0"), 5)) on++;
  ok(on > N * 0.17 && on < N * 0.23, "recordings: about 1 session in 5 is recorded", `${on} of ${N}`);
  ok(a.count("rec") === 1, "one recording decision for the session", JSON.stringify(a.calls.filter((c) => c[0] === "rec")));
  a.ctx.posthog._newSession("0194aaaa-0000-7000-8000-000000000001");
  ok(a.count("rec") === 1, "the same session: no new decision");
  ok(Object.values(a.ctx._POSTHOG_REMOTE_CONFIG)[0].config.autocapture_opt_out === false, "the library is told to record button taps");
  { const z = "\x1f\x8b" + "a@b.co"; ok(a.ctx.LGActivity._beforeSend({ event: "$snapshot", properties: { d: z } }).properties.d === z, "a compressed recording piece is not changed"); }
  a.ctx.posthog._newSession("0194aaaa-0000-7000-8000-000000000002");
  ok(a.count("rec") === 2, "a new session: decided again");
  ok(one("abc", 5) === one("abc", 5), "the same session id always gets the same answer (every device and tab agree)");

  // ---------- the Usage data switch: off ----------
  let before = a.caps().length;
  a.run(`LGActivity.toggleUsage()`); await tick();
  ok(a.ctx.LGActivity.usageOn() === false && a.count("opt_out") === 1 && a.calls.filter((c) => c[0] === "rec" && c[1] === "stop").length >= 1, "Usage data off: PostHog is told to stop and the recording stops");
  ok(a.ctx.LGActivity._beforeSend({ event: "$snapshot", properties: {} }) === null, "Usage data off: a recording piece the library hands over at the stop is not let out");
  ok(a.srv.saved.length === 1 && a.srv.saved[0].user_id === UID && a.srv.saved[0].usage_data === false && Object.keys(a.srv.saved[0]).length === 2, "the choice is saved to the account: the player's row and usage_data only", JSON.stringify(a.srv.saved));
  ok(JSON.parse(a.ctx.localStorage.getItem("lg_usage:" + UID)).dirty === false, "once saved, the phone's copy is marked saved");
  a.run(`plAdd("timer", 60); switchTab("songs"); LGActivity.lessonPaused(7); dr.phase="run"; drFinish();`);
  ok(a.caps().length === before && a.ctx.LGActivity._state().queued === 0, "switched off: no event is sent and none waits");
  ok(a.count("reset") === 0, "switching off is not a sign-out: no reset");
  // ...and on again
  a.run(`LGActivity.toggleUsage()`); await tick();
  ok(a.ctx.LGActivity.usageOn() === true && a.count("opt_in") === 1 && a.srv.usage === true && a.count("identify") === 2 && a.scripts.length === 1, "Usage data on again: PostHog starts again for the same player, with no second load");
  ok(a.caps().length > before && a.caps().pop()[1] === "screen_opened", "and the screen the player is on is opened again", JSON.stringify(a.caps().pop()));

  // ---------- sign-out: reset, then nothing ----------
  a.run(`clearSignedIn()`);
  ok(a.count("reset") === 1 && a.count("opt_out") === 2, "sign-out on this device: reset, and PostHog is told to stop");
  a.run(`clearSignedIn()`);
  ok(a.count("reset") === 1, "already signed out: no second reset");
  before = a.caps().length;
  a.run(`plAdd("timer", 60); switchTab("home");`);
  ok(a.caps().length === before && a.ctx.LGActivity._state().queued === 0, "signed out: no event is sent and none waits for the next player");
  await signIn(a);
  ok(a.count("identify") === 3 && a.count("opt_in") === 2, "signing in again after a sign-out identifies again");
  a.run(`onAuthChange("SIGNED_OUT", null)`);
  ok(a.count("reset") === 2, "signed out from another tab or the session ended: reset");
  a.run(`onAuthChange("INITIAL_SESSION", null)`);
  ok(a.count("reset") === 2, "starting offline with no session read yet: no reset");
  await signIn(a, "11111111-2222-4333-8444-555555555555", "stranger@example.com");
  ok(a.count("identify") === 3, "not a buyer: no identify");

  // ---------- a player whose account says off: nothing is ever loaded ----------
  const b = makeApp({ usage: false });
  b.fire("DOMContentLoaded"); b.run(`plAdd("timer", 60)`);
  await signIn(b);
  b.run(`plAdd("tick", 0, 2); switchTab("drill"); dr.phase="run"; drFinish();`); await tick();
  ok(b.scripts.length === 0 && b.calls.length === 0 && b.ctx.posthog.__lgBlock === 1 && b.ctx.LGActivity._state().queued === 0, "Usage data off in the account: the library is never loaded, nothing is sent, nothing waits");
  ok(b.ctx.LGActivity.usageOn() === false, "the switch shows off");
  b.run(`LGActivity.toggleUsage()`); await tick();
  ok(b.scripts.length === 1 && b.count("identify") === 1 && b.srv.usage === true, "switched on: the library loads and the player is identified");

  // ---------- a choice made offline wins over the account's and is sent at the next sign-in ----------
  const store = (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })();
  const c1 = makeApp({ storage: store, saveError: { message: "Failed to fetch" } });
  c1.fire("DOMContentLoaded"); await signIn(c1);
  c1.run(`LGActivity.toggleUsage()`); await tick();
  ok(c1.ctx.LGActivity.usageOn() === false && c1.srv.usage === true && JSON.parse(store.getItem("lg_usage:" + UID)).dirty === true, "the save failed: the choice still holds on this phone and is marked not saved");
  const c2 = makeApp({ storage: store, usage: true });
  c2.fire("DOMContentLoaded"); await signIn(c2);
  ok(c2.scripts.length === 0 && c2.ctx.LGActivity.usageOn() === false && c2.srv.saved.length === 1 && c2.srv.saved[0].usage_data === false, "next visit: the phone's unsaved choice (off) wins, nothing is loaded, and it is sent to the account");

  // ---------- the choice cannot be read ----------
  const d = makeApp({ readError: { message: "Failed to fetch" } });
  d.fire("DOMContentLoaded"); await signIn(d);
  ok(d.scripts.length === 0 && d.ctx.LGActivity.usageOn() === null, "the account cannot be read and the phone holds no choice: nothing is loaded this visit");
  const e = makeApp({ readError: { code: "42703", message: 'column player_settings.usage_data does not exist' } });
  e.fire("DOMContentLoaded"); await signIn(e);
  ok(e.scripts.length === 0 && e.ctx.LGActivity.usageOn() === false && e.ctx.LGActivity._state().ask === true && !!e.els.udAsk, "the column is not there yet (SQL not run): the player is asked, and nothing is loaded");
  e.run(`LGActivity.answer(true)`); await tick();
  ok(e.scripts.length === 1 && e.count("identify") === 1 && JSON.parse(e.ctx.localStorage.getItem("lg_usage:" + UID)).on === true, "Yes with no column: PostHog starts and the answer is kept on this phone");

  // ---------- the question: the app asks before it tracks (decision 11 as changed 18 Dec 2026) ----------
  const q = makeApp({ usage: undefined });
  q.fire("DOMContentLoaded"); q.run(`plAdd({k:"timer", s:61})`); await signIn(q);
  ok(q.scripts.length === 0 && q.calls.length === 0 && q.ctx.LGActivity.usageOn() === false && q.ctx.LGActivity._state().ask === true, "a player never asked: nothing is loaded, nothing is sent, the switch shows off");
  ok(!!q.els.udAsk && /Help us make the app better\?<\/b> We'll see how you use it, never your name, email or what you type\./.test(q.els.udAsk.innerHTML) && />Yes<\/button>/.test(q.els.udAsk.innerHTML) && />Not now<\/button>/.test(q.els.udAsk.innerHTML), "the question is on screen with the approved words and its two buttons");
  ok(/ph-no-capture/.test(q.els.udAsk.className) && /We've updated our privacy policy\. <a href="https:\/\/leanguitarist\.com\/privacy-policy"[^>]*>Read it<\/a>/.test(q.els.udAsk.innerHTML), "it is kept out of PostHog's own tap recording, and the one-line policy notice shows above the question with its link");
  ok(q.ctx.LGActivity._state().queued === 0, "what the player did before answering is not kept for later");
  ok(q.ctx.__main.style.paddingBottom === "200px", "the page gets room under it, so the card hides no button", q.ctx.__main.style.paddingBottom);
  q.els.udAsk.offsetHeight = 192; q.fireWin("resize");
  ok(q.ctx.__main.style.paddingBottom === "220px", "the card grows on a narrower screen: the room grows with it", q.ctx.__main.style.paddingBottom);
  q.run(`switchTab("practice")`); q.run(`plAdd({k:"timer", s:62})`); await tick();
  ok(q.scripts.length === 0 && q.calls.length === 0 && q.ctx.LGActivity._state().queued === 0 && q.srv.saved.length === 0, "the app used with the question unanswered: still nothing loaded, sent, kept or saved");
  q.run(`LGActivity.answer(true)`); await tick();
  ok(q.ctx.__main.style.paddingBottom === "", "answered: the extra room goes with the card");
  ok(!q.els.udAsk && q.scripts.length === 1 && q.count("identify") === 1 && q.ctx.LGActivity.usageOn() === true, "Yes: the question goes, PostHog loads and the player is identified by the account number");
  ok(q.srv.saved.length === 1 && q.srv.saved[0].usage_data === true && q.caps().every((c) => c[1] !== "practice_logged"), "Yes is saved to the account, and nothing from before the Yes is sent", JSON.stringify(q.caps().map((c) => c[1])));
  q.run(`LGActivity.answer(false)`); await tick();
  ok(q.ctx.LGActivity.usageOn() === true && q.srv.saved.length === 1, "the question's buttons do nothing once it is answered");

  const nn = makeApp({ usage: undefined });
  nn.fire("DOMContentLoaded"); await signIn(nn);
  nn.run(`LGActivity.answer(false)`); await tick();
  ok(!nn.els.udAsk && nn.scripts.length === 0 && nn.calls.length === 0 && nn.ctx.LGActivity.usageOn() === false && nn.srv.saved.length === 1 && nn.srv.saved[0].usage_data === false, "Not now: the question goes, nothing is loaded or sent, and the answer is saved so it is not asked again");
  const n2 = makeApp({ usage: false });
  n2.fire("DOMContentLoaded"); await signIn(n2);
  ok(!n2.els.udAsk && n2.ctx.LGActivity._state().ask === false && n2.scripts.length === 0, "a player who said Not now is not asked again on another device");
  const n3 = makeApp({ usage: undefined });
  n3.fire("DOMContentLoaded"); await signIn(n3);
  n3.run(`LGActivity.toggleUsage()`); await tick();
  ok(!n3.els.udAsk && n3.ctx.LGActivity.usageOn() === true && n3.scripts.length === 1 && n3.srv.usage === true, "the Account switch turned on while the question shows: that is the Yes, and the question goes");
  const n4 = makeApp({ usage: undefined });
  n4.fire("DOMContentLoaded"); await signIn(n4);
  n4.run(`clearSignedIn()`); await tick();
  ok(!n4.els.udAsk && n4.ctx.LGActivity._state().ask === false && n4.scripts.length === 0 && n4.srv.saved.length === 0, "signing out with the question unanswered: it goes, and no answer is saved");

  // ---------- fresh reader findings, 18 Dec 2026 ----------
  const UID2 = "9b2c3d4e-0000-4000-8000-00000000beef";
  const x = makeApp();
  x.fire("DOMContentLoaded"); await signIn(x);
  const xr = x.count("reset");
  x.srv.usage = false;                                   // the second player said no
  x.run(`startSession({id:"${UID2}", email:"buyer2@example.com"})`);   // no sign-out between (a sign-in link in a second tab)
  const xc = x.caps().length;
  x.run(`switchTab("practice")`); await tick();
  ok(x.count("reset") === xr + 1 && x.count("identify") === 1 && x.caps().length === xc && x.ctx.LGActivity.usageOn() === false, "a second player signs in with no sign-out between: the first player's identity is dropped at once and nothing of the second player's is sent", JSON.stringify({ reset: x.count("reset"), identify: x.count("identify"), sent: x.caps().length - xc }));
  const x2 = makeApp();
  x2.fire("DOMContentLoaded"); await signIn(x2);
  x2.run(`startSession({id:"${UID2}", email:"buyer2@example.com"})`); await tick();
  const ids2 = x2.calls.filter((c) => c[0] === "identify").map((c) => c[1]);
  ok(ids2.length === 2 && ids2[1] === UID2, "and when the second player has said yes, they are identified by their own account number", JSON.stringify(ids2));

  const st2 = (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })();
  st2.setItem("lg_usage:" + UID, JSON.stringify({ on: true, dirty: true }));   // an "on" this phone never managed to save
  const y = makeApp({ storage: st2, usage: false });                             // since then: "no" on another device
  y.fire("DOMContentLoaded"); await signIn(y);
  ok(y.scripts.length === 0 && y.ctx.LGActivity.usageOn() === false && y.srv.usage === false && y.srv.saved.length === 0, "an unsaved On from an earlier visit against a No in the account: No wins, nothing is loaded, the account is not overwritten");
  const st3 = (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })();
  st3.setItem("lg_usage:" + UID, JSON.stringify({ on: true, dirty: true }));
  const y2 = makeApp({ storage: st3, usage: undefined });
  y2.fire("DOMContentLoaded"); await signIn(y2);
  ok(y2.scripts.length === 1 && y2.srv.usage === true && !y2.els.udAsk, "an unsaved On with no answer in the account yet: it holds, is sent to the account, and the player is not asked again");

  const z = makeApp();
  z.fire("DOMContentLoaded"); await signIn(z);
  const zn = (e) => z.caps().filter((c) => c[1] === e).length;
  z.run(`rt={id:"r1", day:6, step:1, stepAt:1, counted:[60,45,0,0], prior:0, done:false}`);
  z.run(`rtPause()`); z.run(`rtFinish()`);
  ok(zn("routine_stopped") === 1, "the routine paused and then ended with no practice between: one routine_stopped, not two", String(zn("routine_stopped")));
  z.run(`pa.song={title:"Riptide", artist:"Vance Joy", genre:"Pop"}; pa.playing=true; pa.started=Date.now()-5000`);
  z.run(`smDraw({sm:1, end:true})`);
  ok(zn("song_stopped") === 0, "a song played to its end: no song_stopped");
  z.run(`pa.playing=true; smDraw({sm:1, bar:3}); paStop()`);
  ok(zn("song_stopped") === 1, "the same song stopped by the player part-way: song_stopped");

  // ---------- outside check round 1 ----------
  const w = makeApp();
  w.fire("DOMContentLoaded"); await signIn(w);
  w.run(`LGActivity.toggleUsage(); LGActivity.toggleUsage();`); await tick(); await tick();
  ok(w.srv.saved.length === 1 && w.srv.saved[0].usage_data === true && w.srv.usage === true && w.ctx.LGActivity.usageOn() === true, "Off then On in one breath: only the latest choice is written to the account, so an older one cannot land after it", JSON.stringify(w.srv.saved));
  w.run(`for(let i=0;i<800;i++) plAdd("timer", 60+i)`);
  ok(w.caps().length === 600, "one visit sends at most 600 app events", String(w.caps().length));
  const w2 = makeApp({ saveError: { code: "42703", message: "column player_settings.usage_data does not exist" } });
  w2.fire("DOMContentLoaded"); await signIn(w2);
  w2.run(`LGActivity.toggleUsage()`); await tick();
  ok(w2.ctx.LGActivity.usageOn() === false && JSON.parse(w2.ctx.localStorage.getItem("lg_usage:" + UID)).dirty === true, "a save refused because the column is not there yet: the choice holds on this phone and stays marked to send");

  // ---------- outside check round 2 ----------
  const v = makeApp();
  v.fire("DOMContentLoaded"); await signIn(v);
  const vn = (e) => v.caps().filter((c) => c[1] === e);
  v.run(`rt={id:"r9", day:2, step:2, stepAt:1, counted:[60,180,30,0], prior:0, done:false}`);
  v.run(`rtPause()`); v.run(`rtClose()`);
  ok(vn("routine_stopped").length === 1 && Object.keys(vn("routine_stopped")[0][2]).filter((k) => k[0] !== "$").sort().join() === "plan_day,seconds,step", "the routine paused and then closed with no practice between: one routine_stopped, with its three listed properties only", JSON.stringify(vn("routine_stopped").map((c) => c[2])));
  v.run(`var songKey=function(s){ return s.title+"|"+s.artist+"|"+s.genre; }; pa.song={title:"Knockin' on Heaven's Door", artist:"Bob Dylan and friends", genre:"Folk rock"}; SONGS=[pa.song]; pa.playing=true; pa.started=Date.now()-3000; paStop()`);
  ok(vn("song_stopped").length === 1 && vn("song_stopped")[0][2].song === "Knockin' on Heaven's Door|Bob Dylan and friends|Folk rock", "song_stopped carries the app's whole song key (over 40 characters)", JSON.stringify(vn("song_stopped")[0][2].song));

  // ---------- outside check round 3 ----------
  v.run(`pa.song={title:"Grandma Rosie's lullaby", artist:"My song", genre:""}; pa.playing=true; pa.started=Date.now()-3000; paStop()`);
  ok(vn("song_stopped").length === 2 && vn("song_stopped")[1][2].song === "other" && !JSON.stringify(v.caps()).includes("Rosie"), "a song that is not in the app's own list is sent as \"other\", never its title", JSON.stringify(vn("song_stopped")[1][2].song));
  ok(!vn("song_stopped")[1][2].part, "and the part it had reached is not sent for it");
  {
    const h = v.ctx.LGActivity._config().session_recording.maskAttributeFn, a = { tagName: "A" }, b = { tagName: "BUTTON" };
    const gone = [["data-k", "Rosie%7CMe", b], ["aria-label", "Delete Rosie", b], ["title", "Rosie", b], ["alt", "Rosie", b], ["value", "Rosie", b], ["placeholder", "Rosie", b], ["onclick", "play('Rosie')", b], ["href", "https://x/?q=Rosie", a]];
    const kept = [["class", "btn on", b], ["style", "left:4px", b], ["aria-checked", "true", b], ["data-day", "3", b], ["src", "icon.png", { tagName: "IMG" }], ["href", "css/app.css", { tagName: "LINK" }]];
    ok(gone.every(([n, x, e]) => h(n, x, e) === "") && kept.every(([n, x, e]) => h(n, x, e) === x), "recordings: attributes that can hold words are emptied; the look and the on/off states stay");
  }

  v.run(`var SB_SONGS=[{title:"Amazing Grace", author:"Traditional (1779)"}]; pa.song={title:"Amazing Grace", artist:"Traditional (1779)"}; pa.tune={bpm:80}; pa.playing=true; pa.started=Date.now()-3000; paStop()`);
  ok(vn("song_stopped").length === 3 && /^Amazing Grace\|/.test(vn("song_stopped")[2][2].song), "a Songbook public-domain song played along to its tune is named", JSON.stringify(vn("song_stopped")[2][2].song));

  const r3 = makeApp({ readError: { message: "Failed to fetch" } });
  r3.ctx.localStorage.setItem("lg_usage:" + UID, JSON.stringify({ on: true, dirty: false }));   // a Yes copied from the account on an earlier visit
  r3.fire("DOMContentLoaded"); await signIn(r3);
  ok(r3.scripts.length === 0 && r3.calls.length === 0 && r3.ctx.LGActivity.usageOn() === null, "the account cannot be read and the phone only holds a Yes copied from it earlier (it may be an Off by now): nothing is loaded or sent");

  const r4 = makeApp({ readError: { message: "Failed to fetch" } });
  r4.ctx.localStorage.setItem("lg_usage:" + UID, JSON.stringify({ on: true, dirty: true }));   // a Yes given on this phone, not saved yet
  r4.fire("DOMContentLoaded"); await signIn(r4);
  ok(r4.scripts.length === 1 && r4.ctx.LGActivity.usageOn() === true, "the account cannot be read and the player said Yes on this phone (not saved yet): that Yes counts");

  const r5 = makeApp();
  r5.srv.hold = { value: true };   // the account read is slow, and it will answer Yes
  r5.fire("DOMContentLoaded"); await signIn(r5);
  r5.run(`LGActivity.toggleUsage(); LGActivity.toggleUsage();`); await tick();   // on, then off, while the read is on its way
  r5.srv.release(); await tick(); await tick();
  ok(r5.ctx.LGActivity.usageOn() === false && JSON.parse(r5.ctx.localStorage.getItem("lg_usage:" + UID)).on === false && r5.srv.usage === false, "an old Yes that arrives after the player switched off is dropped: nothing written, the switch stays off", r5.ctx.localStorage.getItem("lg_usage:" + UID));

  // ---------- a second player on the same phone ----------
  const f = makeApp({ storage: store });   // the first player's choice on this phone is off
  f.fire("DOMContentLoaded"); await signIn(f, UID2, "buyer2@example.com");
  ok(f.scripts.length === 1 && f.count("identify") === 1 && f.calls.find((x) => x[0] === "identify")[1] === UID2, "another player on the same phone has their own choice");

  // ---------- an earlier visit told PostHog to stop: a player with the switch on starts it again ----------
  const g = makeApp({ optedOut: true });
  g.fire("DOMContentLoaded"); await signIn(g);
  ok(g.count("opt_in") === 1 && g.calls.find((x) => x[0] === "opt_in")[1].captureEventName === false && g.caps().length >= 2, "PostHog stopped on this phone earlier: started again without an extra event of its own");

  // ---------- the last player signed out with PostHog not loaded: their number is still stored ----------
  const g2 = makeApp({ optedOut: true, storedId: UID });
  g2.fire("DOMContentLoaded"); await signIn(g2, UID2, "buyer2@example.com");
  const g2n = g2.calls.map((x) => x[0]);
  ok(g2n.indexOf("reset") > 0 && g2n.indexOf("reset") < g2n.indexOf("opt_in") && g2n.indexOf("reset") < g2n.indexOf("identify") && g2n.indexOf("reset") < g2n.indexOf("capture"), "another player's account number still stored on this phone: dropped before PostHog starts sending again", g2n.join(","));
  ok([a, g2].every((x) => x.calls.filter((c) => c[0] === "reset").every((c) => c[1] === true)), "every reset gives the phone a new device number too");
  const g3 = makeApp({ storedId: UID }); g3.fire("DOMContentLoaded"); await signIn(g3);
  ok(g3.count("reset") === 0, "the same player again: no reset, they stay one person");

  // ---------- a request that failed is not sent again after the switch goes off ----------
  const lim = () => g3.ctx.posthog.rateLimiter.isServerRateLimited("events");
  const l0 = lim(); g3.run(`LGActivity.toggleUsage()`); await tick(); const l1 = lim(); g3.run(`LGActivity.toggleUsage()`); await tick();
  ok(l0 === false && l1 === true && lim() === false, "switched off: the library's waiting retries are refused; on again: allowed", [l0, l1, lim()].join(","));

  {
    const P = g3.ctx.posthog, first = { id: "before" }; P.Hf.retriableRequest(first); P.sentReq.length = 0;
    P.Hf.retriableRequest(first); ok(P.sentReq.join() === "before", "a failed request is tried again while the switch stays on");
    P.sentReq.length = 0; g3.run(`LGActivity.toggleUsage()`); await tick(); g3.run(`LGActivity.toggleUsage()`); await tick();
    P.Hf.retriableRequest(first); P._send_request(Object.assign({}, first)); P.Hf.retriableRequest({ id: "after" });
    ok(P.sentReq.join() === "after", "off then on again: a request that failed before is dropped, by the queue and as the page closes; new ones go", P.sentReq.join());
  }

  // ---------- a stored identity from an earlier visit: reset on sign-out ----------
  const h = makeApp(); h.fire("DOMContentLoaded");
  h.ctx.localStorage.setItem("lg_ph_who", "1");
  h.run(`clearSignedIn()`);
  ok(h.ctx.localStorage.getItem("lg_ph_who") === null && h.calls.length === 0, "signed out before this visit's account check: the stored mark is cleared, and with no library loaded nothing is sent");

  // ---------- PostHog blocked: nothing breaks ----------
  const k = makeApp({ lib: "blocked" }); k.fire("DOMContentLoaded");
  let threw = false; try { await signIn(k); k.run(`plAdd("timer",60); LGActivity.track("app_opened",{}); switchTab("songs"); LGActivity.toggleUsage(); LGActivity.toggleUsage(); clearSignedIn();`); await tick(); } catch (x) { threw = true; }
  ok(!threw && k.run(`plAdd("timer",60)`).s === 60 && k.caps().length === 0 && k.ctx.posthog.__lgBlock === 1, "PostHog blocked or missing: the app works the same, plAdd still returns its entry");

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
