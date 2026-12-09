/* F14: milestones, the weekly goal and points (docs/001-app-next-version-prd.md, section 5d).
   Milestones are earned once each, from the practice log (js/practice-log.js) and the
   player's progress (21-day plan, campfire-ready score, lessons, tempo ladder). Each is
   kept on this device first ("lg_ms:<account>") and in the Supabase table
   public.milestones when the player is signed in, with the day it was earned and whether
   the pop-up has been shown, so it pops up once on one device and shows on every device.
   The weekly goal (70 minutes to start, 30 to 300) and "Show my points" (off to start)
   are kept in public.player_settings. Points are worked out here and shown only to the
   player who switched them on; nothing is ever taken away.
   tests/f14-rules.test.js checks every rule example. Loaded after practice-log.js,
   lessons.js and tempoladder.js, before home.js. */

/* ============ THE RULES (pure: no page, no storage) ============ */
const MS_GOAL_DEFAULT=70, MS_GOAL_MIN=30, MS_GOAL_MAX=300, MS_GOAL_STEP=10;
const MS_DAY_CAP_MIN=120;      /* points: at most 120 minutes a day count */
const MS_PTS_PLAN=10, MS_PTS_MILESTONE=25;
const MS_HOURS=[[1,"h1"],[5,"h5"],[10,"h10"],[25,"h25"],[50,"h50"]];
const MS_STREAKS=[[3,"streak3"],[7,"streak7"],[30,"streak30"]];

/* Every milestone, in the order shown. face: the text on the medal. */
const MS_LIST=[
  {c:"first",    g:"Showing up",     t:"First practice",                 face:"1st", say:"You picked up the guitar and logged your first practice."},
  {c:"streak3",  g:"Showing up",     t:"3-day streak",                   face:"3",   say:"Three days running. Your hands are starting to remember."},
  {c:"streak7",  g:"Showing up",     t:"7-day streak",                   face:"7",   say:"A whole week of showing up. That is how hands learn."},
  {c:"streak30", g:"Showing up",     t:"30-day streak",                  face:"30",  say:"A month of practice. Playing is part of your week now."},
  {c:"weeks4",   g:"Showing up",     t:"4 weeks of 3 days or more",      face:"4w",  say:"Four weeks in a row with 3 or more practice days."},
  {c:"h1",       g:"Practice time",  t:"1 hour played",                  face:"1h",  say:"Your first full hour on the guitar."},
  {c:"h5",       g:"Practice time",  t:"5 hours played",                 face:"5h",  say:"Five hours of practice, one session at a time."},
  {c:"h10",      g:"Practice time",  t:"10 hours played",                face:"10h", say:"Ten hours of practice. That is real time on the guitar."},
  {c:"h25",      g:"Practice time",  t:"25 hours played",                face:"25h", say:"Twenty-five hours of practice."},
  {c:"h50",      g:"Practice time",  t:"50 hours played",                face:"50h", say:"Fifty hours of practice."},
  {c:"plan21",   g:"Getting better", t:"21-day plan finished",           face:"21",  say:"Every day of the 21-day plan is ticked."},
  {c:"campfire", g:"Getting better", t:"Campfire-ready score of 80",     face:"80",  say:"Your campfire-ready score reached 80."},
  {c:"lesson1",  g:"Getting better", t:"First lesson done",              face:"L1",  say:"Your first lesson is done."},
  {c:"lesson10", g:"Getting better", t:"10 lessons done",                face:"L10", say:"Ten lessons done."},
  {c:"tempo",    g:"Getting better", t:"First tempo target reached",     face:"♩", say:"You played an exercise cleanly at its target tempo."},
  {c:"goal1",    g:"Getting better", t:"Weekly goal met",                face:"◎", say:"You met your weekly practice goal."},
  {c:"goal4",    g:"Getting better", t:"Weekly goal met 4 weeks running", face:"4×", say:"Your weekly goal, met four weeks in a row."}
];
const MS_CODES=MS_LIST.map(m=>m.c);
function msInfo(c){ return MS_LIST.find(m=>m.c===c)||null; }

