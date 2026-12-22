/* F6: the 10-minute routine from the 21-day plan (the t-routine tab, started from
   Home with "Start today's routine", or from Tools).

   Four steps, 10 minutes in all, built from the player's day of the 21-day plan
   (the first day not ticked done, js/practice.js):
     1. Tune up          1 minute   (opens F4's tuner)
     2. Chord changes    3 minutes  (slow changes, then the 1-minute drill, js/drill.js)
     3. Strum            2 minutes  (the day's song's strum pattern on F5's clock)
     4. The song         4 minutes  (the day's plan task, with a song that fits it)

   Each step counts down from the clock (Date.now), so a locked phone keeps counting,
   and moves to the next step by itself when its time is up. The player can pause,
   go to the next step early or back, and use other tabs while it runs (the song
   step sends them to the song). Time is logged to the practice log with
   plAdd("routine", seconds, planDay) (js/practice-log.js) whenever a step ends, on
   Pause, and when the page is hidden or closed, so no time is lost and none is
   counted twice. The run itself is kept on this device ("lg_routine") so it
   survives a reload; it is not synced (only its logged minutes are).
   Loaded after practice-log.js and drill.js. */

/* ============ THE ROUTINE'S RULES (pure: no page, no storage) ============ */
const RT_STEPS=[
  {id:"tune",  label:"Tune up",       secs:60},
  {id:"change",label:"Chord changes", secs:180},
  {id:"strum", label:"Strum",         secs:120},
  {id:"song",  label:"The song",      secs:240}
];
const RT_TOTAL=RT_STEPS.reduce((a,s)=>a+s.secs,0); /* 600: 10 minutes */
/* The chords the plan has taught by each day: G and D on days 1-2, C from day 3, Em from day 8. */
function rtKnown(day){ return day>=8||day===0?["G","C","D","Em"]:day>=3?["G","C","D"]:["G","D"]; }
/* The chord pair for the day's changes: the plan's own new change on days 1 to 13,
   then (and after day 21) the pair with the lowest best score, so the routine works
   on the weak spot. bests: {"G-C": 31, ...}; a pair never tried counts as 0. */
const RT_DAY_PAIR={1:"G-D",2:"G-D",3:"G-C",4:"C-D",5:"G-C",6:"C-D",7:"G-D",8:"G-Em",9:"C-Em",10:"D-Em",11:"G-C",12:"C-D",13:"D-Em"};
function rtPair(day,bests){
  if(RT_DAY_PAIR[day]) return RT_DAY_PAIR[day];
  const pairs=["G-C","G-D","C-D","G-Em","C-Em","D-Em"]; let pick=pairs[0], low=Infinity;
  pairs.forEach(p=>{ const b=(bests&&bests[p])||0; if(b<low){ low=b; pick=p; } });
  return pick;
}
/* The strum the plan asks for: the Basic on days 1 to 4 ("Basic strum"), the Rock
   Drive on day 10 ("an advanced strumming pattern"); on other days, the song's own. */
function rtPlanStrum(day){ return day>=1&&day<=4?"Basic":day===10?"Rock":null; }
/* A song for the day: only chords the plan has taught so far, using both chords of
   the day's pair where one exists (from day 8, with Em in it), the player's setlist
   first, then songs in the day's strum; a different one each day of the plan. */
function rtSong(day,pair,songs,setlist){
  const known=rtKnown(day), pc=String(pair||"").split("-");
  const fits=(songs||[]).filter(s=>Array.isArray(s.chords)&&s.chords.every(c=>known.indexOf(c)>=0));
  const both=fits.filter(s=>pc.every(c=>s.chords.indexOf(c)>=0));
  let pool=both.length?both:fits; if(!pool.length) pool=songs||[];
  const star=pool.filter(s=>(setlist||[]).indexOf(s.title+"|"+s.artist+"|"+s.genre)>=0);
  if(star.length) pool=star;
  const ps=rtPlanStrum(day), inStrum=ps?pool.filter(s=>s.strum===ps):[]; if(inStrum.length) pool=inStrum;
  const seen={}; pool=pool.filter(s=>{ const k=s.title+"|"+s.artist; if(seen[k]) return false; seen[k]=1; return true; }); /* one copy of a song listed in two genres */
  return pool.length?pool[((day||1)-1)%pool.length]:null;
}
/* Where a run stands at time now: {step, left (seconds left in it), counted [per step], done}.
   run: {stepAt (when the current step's counting started, or null when paused),
   counted:[seconds counted per step before stepAt], step}. A step that runs out
   moves the count on to the next step; after the last step the run is done. */
