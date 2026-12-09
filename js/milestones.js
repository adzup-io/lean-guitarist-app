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

/* ============ ON THIS DEVICE ============ */
/* "lg_ms:<account id>" ("lg_ms:" while signed out) holds
   {codes:{<code>:{d: day earned, sh: pop-up shown, st: 1 when the server has the row,
    shs: 1 when the server has it as shown}}, set:{goal, pts (show my points), dirty}}.
   Milestones earned while signed out join the account of the next player who signs in on
   this device, as the practice log does. */
const MLS_KEY="lg_ms:";
function msStore(){ return (typeof LS!=="undefined") ? LS : {get:(k,d)=>d,set:()=>{}}; }
function msSignedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
function msOwner(){ return msSignedIn()?sbUser.id:""; }
function mlsLoad(owner){
  const o=msStore().get(MLS_KEY+owner,null)||{};
  if(!o.codes||typeof o.codes!=="object") o.codes={};
  if(!o.set||typeof o.set!=="object") o.set={};
  o.set.goal=msGoalOk(o.set.goal==null?MS_GOAL_DEFAULT:o.set.goal); o.set.pts=!!o.set.pts;
  return o;
}
function mlsSave(owner,o){ msStore().set(MLS_KEY+owner,o); }
function msErr(task,e){ try{ if(window.LGOps) LGOps.logError(task,e); }catch(_){} }
function msCost(task){ try{ if(window.LGOps) LGOps.logCost(task,"supabase:call",1); }catch(_){} }
function msMissing(e){ const c=String((e&&e.code)||""); return c==="42P01"||c==="PGRST205"||c==="PGRST202"||c==="42883"||/does not exist|schema cache/i.test(String((e&&e.message)||"")); }

/* ============ WHAT THE PLAYER HAS DONE ============ */
let msTempo={}, msBefore={}, msPulled={}, msNoTable=false;
/* the days each lesson was done (club library, js/lessons.js) */
function msLessonDays(){
  if(!msSignedIn() || typeof LGLessons==="undefined") return [];
  try{ return LGLessons.list().map(l=>LGLessons.progress(l.id).done_at).filter(Boolean); }catch(_){ return []; }
}
/* the first day each exercise reached its lesson's target tempo (js/tempoladder.js) */
function msTempoDays(today){
  if(!msSignedIn() || typeof LGLessons==="undefined" || typeof LGLadder==="undefined") return [];
  const out=[];
  try{
    (msTempo[sbUser.id]||[]).forEach(r=>{ const l=LGLessons.byId(r.lesson), t=l&&LGLadder.target(l); if(t!=null && r.bpm>=t) out.push(r.at||today); });
    const rows=LGLadder._rows()||{};
    Object.keys(rows).forEach(k=>{ const r=rows[k], l=LGLessons.byId(Number(k.split(":")[0])), t=l&&LGLadder.target(l);
      const b=r&&(r.reset?r.pend:Math.max(Number(r.best)||0,Number(r.pend)||0));
      if(t!=null && b!=null && b>=t) out.push(today); });
  }catch(_){}
  return out;
}
/* What the rules need, worked out once per change (the streak walk is not free). */
let msMemo={key:"",val:null};
function msEntries(today){
  const all=plViewEntries();
  if(!msSignedIn()) return all;
  const from=plAddDays(today,-400); return all.filter(e=>e.d>=from); /* older days come from the server's total */
}
function msState(S){
  S=S||plSummary();
  const owner=msOwner(), o=mlsLoad(owner), goal=o.set.goal, entries=msEntries(S.today);
  const lessonDays=msLessonDays(), tempoDays=msTempoDays(S.today);
  const key=[owner,S.today,goal,entries.length,entries.reduce((a,e)=>a+(e.s||0),0),S.plan,S.score.total,lessonDays.join(),tempoDays.join()].join("|");
  if(msMemo.key!==key){
    const log=msFromLog(entries,S.today,goal);
    const prog=msFromProgress({today:S.today, planDone:S.plan, score:S.score.total, lessonDays, tempoDays});
    /* progress towards the ones still to come */
    const P=msPL(), totals=P.plDayTotals(entries); let secs=0; Object.keys(totals).forEach(d=>{ if(d<=S.today) secs+=totals[d].secs; });
    const runOf=test=>{ let n=0; for(let wk=P.plWeekStart(S.today), first=true; ; wk=P.plAddDays(wk,-7), first=false){ const ok=test(wk); if(ok) n++; else if(!first) break; if(n>60) break; } return n; };
    const daysIn=wk=>{ let n=0; for(let i=0;i<7;i++){ const d=P.plAddDays(wk,i); if(d<=S.today && P.plPractised(totals,d)) n++; } return n; };
    const minIn=wk=>{ let s=0; for(let i=0;i<7;i++) s+=((totals[P.plAddDays(wk,i)]||{}).secs||0); return Math.round(s/60); };
    msMemo={key, val:{earned:Object.assign({},prog,log), progress:{streak:S.streak.days, minutes:Math.floor(secs/60),
      weeksRun:runOf(wk=>daysIn(wk)>=3), goalRun:runOf(wk=>minIn(wk)>=goal), planDone:S.plan, score:S.score.total,
      lessons:lessonDays.length, weekMin:S.weekMin, goal}}};
  }
  return Object.assign({owner,o,goal,entries},msMemo.val);
}

