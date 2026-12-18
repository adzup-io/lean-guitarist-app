/* The #lesson-<id> address (js/deeplink.js): reading it, keeping it through sign-in for an hour,
   what opens, and what one tab may do with a lesson another tab was asked for (nothing).
   Run: node tests/deeplink.test.js
   A tab here is one load of js/deeplink.js with its own session storage; every tab shares `mem`
   (the browser's local storage). The same cases run in real tabs in tests/click/click-test.mjs. */
const mk = o => ({ getItem: k => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: k => { delete o[k]; }, key: i => Object.keys(o)[i] ?? null, get length() { return Object.keys(o).length; } });
const mem = {}; let smem = {};
let tab = "t-home", opened = [], replaced = 0, clubChange = null, onHash = null;
global.window = { localStorage: mk(mem), sessionStorage: mk(smem), addEventListener(n, f) { if (n === "hashchange") onHash = f; } };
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
const FILE = require.resolve("../js/deeplink.js");
let D = require(FILE).LGDeepLink;

let fails = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); }
const tick = () => new Promise(r => setTimeout(r, 5));
const signIn = on => { global.sb = on ? {} : null; global.sbUser = on ? { id: "u" } : null; global.accessOk = on; };
const wipe = o => { for (const k of Object.keys(o)) delete o[k]; };
const reset = () => { D.clear(); wipe(mem); wipe(smem); tab = "t-home"; opened = []; fresh = false; beforeOpen = null; location.hash = ""; };
const go = async hash => { location.hash = hash; onHash(); await tick(); };
/* the lessons waiting in the shared storage (every tab's), as lesson numbers, oldest first */
const waiting = () => Object.keys(mem).filter(k => k.indexOf(D.KEY + ":") === 0).map(k => JSON.parse(mem[k])).sort((a, b) => a.at - b.at).map(v => v.id);
/* a lesson another tab was asked for while signed out */
const otherTab = (id, minutesAgo, rid) => { mem[D.KEY + ":" + (rid || "othertab" + id)] = JSON.stringify({ id, at: Date.now() - (minutesAgo || 0) * 60000 }); };
/* A page load. sameTab: this tab reloading (it keeps its session storage); otherwise a new tab.
   gone: sign-in has already taken the session out of the address by the time the page starts. */
const page = async (hash, { sameTab = false, gone = false } = {}) => {
  if (!sameTab) { smem = {}; window.sessionStorage = mk(smem); }
  location.hash = hash; delete require.cache[FILE]; D = require(FILE).LGDeepLink;
  if (gone) location.hash = "";
  await tick();
};

