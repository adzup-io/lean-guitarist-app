/* C5 rules: the offers the app copies from the Baserow Offers list, every price from its own row
   (docs/002-ccf-course-in-app.md, feature C5). Run: node tests/c5-offers.test.js */
const O = require("../tools/n8n/c5-offers.js");
let fails = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); }

eq("1. money", [O.c5Money(67), O.c5Money("47.00"), O.c5Money(19.5), O.c5Money(0), O.c5Money(null), O.c5Money("x")], ["$67", "$47", "$19.50", null, null, null]);
eq("2. the trial price from the payment plan", [O.c5Trial("Trial 1 for 7 days | then monthly"), O.c5Trial("One payment"), O.c5Trial(null)], ["$1", null, null]);
eq("3. filling the words", [O.c5Fill("Get it · {price}", "$47", null), O.c5Fill("Try 7 days for {trial}", "$19", "$1"), O.c5Fill("Try 7 days for {trial}", "$19", null), O.c5Fill("{cost}", "$1", null), O.c5Fill("", "$1", null)], ["Get it · $47", "Try 7 days for $1", null, null, ""]);
eq("4. a picture is the first file's https address", [O.c5Picture([{ url: "https://b.example/media/a.png" }]), O.c5Picture([{ url: "http://b.example/a.png" }]), O.c5Picture([]), O.c5Picture(null)], ["https://b.example/media/a.png", null, null, null]);

const base = (o) => Object.assign({ id: 484, "In the app": true, Whose: { value: "Ours" }, "App key": "finger-autopilot", Price: "47.00", Currency: "USD", "Payment plan": "One payment",
  "Product name as shown": "Finger Autopilot", "App name": "", "App line": "Drills that train your fingers.", "App button": "Get it · {price}", "App note": "", "App checkout": "https://example.com/fa", "App picture": [{ url: "https://b.example/fa.png" }], "App order": "2" }, o);
const club = base({ id: 450, "App key": "club", Price: "19.00", "Payment plan": "Trial 1 for 7 days | then monthly", "Product name as shown": "Lean Guitarist Club", "App line": "The full lesson library.", "App button": "Try 7 days for {trial}", "App note": "Then {price} a month.", "App checkout": "https://leanguitarist.com/club-checkout", "App order": "4" });
let r = O.c5Offers([base(), club, base({ id: 1, "In the app": false }), base({ id: 2, "In the app": null })]);
eq("5. two ticked rows copied, unticked ones ignored", r.rows.map(x => x.key), ["finger-autopilot", "club"]);
eq("6. the button and note carry the row's prices", r.rows.map(x => [x.button, x.note, x.price]), [["Get it · $47", null, 47], ["Try 7 days for $1", "Then $19 a month.", 19]]);
eq("7. the row id, picture and order come along", [r.rows[0].row_id, r.rows[0].picture_url, r.rows[0].sort, r.rows[1].sort], [484, "https://b.example/fa.png", 2, 4]);
eq("8. nothing skipped", r.skipped, []);

r = O.c5Offers([
  base({ id: 10, Whose: { value: "Theirs" } }),
  base({ id: 11, "App key": "" }),
  base({ id: 12, "App key": "Finger Autopilot" }),
  base({ id: 13, Price: null }),
  base({ id: 14, Currency: "AUD" }),
  base({ id: 15, "App line": "" }),
  base({ id: 16, "App button": "Get it · {cost}" }),
  base({ id: 17, "App checkout": "http://example.com" }),
  base({ id: 18, "App line": "<b>bold</b>" }),
  base({ id: 19, "App button": "Get it · $32" }),
  base({ id: 20, "App button": "Try it for {trial}" }),
  base({ id: 21, "App note": "Then {trial} a month." })
]);
eq("9. every broken row is skipped, none copied", r.rows.length, 0);
eq("10. each skip says why", r.skipped.map(s => s.row), [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]);
eq("11. a price typed into the button that is not the row's price is refused", r.skipped.find(s => s.row === 19).why, "the button does not say the row's price");

