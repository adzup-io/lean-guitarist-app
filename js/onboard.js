/* OB: three engagement fixes from the daily engagement report (gaps 2, 3 and 8), approved by
   Cliff on 3 Dec 2026.
   1. Day 1 first. An account that has done nothing yet (no plan day, campfire skill, song,
      setlist entry, practice minute or lesson) opens on Home into Day 1 of the 21-day plan
      with one "Start Day 1" button. The button starts the 10-minute timer on Home; when the
      timer runs out with the day not ticked, a card asks to tick it.
   2. Reminders on at sign-up. A new account (made in the last OB_NEW_DAYS days) that has never
      saved a reminder gets the email practice reminder switched on with the usual defaults
      (7:30 pm in this device's time zone, Monday to Friday and Sunday, skipped on a day
      already practised). Email only. Home says so once, with a way to change it or turn it
      off; the reminders screen and the link in every email still turn it off.
   3. The Core Chord Formula course. For a buyer whose buyer-list row names the course, a
      "Start lesson 1 now" card on Home (until it is tapped) and a row on the Lessons tab open Module 1, lesson 1 in the members' portal directly,
      not the portal home. js/lessons.js asks for "Mark complete" when a lesson's video ends
      and the lesson is not ticked yet.
   4. The reminder ask (gap 4, Cliff's yes of 3 Dec 2026). Right after a player ticks their first
      plan day: no reminder yet, ask to switch the email reminder on; reminder already on, confirm
      it with its time and a way to change it. A reminder the player turned off is left alone.
   5. The day-7 teacher check (gap 5). A player who has ticked 4 or more plan days and whose account
      is 7 or more days old sees a Home card for the $47 teacher check (js/assess.js, openSingle),
      until they open it or press Not now.
   Loaded after reminders.js, practice-log.js, lessons.js and assess.js, before home.js. */

const OB_NEW_DAYS=3;   /* "at sign-up": accounts made in the last 3 days */
const OB_TC_TICKS=4, OB_TC_DAYS=7;  /* the day-7 teacher check: 4+ plan days ticked, account 7+ days old */
const OB_CCF_LESSON1="https://m.leanguitarist.com/courses/products/801176bd-ac86-438e-969c-1a84a584a2fd/modules/32b95a88-27ed-4832-86be-7a3d7e9d6525/lessons/f3615b5f-5890-4ee9-8d32-49da215c6ca9";

