/* F9 rules: the numbers that may be sent, the note the rules write, the wording rules for a
   note from the AI model, and "what your coach has seen improve". Sample numbers only.
   Run: node tests/f9-rules.test.js */
const fs = require("fs"), path = require("path");
const E = require("../js/f9-engine.js");
let fails = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log((ok ? "pass " : "FAIL ") + name + (ok ? "" : "  got " + JSON.stringify(got) + " want " + JSON.stringify(want)));
}
const yes = (name, cond, detail) => eq(name + (cond ? "" : "  " + (detail || "")), !!cond, true);
const ID = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const drill = (n, day, pair, changes, extra) => ({ id: ID(n), d: day, at: day + "T10:00:0" + (n % 10) + "Z", k: "drill", l: pair, n: Object.assign({ changes, seconds: 60 }, extra || {}), t: null });
const check = (n, day, chord, strings, rings, muted, wrong, missed) => ({ id: ID(n), d: day, at: day + "T11:00:0" + (n % 10) + "Z", k: "chordcheck", l: chord, n: { strings, rings, muted: muted || [], wrong: wrong || [], missed: missed || [] }, t: null });
const strum = (n, day, on, of, e, l, m, bpm) => ({ id: ID(n), d: day, at: day + "T12:00:0" + (n % 10) + "Z", k: "strum", l: "Basic", n: { c: 1, on, of, e, l, m, r: 2, x: 0, p: "basic", md: "s" }, t: bpm });

/* ---------- from a measurement to the facts ---------- */
const hist = [drill(1, "2026-12-01", "G-C", 14), drill(2, "2026-12-03", "G-C", 18), drill(3, "2026-12-05", "G-C", 22), drill(4, "2026-12-05", "G-D", 30)];
const now = drill(9, "2026-12-08", "G-C", 25);
const P = E.f9Payload(now, hist.concat([now]), "2026-12-08");
eq("1. drill facts: today 25, 3 earlier scores for this pair, last 22, best 22, average 18, 3 days in the last 7",
  P, { v: 1, id: ID(9), k: "drill", l: "G-C", f: { days7: 3, v: 25, ear: 0, n: 3, prev: 22, best: 22, avg: 18 } });
eq("2. a first score has no prev, best or average", E.f9Payload(drill(9, "2026-12-08", "C-Em", 9), [], "2026-12-08").f, { days7: 1, v: 9, ear: 0, n: 0 });
eq("3. counted by ear is sent as ear 1", E.f9Payload(drill(9, "2026-12-08", "G-C", 12, { by_ear: true }), [], "2026-12-08").f.ear, 1);
const ch = [check(1, "2026-12-01", "G", 6, 3, ["A", "high E"], [], ["low E"]), check(2, "2026-12-02", "G", 6, 4, ["A"], ["B"], []), check(3, "2026-12-04", "G", 6, 6)];
const chNow = check(9, "2026-12-08", "G", 6, 5, ["A"]);
eq("4. chord check facts: 5 of 6 rang, 1 muted, the A string (2) fails most, last time 6, best 6, 1 clean of the latest 4",
  E.f9Payload(chNow, ch, "2026-12-08"), { v: 1, id: ID(9), k: "chordcheck", l: "G", f: { days7: 3, strings: 6, rings: 5, muted: 1, wrong: 0, missed: 0, n: 3, weak: 2, prev: 6, best: 6, of5: 4, clean5: 1 } });
const st = [strum(1, "2026-12-06", 30, 48, 10, 6, 2, 80)];
eq("5. strum facts (F8's numbers): 39 of 48 on the beat is 81%, 5 early, 3 late, 1 missed, 90 beats a minute; before 63%",
  E.f9Payload(strum(9, "2026-12-08", 39, 48, 5, 3, 1, 90), st, "2026-12-08"), { v: 1, id: ID(9), k: "strum", l: "", f: { days7: 2, on: 39, of: 48, pct: 81, early: 5, late: 3, missed: 1, n: 1, bpm: 90, prev: 63, best: 63 } });
