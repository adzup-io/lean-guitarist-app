/* ============ RENDER: STRUM ============ */
function renderStrumChord(){
  document.getElementById("strumChord").innerHTML=CHORD_ORDER.map(c=>
    `<button class="chip ${selectedStrumChord===c?'on red':''}" onclick="selectedStrumChord='${c}';renderStrumChord()">${c}</button>`).join("");
}
const BEATLBL=["1","&","2","&","3","&","4","&"];
function renderPatterns(){
  document.getElementById("patternList").innerHTML=PATTERNS.map((p,idx)=>{
    const nums=BEATLBL.map(n=>`<span>${n}</span>`).join("");
    const cells=p.steps.map((d,i)=>{const cls=d==="D"?"d":d==="U"?"u":d==="x"?"x":"r";const lbl=d==="-"?"&middot;":d;return `<div class="beat ${cls}" data-p="${idx}" data-i="${i}">${lbl}</div>`;}).join("");
    return `<div class="card" id="pat-${p.id}">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
        <div><h3 style="font-size:19px">${p.name}</h3><div style="color:var(--muted);font-size:12.5px;margin-top:1px">${p.sub}</div></div>
        <button class="play" id="patbtn-${idx}" onclick="togglePattern(${idx})">${PLAY_SVG}</button>
      </div>
      <div class="sv-panel" id="svp-${idx}" hidden></div>
      <div class="beatnums">${nums}</div>
      <div class="grid8">${cells}</div>
      <p style="font-size:13px;line-height:1.55;color:#33302c;margin:8px 0 6px">${p.desc}</p>
      <div class="pill" style="font-size:11.5px"><b>Best for:</b> ${p.best}</div>
      <div class="tempo"><span style="font-size:12px;color:var(--muted)">Slow</span>
        <input type="range" min="50" max="130" value="90" oninput="svTempo(${idx},this.value)">
        <span style="font-size:12px;color:var(--muted)">Fast</span>
        <span style="font-size:12px;font-weight:700;min-width:54px;text-align:right;white-space:nowrap"><span id="bpm-${idx}">90</span> bpm</span></div>
    </div>`;
  }).join("");
}
let patTempo=PATTERNS.map(()=>90);
/* Play on a pattern: the strum picture (js/strumvis.js) above the pattern's row, with Slow
   and Step, and the sound on the shared clock (LGClock, js/clock.js) so picture and sound
   stay together. It sits in core.js's `seq`, so whatever stops the old sequencer (a song's
   play button, the metronome, play-along) stops this too. Time played is logged as practice. */
