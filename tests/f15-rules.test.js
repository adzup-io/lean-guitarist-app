/* F15 rules: the weekly board's names and word list, and which rows are drawn.
   Run: node tests/f15-rules.test.js   (rules: docs/001-app-next-version-prd.md, section 5d)
   The database side (ranking, the 2-hour cap, who can read what) is tests/sql/f15-board.test.mjs. */
global.window={addEventListener(){}}; global.document={addEventListener(){}};
const fs=require("fs"), path=require("path");
const B=require("../js/board.js");
let fails=0;
function eq(name,got,want){
  const ok=JSON.stringify(got)===JSON.stringify(want);
  if(!ok) fails++;
  console.log((ok?"pass ":"FAIL ")+name+(ok?"":"  got "+JSON.stringify(got)+" want "+JSON.stringify(want)));
}

/* the word list in the app and in the database are the same list */
const sql=fs.readFileSync(path.join(__dirname,"..","docs","sql","008-f15-weekly-board.sql"),"utf8");
const arr=name=>{ const m=sql.match(new RegExp(name+"_words text\\[\\] := array\\[([^\\]]*)\\]")); return m?m[1].match(/'([^']*)'/g).map(s=>s.slice(1,-1)):null; };
const re=s=>{ const m=sql.match(new RegExp(s)); return m&&m[1]; };
eq("word list: 'any' matches the database", arr("any"), B.BD_BLOCK.any);
eq("word list: 'word' matches the database", arr("word"), B.BD_BLOCK.word);
eq("word list: 'name' matches the database", arr("name"), B.BD_BLOCK.name);
eq("word list: 'real' first names match the database", arr("real"), B.BD_BLOCK.real);
eq("accented letters: the same table as the database", [B.BD_FOLD_FROM,B.BD_FOLD_TO], [re("fold_from text := '([^']*)'"),re("fold_to text := '([^']*)'")]);
eq("accented letters: one plain letter for each", B.BD_FOLD_FROM.length, B.BD_FOLD_TO.length);
eq("word list: 'alone' first names match the database", arr("alone"), B.BD_BLOCK.alone);
eq("nickname pattern matches the database", re("nickname !~ '\\^\\[([^\\]]*)\\]\\{2,20\\}\\$'"), "A-Za-z0-9À-ÖØ-öø-ÿĀ-ž ");
eq("first name pattern matches the database", re("board_first !~ '\\^\\[([^\\]]*)\\]\\{2,20\\}\\$'"), "A-Za-zÀ-ÖØ-öø-ÿĀ-ž'' -");

/* rude words refused, look-alikes too; ordinary names and words containing a short one kept */
const bad=["Fuck","f u c k","F4ck","sh1t","Big Dick","ass","Shiiit","Admin","Joakim","Lean Guitarist","Kys","Bitchy","Nazi Rock","Nazi Nazir","Harshit Shit","Sh Harshit it","My Dick","kkk","K K K","F-u-c-k","Sh'it","Dick-Head","Fück","Shít","D-ick","FÜCK","Big-Dick","Fat-Ass","Big'Cock","Big Dicks"];
eq("refused: rude words, spaced or with look-alike digits, and staff names", bad.filter(B.bdNameOk), []);
const good=["Cliff","Bob","Nigel","Dickens","Classy","Bassist","Grasshopper","Therapist Tom","Torpedo","Analog Al","Document","Hello","Sam 77","Scott","Matsu","Penny","Shelly","Hancock","Moderato","Dick","Nazir 7","Harshit Kumar","Anne-Akshita","Kikuko","Nikki Kay","Mikko K","Ho-Jin","Zoë","Jürgen","Anna-Lise","O'Shea","Søren","Łukasz"].concat(B.BD_BLOCK.real);
eq("kept: names and ordinary words with a short rude word inside them", good.filter(n=>!B.bdNameOk(n)), []);

