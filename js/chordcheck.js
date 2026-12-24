/* F12: the chord check (the t-check tab, from Tools). The player holds a chord and picks
   each string, thickest first; the app hears each one and marks it: rings, muted (a
   finger touching it, or not pressed hard enough), or a wrong note. Then it says what to
   fix, with the finger most likely to blame. Hands-free: one press of Start, then it
   follows the picks by itself, and a new pick after a result starts the check again.

   Listening is js/hear.js (stringCheck) through js/mic.js; nothing is recorded or sent.
   A finished check is saved as a measurement (js/drill.js msAdd, kind "chordcheck",
   label the chord, numbers {strings, rings, muted, wrong, missed}) and its minutes count
   as practice (plAdd "drill"). Loaded after chordlib.js, hear.js and drill.js. */
const CC_KEY="lg_cc_chord", CC_MAIN=["G","C","D","Em"];
const CC_FINGERS=["","index finger","middle finger","ring finger","little finger"];
const cc={chord:(function(){ const c=LS.get(CC_KEY,"G"); return typeof c==="string"&&c.length<8?c:"G"; })(),
  phase:"ready", /* ready, listen, done, nomic */
  lis:null, chk:null, res:{}, doneAt:0, starting:false, startedAt:0, lvl:-90, lastPick:0, gen:0};
const $cc=id=>document.getElementById(id);

function ccShape(){ return typeof chordShape==="function"?chordShape(cc.chord):null; }
function ccStringName(s){ return LGHear.STRING_NAMES[s]; }
function ccNote(s,f){ return LGHear.NOTE_NAMES[(LGHear.OPEN_MIDI[s]+f)%12]; }

/* Opens the check, optionally on a chord (from the chord library or a lesson). */
function ccOpen(name){ if(name) ccPick(name); switchTab("check"); ccRender(); }
function ccPick(name){
  if(!chordShape(name)||cc.starting) return;
  const wasOn=!!cc.lis; cc.chord=name; LS.set(CC_KEY,name); cc.res={};
  if(wasOn){ ccArm(); cc.phase="listen"; } else cc.phase="ready";
  ccRender();
}
async function ccStart(){
  if(cc.starting||cc.lis) return;
  if(typeof LGMic==="undefined"||typeof LGHear==="undefined"){ cc.phase="nomic"; ccRender(); return; }
  if(typeof seqStop==="function") seqStop();
  ensureAudio();
  cc.starting=true; const my=++cc.gen; let ok=false, lis=null;
  try{
    ok=await LGMic.ask({title:"Let the app hear each string",text:"The chord check listens as you pick each string of the chord, and tells you which strings ring and which are muted."});
    if(my!==cc.gen) return;
    if(!ok){ cc.phase="nomic"; ccRender(); return; }
    if(!$cc("t-check")||!$cc("t-check").classList.contains("active")) return;
    try{ lis=await LGHear.listen(ccFrame,{onEnd:()=>{ if(cc.lis!==lis) return; cc.lis=null; ccLogTime(); if(cc.phase!=="done") cc.phase="ready"; ccRender(); }}); }
    catch(e){ if(window.LGOps&&LGOps.logError) try{LGOps.logError("chord check: microphone",e)}catch(_){} if(my===cc.gen){ cc.phase="nomic"; ccRender(); } return; }
    /* stopped, or the tab left, while the microphone was opening: close it */
    if(my!==cc.gen||!$cc("t-check").classList.contains("active")){ try{ lis.stop(); }catch(_){} return; }
    cc.lis=lis;
  } finally { if(my===cc.gen) cc.starting=false; }
  if(typeof notePractised==="function") notePractised();
  cc.startedAt=Date.now(); ccArm(); cc.phase="listen"; ccRender();
}
function ccArm(){
  const sh=ccShape(); if(!sh||!cc.lis) return;
  cc.chk=LGHear.stringCheck({frets:sh.frets,binHz:cc.lis.ear.binHz}); cc.res={};
}
function ccStop(quiet){
  cc.gen++; cc.starting=false;
  if(cc.lis){ try{ cc.lis.stop(); }catch(_){} cc.lis=null; }
  ccLogTime(); cc.chk=null; cc.recent=[];
  if(cc.phase==="listen"||cc.phase==="done"){ cc.phase="ready"; cc.res={}; }
  if(!quiet) ccRender();
}
function ccLogTime(){
  if(!cc.startedAt) return; const secs=Math.round((Date.now()-cc.startedAt)/1000); cc.startedAt=0;
  if(secs>=1&&typeof plAdd==="function") plAdd("drill",Math.min(secs,3600),null);
}