r = O.c5Offers([base(), base({ id: 485 })]);
eq("12. the same key twice: the first is kept", [r.rows.map(x => x.row_id), r.skipped.map(s => s.row)], [[484], [485]]);
r = O.c5Offers([base({ "App name": "4 teacher checks", "Product name as shown": "Teacher check 4-pack" })]);
eq("13. App name wins over the product's name", r.rows[0].name, "4 teacher checks");
r = O.c5Offers([base({ "App key": "  Club ", "App order": null })]);
eq("14. the key is trimmed and lower-cased; no order sorts last", [r.rows[0].key, r.rows[0].sort], ["club", 100]);

eq("15. a longer price that starts with the row's price is refused", O.c5Offers([
  base({ id: 31, Price: "1.00", "App button": "Buy · $15" }), base({ id: 32, Price: "4.00", "App button": "Get · $47" }),
  base({ id: 33, Price: "19.00", "App button": "Get · $199" }), base({ id: 34, Price: "19.00", "App button": "Get · $19.50" })]).skipped.map(s => s.row), [31, 32, 33, 34]);
eq("16. the row's own price passes, with words or a full stop after it", [O.c5Says("Get it · $47", "$47"), O.c5Says("Then $19 a month.", "$19"), O.c5Says("Pay $19, then", "$19"), O.c5Says("$19.", "$19")], [true, true, true, true]);
eq("17. a trial is read only from the Trial <price> for <days> days form", [O.c5Trial("Trial 7 days for $1"), O.c5Trial("Trial $1 for 7 days"), O.c5Trial("trial 0.5 for 14 days, then monthly"), O.c5Trial("Trial 1 for 1 day")], [null, "$1", "$0.50", "$1"]);
eq("18. a trial button with a trial not in that form is refused", O.c5Offers([Object.assign({}, club, { id: 35, "Payment plan": "Trial 7 days for $1" })]).skipped.map(s => s.why), ["App button missing, or a {placeholder} it cannot fill"]);
eq("19. any other dollar amount in the words is refused", O.c5Offers([
  base({ id: 41, "App note": "Usually $99." }), base({ id: 42, "App button": "Was $97, now {price}" }), base({ id: 43, "App line": "Worth $500 for $47" }),
  Object.assign({}, club, { id: 44, "App note": "Then {price}, renews at $29" }), base({ id: 45, "App name": "The $1,000 course" })]).skipped.map(s => [s.row, s.why]),
  [41, 42, 43, 44, 45].map(id => [id, "the words name a dollar amount that is not the row's price"]));
eq("20. the row's own price and trial, said twice or not at all in the line, pass", O.c5Offers([base({ "App line": "Drills, all for $47." }), club]).rows.length, 2);
eq("21. a price written another way is refused", ["Usually 99 dollars", "Usually USD 99", "Usually \uff0499", "Was $1k", "Save 50%"].map(w => O.c5OnlyThese("Get it · $47. " + w, ["$47"])), [false, false, false, false, false]);
eq("22. the real offer words pass", ["Try 7 days for $1 Then $19 a month until you cancel.", "4 teacher checks Four teacher checks, to use within 12 months of purchase. Get 4 · $159"].map(w => O.c5OnlyThese(w, ["$1", "$19", "$159"])), [true, true]);
r = O.c5Offers([base({ id: 30, "App key": "same-day-guitarist" }), base({ id: 31, "App key": "sdg", "Product name as shown": "Same Day Guitarist" }), base({ id: 32, "App key": "sdg2", "App name": "Same-Day Guitarist" })]);
eq("23. Same Day Guitarist is never copied, whatever its key (Cliff, 22 Dec 2026)", [r.rows.length, r.skipped.map(s => [s.row, s.why])], [0, [[30, "never in the app"], [31, "never in the app"], [32, "never in the app"]]]);
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
