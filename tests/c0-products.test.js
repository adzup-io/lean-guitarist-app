/* C0 rules: what each buyer owns, from the Baserow purchase and refund events
   (docs/002-ccf-course-in-app.md, sections 3 and 4). Run: node tests/c0-products.test.js */
const L = require("../tools/n8n/c0-owned-products.js");
let fails = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); }

// every order name sold so far in Baserow Events (table 858), and what it gives
eq("1. the front end alone", L.c0ProductKeys("Core Chord Formula"), ["core-chord-formula"]);
eq("2. both bumps, @ prices", L.c0ProductKeys("Core Chord Formula + Rhythm Range System @ $12 + Finger Autopilot @ $32"), ["core-chord-formula", "rhythm-range-system", "finger-autopilot"]);
eq("3. both bumps, $ prices", L.c0ProductKeys("Core Chord Formula + Finger Autopilot $34 + Rhythm Range System $15"), ["core-chord-formula", "finger-autopilot", "rhythm-range-system"]);
eq("4. one bump", L.c0ProductKeys("Core Chord Formula + Finger Autopilot $47"), ["core-chord-formula", "finger-autopilot"]);
eq("5. the other bump", L.c0ProductKeys("Core Chord Formula + Rhythm Range System @ $12"), ["core-chord-formula", "rhythm-range-system"]);
eq("6. no prices", L.c0ProductKeys("Core Chord Formula + Finger Autopilot + Rhythm Range System"), ["core-chord-formula", "finger-autopilot", "rhythm-range-system"]);
eq("7. coaching, price without $", L.c0ProductKeys("1 on 1 Coaching @ 47"), ["1-on-1-coaching"]);
eq("8. Same Day Guitarist is not in the app: its order gives the course only", L.c0ProductKeys("Same Day Guitarist"), ["core-chord-formula"]);
eq("8b. with the course in the same order, the course is listed once", L.c0ProductKeys("Core Chord Formula + Same Day Guitarist @ $47"), ["core-chord-formula"]);
eq("9. the refund's product name", L.c0ProductKeys("CCF - Core Chord Formula ($9FE)"), ["core-chord-formula"]);
eq("10. a new product gets its own key", L.c0ProductKeys("Song-a-Week Club Starter Pack $19"), ["song-a-week-club-starter-pack"]);
eq("11. the club is not a product", L.c0ProductKeys("Lean Guitarist Club"), []);
eq("12. empty", L.c0ProductKeys(""), []);
eq("13. case and spaces", L.c0ProductKeys("  core chord FORMULA  +finger autopilot  @  $32 "), ["core-chord-formula", "finger-autopilot"]);
eq("14. a decimal price", L.c0ProductKeys("Finger Autopilot $31.50"), ["finger-autopilot"]);
eq("14b. numbered products keep their number", [L.c0ProductKeys("Guitar Level 1"), L.c0ProductKeys("Guitar Level 2 @ $19")], [["guitar-level-1"], ["guitar-level-2"]]);
eq("14c. US$ and a currency word", [L.c0ProductKeys("Finger Autopilot US$32"), L.c0ProductKeys("Rhythm Range System 15 USD")], [["finger-autopilot"], ["rhythm-range-system"]]);

eq("14d. a name with a dash keeps both sides", [L.c0ProductKeys("Jazz - Guitar"), L.c0ProductKeys("Blues - Guitar")], [["jazz-guitar"], ["blues-guitar"]]);
eq("14e. a bracket that is not a price stays", L.c0ProductKeys("Chord Pack (Volume 2)"), ["chord-pack-volume-2"]);
eq("14f. a name like an object property", [L.c0ProductKeys("Constructor"), L.c0ProductKeys("toString")], [["constructor"], ["tostring"]]);
eq("14g. a grouped price is dropped like any other", [L.c0ProductKeys("1 on 1 Coaching @ $1,299.00"), L.c0ProductKeys("1 on 1 Coaching $1,299")], [["1-on-1-coaching"], ["1-on-1-coaching"]]);
eq("14h. a bracket starting with $ but holding no price stays", [L.c0ProductKeys("Chord Pack ($ Edition)"), L.c0ProductKeys("Chord Pack ($9FE)")], [["chord-pack-edition"], ["chord-pack"]]);
eq("15. order id from a purchase", L.c0OrderId("GHL order 6a4aa64ebf95415d7e39d3b7; CCF - Core Chord Formula ($9FE); paid by stripe"), "6a4aa64ebf95415d7e39d3b7");
eq("16. order id from a refund", L.c0OrderId("Refund of GHL transaction 6ad14af63e933e1e8acf29be; order 6ad14ad46068d7675d15151b"), "6ad14ad46068d7675d15151b");
eq("17. no order id", L.c0OrderId("nothing here"), null);