function ccFrame(f){
  cc.lvl=f.level;
  /* a noisy room (talk, music, a TV): many sounds that are not picks. Say so: the check is
     only reliable in a quiet room (tested: docs/001-app-next-version-prd.md, F12 notes) */
  if(f.onset){ cc.ons=(cc.ons||[]).filter(t=>t>f.t-6); cc.ons.push(f.t); }
  const noisy=(cc.ons||[]).filter(t=>t>f.t-6).length>=9 && Date.now()-cc.lastPick>3000;
  if(noisy!==!!cc.noisy){ cc.noisy=noisy; const n=$cc("ccNoisy"); if(n) n.hidden=!noisy; }
  const m=$cc("ccLevel"); if(m) m.style.width=Math.max(0,Math.min(100,(f.level+66)*2))+"%";
  if(!cc.chk) return;
  /* after a result, a new pick (2 seconds on) starts the check again: no tap needed */
  if(cc.phase==="done"){
    if(f.onset && Date.now()-cc.doneAt>2000){ ccArm(); cc.chk.prime(cc.recent); cc.phase="listen"; ccRender(); }
    else { ccKeep(f); return; }
  }
  ccKeep(f);
  cc.chk.feed(f).forEach(e=>{
    if(e.type==="string"){ cc.res[e.string]=e; cc.lastPick=Date.now(); ccRenderRows(); }
    if(e.type==="done"){ cc.phase="done"; cc.doneAt=Date.now(); ccSave(); ccRender(); try{ if(typeof beep==="function") beep(); }catch(_){} }
  });
}
/* the last few frames, so a check restarted by a pick knows what came before it */
function ccKeep(f){ if(f.onset) return; (cc.recent=cc.recent||[]).push({t:f.t,spec:f.spec}); if(cc.recent.length>6) cc.recent.shift(); }
function ccSave(){
  const sh=ccShape(); if(!sh) return;
  const played=sh.frets.map((f,s)=>f==null?null:s).filter(s=>s!=null), by=k=>played.filter(s=>cc.res[s]&&cc.res[s].result===k).map(ccStringName);
  if(typeof msAdd==="function") msAdd("chordcheck",cc.chord,{strings:played.length,rings:by("rings").length,muted:by("muted"),wrong:by("wrong"),missed:by("skipped")},null);
}

/* What to fix, for each string that did not ring: the finger most likely to blame. */
function ccTips(){
  const sh=ccShape(); if(!sh) return [];
  const out=[];
  sh.frets.forEach((f,s)=>{
    const r=cc.res[s]; if(f==null||!r||r.result==="rings") return;
    const name=ccStringName(s);
    if(r.result==="skipped"){ out.push(`The ${name} string: not heard. Pick it on its own and let it ring.`); return; }
    if(r.result==="wrong"){
      out.push(f>0?`The ${name} string sounded like ${r.heard}, not ${ccNote(s,f)}. Check your ${CC_FINGERS[sh.fingers[s]]||"finger"} is on fret ${f}.`
                  :`The ${name} string sounded like ${r.heard}, not ${ccNote(s,0)}. It may be out of tune: check it with the tuner.`);
      return;
    }
    /* muted: its own finger not pressing, or a finger from a string beside it leaning on it */
    const lean=[s-1,s+1].filter(n=>n>=0&&n<6&&sh.frets[n]>0&&sh.fingers[n]).map(n=>`your ${CC_FINGERS[sh.fingers[n]]} on the ${ccStringName(n)} string`);
    if(f>0) out.push(`The ${name} string is muted. Press it with the tip of your ${CC_FINGERS[sh.fingers[s]]||"finger"}, just behind fret ${f}${lean.length?`, and keep ${lean.join(" and ")} off it`:""}.`);
    else out.push(`The ${name} string is muted. ${lean.length?`Arch ${lean.join(" and ")} so only the fingertip touches its own string`:"Keep your fingers off it"}: this string rings open.`);
  });
  return out;
}

const CC_LABEL={rings:"Rings",muted:"Muted",wrong:"Wrong note",skipped:"Not heard"};
function ccRows(){
  const sh=ccShape(); if(!sh) return "";
  const next=cc.chk&&cc.phase==="listen"?cc.chk.next:null;
  return [0,1,2,3,4,5].map(s=>{
    const f=sh.frets[s], r=cc.res[s];
    if(f==null) return `<li class="cc-row off"><span class="cc-s">${ccStringName(s)}</span><span class="cc-n">&ndash;</span><span class="cc-st">Not played</span></li>`;
    const cls=r?r.result:next===s?"next":"wait";
    const st=r?(CC_LABEL[r.result]+(r.result==="wrong"&&r.heard?`: ${r.heard}`:"")):next===s?"Pick it now":"&nbsp;";
    return `<li class="cc-row ${cls}" id="ccRow${s}"><span class="cc-s">${ccStringName(s)}</span><span class="cc-n">${ccNote(s,f)}${f?` <small>fret ${f}</small>`:" <small>open</small>"}</span><span class="cc-st">${st}</span></li>`;
  }).join("");
}
function ccRenderRows(){ const ul=$cc("ccRows"); if(ul) ul.innerHTML=ccRows(); const h=$cc("ccNow"); if(h) h.textContent=ccNowText(); }
function ccNowText(){
  if(cc.phase==="listen"&&cc.chk&&cc.chk.next!=null) return `Hold ${cc.chord}. Pick the ${ccStringName(cc.chk.next)} string and let it ring.`;
  if(cc.phase==="done") return "Pick the thickest string again to check again.";
  return "";
}