function rtState(run,now){
  const counted=run.counted.slice(); let step=run.step, extra=run.stepAt?Math.max(0,Math.floor((now-run.stepAt)/1000)):0;
  while(step<RT_STEPS.length){
    const room=RT_STEPS[step].secs-counted[step];
    if(extra<room){ counted[step]+=extra; extra=0; break; }
    counted[step]+=room; extra-=room; step++;
  }
  const done=step>=RT_STEPS.length;
  return {step:done?RT_STEPS.length-1:step, left:done?0:RT_STEPS[step].secs-counted[step], counted, done};
}
if(typeof module!=="undefined" && module.exports){ module.exports={RT_STEPS,RT_TOTAL,rtKnown,rtPair,rtPlanStrum,rtSong,rtState}; }

/* ============ THE RUN ON THIS DEVICE ============ */
/* lg_routine: {id, day (plan day), date, step, stepAt, counted[4], logged[4], done, at}.
   logged: seconds already sent to the practice log per step; a log adds only
   counted minus logged, under a new entry id, so nothing counts twice. */
const RT_KEY="lg_routine";
let rt=null, rtH=null, rtStrumClock=null;
/* This copy of the page. Only the tab that owns a running run (rt.owner) folds the
   clock into it, logs its time and writes its heartbeat; another tab open on the
   app only shows it, and takes it over when the owner goes away (its page closed,
   or no heartbeat for 15 seconds) or when the player taps a control in it. */
const RT_TAB=Math.random().toString(36).slice(2)+Date.now().toString(36), RT_STALE=15000;
function rtOwner(){ return !!(rt && rt.owner===RT_TAB); }
/* The owner tab is still there: it wrote a heartbeat lately, or it is hidden (a tab in
   the background or a locked phone may not run its timers, but it is not closed:
   closing releases the run). A hidden owner silent for over 10 minutes counts as gone. */
function rtOwnerLive(r){ const age=Date.now()-((r&&r.hb)||0); return !!(r && r.owner && (age<=RT_STALE || (r.hidden && age<=600000))); }
/* Before any control acts: read the latest run and take ownership of it. */
function rtClaim(){ const r=rtLoad(); if(r) rt=r; if(rt) rt.owner=RT_TAB; }
function rtLoad(){ try{ const r=JSON.parse(localStorage.getItem(RT_KEY)); return r&&Array.isArray(r.counted)&&r.counted.length===RT_STEPS.length?r:null; }catch(_){ return null; } }
function rtSave(){ try{ if(rt) localStorage.setItem(RT_KEY,JSON.stringify(rt)); else localStorage.removeItem(RT_KEY); }catch(_){} }
function rtRunning(){ return !!(rt && !rt.done && rt.stepAt); }
function rtActive(){ return !!(rt && !rt.done); }
function rtBests(){ const s=typeof drScores==="function"?drScores():[], b={}; (typeof DR_PAIRS!=="undefined"?DR_PAIRS:[]).forEach(p=>b[p]=drBest(s,p)); return b; }
function rtPlanDay(){ for(let d=1;d<=21;d++) if(!practiceDone[d]) return d; return 0; }
/* The day's plan: what each step holds. */
/* fixed: {pair, song (songKey), strum} saved on a run when it starts, so a drill
   score made during the run cannot change its pair, strum or song halfway. */
function rtPlan(day,fixed){
  const songs=typeof SONGS!=="undefined"?SONGS:[];
  const pair=(fixed&&fixed.pair)||rtPair(day,rtBests());
  let song=fixed&&fixed.song&&typeof songKey==="function"?songs.find(x=>songKey(x)===fixed.song)||null:null;
  if(!song) song=rtSong(day,pair,songs,typeof setlist!=="undefined"?setlist:[]);
  const sid=(fixed&&fixed.strum)||rtPlanStrum(day)||(song&&song.strum)||"Basic";
  const pat=(typeof PATTERNS!=="undefined"&&PATTERNS.find(p=>p.id===sid))||(typeof PATTERNS!=="undefined"?PATTERNS[0]:null);
  const task=day?PRACTICE[day-1]:["Free play","Play anything you love from the library."];
  return {day, pair, song, pat, task, bpm:pat&&pat.id==="Ballad"?60:70, chord:String(pair).split("-")[0]};
}
/* The running run's plan: the one saved at its start. */
function rtRunPlan(){ return rtPlan(rt.day,rt.plan||null); }
/* Seconds practised in this run: the steps' counts plus time on steps gone back over. */
function rtTotal(counted){ return (counted||rt.counted).reduce((a,b)=>a+b,0)+(rt.prior||0); }

