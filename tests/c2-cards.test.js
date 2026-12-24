/* C2 rules: the lesson cards the app copies, and the words reduced to safe markup
   (docs/002-ccf-course-in-app.md, section 3). Run: node tests/c2-cards.test.js */
const L = require("../tools/n8n/c2-lesson-cards.js");
let fails = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); }
function yes(name, c) { eq(name, !!c, true); }

eq("1. the club course has no product", L.c2Product("G4 Senior Level 1"), null);
eq("2. the three products get their key", ["Core Chord Formula", "Finger Autopilot", "Rhythm Range System"].map(L.c2Product), ["core-chord-formula", "finger-autopilot", "rhythm-range-system"]);
eq("3. case and spaces", L.c2Product("  core chord FORMULA "), "core-chord-formula");
eq("4. another course, or none, is not copied", [L.c2Product("Something else"), L.c2Product(""), L.c2Product(null)], [undefined, undefined, undefined]);
eq("5. keys match C0's keys", L.C2_PRODUCTS.map(L.c2Key), ["core-chord-formula", "finger-autopilot", "rhythm-range-system"]);

// the words
const portal = '<div style="padding:56.25% 0 0 0;position:relative"><iframe src="https://player.vimeo.com/video/1?title=0&byline=0" style="position:absolute" frameborder="0" allowfullscreen title="Lesson video"></iframe></div>' +
  '<p>You&#x27;re about to <strong>play</strong>. Write to <a href="mailto:info@leanguitarist.com" target="_blank">us</a>.</p>' +
  '<div style="background:#f5f1e8;border-radius:8px"><p>Bookmark this page.</p></div><h3>How this works</h3><ol><li>One</li><li>Two</li></ol><hr><p>See <a target="_blank" rel="noopener noreferrer nofollow" href="https://offers.leanguitarist.com/free/first/?a=1&amp;b=2">the sheet</a>.</p>';