eq("6. no note for a kind that saves no numbers yet (tuning, take), or for broken numbers",
  [E.f9Payload({ id: ID(9), d: "2026-12-08", k: "tuning", l: "", n: { cents: 3 } }, [], "2026-12-08"), E.f9Payload({ id: ID(9), d: "2026-12-08", k: "take", l: "", n: { s: 30 } }, [], "2026-12-08"),
    E.f9Payload(drill(9, "2026-12-08", "G-C", NaN), [], "2026-12-08"), E.f9Payload(drill(9, "2026-12-08", "A-B", 10), [], "2026-12-08"), E.f9Payload(null, [], "2026-12-08")], [null, null, null, null, null]);

/* ---------- only numbers are sent ---------- */
eq("7. the facts pass the gate", E.f9PayloadOk(P), "");
const leaves = []; (function walk(x, k) { if (x && typeof x === "object") Object.keys(x).forEach(key => walk(x[key], key)); else leaves.push([k, typeof x]); })(P.f);
yes("8. every fact is a whole number", leaves.every(x => x[1] === "number") && Object.values(P.f).every(Number.isInteger), JSON.stringify(leaves));
const bad = (name, change, want) => { const p = JSON.parse(JSON.stringify(P)); change(p); const r = E.f9PayloadOk(p); yes(name, r !== "" && (!want || r.indexOf(want) === 0), "said: " + JSON.stringify(r)); };
bad("9. an email as an extra top-level key is refused", p => { p.email = "a@b.com"; }, "keys");
bad("10. a name inside the facts is refused", p => { p.f.name = "Sam"; }, "unknown key");
bad("11. text where a number belongs is refused", p => { p.f.v = "25 and my name is Sam"; }, "value of v");
bad("12. free text as the label is refused", p => { p.l = "my favourite song"; }, "label");
bad("13. a number out of range is refused", p => { p.f.v = 401; }, "value of v");
bad("14. a fraction is refused", p => { p.f.v = 25.5; }, "value of v");
bad("15. a nested object is refused", p => { p.f.v = { a: 1 }; }, "value of v");
bad("16. an unknown kind is refused", p => { p.k = "take"; }, "kind");
bad("17. an id that is not a measurement id is refused", p => { p.id = "sam@example.com"; }, "id");
bad("18. a missing number the note needs is refused", p => { delete p.f.v; }, "missing v");
eq("19. a chord name is a label; a sentence is not", [E.f9PayloadOk({ v: 1, id: ID(1), k: "chordcheck", l: "Cadd9", f: { strings: 5, rings: 5, n: 0 } }), E.f9PayloadOk({ v: 1, id: ID(1), k: "chordcheck", l: "Gm7b5", f: { strings: 5, rings: 5, n: 0 } }),
  E.f9PayloadOk({ v: 1, id: ID(1), k: "chordcheck", l: "Sam G", f: { strings: 5, rings: 5, n: 0 } })], ["", "", "label"]);
const libNext = JSON.parse((fs.readFileSync(path.join(__dirname, "..", "js", "chordlib.js"), "utf8").match(/const CHORD_LIB_NEXT = (\[[^\]]*\]);/) || [])[1] || "[]");
yes("19a. every chord the chord check offers (G, C, D, Em and the " + libNext.length + " under More chords) is a label", libNext.length >= 20 && ["G", "C", "D", "Em"].concat(libNext).every(c => E.f9PayloadOk({ v: 1, id: ID(1), k: "chordcheck", l: c, f: { strings: 5, rings: 5, n: 0 } }) === ""));
yes("20. what is sent is under 600 characters", JSON.stringify(E.f9Payload(chNow, ch, "2026-12-08")).length < 600);

