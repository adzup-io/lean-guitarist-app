/* F14 rule examples: milestones, the weekly goal and points.
   Run: node tests/f14-rules.test.js   (the examples are listed in the PRD, section 5d)
   The app files need a page, so the browser parts are given empty stand-ins here. */
global.window={addEventListener(){}}; global.document={addEventListener(){}};
global.localStorage={removeItem(){}};
const M=require("../js/milestones.js");
let fails=0;
function eq(name,got,want){
  const ok=JSON.stringify(got)===JSON.stringify(want);
  if(!ok) fails++;
  console.log((ok?"pass ":"FAIL ")+name+(ok?"":"  got "+JSON.stringify(got)+" want "+JSON.stringify(want)));
}
function add(d,n){ const p=d.split("-").map(Number); return new Date(Date.UTC(p[0],p[1]-1,p[2])+n*864e5).toISOString().slice(0,10); }
/* minutes on each of n days in a row from start */
function run(start,n,min){ const e=[]; for(let i=0;i<n;i++) e.push({d:add(start,i),k:"timer",s:min*60}); return e; }
const pick=(o,keys)=>{ const r={}; keys.forEach(k=>{ if(o[k]) r[k]=o[k]; }); return r; };

/* Monday 23 November 2026 starts a week (Monday to Sunday). */
const MON="2026-11-23";

/* The PRD's example: 12 minutes on 7 days in a row. */
const ex1=M.msFromLog(run(MON,7,12),"2026-11-29",70);
eq("5d example: first on day 1, streak3 on day 3, h1 on day 5 (60 minutes), streak7 on day 7",
  pick(ex1,["first","streak3","h1","streak7"]), {first:"2026-11-23",streak3:"2026-11-25",h1:"2026-11-27",streak7:"2026-11-29"});
eq("...and nothing it has not earned (no 30-day streak, no 5 hours, no 4 weeks)", [ex1.streak30,ex1.h5,ex1.weeks4,ex1.goal4], [undefined,undefined,undefined,undefined]);
eq("...seen on day 4 only first and streak3 are earned", Object.keys(M.msFromLog(run(MON,7,12),"2026-11-26",70)).sort(), ["first","streak3"]);
eq("...and the weekly goal of 70 is met on day 6 (72 minutes)", ex1.goal1, "2026-11-28");
eq("first: 30 seconds is not practice, a plan tick is", M.msFromLog([{d:MON,k:"timer",s:30},{d:"2026-11-24",k:"tick",s:0,r:1}],"2026-11-25",70).first, "2026-11-24");
eq("streak keeps its 2 rest days a week (5a): Mon Tue, off Wed Thu, Fri is day 3 of the streak",
  M.msFromLog(run(MON,2,10).concat(run("2026-11-27",1,10)),"2026-11-27",70).streak3, "2026-11-27");
eq("a third day off in a week ends it: Mon, off Tue Wed Thu, Fri Sat",
  M.msFromLog(run(MON,1,10).concat(run("2026-11-27",2,10)),"2026-11-28",70).streak3, undefined);
const s30=M.msFromLog(run(MON,30,10),"2026-12-22",70);
eq("streak30: 10 minutes on 30 days in a row, earned on day 30", s30.streak30, "2026-12-22");
eq("h5: 30 days of 10 minutes passes 5 hours on day 30", s30.h5, "2026-12-22");
eq("h10, h25, h50: 60 minutes a day reaches 10 hours on day 10, 25 on day 25, 50 on day 50",
  pick(M.msFromLog(run(MON,50,60),"2027-01-11",70),["h10","h25","h50"]), {h10:"2026-12-02",h25:"2026-12-17",h50:"2027-01-11"});
eq("hours count every tool's minutes, not plan ticks", M.msFromLog([{d:MON,k:"metronome",s:1800},{d:MON,k:"tick",s:0,r:1},{d:MON,k:"playalong",s:1800}],MON,70).h1, MON);
/* weeks4: Mon, Wed, Fri each week for 4 weeks (rest days break the streak, not this) */
const mwf=[]; for(let w=0;w<4;w++) [0,2,4].forEach(i=>mwf.push({d:add(MON,w*7+i),k:"timer",s:600}));
eq("weeks4: Mon, Wed and Fri for 4 weeks, earned on the 4th Friday", M.msFromLog(mwf,"2026-12-20",70).weeks4, "2026-12-18");
eq("weeks4: a week with 2 days breaks the run", M.msFromLog(mwf.filter(e=>e.d!=="2026-12-02"),"2026-12-20",70).weeks4, undefined);
eq("weeks4 needs 4 weeks in a row: a gap week starts again", M.msFromLog(mwf.map(e=>e.d>="2026-12-07"?Object.assign({},e,{d:add(e.d,7)}):e),"2026-12-27",70).weeks4, undefined);
/* goal1 and goal4, with the goal at 100 minutes */
const g=[]; for(let w=0;w<4;w++) for(let i=0;i<5;i++) g.push({d:add(MON,w*7+i),k:"timer",s:20*60});
const gl=M.msFromLog(g,"2026-12-20",100);
eq("goal1 with a goal of 100: 20 minutes Mon to Fri meets it on Friday", gl.goal1, "2026-11-27");
eq("goal4: met 4 weeks running, earned on the 4th week's Friday", gl.goal4, "2026-12-18");
eq("goal4: a week short of the goal (80 of 100) breaks the run", M.msFromLog(g.filter(e=>e.d!=="2026-12-04"),"2026-12-20",100).goal4, undefined);
eq("the week's minutes add the seconds first, then round (69 min 30 s meets 70)",
  M.msFromLog([{d:MON,k:"timer",s:69*60+30}],MON,70).goal1, MON);