/* Folds the clock into the run, logs what is not logged yet, and saves. */
function rtSettle(upTo){
  if(!rt) return null;
  const now=upTo||Date.now(), s=rtState(rt,now);
  if(rt.stepAt){ rt.counted=s.counted; rt.step=s.step; rt.stepAt=s.done?null:now; }
  if(s.done) rt.done=true;
  rtLog(); rtSave(); return s;
}
function rtLog(){
  if(!rt || typeof plAdd!=="function") return;
  let add=0; for(let i=0;i<RT_STEPS.length;i++){ add+=Math.max(0,rt.counted[i]-rt.logged[i]); }
  if(add<1) return;
  /* written first, so a second call (another event at the same moment) adds nothing */
  const before=rt.logged.slice(); rt.logged=rt.counted.slice(); rtSave();
  const e=plAdd("routine",add,rt.day||null);
  if(!e){ rt.logged=before; rtSave(); }
}

function rtStart(){
  rtStopStrum(); const r=rtLoad(); if(r) rt=r;
  if(rtActive()){ rtShow(); return; }
  const day=rtPlanDay(), P=rtPlan(day);
  rt={id:plUuid(), day, date:plToday(), step:0, stepAt:Date.now(), hb:Date.now(), owner:RT_TAB, counted:RT_STEPS.map(()=>0), logged:RT_STEPS.map(()=>0), prior:0, done:false, at:new Date().toISOString(),
      plan:{pair:P.pair, song:P.song&&typeof songKey==="function"?songKey(P.song):null, strum:P.pat?P.pat.id:null}};
  rtSave(); if(typeof notePractised==="function") notePractised();
  ensureAudio(); rtLoop(); rtShow();
  /* F12: the routine's tools listen (tuner, drill), so ask once now, in the Start tap */
  if(typeof LGMic!=="undefined" && LGMic.state()==="ask") LGMic.ask({title:"Let the routine hear you play",text:"The tuner hears each string and the drill counts your chord changes by ear, so you never have to put the guitar down to tap."}).then(()=>rtAuto());
}
function rtPause(){ rtClaim(); if(!rtRunning()) return; rtSettle(); rt.stepAt=null; rtSave(); rtStopStrum(); rtRender(); rtHomeRefresh(); }
function rtResume(){ rtClaim(); if(!rtActive()||rtRunning()) return; rt.stepAt=Date.now(); rt.hb=Date.now(); rtSave(); ensureAudio(); rtLoop(); rtRender(); rtHomeRefresh(); }
/* Next step now: the time counted on this step so far stays counted. from: the step
   shown on the button; if that step has already run out (the clock moved on just
   before the tap), the tap only redraws, so a step is never skipped. */
function rtNext(from){
  rtClaim(); if(!rtActive()) return; const was=rtRunning(); rtSettle(); if(rt.done){ rtEnd(); return; }
  rtStopStrum();
  if(typeof from==="number" && rt.step!==from){ rtRender(); rtHomeRefresh(); return; }
  if(rt.step>=RT_STEPS.length-1){ rt.done=true; rt.stepAt=null; rtSave(); rtEnd(); return; }
  rt.step++; rt.stepAt=was?Date.now():null; rtSave(); rtRender(); rtHomeRefresh();
}
/* Back a step: the earlier step gets a fresh countdown. Its time already counted is
   logged first, so going back adds the new time as more practice and never counts
   any second twice. */