(async () => {
  await tick();
  eq("1. reading the address", ["#lesson-74", "#lesson-", "#lesson-abc", "#lessons", "#lesson-7x", "#access_token=x"].map(D.parse), [74, null, null, null, null, null]);

  signIn(true); reset(); await go("#lesson-68");
  eq("2. signed in and allowed: the lesson opens, the number leaves the address and is not kept", [opened, location.hash, D.wanted(), waiting(), Object.keys(smem)], [[68], "", null, [], []]);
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
  eq("8. signed out: the Lessons tab behind the gate, the lesson kept in this tab and for the emailed link", [opened, tab, D.wanted(), waiting(), JSON.parse(smem[D.KEY]).id], [[], "t-lessons", 68, [68], 68]);
  signIn(true); clubChange(); await tick();
  eq("9. signing in with the code then opens it, and nothing is left waiting", [opened, D.wanted(), waiting(), Object.keys(smem)], [[68], null, [], []]);

  /* the emailed link: a new tab, so only the shared storage has the lesson */
  signIn(false); reset(); otherTab(68, 5);
  await page("#access_token=abc"); signIn(true); clubChange(); await tick();
  eq("10. after the emailed link (a new tab, the lesson gone from the address) it opens, and is then no longer waiting", [opened, waiting()], [[68], []]);
  signIn(false); reset(); otherTab(68, 5);
  await page("#access_token=abc", { gone: true }); signIn(true); clubChange(); await tick();
  eq("10a. the emailed link is recognised at page load, before sign-in takes the session out of the address", opened, [68]);

  /* this tab's own lesson does not depend on the shared storage */
  signIn(false); reset(); await go("#lesson-68"); wipe(mem); signIn(true); clubChange(); await tick();
  eq("10b. this tab still opens its lesson when the shared storage is emptied", opened, [68]);
  /* a tab that was never asked for a lesson opens nothing when sign-in reaches it */
  reset(); otherTab(68); clubChange(); await tick();
  eq("10c. an open tab that was never asked opens nothing and leaves the other tab's lesson waiting", [opened, waiting()], [[], [68]]);

  /* round 3: an ordinary start of the app in another tab */
  signIn(false); reset(); otherTab(68, 2);
  await page(""); const startTab = tab; signIn(true); clubChange(); await tick();
  eq("10d. the plain app in another tab starts as usual, opens nothing and leaves the lesson waiting", [startTab, opened, tab, D.wanted(), waiting()], ["t-home", [], "t-home", null, [68]]);

  /* round 3: other tabs cannot erase the lesson the emailed link needs */
  signIn(false); reset(); otherTab(74, 3);
  await page("#lessons");
  eq("10e. the library opened in another tab leaves the waiting lesson alone", [tab, waiting()], ["t-lessons", [74]]);
  await go("#lesson-68");
  eq("10f. another lesson asked for in that tab waits beside it", waiting(), [74, 68]);
  await go("#lessons");
  eq("10g. that tab going back to the library forgets only its own lesson", [D.wanted(), waiting()], [null, [74]]);
  signIn(true); await go("#lesson-68");
  eq("10h. a signed-in tab opening its own lesson leaves the waiting one alone", [opened, waiting()], [[68], [74]]);
  signIn(false); opened = []; tab = "t-home";
  await page("#access_token=abc"); signIn(true); clubChange(); await tick();
  eq("10i. the emailed link then still opens the first tab's lesson", [opened, waiting()], [[74], []]);

  signIn(false); reset(); otherTab(68, 9, "older"); otherTab(74, 1, "newer");
  await page("#access_token=abc"); signIn(true); clubChange(); await tick();
  eq("10j. two lessons waiting: the emailed link opens the one asked for last and leaves the other", [opened, waiting()], [[74], [68]]);

  /* the tab that was asked, reloading (a phone that dropped the tab while the player read the code) */
  signIn(false); reset(); await go("#lesson-68");
  await page("", { sameTab: true });
  eq("10k. the same tab reloading still wants its lesson", [tab, D.wanted()], ["t-lessons", 68]);
  signIn(true); clubChange(); await tick();
  eq("10l. and opens it after sign-in, leaving nothing waiting", [opened, waiting(), Object.keys(smem)], [[68], [], []]);

  signIn(false); reset(); otherTab(68, 61);
  await page("#access_token=abc"); signIn(true); clubChange(); await tick();
  eq("11. over an hour old: forgotten, the app opens as usual", [opened, tab, waiting(), Object.keys(mem)], [[], "t-home", [], []]);
  signIn(false); reset(); mem[D.KEY + ":broken"] = "not json"; mem[D.KEY] = JSON.stringify({ id: 68, at: Date.now() });
  await page("#access_token=abc"); signIn(true); clubChange(); await tick();
  eq("12. a broken entry, or one in the earlier shape, is ignored", [opened, tab, mem[D.KEY + ":broken"] === undefined], [[], "t-home", true]);

  signIn(false); reset(); await go("#lesson-68"); await go("#lessons"); signIn(true); clubChange(); await tick();
  eq("13. #lessons opens the library and drops an older lesson", [opened, tab, location.hash, waiting()], [[], "t-lessons", "#lessons", []]);
  reset(); replaced = 0; await go("#tuner");
  eq("14. #tuner is left alone", [tab, location.hash, replaced], ["t-home", "#tuner", 0]);
  signIn(false); reset(); otherTab(68, 2); await page("#tuner"); signIn(true); clubChange(); await tick();
  eq("14b. a start on #tuner takes no waiting lesson", [opened, waiting()], [[], [68]]);

  signIn(false); reset();
  const refuse = () => { throw new Error("blocked"); };
  window.localStorage = { getItem: refuse, setItem: refuse, removeItem: refuse, key: refuse, get length() { return refuse(); } }; window.sessionStorage = window.localStorage;
  await go("#lesson-68"); signIn(true); clubChange(); await tick();
  eq("15. storage refused: the same page still opens it", opened, [68]);
  console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