/* a nickname is 2 to 20 letters, digits or spaces, not on the list */
eq("nickname: 'Strum King 7' is fine", B.bdNickProblem("Strum King 7"), "");
eq("nickname: spaces are tidied first", B.bdNickProblem("  Strum   King  "), "");
eq("nickname: 1 character is too short", B.bdNickProblem("A"), "A nickname is 2 to 20 characters.");
eq("nickname: 21 characters is too long", B.bdNickProblem("abcdefghijklmnopqrstu"), "A nickname is 2 to 20 characters.");
eq("nickname: 20 characters is fine", B.bdNickProblem("abcdefghijklmnopqrst"), "");
eq("nickname: other characters are refused", B.bdNickProblem("rock_star!"), "Use only letters, numbers and spaces.");
eq("nickname: a rude one is refused", B.bdNickProblem("Shredder Fck"), "That nickname can't be used. Please choose another.");
eq("nickname: accented letters are fine", B.bdNickProblem("Zoë Ångström"), "");

/* the name shown */
eq("first name only: the first word of the name on record, capital first", B.bdShownName({style:"first",record:"cliff coelho"}), "Cliff");
eq("first name and initial: 'Cliff C.'", B.bdShownName({style:"initial",record:"Cliff",initial:"c"}), "Cliff C.");
eq("first name and initial with no letter yet shows the first name", B.bdShownName({style:"initial",record:"Cliff"}), "Cliff");
eq("nickname: shown as typed, tidied", B.bdShownName({style:"nickname",record:"Cliff",nick:" Strum  King "}), "Strum King");
eq("no first name on record: the typed one", B.bdShownName({style:"first",record:"",first:"Sam"}), "Sam");
eq("a name on record wins over a typed one", B.bdShownName({style:"first",record:"JOHN",first:"Sam"}), "John");
eq("a hyphenated name keeps both capitals", B.bdRecordFirst("mary-jane smith"), "Mary-Jane");
eq("a real first name with a listed word inside it is used", ["harshit patel","NAZIR","Ignazio","dick dale"].map(B.bdRecordFirst), ["Harshit","Nazir","Ignazio","Dick"]);
eq("...and can be typed", ["Harshit","Akshita","Nazim"].map(B.bdFirstProblem), ["","",""]);
eq("an email in the first-name field is never used", B.bdRecordFirst("jo@x.co"), "");
eq("a tab between names counts as a space, as in the database", B.bdRecordFirst("\tmary\tjane"), "Mary");
eq("digits in the first-name field: not a name", B.bdRecordFirst("ab12 smith"), "");
eq("a rude word in the first-name field is not used", B.bdRecordFirst("shit"), "");
eq("an email on record: the player types a first name", B.bdShownName({style:"first",record:"jo@x.co",first:"Joanne"}), "Joanne");

/* what stops a join */
eq("join: first name on record, first name only: fine", B.bdJoinProblem({style:"first",record:"Cliff"}), "");
eq("join: no first name on record must type one", B.bdJoinProblem({style:"first",record:""}), "Type your first name.");
eq("join: ...or choose a nickname", B.bdJoinProblem({style:"nickname",record:"",nick:"Picker"}), "");
eq("join: initial needs one letter", B.bdJoinProblem({style:"initial",record:"Cliff",initial:"7"}), "Type the one letter to show after your first name.");
eq("join: nickname style with no nickname", B.bdJoinProblem({style:"nickname",record:"Cliff",nick:""}), "Type a nickname.");
eq("join: a typed first name is checked too", B.bdJoinProblem({style:"first",record:"",first:"Shit"}), "That name can't be used. Please choose a nickname instead.");

/* rows drawn: top 20, and my own place after a gap when lower down */
const rows=[]; for(let i=1;i<=20;i++) rows.push({place:i,name:"P"+i,minutes:200-i,days:3,me:false});
eq("top 20 only when I am in it or not on the board", B.bdRowsToShow(rows).top.length+"/"+B.bdRowsToShow(rows).mine, "20/null");
const mine={place:31,name:"Me",minutes:5,days:1,me:true};
eq("my own place shows after the top 20", B.bdRowsToShow(rows.concat([mine])).mine, mine);
eq("2 hours a day is the cap (minutes)", B.BD_DAY_CAP_MIN, 120);

console.log(fails?fails+" FAILED":"all passed");
process.exit(fails?1:0);