function rtBack(from){
  rtClaim(); if(!rtActive()||rt.step===0) return; const was=rtRunning(); rtSettle(); rtStopStrum();
  if(rt.done) return;
  if(typeof from==="number" && rt.step!==from){ rtRender(); rtHomeRefresh(); return; }
  rt.step--; rt.prior=(rt.prior||0)+rt.counted[rt.step]; rt.counted[rt.step]=0; rt.logged[rt.step]=0;
  rt.stepAt=was?Date.now():null; rtSave(); rtRender(); rtHomeRefresh();
}
/* Ends the run now (the Finish button, or the last step running out). */
function rtFinish(){ rtClaim(); if(!rt) return; rtSettle(); rt.done=true; rt.stepAt=null; rtSave(); rtEnd(); }
function rtEnd(){
  rtStopStrum(); if(rtH){ clearInterval(rtH); rtH=null; }
  try{ ensureAudio(); if(typeof beep==="function") beep(); }catch(_){}
  rtRender(); rtHomeRefresh();
}
/* Closes a finished run (or throws away a run with nothing counted). */
function rtClose(){ rtClaim(); if(rt && !rt.done) rtSettle(); rtStopStrum(); rt=null; rtSave(); rtRender(); rtHomeRefresh(); switchTab("home"); }

function rtLoop(){
  if(rtH) clearInterval(rtH);
  let shown=-1, shownStep=rt?rt.step:-1;
  rtH=setInterval(()=>{
    if(!rtRunning()){ clearInterval(rtH); rtH=null; rtStopStrum(); return; }
    if(!rtOwner()){
      /* another tab owns the run: show it, and take it over if that tab has gone */
      if(!rtOwnerLive(rt)){ rtClaim(); rt.hidden=false; rt.hb=Date.now(); rtSave(); }
      else { const o=rtState(rt,Date.now());
        if(o.done){ rtFinish(); return; } /* the run ran out while its owner is away: end it here */
        if(o.step!==shownStep){ shownStep=o.step; rtRender(); rtHomeRefresh(); }
        if(o.left!==shown){ shown=o.left; const c=document.getElementById("rtClock"); if(c) c.textContent=rtFmt(o.left); rtHomeTick(o); }
        return; }
    }
    const s=rtState(rt,Date.now());
    if(s.done){ rtFinish(); return; }
    if(s.step!==rt.step){ /* a step ran out: chime, log it and carry on with the next */
      rtSettle(); rtStopStrum();
      try{ if(typeof beep==="function") beep(); }catch(_){}
      if(typeof toast==="function") toast("Next: "+RT_STEPS[rt.step].label);
      rtRender(); rtHomeRefresh(); return;
    }
    if(s.left!==shown){ shown=s.left; const c=document.getElementById("rtClock"); if(c) c.textContent=rtFmt(s.left); rtHomeTick(s); }
    rtAuto(s);
    if(Date.now()-(rt.hb||0)>5000){ rt.hb=Date.now(); rtSave(); } /* the page is alive: see the start-up check below */
  },250);
}
function rtFmt(s){ return Math.floor(s/60)+":"+String(s%60).padStart(2,"0"); }

/* F12, hands-free: each step starts its own tool, so no tap is needed with the guitar in
   hand (docs/001-app-next-version-prd.md, "The hands-free rule"). Only while this tab owns
   the run, the page is in view and the player is on the routine's screen (a tool the
   player opened elsewhere is left alone). Each tool starts once per visit to a step.
     Tune up:        the tuner opens (when the microphone is on) and closes when the step ends.
     Chord changes:  after 1 minute of slow changes, 4 count-in clicks start the 1-minute
                     drill, counted by ear (when the microphone is on); its result goes back
                     to the routine by itself.
     Strum:          the pattern starts with the click, and stops when the step ends.
     The song:       play-along opens on the day's song and starts after its count-in. */
const RT_DRILL_AFTER=60;
function rtTabOn(id){ const s=document.getElementById("t-"+id); return !!(s&&s.classList.contains("active")); }
function rtAuto(s){
  if(!rt||!rtRunning()||!rtOwner()||document.hidden) return;
  s=s||rtState(rt,Date.now()); const i=s.step;
  if(rt.autoStep!==i){
    if(rt.autoStep===0 && rt.autoDid && rt.autoDid.tuner && typeof LGTuner!=="undefined" && typeof closeTuner==="function") try{ closeTuner(); }catch(_){}
    rt.autoStep=i; rt.autoDid={}; rtSave();
  }
  const did=rt.autoDid||(rt.autoDid={}), micOn=typeof LGMic!=="undefined"&&LGMic.state()==="ready", here=rtTabOn("routine");
  if(i===0 && !did.tuner && here && micOn && typeof openTuner==="function"){ did.tuner=1; rtSave(); openTuner(); }
  if(i===1 && !did.drill && here && micOn && typeof drillOpen==="function" && typeof dr!=="undefined" && dr.ear
     && RT_STEPS[1].secs-s.left>=RT_DRILL_AFTER && s.left>=DR_SECONDS+8){
    did.drill=1; rtSave(); const P=rtRunPlan(); drillOpen(P.pair,true); drStart({countIn:true,auto:true});
  }
  if(i===2 && !did.strum && here){ did.strum=1; rtSave(); if(!(rtStrumClock&&rtStrumClock.running)) rtToggleStrum(); }
  if(i===3 && !did.song && here && typeof openPlayAlong==="function"){
    const P=rtRunPlan(); if(P.song&&typeof songKey==="function"){ did.song=1; rtSave(); openPlayAlong(encodeURIComponent(songKey(P.song))); if(typeof paPlay==="function") setTimeout(()=>{ if(pa&&pa.open&&!pa.playing) paPlay(); },400); }
  }
}