/* ---------- the note the rules write ---------- */
const note = (entry, all) => E.f9RuleNote(E.f9Payload(entry, all || [], entry.d));
eq("21. drill, first score", note(drill(9, "2026-12-08", "G-C", 14)), "14 changes between G and C in your first minute. That is your starting line for this pair.");
eq("22. drill, first score of 0", note(drill(9, "2026-12-08", "G-C", 0)), "No changes counted between G and C this time. Slow, clean changes count, so take the next minute slowly.");
eq("23. drill, a new best", note(now, hist), "25 changes between G and C, up 3 on your best of 22. Your hands are learning this change.");
eq("24. drill, level with the best", note(drill(9, "2026-12-08", "G-C", 22), hist), "22 changes between G and C, level with your best. One more clean change next time sets a new mark.");
eq("25. drill, under the best but at the recent average", note(drill(9, "2026-12-08", "G-C", 19), hist), "19 changes between G and C today, and your best is 22. You are holding your recent level, so keep the changes clean.");
eq("26. drill, a slower minute", note(drill(9, "2026-12-08", "G-C", 12), hist), "12 changes between G and C today, and your best is 22. A slower minute is normal, so keep the changes clean and the speed comes back.");
eq("27. drill, 1 change is singular", note(drill(9, "2026-12-08", "G-Em", 1)), "1 change between G and Em in your first minute. That is your starting line for this pair.");
eq("28. chord check, first and clean", note(check(9, "2026-12-08", "D", 4, 4)), "All 4 strings rang on D in your first check. A clean chord.");
eq("29. chord check, not clean, with the string to watch", note(chNow, ch), "5 of 6 strings rang on G. The A string is the one to watch: press with the fingertip, just behind the fret.");
eq("30. chord check, better than last time", note(check(9, "2026-12-08", "G", 6, 5, ["A"]), ch.slice(0, 2)), "5 of 6 strings rang on G, up from 4 last time. The A string is the one to watch.");
eq("31. chord check, clean again and again", note(check(9, "2026-12-08", "G", 6, 6), ch.concat([check(4, "2026-12-06", "G", 6, 6)])), "All 6 strings rang on G. That is 3 clean checks in your last 5.");
eq("32. strum, more early than late", note(strum(9, "2026-12-08", 39, 48, 5, 3, 1, 90)), "On the beat for 39 of 48 strums at 90 beats a minute. Most of the others came early, so let the click lead you.");
eq("33. strum, the best timing so far", note(strum(9, "2026-12-08", 39, 48, 5, 3, 1, 90), st), "On the beat for 39 of 48 strums at 90 beats a minute. That is your best timing so far.");
eq("34. no rule note for numbers that fail the gate", E.f9RuleNote({ v: 1, id: ID(1), k: "drill", l: "G-C", f: { v: 9, n: 0, name: "Sam" } }), "");
const samples = [note(now, hist), note(drill(9, "2026-12-08", "G-C", 12), hist), note(chNow, ch), note(check(9, "2026-12-08", "G", 6, 6), ch), note(strum(9, "2026-12-08", 39, 48, 5, 3, 1, 90), st), note(drill(9, "2026-12-08", "G-C", 14))];
yes("35. every rule note is 20 to 280 characters, 1 to 3 sentences", samples.every(s => s.length >= 20 && s.length <= 280 && s.split(/[.!]+(?:\s|$)/).filter(x => x.trim()).length <= 3), JSON.stringify(samples.map(s => s.length)));
eq("36. the rule notes pass the wording rules set for the AI model too", [E.f9NoteOk(samples[0], P), E.f9NoteOk(samples[2], E.f9Payload(chNow, ch, "2026-12-08")), E.f9NoteOk(samples[4], E.f9Payload(strum(9, "2026-12-08", 39, 48, 5, 3, 1, 90), st, "2026-12-08"))], ["", "", ""]);