function msPL(){ /* practice-log.js: a global in the page, required in the tests */
  if(typeof plDayTotals==="function") return {plDayTotals,plPractised,plStreak,plWeekStart,plAddDays};
  return require("./practice-log.js");
}
function msGoalOk(g){ g=Math.round(Number(g)); return Number.isFinite(g)&&g>=MS_GOAL_MIN&&g<=MS_GOAL_MAX?g:MS_GOAL_DEFAULT; }

/* The milestones the practice log has earned, each with the day it was earned.
   entries: practice log entries [{d,k,s,r}]; today: "YYYY-MM-DD"; goalMin: the weekly goal.
   Returns {code:"YYYY-MM-DD"}. Days after today are left out.
   - first: the first practised day (section 5a: 1 minute on the timer, or a plan day ticked)
   - streak3/7/30: the first day the streak (section 5a, 2 rest days a week) reached 3, 7, 30
   - h1 to h50: the day the practice minutes (every entry but plan ticks) added up to the hours
   - weeks4: the day the 4th Monday-to-Sunday week in a row reached 3 practised days
   - goal1: the day a week's minutes first reached the weekly goal; goal4: the day the
     4th week in a row reached it. */
function msFromLog(entries,today,goalMin){
  const P=msPL(), goal=msGoalOk(goalMin);
  const totals=P.plDayTotals((entries||[]).filter(e=>e&&e.d&&e.d<=today));
  const days=Object.keys(totals).sort(), out={};
  const practised=days.filter(d=>P.plPractised(totals,d));
  if(practised.length) out.first=practised[0];
  /* streaks: only a practised day raises the streak */
  let best=0;
  for(const d of practised){
    if(out.streak30) break;
    const s=P.plStreak(totals,d).days; if(s<=best) continue; best=s;
    MS_STREAKS.forEach(([n,c])=>{ if(s>=n && !out[c]) out[c]=d; });
  }
  /* hours */
  let secs=0;
  for(const d of days){ secs+=totals[d].secs; MS_HOURS.forEach(([h,c])=>{ if(secs>=h*3600 && !out[c]) out[c]=d; }); }
  /* weeks: for each Monday-to-Sunday week, the day it reached 3 practised days and the
     day its minutes (the week's seconds, rounded once, as on Home) reached the goal */
  if(days.length){
    const lastWeek=P.plWeekStart(today);
    let runDays=0, runGoal=0;
    for(let wk=P.plWeekStart(days[0]); wk<=lastWeek; wk=P.plAddDays(wk,7)){
      let n=0, s=0, dayHit=null, goalHit=null;
      for(let i=0;i<7;i++){
        const d=P.plAddDays(wk,i); if(d>today) break;
        if(P.plPractised(totals,d)){ n++; if(n===3) dayHit=d; }
        s+=((totals[d]||{}).secs||0); if(!goalHit && Math.round(s/60)>=goal) goalHit=d;
      }
      const over=P.plAddDays(wk,6)<today; /* a week still going only breaks a run once it is over */
      if(dayHit){ runDays++; if(runDays>=4 && !out.weeks4) out.weeks4=dayHit; } else if(over) runDays=0;
      if(goalHit){ runGoal++; if(!out.goal1) out.goal1=goalHit; if(runGoal>=4 && !out.goal4) out.goal4=goalHit; } else if(over) runGoal=0;
    }
  }
  return out;
}

/* The milestones the player's progress has earned (not the practice log).
   p: {today, planDone (days of the 21-day plan ticked), score (campfire-ready, 0 to 100),
       lessonDays (the day each lesson was done), tempoDays (the day each exercise first
       reached its lesson's target tempo)}. Returns {code:"YYYY-MM-DD"}. */
