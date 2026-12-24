/* The strum patterns' counts. Run: node tests/strum-patterns.test.js (exits 1 on a failure).
   The Basic is the pattern Module 1 teaches (part B, 16:49 to 17:44): down on 1, down on 2, up on
   "2 and", nothing on 3 ("then I skip"), up on "3 and", down on 4, up on "4 and". It was copied from
   the Strumming Pattern Guide PDF with the count shifted until 25 Dec 2026. */
const fs = require("fs"), path = require("path");
const PATTERNS = new Function(fs.readFileSync(path.join(__dirname, "../js/data.js"), "utf8") + ";return PATTERNS;")();
let bad = 0;
const ok = (n, c) => { console.log((c ? "ok   " : "FAIL ") + n); if (!c) bad++; };
const by = id => PATTERNS.find(p => p.id === id);
ok("The Basic is counted as Module 1 teaches it", by("Basic").steps.join(" ") === "D - D U - U D U");
ok("every pattern has 8 steps", PATTERNS.every(p => p.steps.length === 8));
/* The strumming hand goes down on the beat and up on the "and". The Rock Drive breaks this and waits
   for a teacher to confirm its count: take it off this list when it is settled. */
const WAITING = ["Rock"];
PATTERNS.filter(p => !WAITING.includes(p.id)).forEach(p =>
  ok(p.name + ": down on the beat, up on the and", p.steps.every((d, i) => d === "-" || d === "x" || d === (i % 2 ? "U" : "D"))));
process.exit(bad ? 1 : 0);