let svRun=null, svSlow=false, svView=null, svViewIdx=-1, svStepAt={};
function svBpm(idx){ return svSlow?patTempo[idx]/2:patTempo[idx]; }   /* exact half: 51 plays at 25.5 */
function svBpmText(idx){ const o=document.getElementById("bpm-"+idx); if(o) o.textContent=svSlow?patTempo[idx]+" \u2192 "+(patTempo[idx]/2):patTempo[idx]; }
function svHit(idx,i){
  document.querySelectorAll(`.beat[data-p="${idx}"]`).forEach(b=>b.classList.remove("hit"));
  if(i>=0){const c=document.querySelector(`.beat[data-p="${idx}"][data-i="${i}"]`);if(c)c.classList.add("hit");}
}
function svPanel(idx){
  if(svViewIdx===idx&&svView) return svView;
  document.querySelectorAll(".sv-panel").forEach(p=>{p.hidden=true;p.innerHTML="";});
  if(svView){svView.destroy();svView=null;} svStepCancel(); svFollowStop();
  const el=document.getElementById("svp-"+idx); if(!el||typeof LGStrumVis==="undefined") return null;
  const set=LGStrumVis.settings();
  el.innerHTML=`<canvas class="sv-canvas" aria-label="Strum picture: a pick shows each strum, down or up, in time with the sound"></canvas>
    <div class="sv-row">
      <button class="btn ghost sv-slow ${svSlow?"on":""}" aria-pressed="${svSlow}" onclick="svToggleSlow(${idx})">Slow: ${svSlow?"on":"off"}</button>
      <button class="btn ghost sv-step" onclick="svStep(${idx})">Step &rsaquo;</button>
      ${typeof LGHear!=="undefined"?`<button class="btn ghost sv-follow" aria-pressed="false" onclick="svFollowToggle(${idx})">Follow my strum</button>`:""}
      ${typeof openCoach==="function"?`<button class="btn ghost f8-coachbtn" onclick="openCoach(${idx})">Coach me</button>`:""}
    </div>
    <div class="sv-row">
      <div class="chips sv-views"><button class="chip ${set.view==="me"?"on":""}" data-v="me" onclick="svSet('view','me')">My view</button><button class="chip ${set.view==="mirror"?"on":""}" data-v="mirror" onclick="svSet('view','mirror')">Mirror</button></div>
      <div class="chips sv-hands"><button class="chip ${set.hand==="R"?"on":""}" data-v="R" onclick="svSet('hand','R')">Right-handed</button><button class="chip ${set.hand==="L"?"on":""}" data-v="L" onclick="svSet('hand','L')">Left-handed</button></div>
    </div>
    ${typeof LGHands!=="undefined"?LGHands.row():""}
    <div class="sv-note">Copy the pick: it keeps moving like your strumming hand. Red: it strums through the strings. White, with a shadow: it passes in the air without touching them. The narrow picture beside it shows the same from the side: through the dots, or out in the air. Slow plays at half speed; Step moves one step per tap, misses included, so you can see the hand keep moving. Follow my strum listens instead: the picture moves on each time it hears you strum, so both hands stay on the guitar.</div>`;
  el.hidden=false; svViewIdx=idx;
  svView=LGStrumVis.create(el.querySelector("canvas"),{steps:PATTERNS[idx].steps});
  return svView;
}
function svSet(k,v){
  LGStrumVis.set(k,v); const set=LGStrumVis.settings();
  document.querySelectorAll(".sv-views .chip").forEach(b=>b.classList.toggle("on",b.dataset.v===set.view));
  document.querySelectorAll(".sv-hands .chip").forEach(b=>b.classList.toggle("on",b.dataset.v===set.hand));
}
function svButtons(idx,playing){
  document.querySelectorAll('[id^="patbtn-"]').forEach(b=>{b.classList.remove("playing");b.innerHTML=PLAY_SVG;b.setAttribute("aria-label","Play");});
  const b=document.getElementById("patbtn-"+idx); if(b&&playing){b.classList.add("playing");b.innerHTML=STOP_SVG;b.setAttribute("aria-label","Stop");}
}
function svStopRun(){
  const r=svRun; svRun=null; if(!r) return;
  r.clock.stop(); if(svView) svView.stop(); svHit(r.idx,-1); svButtons(r.idx,false);
  if(typeof LGHands!=="undefined") LGHands.disarm("strum");
  const secs=(Date.now()-r.started)/1000;
  if(typeof plAdd==="function"&&secs>=1) plAdd("playalong",secs);
}
function togglePattern(idx){
  svFollowStop();
  const playingThis=!!(svRun&&svRun.idx===idx);
  seqStop();   /* stops a song's play button, and this pattern player too (seq.hl below) */
  svStepCancel();   /* and Step strokes still queued */
  if(playingThis) return;
  ensureAudio();
  const p=PATTERNS[idx], view=svPanel(idx);
  const clock=LGClock.create({bpm:svBpm(idx),beatsPerBar:4,subdivision:2,
    onSchedule(t){
      const d=p.steps[t.index%8];
      clock.withOutput(()=>{   /* so Stop silences strums already booked */
        if(d==="D")strum(selectedStrumChord,"down",t.time);
        else if(d==="U")strum(selectedStrumChord,"up",t.time,0.85);
        else if(d==="x")chuck(t.time);
      });
      if(view) view.mark(t.time,t.index,clock.secondsPerTick());
    },
    onTick(t){ if(svRun&&svRun.clock===clock) svHit(idx,t.index%8); }
  });
  svRun={idx,clock,started:Date.now()};
  seq={on:true,t:null,i:0,steps:[],bpm:svBpm(idx),hl:i=>{ if(i<0) svStopRun(); },id:"pat:"+idx};
  svButtons(idx,true);
  if(view) view.start(); clock.start();   /* picture first: clock.start() books the first steps at once */
  if(typeof LGHands!=="undefined") LGHands.arm("strum",()=>{ if(svRun&&svRun.clock===clock) seqStop(); },"The strum stopped");   /* F12: no tap needed to stop */
}
function svTempo(idx,v){
  patTempo[idx]=+v; svBpmText(idx);
  if(svRun&&svRun.idx===idx) svRun.clock.setBpm(svBpm(idx));
}
function svToggleSlow(idx){
  svSlow=!svSlow;
  document.querySelectorAll(".sv-slow").forEach(b=>{b.classList.toggle("on",svSlow);b.setAttribute("aria-pressed",String(svSlow));b.textContent="Slow: "+(svSlow?"on":"off");});
  PATTERNS.forEach((p,i)=>svBpmText(i));   /* the speed shown says what plays: "70 → 35" */
  if(svRun) svRun.clock.setBpm(svBpm(svRun.idx));
}
/* Step: one step of the pattern per tap, misses included (the pick swings past the strings
   without a sound, as the hand does), at the slow speed; the sound comes 0.15 s after the tap
   so the pick can be seen swinging in */
/* Step sounds go through their own output, so Play, another pattern or a song's play button can
   silence strokes still queued (svStepCancel); the timers that light their steps go with them */
