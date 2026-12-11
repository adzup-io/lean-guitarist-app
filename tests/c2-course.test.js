/* C2 app rules that need no page: file titles, module names, and a course lesson's practice
   sentence read as chord names for Practise this. Run: node tests/c2-course.test.js */
global.window={addEventListener(){}}; global.document={addEventListener(){},getElementById(){return null;}};
global.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
global.LS={get:(k,d)=>d,set(){}};
const C = require("../js/course.js");
const { fpAction } = require("../js/fp.js");
const { DR_PAIRS } = require("../js/drill.js");
let fails = 0;
function eq(name, got, want) { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want))); }
const env = { pairs: DR_PAIRS, patterns: [{ id: "down-up", name: "Down up" }], songs: [], hasShape: n => /^[A-G]m?$/.test(n) };
const card = (tool, setting) => ({ id: 1, shelf: "product", product: "core-chord-formula", practice_tool: tool, practice_setting: setting });
const act = l => fpAction(C.c2ForFp(l, DR_PAIRS), env);

eq("1. file titles", [C.c2FileTitle("core-chord-formula/campfire-ready-checklist.pdf"), C.c2FileTitle("x/song_library-catalog.PDF"), C.c2FileTitle("")], ["Campfire ready checklist", "Song library catalog", "Download"]);
eq("2. module names", [C.c2ModuleShort("Module 2: Doubling Your Catalog (Days 3-7)"), C.c2ModuleShort("Bonus Vault"), C.c2ModuleShort(null)], ["Module 2", "Bonus Vault", ""]);
eq("3. chord names in a sentence", [C.c2Chords("G and D chord shapes, G-to-D change (one-finger G first, then full G)"), C.c2Chords("C chord shape and the C-to-G change"), C.c2Chords("E minor chord (second and third fingers) and the changes from E minor to C, D and G")], [["G", "D"], ["C", "G"], ["Em", "C", "D", "G"]]);
eq("4. lesson 3: the G chord diagram", act(card("chords", "G and D chord shapes, G-to-D change (one-finger G first, then full G)")), { kind: "chord", label: "Chord library: G", arg: "G" });
eq("5. lesson 4: the C chord diagram", act(card("chords", "C chord shape and the C-to-G change (fingers 1, 2, 3 in order, then reversed)")).arg, "C");
eq("6. lesson 7: the E minor diagram", act(card("chords", "E minor chord (second and third fingers) and the changes from E minor to C, D and G")).arg, "Em");
eq("7. Finger Autopilot: the chord drill opens on its first pair", act(card("drill", "Three drills: A slow change, a timed change, a blind change")), { kind: "drill", label: "Chord drill: G and C", arg: "G-C" });
eq("8. a drill sentence naming its pair uses it", act(card("drill", "the C-to-D change")).arg, "C-D");
eq("9. Rhythm Range System: the strum patterns", act(card("strums", "Three strumming ranges")), { kind: "strum", label: "Strum patterns", arg: "" });
eq("10. no tool: no button", act(card(null, null)), null);
eq("11. a club lesson is passed through untouched", C.c2ForFp({ id: 2, shelf: "course", practice_tool: "chords", practice_setting: "G, D" }, DR_PAIRS).practice_setting, "G, D");
console.log(fails ? "\n" + fails + " FAILED" : "\nALL PASSED"); process.exit(fails ? 1 : 0);