/* ============ EARNING, AND THE POP-UP ============ */
let msSyncTimer=null;
function msSoon(){ if(msSyncTimer) return; msSyncTimer=setTimeout(()=>{ msSyncTimer=null; mlsSync(); },1500); }
/* The activity record (js/activity.js, F13) hears of each milestone once: signed out when it is earned,
   signed in when the account first stores it. */
function msEvent(c){ try{ if(window.LGActivity) LGActivity.milestone(c); }catch(_){} }
/* Called after Home or Progress is drawn (js/home.js). */
function msAfterRender(S){
  try{
    const st=msState(S), o=st.o; let added=false;
    Object.keys(st.earned).forEach(c=>{
      const d=st.earned[c], have=o.codes[c];
      if(!have){ o.codes[c]={d, sh:false, st:0, shs:0, ev:st.owner?0:1}; added=true; if(!st.owner) msEvent(c); }
      else if(d<have.d && !have.st){ have.d=d; added=true; }
    });
    if(added){ mlsSave(st.owner,o); if(st.owner) msSoon(); }
    if(st.owner && !msPulled[st.owner]) mlsSync();
    msRenderProgress(S,st);
    msMaybePop();
  }catch(e){ msErr("milestones: check",e); }
}
/* A pop-up shows only on Home or Progress, and waits while the player is playing (the timer runs) or another screen is open,
   and, signed in, until this device has read the account's milestones, so a milestone
   already shown on another device never pops up again. */
