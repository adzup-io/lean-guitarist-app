/* ============ STUCK-POINT FEEDBACK LOOP: THE APP'S PART (S2) ============
   docs/003-stuck-feedback-loop.md, section 4 (the events) and decision 11 (the "Usage data" switch).
   - The new events, each sent through LGActivity.track (js/activity.js keeps the list of
     properties each may carry and cleans every event before it leaves the phone):
     screen_opened / screen_left, lesson_paused / lesson_left (one-line calls in js/lessons.js),
     exercise_retried, drill_done, chord_check_done, routine_stopped, song_stopped.
   - The "Usage data" switch on the Account sheet: on to start; off stops PostHog for this player
     (no events, no recordings) and, through player_settings.usage_data, the question emails.
   Their state (dr, cc, rt, pa, LGLadder) is read by its bare name: a top-level let or const in
   another script is shared by every script but is not a property of window.
   The other features are wrapped from here, so their files stay as they are. Loaded after
   activity.js and every feature it wraps. Nothing here changes what a player sees except the
   switch and its one line. */
(function(){
  "use strict";
  function t(name,p){ try{ if(window.LGActivity) LGActivity.track(name,p); }catch(_){} }
  function wrap(name,before,after){
    const f=window[name]; if(typeof f!=="function") return;
    window[name]=function(){ let b; try{ if(before) b=before(arguments); }catch(_){}
      const r=f.apply(this,arguments); try{ if(after) after(r,arguments,b); }catch(_){} return r; };
  }

  /* ---- screens: which screen, and how long the player stayed ---- */
  let scr=null, scrAt=0;
  function left(){ if(scr){ t("screen_left",{screen:scr, seconds:Math.round((Date.now()-scrAt)/1000)}); scr=null; } }
  function opened(id){ if(!id || id===scr) return; left(); scr=String(id); scrAt=Date.now(); t("screen_opened",{screen:scr}); }
  wrap("switchTab",null,(r,a)=>opened(a[0]));
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="hidden") left();
    else { const a=document.querySelector(".tab.active"); if(a && a.id) opened(a.id.replace(/^t-/,"")); }
  });
  window.addEventListener("pagehide",left);
  function first(){ const a=document.querySelector(".tab.active"); if(a && a.id) opened(a.id.replace(/^t-/,"")); }

  /* ---- the tempo ladder: "Not yet, play it again" at the same tempo ---- */
  wrap("fmNotYet",()=>{ const c=typeof LGLadder!=="undefined"&&LGLadder.current&&LGLadder.current(); return c?{lesson:c.lesson, exercise:c.ex, target:c.t}:null; },
    (r,a,b)=>{ const c=typeof LGLadder!=="undefined"&&LGLadder.current&&LGLadder.current(); if(b && c) t("exercise_retried",{lesson:b.lesson, exercise:b.exercise, tempo:c.bpm, target:b.target}); });

  /* ---- the 1-minute chord change drill ---- */
  wrap("drFinish",null,()=>{ const d=typeof dr!=="undefined"?dr:null; if(d && d.result && d.phase==="done") t("drill_done",{pair:d.pair, changes:d.result.n, best_before:d.result.prevBest}); });

  /* ---- the chord check: which strings rang, which were muted or wrong, the finger it names ---- */
  wrap("ccSave",null,()=>{
    const c=typeof cc!=="undefined"?cc:null, sh=typeof ccShape==="function"?ccShape():null; if(!c || !sh) return;
    const played=sh.frets.map((f,s)=>f==null?null:s).filter(s=>s!=null);
    const by=k=>played.filter(s=>c.res[s]&&c.res[s].result===k);
    const muted=by("muted"), wrong=by("wrong"), name=s=>typeof ccStringName==="function"?ccStringName(s):String(s);
    const bad=muted.concat(wrong).filter(s=>sh.frets[s]>0)[0];
    const finger=bad!=null && typeof CC_FINGERS!=="undefined" ? (CC_FINGERS[sh.fingers[bad]]||null) : null;
    t("chord_check_done",{chord:c.chord, strings:played.length, rings:by("rings").length,
      muted:muted.map(name).join(" "), wrong:wrong.map(name).join(" "), finger});
  });

  /* ---- the 10-minute routine closed before it was done ---- */
  const RT_NAME={tune:"tune", change:"changes", strum:"strum", song:"song"};
  wrap("rtClose",()=>{
    const r=typeof rt!=="undefined"?rt:null; if(!r || r.done || typeof rtState!=="function" || typeof RT_STEPS==="undefined") return null;
    const s=rtState(r,Date.now()), secs=s.counted.reduce((a,b)=>a+b,0)+(r.prior||0);
    return {step:RT_NAME[RT_STEPS[s.step].id]||RT_STEPS[s.step].id, seconds:secs};
  },(r,a,b)=>{ if(b) t("routine_stopped",b); });

  /* ---- a song stopped while playing along: which song, which part of the song map, what tempo ---- */
  wrap("paStop",()=>{
    const p=typeof pa!=="undefined"?pa:null; if(!p || !p.playing || !p.song) return null;
    const nw=document.getElementById("smNow");
    return {song:typeof songKey==="function"?songKey(p.song):p.song.title, part:(nw&&nw.textContent)||null, tempo:p.bpm};
  },(r,a,b)=>{ if(b) t("song_stopped",b); });

  /* ---- the "Usage data" switch on the Account sheet ---- */
  const LINE="Lets us see how you use the app and, now and then, email you one question when you seem stuck. No name or email is sent. Turn it off and we stop both.";
  function signedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
  function on(){ return !window.LGActivity || LGActivity.usageOn(); }
  function html(){
    return '<div class="ud-row" id="udRow"><label class="ud-switch"><input type="checkbox" id="udBox"'+(on()?" checked":"")+
      ' onchange="udToggle(this.checked)"><span>Usage data</span></label>'+
      '<p class="ud-line">'+LINE+' <a href="https://leanguitarist.com/privacy-policy" target="_blank" rel="noopener">Privacy policy</a></p></div>';
  }
  function draw(){
    const g=document.getElementById("loginGate"); if(!g || g.dataset.screen!=="account" || document.getElementById("udRow")) return;
    const b=g.querySelector(".fc-acct")||g.querySelector(".sibtn"); if(!b) return;
    b.insertAdjacentHTML("beforebegin",html());
  }
  wrap("showSignin",null,(r,a)=>{ if(a[0]==="account") draw(); });

  /* Saved to player_settings.usage_data (docs/sql/008-stuck-usage-data.sql), so the question
     emails (S4) stop too. A save that fails is tried again at the next sign-in. */
  const PEND="lg_usage_pending";
  async function push(){
    if(!signedIn()) return;
    let want=null; try{ want=localStorage.getItem(PEND); }catch(_){}
    if(want===null) return;
    try{
      const {error}=await sb.from("player_settings").upsert({user_id:sbUser.id, usage_data:want==="1"},{onConflict:"user_id"});
      if(error) throw error;
      try{ localStorage.removeItem(PEND); }catch(_){}
    }catch(e){ try{ if(window.LGOps) LGOps.logError("usage data: save",e); }catch(_){} }
  }
  async function pull(){
    if(!signedIn()) return;
    let pend=null; try{ pend=localStorage.getItem(PEND); }catch(_){}
    if(pend!==null) return push();
    try{
      const {data,error}=await sb.from("player_settings").select("usage_data").eq("user_id",sbUser.id).maybeSingle();
      if(error) throw error;
      if(data && typeof data.usage_data==="boolean" && data.usage_data!==on() && window.LGActivity) LGActivity.setUsage(data.usage_data);
      const box=document.getElementById("udBox"); if(box) box.checked=on();
    }catch(e){ try{ if(window.LGOps) LGOps.logError("usage data: read",e); }catch(_){} }
  }
  window.udToggle=function(v){
    if(window.LGActivity) LGActivity.setUsage(!!v);
    try{ localStorage.setItem(PEND,v?"1":"0"); }catch(_){}
    push();
    if(typeof toast==="function") toast(v?"Usage data on":"Usage data off");
  };
  wrap("startSession",null,r=>{ if(r && typeof r.then==="function") r.then(x=>{ if(x && x.status==="ok") pull(); }).catch(()=>{}); });

  function boot(){ first(); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",boot); else setTimeout(boot,0);

  window.LGUsage={_html:html, _opened:opened, _left:left, pull, push};
})();
