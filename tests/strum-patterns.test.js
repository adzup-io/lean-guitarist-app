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
/* The Folk Roll is the Rhythm Range System's campfire pattern (6:59 to 7:56: "down, down, up, skip, up,
   down. You skip the third beat"); played on its own at 9:14 to 9:44 there is no last up strum. */
ok("The Folk Roll is counted as the Rhythm Range System plays it", by("Folk").steps.join(" ") === "D - D U - U D -");
/* The Rock Drive is the Rhythm Range System's rock pattern (13:27: "like a rock strumming pattern"; 15:55:
   "down, down, down, down, up"), played on Zombie from 16:50 with gaps of 2, 2, 2, 1, 1. The lesson counts it
   in 16th notes, two rounds to the bar; the app plays one round to the bar. */
ok("The Rock Drive is counted as the Rhythm Range System plays it", by("Rock").steps.join(" ") === "D - D - D - D U");
ok("no two patterns share a count", new Set(PATTERNS.map(p => p.steps.join(""))).size === PATTERNS.length);
const tune = fs.readFileSync(path.join(__dirname, "../js/songmap.js"), "utf8").match(/SM_TUNE_STRUM4=\{steps:(\[[^\]]*\])/);
ok("the play-along tunes use The Folk Roll's count", !!tune && JSON.parse(tune[1]).join("") === by("Folk").steps.join(""));
/* The strumming hand goes down on the beat and up on the "and". */
PATTERNS.forEach(p =>
  ok(p.name + ": down on the beat, up on the and", p.steps.every((d, i) => d === "-" || d === "x" || d === (i % 2 ? "U" : "D"))));
process.exit(bad ? 1 : 0);