let svStepOut=null, svStepTimers=[], svStepEnd=0;
function svStepCancel(){
  svStepTimers.forEach(clearTimeout); svStepTimers=[]; svStepEnd=0;
  if(svStepOut){ const g=svStepOut, r=g.context.currentTime; g.gain.cancelScheduledValues(r); g.gain.setValueAtTime(g.gain.value,r); g.gain.linearRampToValueAtTime(0,r+0.01); setTimeout(()=>{ try{g.disconnect();}catch(e){} },100); svStepOut=null; }
}
function svStep(idx){
  svFollowStop();
  seqStop();   /* stops a playing pattern or a song's play button */
  ensureAudio(); const view=svPanel(idx); const p=PATTERNS[idx];
  const spt=60/(patTempo[idx]/2)/2, n=svStepAt[idx]||0, d=p.steps[n%8];
  /* a quick second tap waits until the stroke before it has come to rest past the strings */
  const t=Math.max(ctx.currentTime+0.15,svStepEnd+0.15); svStepEnd=t+spt*0.5;
  const wait=Math.max(0,(t-ctx.currentTime)*1000);
  if(!svStepOut){ svStepOut=ctx.createGain(); svStepOut.connect(master); }
  const keep=master; master=svStepOut;   /* core.js sounds play into master */
  try{ if(d==="D")strum(selectedStrumChord,"down",t); else if(d==="U")strum(selectedStrumChord,"up",t,0.85); else if(d==="x")chuck(t); } finally { master=keep; }
  if(view) view.once(t,n,spt,0.15);
  svStepTimers.push(setTimeout(()=>{ if(!svRun) svHit(idx,n%8); },wait));   /* the step lights when it sounds */
  clearTimeout(svStep._h);
  svStep._h=setTimeout(()=>{ if(!svRun) svHit(idx,-1); },wait+Math.max(600,spt*1000)); svStepTimers.push(svStep._h);
  svStepAt[idx]=(n+1)%8;
}
document.addEventListener("visibilitychange",()=>{ if(document.hidden&&svRun) seqStop(); if(document.hidden) svFollowStop(); });
/* F12, hands-free Step: "Follow my strum" listens (js/hear.js) and moves the picture one
   strum on each time it hears the player strum, showing the misses before it on the way;
   it makes no sound itself, so it never hears itself. Stops on Play, Step, another pattern,
   leaving the tab or the app. */
let svFollow=null, svFollowBusy=false, svFollowGen=0;
async function svFollowToggle(idx){
  if(svFollow||svFollowBusy){ svFollowStop(); return; }
  const my=++svFollowGen;
  if(typeof LGMic==="undefined"||typeof LGHear==="undefined") return;
  seqStop(); svStepCancel(); ensureAudio();
  svFollowBusy=true; let ok=false;
  try{ ok=await LGMic.ask({title:"Let the picture follow your strum",text:"It listens for your strums and moves the strum picture on each time, so you don't need to tap Step."}); }finally{ svFollowBusy=false; }
  if(my!==svFollowGen) return;
  if(!ok){ if(typeof toast==="function") toast("Follow needs the microphone. Tap Step instead"); return; }
  const view=svPanel(idx); if(!view) return;
  svFollowBusy=true;
  try{ const lis=await LGHear.listen(f=>{ if(f.onset) svFollowStrum(idx); },{onEnd:()=>{ svFollow=null; svFollowButtons(); }});
    svFollowBusy=false;
    if(my!==svFollowGen||document.hidden||!document.getElementById("t-strum").classList.contains("active")||svViewIdx!==idx){ lis.stop(); return; }
    svFollow={idx,lis}; }
  catch(e){ svFollowBusy=false; if(window.LGOps&&LGOps.logError) try{LGOps.logError("strum follow",e)}catch(_){} if(typeof toast==="function") toast("The microphone didn't start"); }
  svFollowButtons();
}
function svFollowStop(){ svFollowGen++; svFollowBusy=false; if(svFollow){ try{ svFollow.lis.stop(); }catch(_){} svFollow=null; } svFollowButtons(); }
function svFollowButtons(){ document.querySelectorAll(".sv-follow").forEach(b=>{ const on=!!svFollow; b.classList.toggle("on",on); b.setAttribute("aria-pressed",String(on)); b.textContent=on?"Following: stop":"Follow my strum"; }); }
function svFollowStrum(idx){
  if(!svView||svViewIdx!==idx) return;
  const p=PATTERNS[idx]; let n=svStepAt[idx]||0, k=0; const t0=ctx.currentTime+0.02, quick=0.09;
  while(p.steps[n%8]==="-"&&k<8){ svView.once(t0+k*quick,n,quick,0.04); n=(n+1)%8; k++; }   /* the misses, quickly */
  svView.once(t0+k*quick,n,0.25,0.04); svHit(idx,n%8);
  svStepAt[idx]=(n+1)%8;
}
(function(){ const sec=document.getElementById("t-strum"); if(!sec||typeof MutationObserver==="undefined") return;
  new MutationObserver(()=>{ if(!sec.classList.contains("active")) svFollowStop(); }).observe(sec,{attributes:true,attributeFilter:["class"]}); })();
function goPattern(id){
  switchTab("strum");
  const elp=document.getElementById("pat-"+id);
  if(elp){elp.scrollIntoView({behavior:"smooth",block:"center"});elp.style.transition="box-shadow .3s";elp.style.boxShadow="0 0 0 2px var(--red)";setTimeout(()=>elp.style.boxShadow="",1200);}
}