eq("a goal outside 30 to 300 falls back to 70", [M.msGoalOk(20),M.msGoalOk(301),M.msGoalOk(150),M.msGoalOk("x")], [70,70,150,70]);

/* milestones from progress */
const pr=M.msFromProgress({today:"2026-12-09",planDone:21,score:80,lessonDays:["2026-12-01T10:00:00Z"],tempoDays:["2026-12-05T08:00:00Z","2026-12-03"]});
eq("plan21 (all 21 days ticked) and campfire (score 80) are earned the day they are seen", [pr.plan21,pr.campfire], ["2026-12-09","2026-12-09"]);
eq("lesson1 on the day the first lesson was done; tempo on the first day a target was reached", [pr.lesson1,pr.tempo], ["2026-12-01","2026-12-03"]);
eq("lesson10 needs 10 lessons done, earned on the 10th", M.msFromProgress({today:"2026-12-20",lessonDays:Array.from({length:10},(_,i)=>add("2026-12-01",i))}).lesson10, "2026-12-10");
eq("9 lessons is not lesson10; 20 plan days is not plan21; a score of 79 is not campfire",
  Object.keys(M.msFromProgress({today:"2026-12-20",planDone:20,score:79,lessonDays:Array.from({length:9},(_,i)=>add("2026-12-01",i))})), ["lesson1"]);

/* points */
const pts=M.msPoints(run(MON,3,20).concat([{d:MON,k:"tick",s:0,r:1},{d:"2026-11-24",k:"tick",s:0,r:2},{d:"2026-11-25",k:"tick",s:0,r:3}]),2);
eq("5d points example: 3 days of 20 minutes, a plan day ticked each day, first and streak3 = 60 + 30 + 50 = 140", pts, {minutes:60,plan:30,milestones:50,total:140});
eq("whole minutes per day, at most 120 a day: 12 min 50 s and 3 hours = 12 + 120", M.msPoints([{d:MON,k:"timer",s:12*60+50},{d:"2026-11-24",k:"timer",s:3*3600}],0).total, 132);
eq("the same plan day ticked again on another day counts once", M.msPoints([{d:MON,k:"tick",s:0,r:4},{d:"2026-11-24",k:"tick",s:0,r:4}],0).plan, 10);
eq("points from days this device no longer holds are added, plan days counted once",
  M.msPoints([{d:MON,k:"timer",s:600},{d:MON,k:"tick",s:0,r:2}],1,{minutes:500,planDays:[1,2]}), {minutes:510,plan:20,milestones:25,total:555});

/* the line under a milestone still to come */
eq("to go: 3 of 7 streak days, 3 h 40 min to 10 hours, goal minutes",
  [M.msToGo("streak7",{streak:3}),M.msToGo("h10",{minutes:380}),M.msToGo("goal1",{weekMin:52,goal:70}),M.msToGo("h1",{minutes:59})],
  ["4 days to go","3 h 40 min to go","52 of 70 minutes this week","1 min to go"]);
eq("every milestone in 5d is in the list, once", M.MS_CODES.slice().sort(),
  ["campfire","first","goal1","goal4","h1","h10","h25","h5","h50","lesson1","lesson10","plan21","streak3","streak30","streak7","tempo","weeks4"]);

/* The app loads every js/ file into one page: a top-level name declared twice stops the page loading
   (drill.js already uses msLoad, msSave, msSync and MS_KEY for measurements). */
{
  const fs=require("fs"), path=require("path"), dir=path.join(__dirname,"..","js");
  const names=src=>{ const out=new Set(); src.split("\n").forEach(l=>{ const m=l.match(/^(?:async\s+)?(?:function\*?|const|let|var|class)\s+(.*)/); if(!m) return;
    if(/^(const|let|var)/.test(l)) m[1].split(/,(?![^(\[{]*[)\]}])/).forEach(part=>{ const n=part.trim().match(/^([A-Za-z_$][\w$]*)\s*=/); if(n) out.add(n[1]); });
    else { const n=m[1].match(/^([A-Za-z_$][\w$]*)/); if(n) out.add(n[1]); } }); return out; };
  const mine=names(fs.readFileSync(path.join(dir,"milestones.js"),"utf8")), clash=[];
  fs.readdirSync(dir).filter(f=>f.endsWith(".js") && f!=="milestones.js").forEach(f=>{ names(fs.readFileSync(path.join(dir,f),"utf8")).forEach(n=>{ if(mine.has(n)) clash.push(f+": "+n); }); });
  eq("no top-level name in milestones.js is also declared by another app file", clash, []);
}

console.log(fails?fails+" failed":"all passed");
process.exit(fails?1:0);
