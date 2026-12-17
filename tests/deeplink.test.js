/* The #lesson-<id> address (js/deeplink.js): reading it, keeping it through sign-in for an hour,
   and what opens. Run: node tests/deeplink.test.js */
const mem = {};
const storage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
let tab = "t-home", opened = [], replaced = 0, clubChange = null, onHash = null;
global.window = { localStorage: storage, addEventListener(n, f) { if (n === "hashchange") onHash = f; } };
global.location = { hash: "", pathname: "/", search: "" };
global.history = { replaceState() { replaced++; location.hash = ""; } };
let click = null;
global.document = { getElementById: () => ({}), querySelector: () => ({ id: tab }), visibilityState: "visible", addEventListener(n, f) { if (n === "click") click = f; } };
global.switchTab = id => { tab = "t-" + id; };
global.sb = null; global.sbUser = null; global.accessOk = false;
global.LGClub = { refresh: async () => {}, onChange: f => { clubChange = f; } };
/* 68: a club lesson the player may watch; 70: a locked one; 74: a course lesson that arrives with the fresh read */
let fresh = false, beforeOpen = null;
global.LGLessons = {
  load: async force => { if (force) fresh = true; if (force && beforeOpen) beforeOpen(); },
  byId: id => (id === 68 || id === 70 || (id === 74 && fresh)) ? { id } : null,
  canPlay: l => l.id !== 70,
  open: id => { opened.push(id); tab = "t-lesson"; }
};
const { LGDeepLink: D } = require("../js/deeplink.js");

let fails = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); }
const tick = () => new Promise(r => setTimeout(r, 5));
const signIn = on => { global.sb = on ? {} : null; global.sbUser = on ? { id: "u" } : null; global.accessOk = on; };
const reset = () => { D.clear(); tab = "t-home"; opened = []; fresh = false; beforeOpen = null; location.hash = ""; };
const go = async hash => { location.hash = hash; onHash(); await tick(); };

(async () => {
  await tick();
  eq("1. reading the address", ["#lesson-74", "#lesson-", "#lesson-abc", "#lessons", "#lesson-7x", "#access_token=x"].map(D.parse), [74, null, null, null, null, null]);

  signIn(true); reset(); await go("#lesson-68");
  eq("2. signed in and allowed: the lesson opens, the number leaves the address and is not kept", [opened, location.hash, D.wanted()], [[68], "", null]);
  reset(); await go("#lesson-74");
  eq("3. a course lesson that loads late opens too", opened, [74]);
  reset(); await go("#lesson-70");
  eq("4. a locked lesson stays on the Lessons tab", [opened, tab, D.wanted()], [[], "t-lessons", null]);
  reset(); await go("#lesson-999");
  eq("5. an unknown number stays on the Lessons tab", [opened, tab], [[], "t-lessons"]);
  reset(); await go("#lesson-abc");
  eq("6. not a number: the Lessons tab", [opened, tab, D.wanted()], [[], "t-lessons", null]);
  reset(); beforeOpen = () => { tab = "t-tools"; click({ isTrusted: true, target: { closest: () => ({}) } }); }; await go("#lesson-68");
  eq("7. a player who tapped elsewhere while it loaded is not pulled back", [opened, tab], [[], "t-tools"]);
  reset(); beforeOpen = () => { tab = "t-home"; }; await go("#lesson-68");
  eq("7b. a tab change by the app itself does not lose the lesson", opened, [68]);
  reset(); beforeOpen = () => { throw new Error("offline"); }; await go("#lesson-68");
  eq("7c. a failed read keeps the lesson wanted", [opened, D.wanted()], [[], 68]);
  reset(); document.visibilityState = "hidden"; await go("#lesson-68");
  eq("7d. a background tab leaves the lesson alone", [opened, D.wanted()], [[], 68]);
  document.visibilityState = "visible";
  reset(); beforeOpen = () => { document.visibilityState = "hidden"; }; await go("#lesson-68");
  eq("7e. a tab hidden while it loads neither opens nor forgets the lesson", [opened, D.wanted()], [[], 68]);
  document.visibilityState = "visible";

  signIn(false); reset(); await go("#lesson-68");
  eq("8. signed out: the Lessons tab behind the gate, the lesson kept", [opened, tab, D.wanted(), JSON.parse(mem[D.KEY]).id], [[], "t-lessons", 68, 68]);
  signIn(true); clubChange(); await tick();
  eq("9. signing in with the code then opens it", [opened, D.wanted()], [[68], null]);

  /* the emailed link: a fresh page, so only storage has the lesson */
  signIn(false); reset(); mem[D.KEY] = JSON.stringify({ id: 68, at: Date.now() - 5 * 60000 });
  location.hash = "#access_token=abc"; D.start(); await tick(); signIn(true); clubChange(); await tick();
  eq("10. after the emailed link (hash lost) it opens from storage", opened, [68]);

  /* another tab opens its own copy and empties storage: this tab still opens the one it was asked for */
  signIn(false); reset(); await go("#lesson-68"); delete mem[D.KEY]; signIn(true); clubChange(); await tick();
  eq("10b. another tab does not take this tab's lesson away", opened, [68]);
  /* a tab that was never asked for a lesson opens nothing when sign-in reaches it */
  reset(); mem[D.KEY] = JSON.stringify({ id: 68, at: Date.now() }); clubChange(); await tick();
  eq("10c. a tab that was never asked opens nothing", [opened, mem[D.KEY] !== undefined], [[], true]);

  reset(); mem[D.KEY] = JSON.stringify({ id: 68, at: Date.now() - D.MAX_AGE - 1000 }); D.start(); await tick();
  eq("11. over an hour old: forgotten, the app opens as usual", [opened, tab, mem[D.KEY] === undefined], [[], "t-home", true]);
  reset(); mem[D.KEY] = "not json"; D.start(); await tick();
  eq("12. a broken entry is ignored", [opened, tab], [[], "t-home"]);

  signIn(false); reset(); await go("#lesson-68"); await go("#lessons"); signIn(true); clubChange(); await tick();
  eq("13. #lessons opens the library and drops an older lesson", [opened, tab, location.hash], [[], "t-lessons", "#lessons"]);
  reset(); replaced = 0; await go("#tuner");
  eq("14. #tuner is left alone", [tab, location.hash, replaced], ["t-home", "#tuner", 0]);

  signIn(false); reset(); const set = storage.setItem, get = storage.getItem;
  storage.setItem = () => { throw new Error("full"); }; storage.getItem = () => { throw new Error("blocked"); };
  await go("#lesson-68"); signIn(true); clubChange(); await tick();
  eq("15. storage refused: the same page still opens it", opened, [68]);
  storage.setItem = set; storage.getItem = get;
  console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