function mlsBusy(){
  if(typeof timerOn!=="undefined" && timerOn) return true;
  /* only on Home or Progress: never over a lesson, a song or a tool the player is using */
  const tab=document.querySelector(".tab.active"); if(tab && tab.id!=="t-home" && tab.id!=="t-ready") return true;
  if(document.visibilityState==="hidden") return true;
  const g=document.getElementById("loginGate"); if(g && g.style.display==="flex") return true;
  return Array.prototype.some.call(document.querySelectorAll('[aria-modal="true"]'),el=>el.offsetParent!==null && !el.closest("#msPop"));
}
function msMaybePop(){
  const owner=msOwner(); if(owner && !msPulled[owner]) return;
  if(document.getElementById("msPop") || mlsBusy()) return;
  const o=mlsLoad(owner), fresh=MS_CODES.filter(c=>o.codes[c] && !o.codes[c].sh);
  if(!fresh.length) return;
  fresh.forEach(c=>{ o.codes[c].sh=true; }); mlsSave(owner,o); if(owner) msSoon();
  const one=fresh.length===1?msInfo(fresh[0]):null;
  const el=document.createElement("div"); el.id="msPop"; el.className="mspop";
  el.setAttribute("role","dialog"); el.setAttribute("aria-labelledby","msPopTitle");
  el.innerHTML='<div class="mspop-card">'+
    (one?'<div class="ms-medal">'+esc(one.face)+'</div>'+
         '<div class="mspop-txt"><b id="msPopTitle">New milestone: '+esc(one.t)+'</b><span>'+esc(one.say)+'</span></div>'
        :'<div class="ms-medal">'+fresh.length+'</div>'+
         '<div class="mspop-txt"><b id="msPopTitle">'+fresh.length+' new milestones</b><span>'+esc(fresh.map(c=>msInfo(c).t).join(", "))+'</span></div>')+
    '<div class="mspop-btns"><button type="button" class="btn" onclick="msSeeAll()">See your milestones</button>'+
    '<button type="button" class="btn ghost" onclick="msClosePop()">Close</button></div></div>';
  document.body.appendChild(el);
  /* leaving Home or Progress takes the card away, so it never sits over a lesson or a tool */
  const tab=document.querySelector(".tab.active");
  if(tab && typeof MutationObserver!=="undefined"){
    const mo=new MutationObserver(()=>{ if(!tab.classList.contains("active") || !document.getElementById("msPop")){ mo.disconnect(); const p=document.getElementById("msPop"); if(p) p.remove(); } });
    mo.observe(tab,{attributes:true,attributeFilter:["class"]});
  }
}
function msClosePop(){ const el=document.getElementById("msPop"); if(el) el.remove(); setTimeout(msMaybePop,300); }
function msSeeAll(){ msClosePop(); switchTab("ready"); setTimeout(()=>{ const b=document.getElementById("msBox"); if(b&&b.scrollIntoView) b.scrollIntoView({block:"start"}); },50); }

/* ============ HOME: THE WEEKLY GOAL RING AND POINTS ============ */
function msFmt(n){ return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,","); }
function msRing(min,goal){
  const r=34, c=2*Math.PI*r, f=Math.min(1,min/goal);
  return '<svg class="ms-ring" viewBox="0 0 84 84" role="img" aria-label="Weekly goal: '+min+' of '+goal+' minutes">'+
    '<circle cx="42" cy="42" r="'+r+'" fill="none" stroke="#efebe6" stroke-width="10"/>'+
    (min>0?'<circle cx="42" cy="42" r="'+r+'" fill="none" stroke="'+(f>=1?'#048c0d':'#d30e0f')+'" stroke-width="10" stroke-linecap="round" stroke-dasharray="'+c.toFixed(1)+'" stroke-dashoffset="'+(c*(1-f)).toFixed(1)+'" transform="rotate(-90 42 42)"/>':'')+
    '<text x="42" y="41" text-anchor="middle" font-family="DM Serif Display, Georgia, serif" font-size="21" fill="#141414">'+min+'</text>'+
    '<text x="42" y="56" text-anchor="middle" font-family="Open Sans, sans-serif" font-size="9" fill="#6b6258">of '+goal+' min</text></svg>';
}
function msPointsNow(st){
  const owner=st.owner, before=owner?msBefore[owner]:null;
  return msPoints(st.entries, Object.keys(st.o.codes).length, before&&before.ok?before:null);
}
function msHomeHtml(S){
  try{
    const st=msState(S), min=S.weekMin, goal=st.goal, left=Math.max(0,goal-min);
    const pts=st.o.set.pts?msPointsNow(st):null;
    return '<div class="card ms-goal" id="msGoal">'+msRing(min,goal)+
      '<div class="ms-goaltxt"><div class="k">This week\'s goal</div>'+
      '<b>'+(left?left+" minute"+(left===1?"":"s")+" to go":"Goal met this week")+'</b>'+
      '<small>'+min+' of '+goal+' minutes, Monday to Sunday</small>'+
      '<button type="button" class="ms-change" onclick="msOpenSettings()">Change goal</button></div>'+
      (pts?'<div class="ms-pts" id="msPts"><b>'+msFmt(pts.total)+'</b><span>points</span><small>Only you see these</small></div>':'')+
      '</div>';
  }catch(e){ msErr("milestones: home",e); return ""; }
}

