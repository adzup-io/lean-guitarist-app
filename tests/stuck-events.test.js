// Stuck-point feedback loop, S2: js/usage.js (the new events and the "Usage data" switch) with
// js/activity.js, against a stand-in PostHog and stand-ins for the features it wraps.
// node tests/stuck-events.test.js  (exits 1 on a failure)
const fs = require("fs"), path = require("path"), vm = require("vm");
let fails = 0; const ok = (c, m, x = "") => { console.log((c ? "PASS " : "FAIL ") + m + (x ? "  " + x : "")); if (!c) fails++; };
const read = (f) => fs.readFileSync(path.join(__dirname, "..", "js", f), "utf8");
const activity = read("activity.js"), usage = read("usage.js");

function makeApp(opts = {}) {
  const calls = [], listeners = {}, wl = {}, upserts = [];
  const els = {};
  const el = (id, extra = {}) => (els[id] = Object.assign({ id, dataset: {}, textContent: "", classList: { contains: () => false }, children: [],
    insertAdjacentHTML(pos, html) { this.before = (this.before || "") + html; if (/id="udRow"/.test(html)) els.udRow = { id: "udRow" }; if (/id="udBox"/.test(html)) els.udBox = { checked: /checked/.test(html) }; } }, extra));
  el("loginGate"); el("smNow"); el("acctFirstBtn");
  els.loginGate.querySelector = (q) => (q === ".sibtn" ? els.acctFirstBtn : null);
  let activeTab = "t-home";
  const ctx = {
    console, setTimeout: (f) => f(), setInterval: () => 0, clearInterval() {}, Date, Math, String, Number, Array, Object, JSON, RegExp, Promise,
    navigator: { standalone: false },
    document: {
      readyState: "loading", visibilityState: "visible",
      addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
      getElementById: (id) => els[id] || null,
      querySelector: (q) => (q === ".tab.active" ? { id: activeTab } : null),
      createElement: () => ({}), head: { appendChild: () => calls.push(["script-added"]) },
    },
    matchMedia: () => ({ matches: false }),
    addEventListener: (n, f) => { (wl[n] = wl[n] || []).push(f); },
    localStorage: (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })(),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  // the app's own functions and state that activity.js and usage.js wrap or read, as the app declares them
  vm.runInContext(`
    var sbUser=null, accessOk=false;
    var serverUsage=${JSON.stringify(opts.serverUsage === undefined ? null : opts.serverUsage)};
    var sb={ from(t){ return {
      upsert(row){ __upserts.push([t,row]); return Promise.resolve({error:null}); },
      select(){ return { eq(){ return { maybeSingle(){ return Promise.resolve({data: serverUsage===null?null:{usage_data:serverUsage}, error:null}); } }; } }; } }; } };
    function startSession(user){ return Promise.resolve({status:"ok"}); }
    function clearSignedIn(){} function onAuthChange(){}
    function plAdd(kind,seconds,day){ return {id:"x", d:"2026-12-18", k:kind, s:Math.round(seconds), r:day||null}; }
    function toast(){}
    function switchTab(id){ __tab(id); }
    const LGLadder={ current(){ return ladderCur; } };
    let ladderCur={lesson:4, ex:"2", t:60, bpm:52};
    function fmNotYet(){ ladderCur.bpm=52; }
    let dr={phase:"run", pair:"G-C", result:null};
    function drFinish(){ dr.phase="done"; dr.result={n:14, prevBest:16}; }
    const CC_FINGERS={1:"index finger",2:"middle finger",3:"ring finger"};
    let cc={chord:"C", res:{1:{result:"rings"},2:{result:"muted"},3:{result:"rings"},4:{result:"rings"},5:{result:"rings"}}};
    function ccShape(){ return {frets:[null,3,2,0,1,0], fingers:[0,3,2,0,1,0]}; }
    function ccStringName(s){ return ["E","A","D","G","B","e"][s]; }
    function ccSave(){}
    const RT_STEPS=[{id:"tune",secs:60},{id:"change",secs:180},{id:"strum",secs:120},{id:"song",secs:240}];
    let rt={done:false, step:1, stepAt:null, counted:[60,95,0,0], prior:0};
    function rtState(run){ return {step:run.step, counted:run.counted.slice()}; }
    function rtClose(){ rt=null; }
    function songKey(s){ return s.title.toLowerCase().replace(/ /g,"-"); }
    let pa={playing:true, song:{title:"Knockin On Heavens Door"}, bpm:68};
    function paStop(){ pa.playing=false; }
    function showSignin(screen){ document.getElementById("loginGate").dataset.screen=screen; }
  `, Object.assign(ctx, { __upserts: upserts, __tab: (id) => { activeTab = "t-" + id; } }));
  if (opts.usageOff) ctx.localStorage.setItem("lg_usage_data", "0");
  vm.runInContext(activity, ctx);
  vm.runInContext(usage, ctx);
  const snippet = () => {
    let cfg = {};
    ctx.posthog = {
      capture: (e, p) => { const ev = cfg.before_send ? cfg.before_send({ event: e, properties: p }) : { event: e, properties: p }; calls.push(["capture", ev.event, ev.properties]); },
      identify: (id) => calls.push(["identify", id]), reset: () => calls.push(["reset"]),
      set_config: (c) => { cfg = Object.assign(cfg, c); }, onSessionId: () => {},
      startSessionRecording: () => calls.push(["rec", "start"]), stopSessionRecording: () => calls.push(["rec", "stop"]),
      opt_out_capturing: () => calls.push(["opt_out"]), opt_in_capturing: () => calls.push(["opt_in"]),
    };
  };
  const fire = (n) => (listeners[n] || []).forEach((f) => f());
  const caps = (name) => calls.filter((c) => c[0] === "capture" && (!name || c[1] === name));
  return { ctx, calls, snippet, fire, caps, upserts, els, run: (code) => vm.runInContext(code, ctx) };
}
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
  const a = makeApp(); a.snippet(); a.fire("DOMContentLoaded");
  const EV = a.ctx.LGActivity.EVENTS;
  ok(["screen_opened", "screen_left", "lesson_paused", "lesson_left", "exercise_retried", "drill_done", "chord_check_done", "routine_stopped", "song_stopped"].every((e) => EV[e]),
    "every event in requirements section 4 is on the list");
  ok(a.ctx.LGActivity.usageOn() === true, "Usage data is on to start");
  ok(a.caps("screen_opened")[0] && a.caps("screen_opened")[0][2].screen === "home", "the screen showing on load: screen_opened home");

  // screens
  a.run(`switchTab("drill")`);
  const left = a.caps("screen_left")[0];
  ok(left && left[2].screen === "home" && typeof left[2].seconds === "number", "switching screens: screen_left home with its seconds", JSON.stringify(left));
  ok(a.caps("screen_opened").map((c) => c[2].screen).join() === "home,drill", "then screen_opened drill");
  a.run(`switchTab("drill")`);
  ok(a.caps("screen_opened").length === 2, "the same screen again: no new event");

  // tempo ladder
  a.run(`fmNotYet()`);
  const ex = a.caps("exercise_retried")[0];
  ok(ex && ex[2].lesson === 4 && ex[2].exercise === "2" && ex[2].tempo === 52 && ex[2].target === 60, "Not yet on the tempo ladder: exercise_retried lesson 4, exercise 2, 52 of 60", JSON.stringify(ex && ex[2]));

  // drill
  a.run(`drFinish()`);
  const d = a.caps("drill_done")[0];
  ok(d && d[2].pair === "G-C" && d[2].changes === 14 && d[2].best_before === 16, "a finished minute: drill_done G-C, 14 changes, best before 16", JSON.stringify(d && d[2]));

  // chord check
  a.run(`ccSave()`);
  const c = a.caps("chord_check_done")[0];
  ok(c && c[2].chord === "C" && c[2].strings === 5 && c[2].rings === 4 && c[2].muted === "D" && c[2].wrong === "" && c[2].finger === "middle finger",
    "a chord check: chord_check_done C, 4 of 5 ring, D muted, middle finger named", JSON.stringify(c && c[2]));

  // routine
  a.run(`rtClose()`);
  const r = a.caps("routine_stopped")[0];
  ok(r && r[2].step === "changes" && r[2].seconds === 155, "the routine closed before it was done: routine_stopped at changes, 155 s in", JSON.stringify(r && r[2]));
  a.run(`rt={done:true, step:3, counted:[60,180,120,240], prior:0}; rtClose()`);
  ok(a.caps("routine_stopped").length === 1, "a finished routine closed: no routine_stopped");

  // song
  a.els.smNow.textContent = "Chorus 2";
  a.run(`paStop()`);
  const s = a.caps("song_stopped")[0];
  ok(s && s[2].song === "knockin-on-heavens-door" && s[2].part === "Chorus 2" && s[2].tempo === 68, "play-along stopped: song_stopped with the song, the part and the tempo", JSON.stringify(s && s[2]));
  a.run(`paStop()`);
  ok(a.caps("song_stopped").length === 1, "stopped when not playing: no event");

  // nothing extra and no email in any new event
  const all = a.caps().filter((x) => /^(screen|lesson|exercise|drill|chord|routine|song)_/.test(x[1]));
  ok(all.every((x) => Object.keys(x[2]).every((k) => EV[x[1]].includes(k))), "each event carries only its own listed properties");
  a.run(`LGActivity.track("song_stopped",{song:"me@example.com", part:"x", tempo:60})`);
  ok(a.caps("song_stopped").slice(-1)[0][2].song === "[email]", "an email address in a property is taken out before it leaves the phone");

  // the switch on the Account sheet
  a.run(`sbUser={id:"0f8fad5b-d9cb-469f-a160-7a3c0c2f1d11", email:"buyer@example.com"}; accessOk=true;`);
  a.run(`showSignin("account")`);
  ok(a.els.acctFirstBtn.before && /Usage data/.test(a.els.acctFirstBtn.before) && /checked/.test(a.els.acctFirstBtn.before) && /privacy-policy/.test(a.els.acctFirstBtn.before),
    "the Account sheet shows the Usage data switch, on, with its line and the policy link");
  ok(!/@/.test(a.els.acctFirstBtn.before), "the switch's line shows no email");
  a.run(`udToggle(false)`); await tick(); await tick();
  ok(a.ctx.LGActivity.usageOn() === false, "switched off: Usage data off on this phone");
  ok(a.calls.some((x) => x[0] === "opt_out") && a.calls.some((x) => x[0] === "rec" && x[1] === "stop"), "switched off: PostHog stops capturing and recording at once");
  ok(a.upserts.length === 1 && a.upserts[0][0] === "player_settings" && a.upserts[0][1].usage_data === false && a.upserts[0][1].user_id === "0f8fad5b-d9cb-469f-a160-7a3c0c2f1d11",
    "switched off: saved to player_settings.usage_data = false for this account", JSON.stringify(a.upserts));
  const before = a.caps().length;
  a.run(`switchTab("home"); drFinish(); ccSave(); LGActivity.track("app_opened",{signed_in:true})`);
  ok(a.caps().length === before, "while off: no event of any kind is sent");
  a.run(`udToggle(true)`); await tick(); await tick();
  ok(a.ctx.LGActivity.usageOn() === true && a.calls.some((x) => x[0] === "opt_in") && a.upserts.slice(-1)[0][1].usage_data === true, "switched back on: capture starts again and true is saved");

  // the account's setting wins on another phone
  const b = makeApp({ serverUsage: false }); b.snippet(); b.fire("DOMContentLoaded");
  b.run(`sbUser={id:"0f8fad5b-d9cb-469f-a160-7a3c0c2f1d11"}; accessOk=true; startSession(sbUser)`);
  for (let i = 0; i < 6; i++) await tick();
  ok(b.ctx.LGActivity.usageOn() === false, "signing in on another phone: the account's Usage data off is applied there too");

  // off before sign-in: no identify
  const c2 = makeApp({ usageOff: true }); c2.snippet(); c2.fire("DOMContentLoaded");
  c2.run(`LGActivity.identify({id:"0f8fad5b-d9cb-469f-a160-7a3c0c2f1d11"})`);
  ok(!c2.calls.some((x) => x[0] === "identify") && c2.caps().length === 0, "Usage data off: no identify and no events, app_opened included");

  // loading PostHog from activity.js: never a second copy, never without a key
  const e = makeApp(); e.snippet();
  ok(e.ctx.LGActivity._load() === false && !e.calls.some((x) => x[0] === "script-added"), "PostHog already on the page (Netlify's snippet): not loaded again");
  const f = makeApp();
  const expectKey = f.ctx.LGActivity.PH_KEY;
  const loaded = f.ctx.LGActivity._load();
  ok(expectKey ? loaded === true && f.calls.some((x) => x[0] === "script-added") : loaded === false,
    expectKey ? "no snippet: activity.js loads PostHog itself with the project key" : "no project key set yet (PH_KEY empty): nothing is loaded, nothing breaks");

  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
  process.exit(fails ? 1 : 0);
})();