/* Strum step: the day's pattern on the day's first chord, on F5's clock, with a click. */
function rtToggleStrum(){
  if(rtStrumClock&&rtStrumClock.running){ rtStopStrum(); rtRender(); return; }
  if(typeof LGClock==="undefined") return;
  const P=rtRunPlan(); if(!P.pat) return;
  if(typeof seqStop==="function") seqStop();
  rtStrumClock=LGClock.create({bpm:P.bpm, beatsPerBar:4, subdivision:2, onSchedule(t){
    if(t.sub===0) LGClock.click(t.time,t.beat===0?"accent":"beat",rtStrumClock.output);
    const step=P.pat.steps[((t.bar*4+t.beat)*2+t.sub)%P.pat.steps.length];
    rtStrumClock.withOutput(()=>{ if(step==="D") strum(P.chord,"down",t.time,0.7); else if(step==="U") strum(P.chord,"up",t.time,0.6); else if(step==="x") chuck(t.time); });
  }});
  rtStrumClock.start(); rtRender();
}
function rtStopStrum(){ if(rtStrumClock){ try{ rtStrumClock.stop(); }catch(_){} } }

/* ============ THE SCREEN ============ */
function rtShow(){ switchTab("routine"); rtRender(); }
function rtStepBody(i,P){
  const pairTxt=typeof drPairName==="function"?drPairName(P.pair):P.pair, [a,b]=P.pair.split("-");
  if(i===0) return `<p>Tune every string before you play. In-tune strings make your chords sound right from the first strum. ${typeof LGMic!=="undefined"&&LGMic.state()==="ready"?"The tuner opens by itself and hears each string.":""}</p>
    ${typeof openTuner==="function"?`<button class="btn ghost" id="rtTuner" onclick="openTuner()">Open the tuner</button>`:""}`;
  if(i===1) return `<p>Change slowly between <b>${a}</b> and <b>${b}</b> for a while: lift all fingers together and land them together. ${typeof LGMic!=="undefined"&&LGMic.state()==="ready"&&typeof dr!=="undefined"&&dr.ear?"After a minute, 4 clicks count you in and the 1-minute drill starts by itself: the app counts your changes by ear.":"Keep changing slowly for the whole step; it moves on by itself. To count your changes without putting the guitar down, turn on the microphone and choose Count by ear in the drill, and the routine will run the drill for you."}</p>
    <button class="btn blue" id="rtDrill" onclick="drillOpen('${P.pair}',true)">Start the 1-minute drill: ${pairTxt}</button>`;
  if(i===2) return `<p>${P.pat?`<b>${esc(P.pat.name)}</b>, ${esc(P.pat.sub.toLowerCase())}: `:""}strum it on ${P.chord} with the click at ${P.bpm} beats a minute. It starts by itself and stops when the step ends. Keep your wrist loose and your arm swinging, even on the missed strums.</p>
    ${P.pat?`<div class="f6-steps8">${P.pat.steps.map(s=>`<span class="${s==="D"?"d":s==="U"?"u":s==="x"?"x":"r"}">${s==="-"?"&middot;":s}</span>`).join("")}</div>`:""}
    <button class="btn ghost" id="rtStrum" onclick="rtToggleStrum()">${rtStrumClock&&rtStrumClock.running?"Stop the strum":"Hear it with the click"}</button>`;
  return `<p><b>${esc(P.task[0])}.</b> ${esc(P.task[1])} Play-along opens on the song by itself and starts after its count-in.</p>
    ${P.song?`<div class="f6-song"><b>${esc(P.song.title)}</b><span>${esc(P.song.artist)} &middot; ${esc(P.song.progression)} &middot; ${esc(P.song.strum)} strum</span></div>
    <div class="f6-row">${typeof openPlayAlong==="function"?`<button class="btn" id="rtPlay" data-k="${encodeURIComponent(songKey(P.song))}" onclick="openPlayAlong(this.dataset.k)">Play along</button>`:""}<button class="btn ghost" id="rtSongs" onclick="switchTab('songs')">Pick another song</button></div>`:""}`;
}
function rtRender(){
  const box=document.getElementById("routineBox"); if(!box) return;
  if(!rt){
    rtStopStrum();
    const P=rtPlan(rtPlanDay());
    box.innerHTML=`<div class="card f6-intro"><div class="k">${P.day?`Practice day ${P.day} of 21`:"All 21 practice days done"} &middot; 10 minutes</div><h3>${esc(P.task[0])}</h3>
      <ol class="f6-list">${RT_STEPS.map((s,i)=>`<li><b>${s.label}</b><span>${rtStepLine(i,P)}</span><em>${s.secs/60} min</em></li>`).join("")}</ol>
      <button class="btn" id="rtStart" onclick="rtStart()">Start the routine</button>
      <p class="f6-note">Each step counts down and moves on by itself. Pause any time; your minutes count toward your streak.</p></div>`;
    return;
  }
  const s=rt.done?null:rtState(rt,Date.now()), P=rtRunPlan(), total=rtTotal(s?s.counted:rt.counted);
  /* the strum sound plays only while this tab runs the routine on the strum step */
  if(rtStrumClock&&rtStrumClock.running && !(s&&s.step===2&&rtRunning()&&rtOwner())) rtStopStrum();
  if(rt.done){
    const min=Math.round(total/60), tick=rt.day&&!practiceDone[rt.day];
    box.innerHTML=`<div class="card f6-result" id="rtDone"><div class="k">Routine done${rt.day?` &middot; practice day ${rt.day}`:""}</div><div class="f6-big">${min}</div><p>minute${min===1?"":"s"} practised, added to your streak and this week's minutes.</p>
      ${tick?`<button class="btn" id="rtTick" onclick="rtTickDay()">&#10003; Tick practice day ${rt.day} done</button>`:rt.day?`<p class="f6-good">Practice day ${rt.day} is ticked done.</p>`:""}
      <div class="f6-row"><button class="btn ghost" id="rtDrillRes" onclick="drillOpen('${P.pair}',false)">See your drill scores</button><button class="btn ghost" id="rtClose" onclick="rtClose()">Back to Home</button></div></div>`;
    return;
  }
  const i=s.step, running=rtRunning();
  box.innerHTML=`<div class="f6-head"><div class="k">${rt.day?`Practice day ${rt.day}`:"Free play"} &middot; step ${i+1} of ${RT_STEPS.length}</div><h3>${RT_STEPS[i].label}</h3></div>
    <ol class="f6-stepbar">${RT_STEPS.map((x,j)=>`<li class="${j<i?"done":j===i?"now":""}"><span>${j<i?"&#10003;":j+1}</span>${x.label}</li>`).join("")}</ol>
    <div class="card f6-now">
      <div class="f6-big" id="rtClock" aria-live="off">${rtFmt(s.left)}</div>
      <div class="f6-row"><button class="btn" id="rtPause" onclick="${running?"rtPause()":"rtResume()"}">${running?"Pause":"Resume"}</button>
        <button class="btn ghost" id="rtNext" onclick="rtNext(${i})">${i===RT_STEPS.length-1?"Finish":"Next step"}</button></div>
      ${i>0?`<button class="btn ghost f6-wide" id="rtBack" onclick="rtBack(${i})">Back a step</button>`:""}
    </div>
    <div class="card f6-body">${rtStepBody(i,P)}</div>
    <p class="f6-note">${Math.floor(total/60)} of 10 minutes done. ${running?"You can use other screens; the routine keeps counting.":"Paused."} <button class="f6-link" id="rtEnd" onclick="rtFinish()">End the routine now</button></p>`;
}
function rtStepLine(i,P){
  const pairTxt=typeof drPairName==="function"?drPairName(P.pair):P.pair;
  return i===0?"Every string, guitar in hand":i===1?pairTxt+", then the 1-minute drill":i===2?(P.pat?esc(P.pat.name):"Strum")+" on "+P.chord:(P.song?esc(P.song.title):esc(P.task[1]));
}
function rtTickDay(){ if(rt&&rt.day&&!practiceDone[rt.day]){ toggleDay(rt.day); if(typeof toast==="function") toast("Practice day "+rt.day+" ticked. Nice work"); } rtRender(); }

/* ============ HOME ============ */
/* js/home.js puts this card under Today's practice. */
function rtHomeCard(){
  if(rtActive()){
    const s=rtState(rt,Date.now());
    return `<button class="rmcard f6-homecard" id="rtHome" type="button" onclick="rtShow()"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 11h-5v-2h3V6h2z"/></svg><span><b>${rtRunning()?"Routine running":"Routine paused"}: ${RT_STEPS[s.step].label}</b><small id="rtHomeLeft">Step ${s.step+1} of ${RT_STEPS.length} &middot; ${rtFmt(s.left)} left. Tap to go back to it.</small></span></button>`;
  }
  const P=rtPlan(rtPlanDay());
  return `<button class="rmcard f6-homecard" id="rtHome" type="button" onclick="rtShow()"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg><span><b>Today's 10-minute routine</b><small>Tune up &middot; ${typeof drPairName==="function"?drPairName(P.pair):P.pair} changes &middot; ${P.pat?esc(P.pat.name):"Strum"} &middot; ${P.song?esc(P.song.title):"a song"}</small></span></button>`;
}
function rtHomeTick(s){ const el=document.getElementById("rtHomeLeft"); if(el) el.innerHTML=`Step ${s.step+1} of ${RT_STEPS.length} &middot; ${rtFmt(s.left)} left. Tap to go back to it.`; }
function rtHomeRefresh(){ if(typeof renderHome==="function") renderHome(); }