/* ============ PROGRESS: THE MILESTONE LIST ============ */
const MS_MON=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function msDay(d,today){ if(d===today) return "Today"; const p=String(d).split("-").map(Number); return p[2]+" "+MS_MON[p[1]-1]+(String(p[0])!==today.slice(0,4)?" "+p[0]:""); }
function msRenderProgress(S,st){
  const ready=document.getElementById("t-ready"); if(!ready) return;
  let box=document.getElementById("msBox");
  if(!box){ box=document.createElement("div"); box.id="msBox"; const f3=document.getElementById("f3Progress"), v=document.getElementById("verdict");
    ready.insertBefore(box, f3&&f3.nextSibling?f3.nextSibling:v); }
  st=st||msState(S);
  const n=MS_CODES.filter(c=>st.o.codes[c]).length;
  let h='<div class="card ms-list"><div class="ms-head"><b>Your milestones</b><span>'+n+' of '+MS_CODES.length+' earned</span></div>'+
    '<p class="hm-note">Earned for real things you did on the guitar. Nothing to lose, nothing that locks you out.</p>';
  let group="";
  MS_LIST.forEach(m=>{
    if(m.g!==group){ h+=(group?'</div>':'')+'<div class="ms-sect">'+esc(m.g)+'</div><div class="ms-grid">'; group=m.g; }
    const got=st.o.codes[m.c];
    h+='<div class="ms-bd'+(got?'':' lock')+'" data-ms="'+m.c+'"><div class="ms-medal">'+esc(m.face)+'</div>'+esc(m.t)+
      '<small>'+esc(got?msDay(got.d,S.today):msToGo(m.c,st.progress))+'</small></div>';
  });
  h+='</div><button type="button" class="btn ghost ms-set" onclick="msOpenSettings()">Weekly goal and points</button></div>';
  box.innerHTML=h;
}

/* ============ SETTINGS: WEEKLY GOAL AND SHOW MY POINTS ============ */
let msDraft=null;
function msOpenSettings(){
  const o=mlsLoad(msOwner()); msDraft={goal:o.set.goal, pts:o.set.pts};
  msRenderSettings();
  if(msOwner() && !msPulled[msOwner()]) mlsSync();
}
function msRenderSettings(){
  const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b||!msDraft) return;
  g.dataset.screen="habits";
  const d=msDraft, signed=msSignedIn();
  b.innerHTML='<div class="k">Practice settings</div><h2 class="gateh" id="siTitle">Weekly goal and points</h2>'+
    '<div class="rmlbl">Weekly practice goal</div>'+
    '<div class="ms-step"><button type="button" class="btn ghost" aria-label="10 minutes less" onclick="msGoalBy(-1)"'+(d.goal<=MS_GOAL_MIN?" disabled":"")+'>&minus;</button>'+
    '<output id="msGoalOut" aria-live="polite"><b>'+d.goal+'</b> minutes a week</output>'+
    '<button type="button" class="btn ghost" aria-label="10 minutes more" onclick="msGoalBy(1)"'+(d.goal>=MS_GOAL_MAX?" disabled":"")+'>+</button></div>'+
    '<p class="sismall ms-left">Monday to Sunday. Pick anything from '+MS_GOAL_MIN+' to '+MS_GOAL_MAX+' minutes; 70 is 10 minutes a day.</p>'+
    '<div class="rmrow"><span id="msPtsLbl">Show my points</span>'+
    '<button type="button" class="rmsw" role="switch" id="msPtsSw" aria-checked="'+d.pts+'" aria-labelledby="msPtsLbl" onclick="msTogglePts()"></button></div>'+
    '<p class="sismall ms-left">Points show on Home, only to you: 1 for each minute you practise (up to 120 a day), 10 for each day of the 21-day plan you tick, and 25 for each milestone. They never show on any board and are never taken away.</p>'+
    siBtn("Save","msSaveSettings()","","msSaveBtn")+siBtn("Back to the app","closeSignin()","ghost")+
    (signed?'':'<p class="sismall">Saved on this device. Sign in to keep them on every device.</p>');
  g.style.display="flex";
}
function msGoalBy(n){ if(!msDraft) return; msDraft.goal=Math.min(MS_GOAL_MAX,Math.max(MS_GOAL_MIN,msDraft.goal+n*MS_GOAL_STEP)); msRenderSettings(); }
function msTogglePts(){ if(!msDraft) return; msDraft.pts=!msDraft.pts; msRenderSettings(); }
function msSaveSettings(){
  if(!msDraft) return;
  const owner=msOwner(), o=mlsLoad(owner), was=o.set.pts;
  if(was!==!!msDraft.pts){ try{ if(window.LGActivity) LGActivity.track("points_switched",{on:!!msDraft.pts}); }catch(_){} }
  o.set.goal=msGoalOk(msDraft.goal); o.set.pts=!!msDraft.pts; o.set.dirty=true; o.set.at=new Date().toISOString();
  mlsSave(owner,o); msDraft=null; msMemo.key="";
  closeSignin(); toast("Saved");
  if(typeof renderHome==="function") renderHome();
  if(owner) mlsSync();
}