function ccRender(){
  const box=$cc("checkBox"); if(!box) return;
  const sh=ccShape(), listening=!!cc.lis;
  const more=(typeof CHORD_LIB_NEXT!=="undefined"?CHORD_LIB_NEXT:[]).filter(c=>CC_MAIN.indexOf(c)<0);
  let main;
  if(cc.phase==="nomic") main=`<div class="card cc-card"><p>The chord check needs the microphone to hear each string. No sound is recorded or sent: your phone works out the notes itself.</p>
      <div class="f6-row"><button class="btn" id="ccTry" onclick="ccStart()">Allow the microphone</button>${typeof hearChord==="function"?`<button class="btn ghost" id="ccHear" onclick="hearChord('${cc.chord}')">Hear how ${cc.chord} sounds</button>`:""}</div></div>`;
  else if(cc.phase==="done"){
    const tips=ccTips(), played=sh.frets.filter(f=>f!=null).length, ok=sh.frets.filter((f,s)=>f!=null&&cc.res[s]&&cc.res[s].result==="rings").length;
    main=`<div class="card cc-card cc-result" id="ccResult"><div class="k">${cc.chord} &middot; string by string</div>
      <div class="f6-big">${ok}<small> of ${played}</small></div><p>${ok===played?`<b class="f6-good">Every string rings.</b> A clean ${cc.chord}.`:"strings ring clearly."}</p>
      ${tips.length?`<ul class="cc-tips">${tips.map(t=>`<li>${t}</li>`).join("")}</ul>`:""}
      <p class="f6-note" id="ccNow">${ccNowText()}</p>
      <div class="f6-row"><button class="btn ghost" id="ccStop" onclick="ccStop()">Stop listening</button></div></div>`;
  } else main=`<div class="card cc-card">
      <p class="f6-hint" id="ccNow">${listening?ccNowText():`Hold ${cc.chord}, press Start, then pick each string from the thickest to the thinnest, about one a second. The app hears each one and moves on by itself.`}</p>
      ${listening?`<div class="f12-meter" aria-hidden="true"><i id="ccLevel"></i></div><p class="f12-hint cc-noisy" id="ccNoisy" ${cc.noisy?"":"hidden"}>It's noisy here: talking or music can confuse the check. Try a quieter spot.</p>`:""}
      <div class="f6-row">${listening?`<button class="btn ghost" id="ccStop" onclick="ccStop()">Stop listening</button>`:`<button class="btn blue" id="ccStart" onclick="ccStart()">Start the check</button>`}</div></div>`;
  box.innerHTML=`
    <div class="f6-pairs" role="group" aria-label="Pick a chord">${CC_MAIN.map(c=>`<button class="chip ${c===cc.chord?"on red":""}" onclick="ccPick('${c}')">${c}</button>`).join("")}
      <select class="cc-more" id="ccMore" aria-label="More chords" onchange="if(this.value)ccPick(this.value)"><option value="">More chords</option>${more.map(c=>`<option value="${c}" ${c===cc.chord?"selected":""}>${c}</option>`).join("")}</select></div>
    <div class="cc-head">${typeof chordDiagram==="function"?`<div class="f6-dia">${chordDiagram(cc.chord)}<b>${cc.chord}</b></div>`:""}
      <ul class="cc-rows" id="ccRows" aria-live="polite">${ccRows()}</ul></div>
    ${main}
    <p class="f6-note">Beta. It works best in a quiet room with the phone close to the guitar. Sound stays on this device and is never recorded.</p>`;
}

/* Leaving the tab, or the app, stops listening. */
(function(){
  const sec=document.getElementById("t-check"); if(!sec||typeof MutationObserver==="undefined") return;
  new MutationObserver(()=>{ if(!sec.classList.contains("active")){ if(cc.lis||cc.starting) ccStop(true); if(cc.phase!=="nomic") cc.phase="ready"; cc.res={}; ccRender(); } })
    .observe(sec,{attributes:true,attributeFilter:["class"]});
})();
ccRender();