/* ============ START, CLOSE, COME BACK ============ */
function rtFlush(){ if(!rtOwner()) return; if(rtRunning()){ rtSettle(); rt.hb=Date.now(); rt.hidden=true; rtSave(); } else rtLog(); }
/* The page is going away: log, then let go of the run so another open tab takes it over. */
window.addEventListener("pagehide",()=>{ rtFlush(); if(rtOwner()){ rt.owner=null; rtSave(); } });
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="hidden"){ rtFlush(); return; }
  /* read the run again: another tab may have taken it over while this one was away */
  const r=rtLoad(); rt=r; if(!rt){ rtStopStrum(); rtRender(); rtHomeRefresh(); return; }
  if(rtRunning() && !rtOwner() && !rtOwnerLive(rt)) rtClaim();
  if(rtOwner()){ rt.hidden=false; rt.hb=Date.now(); rtSave(); }
  if(rtRunning()){ if(!rtOwner()){ rtLoop(); rtRender(); return; } const s=rtState(rt,Date.now()); if(s.done) rtFinish(); else { rtSettle(); rtLoop(); rtRender(); rtHomeRefresh(); } }
});
/* Another tab changed the run: follow it. */
window.addEventListener("storage",e=>{
  if(e.key!==RT_KEY) return; rt=rtLoad(); if(rtRunning()) rtLoop(); rtRender(); rtHomeRefresh();
});
/* On a fresh start of the page, a run that was counting when the page was closed
   (or killed) counts only up to the page's last sign of life (its heartbeat), then
   waits paused: time with the app closed is not practice. A locked phone is
   different: the page stays alive and the visibility handler above counts on.
   A run from an earlier day is closed (its time is already logged). */
(function(){
  rt=rtLoad();
  /* still counting in another open tab (it owns the run and wrote a heartbeat lately): just show it */
  if(rtRunning() && rt.owner!==RT_TAB && rtOwnerLive(rt) && rt.date===plToday()){ rtLoop(); rtRender(); return; }
  if(rtRunning()){ rt.owner=RT_TAB; rtSettle(Math.max(rt.stepAt,Math.min(Date.now(),rt.hb||rt.stepAt))); if(rt && !rt.done){ rt.stepAt=null; rtSave(); } }
  if(rt && rt.date!==plToday()){ rt=null; rtSave(); }
  rtRender();
})();
/* Leaving the routine's tab stops the strum sound (the routine itself keeps counting). */
(function(){
  const sec=document.getElementById("t-routine"); if(!sec || typeof MutationObserver==="undefined") return;
  new MutationObserver(()=>{ if(!sec.classList.contains("active") && rtStrumClock && rtStrumClock.running){ rtStopStrum(); rtRender(); } })
    .observe(sec,{attributes:true,attributeFilter:["class"]});
})();