const LGOnboard=(()=>{
  let readyFor="";          /* the account whose progress has fully arrived on this page */
  let rmAutoBusy=false;
  let ccfFor="", ccf=false;  /* whether this account's buyer row lists Core Chord Formula */
  let madeFor="", madeAt=0;  /* when this account was made */

  function uid(){ return (typeof plSignedIn==="function" && plSignedIn()) ? sbUser.id : ""; }
  function key(name,u){ return "lg_ob_"+name+":"+(u||uid()); }
  function flag(name){ const u=uid(); if(!u) return null; try{ return localStorage.getItem(key(name,u)); }catch(_){ return null; } }
  function setFlag(name,v){ const u=uid(); if(!u) return; try{ localStorage.setItem(key(name,u),String(v)); }catch(_){} }

  /* ---------- 1. Day 1 first ---------- */
  function anyOn(o){ return Object.keys(o||{}).some(k=>o[k]); }
  function usedNothing(){
    if(typeof practiceDone!=="undefined" && anyOn(practiceDone)) return false;
    if(typeof campfireDone!=="undefined" && anyOn(campfireDone)) return false;
    if(typeof setlist!=="undefined" && setlist && setlist.length) return false;
    if(typeof mySongs!=="undefined" && mySongs && mySongs.length) return false;
    if(typeof plViewEntries==="function" && plViewEntries().length) return false;
    if(typeof LGLessons!=="undefined" && LGLessons.list().some(l=>LGLessons.isDone(l.id))) return false;
    if(typeof LGCourse!=="undefined" && LGCourse.list().some(l=>LGLessons.isDone(l.id))) return false;
    /* C2: an owner has a course lesson waiting, so Home shows Today's lesson rather than Day 1 */
    if(typeof LGCourse!=="undefined" && LGCourse.shelves().length) return false;
    if(typeof timerOn!=="undefined" && timerOn) return false;
    return true;
  }
  /* Shown only once this account's progress has arrived (never from a half-loaded device),
     and only until the player presses Start Day 1. */
  function showWelcome(){
    const u=uid();
    return !!u && readyFor===u && !flag("started") && usedNothing();
  }
  function welcomeHtml(){
    const t=PRACTICE[0];
    return `
    <div class="tabhead"><div class="k">Welcome to your practice plan</div>
      <h2>Practice day 1: ${esc(t[0])}</h2></div>
    <div class="card ob-day1">
      <div class="k">Today &middot; 10 minutes</div>
      <p>${esc(t[1])}</p>
      <ol class="ob-steps">
        <li>Press Start today's practice. A 10-minute timer starts.</li>
        <li>Follow today's steps with your guitar.</li>
        <li>Tick practice day 1 done. Practice day 2 opens next.</li>
      </ol>
      <button class="btn ob-start" type="button" onclick="obStartDay1()">Start today's practice</button>
    </div>`;
  }
  function startDay1(){
    setFlag("started",new Date().toISOString());
    if(typeof hmTimer==="function") hmTimer(); /* starts the 10-minute timer and redraws Home */
    else if(typeof renderHome==="function") renderHome();
    try{ window.scrollTo(0,0); }catch(_){}
  }
  /* js/fingers.js calls this when a timer run ends at 0:00. Today's plan day not ticked yet:
     ask once. */
  /* The plan day a timer run is for: the next unticked day when the run starts from full time
     (startTimer is wrapped below). A day ticked during the run is never asked about again, and a
     later day is never offered in its place. */
  let runDay=0;
  function timerStarted(){
    if(typeof timerLeft!=="undefined" && typeof timerTotal!=="undefined" && timerLeft===timerTotal)
      runDay=(typeof hmPlanDay==="function")?hmPlanDay():0;
  }
  function timerDone(){
    const d=runDay; runDay=0;
    const mins=Math.round(((typeof timerTotal!=="undefined"&&timerTotal)||600)/60);
    tickCard(d,mins,uid());
  }
  /* Another screen up: the card waits for it to close (same account, day still unticked, and no
     new timer run started meanwhile). */
  function tickCard(d,mins,u){
    if(!u || u!==uid() || !d || typeof practiceDone==="undefined" || practiceDone[d] || runDay) return;
    if(typeof gateOpen==="function" && gateOpen()){ setTimeout(()=>tickCard(d,mins,u),1500); return; }
    const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b) return;
    g.dataset.screen="obtick";
    b.innerHTML='<div class="k">'+mins+(mins===1?' minute':' minutes')+' done</div>'+
      '<h2 class="gateh" id="siTitle">Tick practice day '+d+' done?</h2>'+
      '<p class="gatep">'+esc(PRACTICE[d-1][0])+'. Ticking it keeps your streak and opens the next day.</p>'+
      siBtn("&#10003; Tick practice day "+d+" done","obTickFromTimer("+d+")")+
      siBtn("Not yet","closeSignin()","ghost");
    g.style.display="flex";
    if(typeof syncGate==="function") syncGate();
  }
  function tickFromTimer(d){
    if(typeof closeSignin==="function") closeSignin();
    if(typeof hmTickToday==="function") hmTickToday(d);
  }

  /* ---------- 2. Reminders on at sign-up ---------- */
  function isNewAccount(user){
    const made=Date.parse(user && user.created_at);
    return !!made && Date.now()-made < OB_NEW_DAYS*86400000;
  }
  /* Switches the reminder on with the defaults, only when this account has never saved one.
     A row made only by the "practised" signal (saved false) counts as never saved. */
  async function rmAutoOn(user){
    if(rmAutoBusy || !user || !isNewAccount(user) || typeof RM_DEFAULT==="undefined") return;
    const u=user.id; if(flag("rm_auto")) return;
    rmAutoBusy=true;
    try{
      if(typeof opsCost==="function") opsCost("reminders: on at sign-up");
      const {data,error}=await sb.from("reminders").select("saved").eq("user_id",u).maybeSingle();
      if(error) throw error;
      if(uid()!==u) return;
      if(data && data.saved){ setFlag("rm_auto","had"); return; }
      const row={enabled:true, remind_at:RM_DEFAULT.remind_at, days:[...RM_DEFAULT.days],
                 time_zone:rmZone(), skip_if_practised:RM_DEFAULT.skip_if_practised, saved:true};
      let res;
      if(!data){
        /* insert, or nothing if a row appeared meanwhile */
        res=await sb.from("reminders").upsert(Object.assign({user_id:u},row),{onConflict:"user_id",ignoreDuplicates:true}).select("user_id");
        if(!res.error && !(res.data&&res.data.length))
          res=await sb.from("reminders").update(row).eq("user_id",u).eq("saved",false).select("user_id");
      } else {
        res=await sb.from("reminders").update(row).eq("user_id",u).eq("saved",false).select("user_id");
      }
      if(res.error) throw res.error;
      if(uid()!==u) return;
      /* "on": switched on here. "had": saved meanwhile on another device, left as it is. */
      setFlag("rm_auto",(res.data&&res.data.length)?"on":"had");
      if(typeof renderHome==="function") renderHome();
    }catch(e){ if(typeof opsErr==="function") opsErr("reminders: on at sign-up",e); }
    finally{ rmAutoBusy=false; }
  }
  function rmNoticeHtml(){
    if(flag("rm_auto")!=="on" || flag("rm_seen")) return "";
    const days="Monday to Friday and Sunday";
    return '<div class="card ob-rm"><div class="ob-rmtxt"><b>Your practice reminder is on</b>'+
      '<small>One short email at '+esc(rmLabel(RM_DEFAULT.remind_at))+', '+days+'. No email on a day you have already practised. Email only.</small></div>'+
      '<div class="ob-rmbtns"><button class="btn ghost" type="button" onclick="obReminderChange()">Change or turn off</button>'+
      '<button class="btn ghost ob-rmok" type="button" onclick="obReminderOk()">Got it</button></div></div>';
  }
  /* The notice says "on": once per visit, check it still is (an email's turn-off link, another
     device). Off now: the notice is not shown again. */
  async function noticeCheck(u){
    if(flag("rm_auto")!=="on" || flag("rm_seen")) return;
    try{
      const {data,error}=await sb.from("reminders").select("enabled").eq("user_id",u).maybeSingle();
      if(error) throw error;
      if(uid()!==u) return;
      if(!(data&&data.enabled)){ setFlag("rm_seen","off"); if(typeof renderHome==="function") renderHome(); }
    }catch(e){ if(typeof opsErr==="function") opsErr("reminders: notice check",e); }
  }
  function reminderChange(){ setFlag("rm_seen",1); if(typeof openReminders==="function") openReminders(); }
  function reminderOk(){ setFlag("rm_seen",1); if(typeof renderHome==="function") renderHome(); }

  /* ---------- 3. The course: Start lesson 1 now ---------- */
  async function readProducts(u,email){
    try{
      if(typeof opsCost==="function") opsCost("course: products");
      const {data,error}=await sb.from("access").select("products").eq("email",email).maybeSingle();
      if(error) throw error;
      if(uid()!==u) return;
      ccfFor=u; ccf=/core chord formula/i.test(String((data&&data.products)||""));
      if(typeof renderHome==="function") renderHome();
      if(typeof LGLessons!=="undefined") LGLessons.redrawRows();
    }catch(e){ if(typeof opsErr==="function") opsErr("course: products",e); }
  }
  /* C2: once the course is in the app, lesson 1 opens there. The portal card stays only until those lessons arrive. */
  function courseInApp(){
    return typeof LGCourse!=="undefined" && LGCourse.owns("core-chord-formula") && LGCourse.lessonsOf("core-chord-formula").some(l=>LGCourse.hasVideo(l));
  }
  function lesson1Html(where){
    if(!uid() || ccfFor!==uid() || !ccf) return "";
    if(courseInApp()) return "";
    if(where==="home" && flag("l1_opened")) return "";
    return '<a class="card ob-l1" href="'+OB_CCF_LESSON1+'" target="_blank" rel="noopener" onclick="obLesson1Opened()">'+
      '<span class="k">The Core Chord Formula course</span>'+
      '<b>Lesson 1: Getting started with your pick</b>'+
      '<small>Module 1: Your First Song. Opens in the members\' area; sign in there with the email you bought with. At the end of each lesson, press Mark As Complete so your progress shows.</small>'+
      '<span class="btn ob-l1btn">Start lesson 1 now</span></a>';
  }
  function lesson1Opened(){ setFlag("l1_opened",new Date().toISOString()); setTimeout(()=>{ if(typeof renderHome==="function") renderHome(); },300); }

  /* ---------- 4. The reminder ask after the first plan day ---------- */
  function planTicks(){ let n=0; if(typeof practiceDone!=="undefined") for(let d=1;d<=21;d++) if(practiceDone[d]) n++; return n; }
  let askBusy=false, askFor="", askTries=0;
  /* toggleDay (js/practice.js) is wrapped below: every way of ticking a day passes through it.
     The ask stays pending for this account (on this page) until it has been shown, or the
     player's saved choice to have it off is read: another open screen or a failed read tries
     again a little later. */
  function afterTick(d){
    if(!uid() || typeof practiceDone==="undefined" || !practiceDone[d] || planTicks()!==1 || flag("rm_ask")) return;
    setFlag("rm_ask_pending",new Date().toISOString()); /* survives a reload: sessionReady resumes it */
    askFor=uid(); askTries=0;
    setTimeout(rmAsk,700); /* after the tick's own toast and any card closing */
  }
  function resumeAsk(){ if(uid() && flag("rm_ask_pending") && !flag("rm_ask")){ askFor=uid(); askTries=0; setTimeout(rmAsk,2500); } }
  /* an open screen: check again every 3 s for as long as it stays open (no network use);
     a failed read: try again, at most 10 times on this visit (the next visit resumes it) */
  function askLater(failed){ if(askFor!==uid()) return; if(failed && ++askTries>=10) return; setTimeout(rmAsk,3000); }
  async function rmAsk(){
    const u=uid(); if(!u || askBusy || askFor!==u || flag("rm_ask")) return;
    if(typeof gateOpen==="function" && gateOpen()) return askLater();
    askBusy=true;
    try{
      if(typeof opsCost==="function") opsCost("reminders: first-day ask");
      const {data,error}=await sb.from("reminders").select("enabled,remind_at,saved,skip_if_practised").eq("user_id",u).maybeSingle();
      if(error) throw error;
      if(uid()!==u) return;
      if(data && data.saved && !data.enabled){ setFlag("rm_ask","off"); askFor=""; return; } /* the player turned it off: leave it */
      if(typeof gateOpen==="function" && gateOpen()){ askBusy=false; return askLater(); }
      const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b) return;
      setFlag("rm_ask",new Date().toISOString()); askFor="";
      const on=!!(data && data.saved && data.enabled);
      if(on){ setFlag("rm_seen",1); if(typeof renderHome==="function") renderHome(); } /* this card says it; the Home notice need not say it again */
      g.dataset.screen="obrmask";
      b.innerHTML=on
        ? '<div class="k">Practice day 1 done</div><h2 class="gateh" id="siTitle">Your reminder is set for '+esc(rmLabel(String(data.remind_at||RM_DEFAULT.remind_at).slice(0,5)))+'</h2>'+
          '<p class="gatep">One short email on your practice days'+(data.skip_if_practised?', skipped on a day you have already practised':'')+'. Email only. Change it?</p>'+
          siBtn("Keep it","closeSignin()")+siBtn("Change it","closeSignin();openReminders()","ghost")
        : '<div class="k">Practice day 1 done</div><h2 class="gateh" id="siTitle">Want a reminder to practise?</h2>'+
          '<p class="gatep">One short email at '+esc(rmLabel(RM_DEFAULT.remind_at))+', Monday to Friday and Sunday, skipped on a day you have already practised. Email only. Turn it off any time.</p>'+
          siBtn("Switch on my reminder","obReminderAskOn()","","obAskOn")+siBtn("Choose a time","closeSignin();openReminders()","ghost")+siBtn("Not now","closeSignin()","ghost");
      g.style.display="flex";
      if(typeof syncGate==="function") syncGate();
    }catch(e){ if(typeof opsErr==="function") opsErr("reminders: first-day ask",e); askBusy=false; askLater(true); }
    finally{ askBusy=false; }
  }
  async function askOn(){
    const u=uid(); if(!u) return;
    const btn=document.getElementById("obAskOn"); if(btn){ btn.disabled=true; btn.textContent="Saving…"; }
    try{
      if(typeof opsCost==="function") opsCost("reminders: first-day ask on");
      const row={user_id:u, enabled:true, remind_at:RM_DEFAULT.remind_at, days:[...RM_DEFAULT.days],
                 time_zone:rmZone(), skip_if_practised:RM_DEFAULT.skip_if_practised, saved:true};
      /* only where nothing is saved yet: a reminder saved meanwhile (another device) is kept */
      let res=await sb.from("reminders").upsert(row,{onConflict:"user_id",ignoreDuplicates:true}).select("user_id");
      if(!res.error && !(res.data&&res.data.length)){
        const upd=Object.assign({},row); delete upd.user_id;
        res=await sb.from("reminders").update(upd).eq("user_id",u).eq("saved",false).select("user_id");
      }
      if(res.error) throw res.error;
      if(!(res.data&&res.data.length)){
        if(typeof closeSignin==="function") closeSignin();
        if(typeof toast==="function") toast("You already have a reminder saved. See it in Reminders");
        return;
      }
      setFlag("rm_seen",1);
      if(typeof closeSignin==="function") closeSignin();
      if(typeof renderHome==="function") renderHome();
      if(typeof toast==="function") toast("Reminder on: "+rmLabel(RM_DEFAULT.remind_at)+". Turn it off any time");
    }catch(e){
      if(typeof opsErr==="function") opsErr("reminders: first-day ask on",e);
      if(btn){ btn.disabled=false; btn.textContent="Switch on my reminder"; }
      if(typeof toast==="function") toast("That didn't save. Try again, or set it in Reminders");
    }
  }

  /* ---------- 5. The day-7 teacher check ---------- */
  function tcHtml(){
    const u=uid();
    if(!u || madeFor!==u || !madeAt || typeof LGAssess==="undefined" || !LGAssess.openSingle) return "";
    const soon=!!(LGAssess.soon&&LGAssess.soon()); /* held at "Coming soon" (js/more.js): its own "Got it", so the real card can still show later */
    if(flag(soon?"tc_soon":"tc_hide") || planTicks()<OB_TC_TICKS || Date.now()-madeAt < OB_TC_DAYS*86400000) return "";
    if(soon) return '<div class="card ob-tc"><span class="k">'+(typeof LGTeacherCheck!=="undefined"&&LGTeacherCheck.on()?"New":"Coming soon")+'</span><b>'+esc(C5_SOON_AS["teacher-check"].name)+'</b>'+
      '<small>'+esc(C5_SOON_AS["teacher-check"].line)+'</small>'+(typeof LGTeacherCheck!=="undefined"&&LGTeacherCheck.on()?LGTeacherCheck.button():"")+
      '<div class="ob-rmbtns"><button class="btn ghost" type="button" onclick="obTeacherHide()">Got it</button></div></div>';
    const c=LGAssess.cfg, price=LGAssess.price?LGAssess.price():""; /* from the offers table (js/more.js); left out until it has loaded */
    return '<div class="card ob-tc"><span class="k">'+esc(c.name)+(price?' &middot; '+esc(price):'')+'</span>'+
      '<b>A week in. Want a teacher\'s eye on your playing?</b>'+
      '<small>'+c.minutes+' minutes on Zoom: a teacher watches you play and gives you a plan for what to work on next.</small>'+
      '<div class="ob-rmbtns"><button class="btn" type="button" onclick="obTeacherCheck()">See the teacher check</button>'+
      '<button class="btn ghost" type="button" onclick="obTeacherHide()">Not now</button></div></div>';
  }
  function tcOpen(){ setFlag("tc_hide","opened"); LGAssess.openSingle(); if(typeof renderHome==="function") renderHome(); }
  function tcHide(){ setFlag(LGAssess.soon&&LGAssess.soon()?"tc_soon":"tc_hide","no"); if(typeof renderHome==="function") renderHome(); }

  /* ---------- the session ---------- */
  /* js/account.js calls this when the buyer check and the progress merge have passed. The
     practice log's first read must arrive (it is waited for, however long it takes; until then
     Home shows its normal screen), so Day 1 never shows to a player whose minutes are still on their way. */
  function sessionReady(user){
    if(!user) return;
    const u=user.id, since=Date.now();
    madeFor=u; madeAt=Date.parse(user.created_at)||0;
    rmAutoOn(user);
    resumeAsk();
    noticeCheck(u);
    readProducts(u,String(user.email||"").trim().toLowerCase());
    const done=()=>{ if(uid()!==u) return; readyFor=u; if(typeof renderHome==="function") renderHome(); };
    (function wait(){
      if(uid()!==u) return;
      /* only a practice history that has arrived counts; until it does, Home shows its normal screen
         (Day 1 as the next day) and the Day 1 screen waits. The practice log retries its own read. */
      if(typeof plLastPull!=="undefined" && plLastPull>=since) return done();
      setTimeout(wait,Date.now()-since<10000?300:2000);
    })();
  }

  return {showWelcome, welcomeHtml, startDay1, timerDone, tickFromTimer, rmNoticeHtml, reminderChange, reminderOk,
          lesson1Html, lesson1Opened, sessionReady, timerStarted, afterTick, askOn, tcHtml, tcOpen, tcHide, _usedNothing:usedNothing, _isNewAccount:isNewAccount, _setMade:ms=>{ madeAt=ms; }};
})();

function obStartDay1(){ LGOnboard.startDay1(); }
function obTickFromTimer(d){ LGOnboard.tickFromTimer(d); }
function obReminderChange(){ LGOnboard.reminderChange(); }
function obReminderOk(){ LGOnboard.reminderOk(); }
function obLesson1Opened(){ LGOnboard.lesson1Opened(); }
function obReminderAskOn(){ LGOnboard.askOn(); }
function obTeacherCheck(){ LGOnboard.tcOpen(); }
function obTeacherHide(){ LGOnboard.tcHide(); }
/* every plan-day tick passes through toggleDay (js/practice.js): ask about reminders after the first */
if(typeof toggleDay==="function"){
  const obToggleDay=toggleDay;
  toggleDay=function(d){ obToggleDay(d); try{ LGOnboard.afterTick(d); }catch(_){} };
}
/* a timer run remembers the plan day it started for (see timerStarted) */
if(typeof startTimer==="function"){
  const obStartTimer=startTimer;
  startTimer=function(){ try{ LGOnboard.timerStarted(); }catch(_){} return obStartTimer.apply(this,arguments); };
}
