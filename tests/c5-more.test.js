/* C5 app rules that need no page: which Recommended next a Core Chord Formula lesson shows, and which
   buy addresses the app will open. Run: node tests/c5-more.test.js */
global.window={addEventListener(){}}; global.document={addEventListener(){},getElementById(){return null;}};
global.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
const M = require("../js/more.js");
let fails = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); }
const ccf = module => ({ id: 1, product: "core-chord-formula", module });
const key = l => (M.c5RecFor(l) || {}).key || null;

eq("1. module numbers", [M.c5ModuleNo("Module 3: The Unlock (Days 8-14)"), M.c5ModuleNo("module 4: Performance Ready"), M.c5ModuleNo("Bonus Vault"), M.c5ModuleNo("Start Here"), M.c5ModuleNo(null)], [3, 4, 0, 0, 0]);
eq("2. Module 3 recommends Finger Autopilot", key(ccf("Module 3: The Unlock (Days 8-14)")), "finger-autopilot");
eq("3. Module 4 recommends Rhythm Range System", key(ccf("Module 4: Performance Ready (Days 15-21)")), "rhythm-range-system");
eq("4. Start Here, Modules 1 and 2 and the Bonus Vault recommend nothing", ["Start Here", "Module 1: Your First Song (Days 1-2)", "Module 2: Doubling Your Catalog (Days 3-7)", "Bonus Vault"].map(m => key(ccf(m))), [null, null, null, null]);
eq("5. a bump's lesson or a club lesson recommends nothing", [key({ product: "finger-autopilot", module: "Module 3" }), key({ shelf: "course", module: "Module 3" }), key(null)], [null, null, null]);
eq("6. each line is a question, with no price in it", [M.c5RecFor(ccf("Module 3")).why, M.c5RecFor(ccf("Module 4")).why].map(w => /\?$/.test(w) && !/\$/.test(w)), [true, true]);
eq("7. https addresses pass", [M.c5Url("https://link.fastpaydirect.com/payment-link/6b0e5ba921a48a3872d2add4"), M.c5Url("  https://leanguitarist.com/club-checkout ")], ["https://link.fastpaydirect.com/payment-link/6b0e5ba921a48a3872d2add4", "https://leanguitarist.com/club-checkout"]);
eq("8. anything else is refused", [M.c5Url("http://leanguitarist.com"), M.c5Url("javascript:alert(1)"), M.c5Url('https://x.com/"onclick=1'), M.c5Url("https://x.com/a b"), M.c5Url(""), M.c5Url(null)], ["", "", "", "", "", ""]);
eq("8b. the Coaching Room and the teacher check are held, and nothing else is", M.C5_SOON, ["coaching-room", "teacher-check"]);
eq("8c. the 4 teacher checks and Same Day Guitarist are never shown", M.C5_NEVER, ["same-day-guitarist", "teacher-check-4"]);
eq("8d. the held teacher check has no price, date, Zoom or teacher's name in its words", [M.C5_SOON_AS["teacher-check"].name, M.C5_SOON_AS["teacher-check"].button, M.C5_SOON_AS["teacher-check"].price, /\$|\d|zoom|minute|joakim/i.test(Object.values(M.C5_SOON_AS["teacher-check"]).slice(0, 3).join(" "))], ["Personalized teacher check", "Coming soon", 0, false]);
/* 25 Dec 2026: the list's job dropped the row once its checkout was cleared, and the card went with it */
eq("8e. the held teacher check shows without its Offers list row", M.c5Held([{ key: "club" }]).map(o => [o.key, o.button || null]), [["club", null], ["teacher-check", "Coming soon"]]);
eq("8f. with its row it is not shown twice", M.c5Held([{ key: "teacher-check" }]).length, 1);
eq("8g. an empty list stays empty", M.c5Held([]), []);
eq("9. the course keys are the access keys", M.C5_COURSES, ["core-chord-formula", "finger-autopilot", "rhythm-range-system"]);
console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED"); process.exit(fails ? 1 : 0);