const w = L.c2Words(portal);
yes("6. the portal's video frame and its wrapper styles are gone", !/iframe|vimeo|style=|<div/i.test(w));
yes("7. paragraphs, headings, lists and bold stay", /<p>You&#x27;re about to <strong>play<\/strong>\./.test(w) && /<h3>How this works<\/h3>/.test(w) && /<ol><li>One<\/li><li>Two<\/li><\/ol>/.test(w));
yes("8. the callout's words stay without its box", /<p>Bookmark this page\.<\/p>/.test(w));
yes("9. a mailto link and an https link stay, opened in a new tab", /<a href="mailto:info@leanguitarist\.com" target="_blank" rel="noopener noreferrer">us<\/a>/.test(w) && /<a href="https:\/\/offers\.leanguitarist\.com\/free\/first\/\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">the sheet<\/a>/.test(w));
yes("10. nothing but the whitelist is left", !/<(?!\/?(p|h3|h4|ul|ol|li|strong|em|b|i|a|hr|br)\b)[a-z]/i.test(w.replace(/<a href="[^"]*" target="_blank" rel="noopener noreferrer">/g, "<a>")));
const evil = L.c2Words('<p onclick="x()">hi</p><script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">bad</a><a href="http://x.example">plain http</a><style>p{}</style><svg onload=alert(1)></svg><p>say onclick = text</p>');
yes("11. scripts, images, svg, styles and event attributes are dropped", !/script|<img|<svg|<style|onclick="|onerror|onload/i.test(evil), evil);
yes("12. a javascript: or plain http link loses its address", !/href="javascript|href="http:/.test(evil) && /<a>bad<\/a>/.test(evil) && /<a>plain http<\/a>/.test(evil), evil);
yes("13. plain words that look like a handler stay as text", /say onclick &#61; text/.test(evil), evil);
eq("14. nothing to show gives null", [L.c2Words(""), L.c2Words(null), L.c2Words('<iframe src="x"></iframe>'), L.c2Words("<p> </p>")], [null, null, null, null]);
yes("15. the database's own word check passes what this makes", !/<\s*(script|iframe|object|embed|style|link|meta|form|svg|img)|\son[a-z]+\s*=|javascript:/i.test(evil + w));

// the downloads
const dl = L.c2Downloads("printables/core-chord-formula/campfire-ready-checklist.pdf\nprintables/core-chord-formula/daily-practice-tracker.pdf\nprintables/../x.pdf\nprintables/a b/c.pdf\nhttps://evil.example/x.pdf\nLINK (not stored): https://offers.leanguitarist.com/free/first/ (Getting-Started Sheet and E Minor Lesson)\nLINK: http://plain.example/x");
eq("16. only pdf paths one folder deep are files", dl.files, ["printables/core-chord-formula/campfire-ready-checklist.pdf", "printables/core-chord-formula/daily-practice-tracker.pdf"]);
eq("17. a LINK line gives an https link with its title (http is not a link)", dl.links, [{ title: "Getting-Started Sheet and E Minor Lesson", url: "https://offers.leanguitarist.com/free/first/" }]);
eq("18. nothing", L.c2Downloads(null), { files: [], links: [] });

// the cards
const base = r => Object.assign({ id: 1, Brand: "LEA112", Course: "G4 Senior Level 1", "Lesson title": "Guitar Basics", Order: "1.000", Status: { id: 1, value: "Hosted" }, "Bunny video id": "v1", "Length (seconds)": 600, "App tools": [{ value: "tuner" }] }, r);
const out = L.c2Cards([
  base({}),
  base({ id: 75, Course: "Core Chord Formula", Module: "Module 1: Your First Song (Days 1-2)", Order: "2.000", "Lesson title": "Getting started with your pick", "Lesson words (portal)": "<p>Hi</p>", "Practice tool": { value: "chords" } }),
  base({ id: 83, Course: "Core Chord Formula", Module: "Bonus Vault", "Lesson title": "Your bonus downloads", "Bunny video id": null, Status: { value: "Card written" }, "Lesson words (portal)": '<p>Download <a href="https://files.leadconnectorhq.com/x.pdf">here</a></p>', Downloads: "printables/core-chord-formula/a.pdf\nLINK (not stored): https://x.example/y (Sheet)" }),
  base({ id: 99, Course: "Another Course" }), base({ id: 98, Course: null }), base({ id: 97, Brand: "INS71" }),
  base({ id: 96, Course: { id: 5, value: "Rhythm Range System" }, Module: "Rhythm Range System" })
]);
eq("19. club and product cards are copied, others skipped (not another brand's)", [out.rows.map(r => r.id), out.skipped], [[1, 75, 83, 96], 2]);
eq("20. a club card has no product fields", Object.keys(out.rows[0]).filter(k => ["product", "module", "words", "downloads", "links"].includes(k)), []);
const c75 = out.rows[1];
eq("21. a course card carries product, module, words", [c75.product, c75.module, c75.words, c75.practice_tool, c75.shelf], ["core-chord-formula", "Module 1: Your First Song (Days 1-2)", "<p>Hi</p>", "chords", "course"]);
eq("22. the vault card carries its files and link", [out.rows[2].downloads, out.rows[2].links, out.rows[2].words, out.rows[2].video_id], [["printables/core-chord-formula/a.pdf"], [{ title: "Sheet", url: "https://x.example/y" }], null, null]);
eq("23. a Course that is a select option still works", out.rows[3].product, "rhythm-range-system");
eq("24. the club card is what the job sent before", { id: out.rows[0].id, order: out.rows[0].order, title: out.rows[0].title, seconds: out.rows[0].seconds, status: out.rows[0].status, video_id: out.rows[0].video_id, app_tools: out.rows[0].app_tools },
  { id: 1, order: 1, title: "Guitar Basics", seconds: 600, status: "Hosted", video_id: "v1", app_tools: ["tuner"] });

// the two club lessons held by exercise
const held = L.c2HoldLessons(L.c2Cards([
  base({ id: 25, Exercises: "121 to 123" }), base({ id: 108, Exercises: " 121  TO 123 " }), base({ id: 26, Exercises: "124 to 127" }),
  base({ id: 27, Exercises: "127A" }), base({ id: 110, Exercises: "127a" }), base({ id: 59, Exercises: "242 to 244" }), base({ id: 60, Exercises: "245 to 248" }),
  base({ id: 5, Exercises: null }), base({ id: 6, Exercises: "127A", Status: { value: "Card written" } }),
  base({ id: 75, Course: "Core Chord Formula", Exercises: "127A" })
]).rows).map(r => [r.id, r.status]);
eq("25. every copy of exercises 121 to 123 and 127A is held; no other card changes", held,
  [[25, "Held"], [108, "Held"], [26, "Hosted"], [27, "Held"], [110, "Held"], [59, "Hosted"], [60, "Hosted"], [5, "Hosted"], [6, "Card written"], [75, "Hosted"]]);

// one of each club lesson
const same = o => base(Object.assign({ "Lesson title": "Open Chords", Exercises: "10 to 12", Order: "7.000" }, o));
const one = rows => L.c2OneOfEach(L.c2HoldLessons(L.c2Cards(rows).rows)).map(r => [r.id, r.status]);
eq("26. the lowest row of a repeated club lesson is shown, whatever order the cards come in", one([same({ id: 93, "Lesson title": " open  chords " }), same({ id: 10 }), same({ id: 200 })]),
  [[93, "Held"], [10, "Hosted"], [200, "Held"]]);
eq("27. another title, exercises or order is another lesson", one([same({ id: 10 }), same({ id: 11, "Lesson title": "Barre Chords" }), same({ id: 12, Exercises: "13" }), same({ id: 13, Order: "8.000" })]),
  [[10, "Hosted"], [11, "Hosted"], [12, "Hosted"], [13, "Hosted"]]);
eq("28. if the first card is not Hosted the next one shows; course cards are left alone", one([same({ id: 10, Status: { value: "Card written" } }), same({ id: 93 }), same({ id: 75, Course: "Core Chord Formula" }), same({ id: 76, Course: "Core Chord Formula" })]),
  [[10, "Card written"], [93, "Hosted"], [75, "Hosted"], [76, "Hosted"]]);

console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED"); process.exit(fails ? 1 : 0);