const P = (email, product, amount, order) => ({ email, kind: "Purchase", product, amount, order });
const R = (email, amount, order) => ({ email, kind: "Refund", product: "x", amount, order });
const r = L.c0OwnedProducts([
  P("Front@x.com", "Core Chord Formula", "9.00", "o1"),
  P("both@x.com", "Core Chord Formula + Finger Autopilot $34 + Rhythm Range System $15", "41.00", "o2"),
  P("later@x.com", "Core Chord Formula", "9.00", "o3"),
  P("later@x.com", "Core Chord Formula + Finger Autopilot $34", "26.00", "o4"),
  P("back@x.com", "Core Chord Formula + Finger Autopilot @ $32", "41.00", "o5"), R("back@x.com", "-41.00", "o5"),
  P("twice@x.com", "Core Chord Formula", "9.00", "o6"), P("twice@x.com", "Core Chord Formula", "9.00", "o7"), R("twice@x.com", "-9.00", "o6"),
  P("part@x.com", "Core Chord Formula + Rhythm Range System $15", "24.00", "o8"), R("part@x.com", "-15.00", "o8"),
  P("noorder@x.com", "Core Chord Formula", "9.00", null), R("noorder@x.com", "-9.00", null),
  P("free@x.com", "Core Chord Formula", "0.00", "o11"), R("free@x.com", "-9.00", "o11"),
  P("blank@x.com", "Core Chord Formula + Finger Autopilot $34", "", "o12"), R("blank@x.com", "-5.00", "o12"),
  P("odd@x.com", "Core Chord Formula", "9.00", "o13"), R("odd@x.com", "n/a", "o13"),
  P("", "Core Chord Formula", "9.00", "o9"),
  { email: "lead@x.com", kind: "Checkout started", product: "Core Chord Formula", amount: "9", order: "o10" },
]);
const own = e => r.owned.get(e) || null;
eq("18. front end only: no bump (email case ignored)", own("front@x.com"), ["core-chord-formula"]);
eq("19. both bumps", own("both@x.com"), ["core-chord-formula", "finger-autopilot", "rhythm-range-system"]);
eq("20. two orders add up", own("later@x.com"), ["core-chord-formula", "finger-autopilot"]);
eq("21. an order refunded in full owns nothing", own("back@x.com"), null);
eq("22. one of two orders refunded: the other still owns", own("twice@x.com"), ["core-chord-formula"]);
eq("23. a part refund keeps the order and is listed", [own("part@x.com"), r.partial.map(x => x.email)], [["core-chord-formula", "rhythm-range-system"], ["part@x.com"]]);
eq("24. a refund with no order id cannot cancel a purchase: kept and listed for a person", [own("noorder@x.com"), r.unmatched.map(x => x.email)], [["core-chord-formula"], ["noorder@x.com"]]);
eq("24b. a refund on an order with no usable paid or refunded amount removes nothing and is listed", [own("free@x.com"), own("blank@x.com"), own("odd@x.com"), r.unclear.map(x => x.email)], [["core-chord-formula"], ["core-chord-formula", "finger-autopilot"], ["core-chord-formula"], ["free@x.com", "blank@x.com", "odd@x.com"]]);
eq("25. no email, no row; other kinds ignored", [own(""), own("lead@x.com")], [null, null]);
eq("26. refunded orders are listed", r.refunded.map(x => x.email + ":" + x.order), ["back@x.com:o5", "twice@x.com:o6"]);

const m = new Map([["order@x.com", ["core-chord-formula", "finger-autopilot"]], ["app@x.com", ["rhythm-range-system"]]]);
L.c0AddSameBuyer(m, { "App@x.com": "order@x.com", "new@x.com": "Order@x.com", "none@x.com": "nobody@x.com" });
eq("27. the app email owns what its order email owns, added to its own", m.get("app@x.com"), ["core-chord-formula", "finger-autopilot", "rhythm-range-system"]);
eq("28. an app email with no purchases of its own", m.get("new@x.com"), ["core-chord-formula", "finger-autopilot"]);
eq("29. no purchases anywhere: no entry", m.has("none@x.com"), false);
eq("30. the order email keeps its own", m.get("order@x.com"), ["core-chord-formula", "finger-autopilot"]);

/* A printable on its own does not open the app (Cliff, 25 Dec 2026) */
const only = (text, keys) => L.c0PrintablesOnly(text, keys);
eq("31. one printable, or all four in separate orders: printables only", [only("Sore Finger Survival Kit", ["sore-finger-survival-kit"]), only("Sore Finger Survival Kit, Daily Practice Tracker, Campfire Ready Checklist, Strumming Pattern Guide @ $58", [])], [true, true]);
eq("32. two printables in one order, with prices", only("Daily Practice Tracker @ $37 + Campfire Ready Checklist ($49)", []), true);
eq("33. the access offer's name counts as the printable", [only("Sore Finger Survival Kit access", []), only("Daily Practice Tracker access (buyers)", [])], [true, true]);
eq("34. a printable and a course: keeps the app, in one order or two", [only("Core Chord Formula + Sore Finger Survival Kit", []), only("Sore Finger Survival Kit, Core Chord Formula", []), only("Sore Finger Survival Kit", ["core-chord-formula", "sore-finger-survival-kit"])], [false, false, false]);
eq("35. a refunded course still on the record: as before, they keep the app", only("Core Chord Formula, Sore Finger Survival Kit", ["sore-finger-survival-kit"]), false);
eq("36. every course, coaching and Same Day Guitarist: not printables", ["Core Chord Formula", "CCF - Core Chord Formula ($9FE)", "Finger Autopilot", "Rhythm Range System @ $12", "Same Day Guitarist", "1 on 1 coaching"].map(x => only(x, [])), [false, false, false, false, false, false]);
eq("37. no name, or a name we do not know: as before, they keep the app", [only("", []), only(null, null), only("Something New", []), only("Sore Finger Survival Kit Plus Course", []), only("Sore Finger Survival Kit, Something New", [])], [false, false, false, false, false]);
eq("38. a Club payment on the record: as before, buying a printable takes nothing away", [only("Lean Guitarist Club @ $57", []), only("Lean Guitarist Club @ $57, Sore Finger Survival Kit", ["sore-finger-survival-kit"])], [false, false]);
eq("39. the printables funnel's own name, used when the order cannot be read: a printable", [only("LG printables", ["lg-printables"]), only("LG printables, Core Chord Formula", []), only("LG printables, Something New", [])], [true, false, false]);

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