/* ---------- the wording rules for a note from the AI model ---------- */
const ai = t => E.f9NoteOk(t, P);
eq("37. a good note passes", ai("25 changes between G and C is 3 more than your best. Keep each change clean and try the same pair tomorrow."), "");
yes("38. a number that is not in the facts is refused (40)", ai("You made 40 changes today, a great minute. Keep going.").indexOf("a number that is not in the facts") === 0, ai("You made 40 changes today, a great minute. Keep going."));
yes("39. a note with no number from the facts is refused", ai("Lovely work on your chord changes today. Keep each one clean and steady.") === "no number from the facts");
yes("40. too long is refused", ai("25 changes. " + "Keep going with clean changes every day. ".repeat(8)).indexOf("length") === 0);
yes("41. too short is refused", ai("25. Nice.").indexOf("length") === 0);
yes("42. more than 3 sentences is refused", ai("25 changes today. That is good. Keep going. Play again tomorrow. Stay clean.").indexOf("sentences") > 0, ai("25 changes today. That is good. Keep going. Play again tomorrow. Stay clean."));
yes("43. a question is refused", ai("25 changes today, up 3 on your best. Can you play again tomorrow") === "a question" || ai("25 changes today, up 3. Ready for more?") === "a question");
yes("44. a link is refused", ai("25 changes today. See www.example.com for more tips on changes.") === "link or address");
yes("45. money is refused", ai("25 changes today. For $9 you could get more lessons on this.") === "money");
yes("46. selling the club is refused", ai("25 changes today. Join the club to get more lessons on this.") === "a banned word");
yes("47. a health claim is refused", ai("25 changes today. This will cure the pain in your wrist soon.") === "a banned word");
yes("48. a promise is refused", ai("25 changes today. I guarantee you will play songs by Friday.") === "a banned word");
yes("49. saying it heard the player is refused", ai("25 changes today. I heard every one ring out clean and clear.") === "a banned word");
yes("50. markup and line breaks are refused", ai("**25 changes** today. Keep each change clean and steady.") === "markup" && ai("25 changes today.\nKeep each change clean and steady.") === "line break");
yes("51. an emoji is refused", ai("25 changes today, up 3 on your best. Keep it clean \u{1F3B8}.") === "a character outside plain text");
yes("52. the gap between today and the best may be named (3), and the days practised (3)", ai("25 changes, 3 more than before, on 3 days this week. Keep the changes clean.") === "");
yes("53. something that is not text is refused", ai(null) === "not text" && ai({ note: "x" }) === "not text");

/* ---------- what your coach has seen improve ---------- */
const all = hist.concat([now, drill(5, "2026-12-06", "G-D", 28), check(6, "2026-12-01", "G", 6, 3), check(7, "2026-12-02", "G", 6, 4), check(8, "2026-12-07", "G", 6, 6), check(10, "2026-12-08", "G", 6, 6),
  drill(11, "2026-12-08", "C-D", 20), drill(12, "2026-12-08", "C-D", 26), strum(13, "2026-12-06", 24, 48, 9, 9, 6, 80), strum(14, "2026-12-08", 36, 48, 5, 5, 2, 80)]);
const imp = E.f9Improved(all);
eq("54. improvements: G chord 59% to 100%, strum timing 50% to 75%, G-C 16 to 24; G-D got slower and C-D was one day only, so neither shows",
  imp.map(x => [x.k, x.l, x.from, x.to, x.since]), [["chordcheck", "G", 59, 100, "2026-12-01"], ["strum", "", 50, 75, "2026-12-06"], ["drill", "G-C", 16, 24, "2026-12-01"]]);
eq("55. the lines the player reads", imp.map(E.f9ImprovedLine), ["G chord: 59% to 100% of strings ringing since 1 December.", "Strum timing: 50% to 75% of strums on the beat since 6 December.", "G \u2194 C changes: 16 to 24 a minute since 1 December."]);
eq("56. nothing to show with one day of scores, or none", [E.f9Improved([drill(1, "2026-12-08", "G-C", 10), drill(2, "2026-12-08", "G-C", 20)]), E.f9Improved([]), E.f9Improved(null)], [[], [], []]);
eq("57. at most 5 lines", E.f9Improved(["G-C", "G-D", "C-D", "G-Em", "C-Em", "D-Em"].reduce((a, p, i) => a.concat([drill(20 + i, "2026-12-01", p, 10), drill(40 + i, "2026-12-08", p, 12 + i)]), [])).length, 5);
eq("58. days practised in the last 7 counts each day once, today included", [E.f9Days7(hist, "2026-12-08"), E.f9Days7([], "2026-12-08"), E.f9Days7(hist, "2026-12-20")], [3, 1, 1]);