/* ============ SENDING TO THE ACCOUNT ============ */
let msBusySync=false, mlsAgain=false, msRetry=null, mlsRetryWait=0;
function mlsStill(uid){ return msSignedIn() && sbUser.id===uid; }
async function mlsSync(){
  if(!msSignedIn()) return;
  if(msBusySync){ mlsAgain=true; return; }
  msBusySync=true; mlsAgain=false;
  const uid=sbUser.id;
  try{
    /* milestones and settings made while signed out join this account */
    const anon=mlsLoad(""), mine=mlsLoad(uid); let moved=false;
    Object.keys(anon.codes).forEach(c=>{ const a=anon.codes[c], m=mine.codes[c];
      if(!m){ mine.codes[c]={d:a.d, sh:!!a.sh, st:0, shs:0, ev:a.ev?1:0}; moved=true; }
      else{ if(a.d<m.d && !m.st){ m.d=a.d; } if(a.sh && !m.sh){ m.sh=true; m.shs=0; } moved=true; } });
    if(anon.set.dirty){ mine.set={goal:anon.set.goal, pts:anon.set.pts, dirty:true, at:anon.set.at}; moved=true; }
    if(moved){ mlsSave(uid,mine); mlsSave("",{codes:{},set:{}}); }
    if(msNoTable){ msPulled[uid]=true; return; }

    /* 1. read the account's milestones and settings */
    msCost("milestones: read");
    const [r,s]=await Promise.all([
      sb.from("milestones").select("code,earned_on,shown_at"),
      sb.from("player_settings").select("weekly_goal_min,show_points").eq("user_id",uid).maybeSingle()
    ]);
    if(r.error) throw r.error;
    if(s.error) throw s.error;
    if(!mlsStill(uid)) return;
    let o=mlsLoad(uid);
    (r.data||[]).forEach(x=>{ if(MS_CODES.indexOf(x.code)<0) return; const m=o.codes[x.code];
      if(!m) o.codes[x.code]={d:x.earned_on, sh:!!x.shown_at, st:1, shs:x.shown_at?1:0, ev:1};
      else{ m.st=1; m.d=x.earned_on; if(x.shown_at){ m.sh=true; m.shs=1; } } });
    if(s.data && !o.set.dirty){ o.set.goal=msGoalOk(s.data.weekly_goal_min); o.set.pts=!!s.data.show_points; }
    mlsSave(uid,o);

    /* 2. send what this device earned or showed */
    const fresh=MS_CODES.filter(c=>o.codes[c] && !o.codes[c].st);
    if(fresh.length){
      msCost("milestones: send");
      const now=new Date().toISOString();
      const {error}=await sb.from("milestones").upsert(fresh.map(c=>({user_id:uid, code:c, earned_on:o.codes[c].d, shown_at:o.codes[c].sh?now:null})),{onConflict:"user_id,code",ignoreDuplicates:true});
      if(error) throw error;
      if(!mlsStill(uid)) return;
      o=mlsLoad(uid); fresh.forEach(c=>{ const m=o.codes[c]; if(m){ m.st=1; if(m.sh) m.shs=1; if(!m.ev){ m.ev=1; msEvent(c); } } }); mlsSave(uid,o);
    }
    const shown=MS_CODES.filter(c=>o.codes[c] && o.codes[c].st && o.codes[c].sh && !o.codes[c].shs);
    if(shown.length){
      msCost("milestones: shown");
      const {error}=await sb.from("milestones").update({shown_at:new Date().toISOString()}).eq("user_id",uid).in("code",shown).is("shown_at",null);
      if(error) throw error;
      if(!mlsStill(uid)) return;
      o=mlsLoad(uid); shown.forEach(c=>{ if(o.codes[c]) o.codes[c].shs=1; }); mlsSave(uid,o);
    }
    if(o.set.dirty){
      const at=o.set.at;
      msCost("player settings: save");
      const {error}=await sb.from("player_settings").upsert({user_id:uid, weekly_goal_min:o.set.goal, show_points:o.set.pts},{onConflict:"user_id"});
      if(error) throw error;
      if(!mlsStill(uid)) return;
      o=mlsLoad(uid); if(o.set.at===at){ o.set.dirty=false; mlsSave(uid,o); }
    }

    /* 3. points from days this device no longer holds (older than 400 days), once a session */
    if(!msBefore[uid] || !msBefore[uid].ok){
      msCost("points: older days");
      const {data,error}=await sb.rpc("practice_points_before",{p_before:plAddDays(plToday(),-400)});
      if(error){ if(!msMissing(error)) throw error; }
      else if(mlsStill(uid)){ const d=Array.isArray(data)?data[0]:data; msBefore[uid]={ok:true, minutes:Number(d&&d.minutes)||0, planDays:(d&&d.plan_days)||[]}; }
    }
    /* 4. the best tempos, for the tempo milestone (club library only) */
    if(typeof LGLessons!=="undefined" && typeof LGLadder!=="undefined"){
      msCost("milestones: tempos");
      const {data,error}=await sb.from("exercise_progress").select("lesson_id,best_bpm,best_at").not("best_bpm","is",null);
      if(error){ if(!msMissing(error)) throw error; }
      else if(mlsStill(uid)) msTempo[uid]=(data||[]).map(x=>({lesson:Number(x.lesson_id), bpm:Number(x.best_bpm), at:x.best_at?String(x.best_at).slice(0,10):null}));
    }
    msPulled[uid]=true; msMemo.key="";
    mlsRetryWait=0; if(msRetry){ clearTimeout(msRetry); msRetry=null; }
    if(typeof renderHome==="function") renderHome();
  }catch(e){
    if(msMissing(e)){ msNoTable=true; msPulled[uid]=true; if(typeof renderHome==="function") renderHome(); return; } /* tables not made yet: this device only */
    msErr("milestones: sync",e);
    if(!msRetry){ mlsRetryWait=Math.min(mlsRetryWait?mlsRetryWait*2:30000,600000); msRetry=setTimeout(()=>{ msRetry=null; mlsSync(); },mlsRetryWait); }
  }finally{
    msBusySync=false;
    if(mlsAgain) mlsSync();
  }
}
if(typeof window!=="undefined" && window.addEventListener && typeof document!=="undefined" && document.getElementById){
  window.addEventListener("online",()=>mlsSync());
  document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible" && msSignedIn()){ msPulled[sbUser.id]=false; mlsSync(); } });
}