function msFromProgress(p){
  p=p||{}; const out={}, today=p.today;
  if((p.planDone||0)>=21) out.plan21=today;
  if((p.score||0)>=80) out.campfire=today;
  const ld=(p.lessonDays||[]).filter(Boolean).map(d=>String(d).slice(0,10)).sort();
  if(ld.length>=1) out.lesson1=ld[0]>today?today:ld[0];
  if(ld.length>=10) out.lesson10=ld[9]>today?today:ld[9];
  const td=(p.tempoDays||[]).filter(Boolean).map(d=>String(d).slice(0,10)).sort();
  if(td.length) out.tempo=td[0]>today?today:td[0];
  return out;
}

/* Points, for a player who switched them on: 1 a minute practised (whole minutes each day,
   at most 120 a day; plan ticks are not minutes), 10 for each day of the 21-day plan ticked
   (once per plan day), 25 for each milestone. before: points from days older than the
   entries this device holds ({minutes, planDays:[1..21]}), so none is ever lost. */
function msPoints(entries,milestones,before){
  const P=msPL(), totals=P.plDayTotals(entries||[]); let minutes=0;
  Object.keys(totals).forEach(d=>{ minutes+=Math.min(Math.floor((totals[d].secs||0)/60),MS_DAY_CAP_MIN); });
  minutes+=Math.max(0,Math.round(Number(before&&before.minutes)||0));
  const plan=new Set(); (entries||[]).forEach(e=>{ if(e&&e.k==="tick"&&e.r>=1&&e.r<=21) plan.add(Number(e.r)); });
  ((before&&before.planDays)||[]).forEach(r=>{ if(r>=1&&r<=21) plan.add(Number(r)); });
  const m=Math.max(0,Number(milestones)||0);
  return {minutes, plan:plan.size*MS_PTS_PLAN, milestones:m*MS_PTS_MILESTONE, total:minutes+plan.size*MS_PTS_PLAN+m*MS_PTS_MILESTONE};
}

/* The line under a milestone not earned yet: how far there is to go.
   s: {streak, hours (minutes so far), weeksRun (weeks in a row with 3 days, this week
   counted when it has 3), weekDays (practised days this week), planDone, score,
   lessons, weekMin, goal, goalRun} */
function msToGo(c,s){
  const left=(n,u)=>n+" "+u+(n===1?"":"s")+" to go";
  const H=s.minutes||0;
  switch(c){
    case "first": return "Practise 1 minute or tick a plan day";
    case "streak3": case "streak7": case "streak30": { const n=Number(c.slice(6)); return left(Math.max(1,n-(s.streak||0)),"day"); }
    case "weeks4": return (s.weeksRun||0)+" of 4 weeks so far";
    case "h1": case "h5": case "h10": case "h25": case "h50": {
      const m=Math.max(1,Number(c.slice(1))*60-H), h=Math.floor(m/60), r=m%60;
      return (h?h+" h ":"")+(r||!h?r+" min ":"")+"to go"; }
    case "plan21": return "Day "+(s.planDone||0)+" of 21 ticked";
    case "campfire": return "Score "+(s.score||0)+" of 80";
    case "lesson1": return "Finish any lesson";
    case "lesson10": return (s.lessons||0)+" of 10 lessons done";
    case "tempo": return "Reach a target on a lesson's tempo ladder";
    case "goal1": return (s.weekMin||0)+" of "+(s.goal||MS_GOAL_DEFAULT)+" minutes this week";
    case "goal4": return (s.goalRun||0)+" of 4 weeks in a row";
  }
  return "";
}

if(typeof module!=="undefined" && module.exports){
  module.exports={MS_LIST,MS_CODES,msInfo,msGoalOk,msFromLog,msFromProgress,msPoints,msToGo,MS_GOAL_DEFAULT,MS_GOAL_MIN,MS_GOAL_MAX};
}