/* ---------- the n8n draft holds the same rules ---------- */
const M = require("../tools/n8n/f9-coach-note.make.js");
const onDisk = fs.readFileSync(path.join(__dirname, "..", "tools", "n8n", "f9-coach-note.json"), "utf8");
yes("59. tools/n8n/f9-coach-note.json is what the make file writes from js/f9-engine.js (run: node tools/n8n/f9-coach-note.make.js)", onDisk === M.out);
const wf = JSON.parse(onDisk), code = name => (wf.nodes.find(n => n.name === name) || { parameters: {} }).parameters.jsCode || "";
yes("60. the n8n nodes that check the numbers and the note hold the shared rules block unchanged", code("Check the numbers").indexOf(M.SHARED) === 0 && code("Check the note").indexOf(M.SHARED) === 0);
/* run the n8n code as n8n would, with stand-ins for its helpers */
function runNode(name, input, others) {
  const $ = n => ({ first: () => ({ json: others[n] }), all: () => (Array.isArray(others[n]) ? others[n] : [others[n]]).map(j => ({ json: j })) });
  return new Function("$input", "$", code(name))({ first: () => ({ json: input }) }, $)[0].json;
}
const tok = "Bearer " + "a".repeat(40);
eq("61. n8n: good numbers with a sign-in token go on", (r => [r.ok, r.why, r.payload.k])(runNode("Check the numbers", { headers: { authorization: tok }, body: P }, {})), [true, "", "drill"]);
eq("62. n8n: no token is refused before anything else", (r => [r.ok, r.why])(runNode("Check the numbers", { headers: {}, body: P }, {})), [false, "no sign-in"]);
eq("63. n8n: a body with a name in it is refused and not passed on", (r => [r.ok, r.payload])(runNode("Check the numbers", { headers: { authorization: tok }, body: Object.assign({}, P, { f: Object.assign({}, P.f, { name: "Sam" }) }) }, {})), [false, null]);
const asked = JSON.parse(runNode("Ask", {}, { "Check the numbers": { payload: P } }).body);
const sent = asked.messages[0].content[0].text;
yes("64. n8n: what goes to the AI model is the fixed instructions and the facts, and nothing else", sent === M.PROMPT + "\nFacts: " + JSON.stringify({ k: P.k, l: P.l, f: P.f }) && sent.indexOf(P.id) < 0 && asked.model === M.MODEL);
const kie = text => ({ content: [{ type: "text", text }], usage: { input_tokens: 400, output_tokens: 40 } });
const ctx = { "Check the numbers": { payload: P }, "Who is signed in": { id: ID(77), email: "buyer@example.com" } };
const good = runNode("Check the note", kie("25 changes between G and C, up 3 on your best. Keep each change clean tomorrow."), ctx);
eq("65. n8n: a good answer becomes the note and a row for coach_notes with no email in it", [good.ok, good.note, Object.keys(good.row).sort().join(","), good.row.user_id, good.row.source, JSON.stringify(good.row).indexOf("buyer@") < 0],
  [true, "25 changes between G and C, up 3 on your best. Keep each change clean tomorrow.", "day,id,kind,label,model,note,source,user_id", ID(77), "ai", true]);
eq("66. n8n: an answer with a made-up number gives no note, so the app's rules write it", (r => [r.ok, r.note, r.row])(runNode("Check the note", kie("You made 99 changes, wonderful. Keep going and stay clean."), ctx)), [false, null, null]);
eq("67. n8n: an error from the AI service gives no note", (r => [r.ok, r.note])(runNode("Check the note", { error: { message: "overloaded" } }, ctx)), [false, null]);
const gate = (who, list, notes) => runNode("May this player have a note?", {}, { "Who is signed in": who, "On the buyer list": list, "Notes in the last 24 hours": notes });
eq("68. n8n: a buyer under the cap may have a note; a stranger, a bad token and a player over the cap may not",
  [gate({ id: ID(77), email: "b@x.com" }, [{ email: "b@x.com" }], [{ id: ID(1) }]).why, gate({ id: ID(77), email: "s@x.com" }, [{}], []).why, gate({ message: "invalid JWT" }, [{}], []).why,
    gate({ id: ID(77), email: "b@x.com" }, [{ email: "b@x.com" }], Array.from({ length: M.DAILY_CAP }, (_, i) => ({ id: ID(i) }))).why], ["", "not on the buyer list", "not signed in", "daily cap"]);
yes("69. the draft holds no key: the two services are named by their n8n credential ids only", !/sb_secret|sk-|Bearer [A-Za-z0-9]{20}|apikey"\s*:\s*"/.test(onDisk) && /j15CfxEN8NMd4qW6/.test(onDisk) && /WBryz9tUETyY7MFG/.test(onDisk));

console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
