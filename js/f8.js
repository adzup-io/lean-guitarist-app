/* F8: the live coach (docs/001-app-next-version-prd.md, F8; settled with Cliff on 10, 11 and
   17 Dec 2026). The player strums a pattern to a soft click; the coach listens and, after each
   8-bar round, shows how many of the strums they played landed on the beat.

   - Who: club members and founding members. Everyone else sees the club card.
   - Where: "Coach me" on each pattern of the Strum tab, and on the metronome when a strum-along
     pattern is chosen. Tempo 40 to 160 beats a minute.
   - Sound: the coach's own click is a soft, high tick (4 kHz) that the strum ear ignores, so it
     works on the phone's speaker; headphones are suggested, not needed. The app's strum sounds
     never play while the coach listens.
   - Timing setup, once per way of listening, kept on this device ("lg_f8_lat"): on the speaker
     the app plays 8 clicks and listens to itself; with headphones the player strums along to
     8 clicks. The delay it measures is taken off every strum. "Set up again" redoes it.
   - A run: tap Start, 4 clicks count in, the first strum starts the first round. Each round is
     8 bars; its result shows, and the next round starts on the next strum. The run stops at the
     hands-free time (LGHands) or after 8 seconds without a strum.
   - The judge (js/f8-engine.js): each strum against the nearest strum of the pattern; on the
     beat = within 0.06 seconds. Missed strums show faint and are not counted; extra strums are
     left out; down or up is not judged.
   - "I played it right" keeps the round but leaves it out of the counts.
   - Saved per run (msAdd "strum", numbers.c=1): strums on the beat and played, early, late,
     missed, rounds, pattern, tempo. Coach time counts as practice (plAdd "playalong").
   - Sound is judged on this device only; no sound is kept or sent. */
(function(){
  const MODE_KEY="lg_f8_mode", LAT_KEY="lg_f8_lat", BPM_KEY="lg_f8_bpm";
  const MIN=40, MAX=160, BARS=8, QUIET=8, TOL=0.06, DECIDE=0.22; /* DECIDE: the ear's decision delay (about 0.14 s), with room */
  const CHEERS=["Steady.","Locked in.","Right on the beat.","Nice and even.","That's the groove."];
  const $=id=>document.getElementById(id);
  const get=(k,d)=>{ try{ return (typeof LS!=="undefined")?LS.get(k,d):(JSON.parse(localStorage.getItem(k))??d); }catch(_){ return d; } };
  const put=(k,v)=>{ try{ if(typeof LS!=="undefined") LS.set(k,v); else localStorage.setItem(k,JSON.stringify(v)); }catch(_){} };
  const escH=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  const st={ idx:0, mode:get(MODE_KEY,"spk")==="hp"?"hp":"spk", bpm:clampBpm(get(BPM_KEY,70)), phase:"idle", built:false };
  function clampBpm(n){ n=Math.round(Number(n)); return isFinite(n)?Math.min(MAX,Math.max(MIN,n)):70; }
  const who=()=>{ try{ return (typeof plSignedIn==="function"&&plSignedIn()&&typeof sbUser!=="undefined"&&sbUser)?sbUser.id:null; }catch(_){ return null; } };
  function allowed(){ return typeof LGClub!=="undefined" && (LGClub.isMember() || (LGClub.isFounder && LGClub.isFounder())); }
  function lat(mode){ const a=get(LAT_KEY,{}); const v=a&&a[mode||st.mode]; return typeof v==="number"&&v>=0&&v<0.6?v:null; }
  function setLat(mode,v){ const a={}; ["spk","hp"].forEach(m=>{ const o=lat(m); if(o!=null) a[m]=o; }); a[mode]=Math.round(v*10000)/10000; put(LAT_KEY,a); }

  /* ---------- the microphone tap: every sample, with its frame number ---------- */
  const WORKLET="class T extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(2048);this.n=0;this.f=0;}"+
    "process(i){const c=i[0]&&i[0][0];if(!c)return true;if(this.n===0)this.f=currentFrame;this.b.set(c,this.n);this.n+=c.length;"+
    "if(this.n>=1024){this.port.postMessage({f:this.f,x:this.b.slice(0,this.n)});this.n=0;}return true;}}"+
    "registerProcessor('lg-coach-tap',T);";
  let input=null, tap=null, sink=null, listener=null, loadedCtx=null;
  async function openTap(){
    input=await LGMic.open({fftSize:2048,onEnd:r=>{ input=null; stopRun(r==="hidden"?"":"The microphone stopped, so the coach stopped."); }});
    const c=input.ctx;
    sink=c.createGain(); sink.gain.value=0; sink.connect(c.destination);   /* silent: keeps the tap running */
    if(c.audioWorklet && window.AudioWorkletNode){
      if(loadedCtx!==c){ const url=URL.createObjectURL(new Blob([WORKLET],{type:"text/javascript"})); try{ await c.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); } loadedCtx=c; }
      tap=new AudioWorkletNode(c,"lg-coach-tap",{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:"explicit"});
      tap.port.onmessage=e=>{ if(listener) listener(e.data.x,e.data.f); };
    } else {
      /* older browsers: the frame number is estimated; the timing setup measures the same path, so it cancels out */
      tap=c.createScriptProcessor(1024,1,1);
      tap.onaudioprocess=e=>{ if(!listener) return; const x=new Float32Array(e.inputBuffer.getChannelData(0)); listener(x,Math.round(e.playbackTime*c.sampleRate)); };
    }
    input._src.connect(tap); tap.connect(sink);
    return input;
  }
  function closeTap(){
    listener=null;
    try{ if(tap){ if(input&&input._src) input._src.disconnect(tap); tap.disconnect(); if(tap.port) tap.port.onmessage=null; } }catch(_){}
    try{ if(sink) sink.disconnect(); }catch(_){}
    tap=null; sink=null;
    if(input){ const i=input; input=null; i.close(); }
  }

  /* ---------- the coach's click: a soft high tick the strum ear leaves out ---------- */
  function tick(time,accent,dest,loud){
    const c=dest.context, o=c.createOscillator(), g=c.createGain();
    o.type="sine"; o.frequency.value=LGCoach.CLICK_HZ;
    const v=loud?0.5:(accent?0.2:0.13);
    g.gain.setValueAtTime(0,time); g.gain.linearRampToValueAtTime(v,time+0.002); g.gain.exponentialRampToValueAtTime(0.0005,time+0.035);
    o.connect(g).connect(dest); o.start(time); o.stop(time+0.045);
  }

  /* ---------- the sheet ---------- */
  function build(){
    if(st.built) return; st.built=true;
    const m=document.createElement("div");
    m.id="coachModal"; m.className="modal f8-coach";
    m.setAttribute("role","dialog"); m.setAttribute("aria-modal","true"); m.setAttribute("aria-labelledby","coachTitle");
    m.innerHTML='<div class="sheet"><div class="f5-head"><div><div class="k">Your timing</div><h3 id="coachTitle">Live coach</h3></div>'+
      '<button class="iconbtn" aria-label="Close the live coach" onclick="closeCoach()">&#10005;</button></div><div id="coachBody"></div></div>';
    document.body.appendChild(m);
    m.addEventListener("click",e=>{ if(e.target===m) closeCoach(); });
    document.addEventListener("keydown",e=>{ if(e.key==="Escape"&&m.classList.contains("show")) closeCoach(); });
  }
  function render(){
    const b=$("coachBody"); if(!b) return;
    if(!allowed()){
      b.innerHTML='<p class="f8-lead">The live coach listens while you strum a pattern and shows which strums land on the beat. It comes with the Lean Guitarist Club.</p>'+
        (typeof clubCard==="function"?clubCard({title:"Get the live coach in the club"}):"");
      return;
    }
    const busy=st.phase!=="idle";
    b.innerHTML=
      '<div class="f5-label">Pattern</div><div class="chips f5-chips" id="f8Pat">'+
        PATTERNS.map((p,i)=>'<button class="chip '+(i===st.idx?"on":"")+'" data-i="'+i+'" '+(busy?"disabled":"")+'>'+escH(p.name.replace(/^The /,""))+'</button>').join("")+'</div>'+
      '<div class="f8-steps" aria-label="The pattern, in eighths">'+PATTERNS[st.idx].steps.map((s,k)=>'<span class="'+(s==="-"?"rest":"")+'"><b>'+(s==="-"?"&middot;":s)+'</b><i>'+(k%2?"&amp;":(k/2+1))+'</i></span>').join("")+'</div>'+
      '<div class="f5-bpm f8-bpm"><button class="f5-step" id="f8Minus" aria-label="Slower" '+(busy?"disabled":"")+'>&minus;</button>'+
        '<div><div class="f5-big" id="f8Bpm" aria-live="polite">'+st.bpm+'</div><div class="f5-unit">beats a minute</div></div>'+
        '<button class="f5-step" id="f8Plus" aria-label="Faster" '+(busy?"disabled":"")+'>+</button></div>'+
      '<input type="range" class="f5-slider" id="f8Slider" min="'+MIN+'" max="'+MAX+'" step="1" value="'+st.bpm+'" aria-label="Tempo, beats a minute" '+(busy?"disabled":"")+'>'+
      '<div class="f5-label">Listening on</div><div class="chips f5-chips" id="f8Mode">'+
        '<button class="chip '+(st.mode==="spk"?"on":"")+'" data-m="spk" '+(busy?"disabled":"")+'>Phone speaker</button>'+
        '<button class="chip '+(st.mode==="hp"?"on":"")+'" data-m="hp" '+(busy?"disabled":"")+'>Headphones</button></div>'+
      '<p class="f8-note">Headphones give the steadiest result. On the speaker the coach plays a soft, high click and leaves it out when it listens.</p>'+
      '<div class="f8-beats" id="f8Beats" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'+
      '<div class="f8-status" id="f8Status" role="status" aria-live="polite">'+escH(st.msg||"")+'</div>'+
      '<div class="f8-cheer" id="f8Cheer" aria-live="polite"></div>'+
      '<div id="f8Result"></div>'+
      '<button class="btn f8-go" id="f8Go">'+(busy?"Stop":"Start")+'</button>'+
      (typeof LGHands!=="undefined"?LGHands.row("f8StopAfter"):"")+
      '<div class="f8-setup">'+(lat()!=null?'Timing set up for '+(st.mode==="hp"?"headphones":"the speaker")+'. ':'')+
        '<button type="button" class="miclink" id="f8Redo" '+(busy?"disabled":"")+'>'+(lat()!=null?"Set up again":"Set up the timing")+'</button></div>'+
      '<p class="f8-small">The sound is judged on this phone and is never kept or sent. Only your counts, tempo and pattern are saved, to your account.</p>';
    b.querySelectorAll("#f8Pat .chip").forEach(x=>x.onclick=()=>{ st.idx=+x.dataset.i; st.msg=""; render(); });
    b.querySelectorAll("#f8Mode .chip").forEach(x=>x.onclick=()=>{ st.mode=x.dataset.m; put(MODE_KEY,st.mode); st.msg=""; render(); });
    const setBpm=n=>{ st.bpm=clampBpm(n); put(BPM_KEY,st.bpm); $("f8Bpm").textContent=st.bpm; $("f8Slider").value=st.bpm; };
    $("f8Minus").onclick=()=>setBpm(st.bpm-1); $("f8Plus").onclick=()=>setBpm(st.bpm+1);
    $("f8Slider").oninput=e=>setBpm(e.target.value);
    $("f8Go").onclick=()=>{ st.phase==="idle"?startRun():stopRun(""); };
    $("f8Redo").onclick=()=>startSetup(false);
    if(run&&run.rounds.length) showResult(run.rounds[run.rounds.length-1]);
  }
  function say(msg){ st.msg=msg; const el=$("f8Status"); if(el) el.textContent=msg; }
  function cheer(msg){ const el=$("f8Cheer"); if(!el) return; el.textContent=msg; clearTimeout(cheer.h); cheer.h=setTimeout(()=>{ el.textContent=""; },2500); }
  function beatDot(beat){ const d=document.querySelectorAll("#f8Beats i"); d.forEach((el,i)=>el.classList.toggle("on",i===beat)); }

  /* ---------- the timing setup ---------- */
  let setup=null;
  let micOpening=null;   /* one opening at a time: a second Start waits for the first instead of opening another */
  function ensureMic(){
    if(input) return Promise.resolve(true);
    if(!micOpening) micOpening=openMic().finally(()=>{ micOpening=null; });
    return micOpening;
  }
  async function openMic(){
    const ok=await LGMic.ask({title:"Let the coach hear your strums",text:"The live coach listens to your strumming and shows which strums land on the beat. The sound stays on this phone; only your counts, tempo and pattern are saved, to your account."});
    if(!ok) return false;
    try{ await openTap(); return true; }
    catch(e){ if(e&&e.name!=="AbortError") say("The microphone didn't start. Close other apps that use it, then try again."); closeTap(); return false; }
  }
  async function startSetup(thenRun){
    if(st.phase!=="idle") return;
    st.phase="setup"; flushRun(); run=null; clearResult(); render();
    const gen=++runGen;
    if(!(await ensureMic())){ if(gen===runGen){ st.phase="idle"; render(); } return; }
    if(gen!==runGen) return;
    if(st.phase!=="setup"){ closeTap(); return; }
    const hp=st.mode==="hp", c=input.ctx, sr=input.sampleRate;
    say(hp?"Timing setup: 2 clicks to get ready, then strum once on each of the next 8.":"Timing setup: keep the room quiet. The app plays 10 clicks and listens to the last 8.");
    const ear=hp?LGCoach.strumEar(sr):LGCoach.clickEar(sr), heard=[];
    listener=(x,f)=>{ ear.push(x,f).forEach(e=>heard.push(e.t)); };
    const clock=LGClock.create({bpm:hp?80:100,beatsPerBar:4,subdivision:1,onSchedule(t){ if(t.index>=10) return; tick(t.time,t.beat===0,clock.output,!hp); }});
    const t0=clock.start(), spb=60/clock.bpm;
    const times=[]; for(let i=2;i<10;i++) times.push(t0+i*spb);   /* two clicks to settle, then 8 measured */
    const cur={clock}; setup=cur;
    const done=t0+10*spb+0.8;
    await new Promise(r=>{ cur.end=r; cur.h=setInterval(()=>{ if(setup!==cur||c.currentTime>=done){ clearInterval(cur.h); r(); } },100); });
    if(setup!==cur) return;                       /* stopped: stopRun already released the clock and microphone */
    clock.stop(); listener=null; setup=null;
    const offs=times.map(T=>{ let best=null; heard.forEach(t=>{ const d=t-T; if(d>-0.05&&d<0.6&&(best==null||Math.abs(d)<Math.abs(best))) best=d; }); return best; }).filter(v=>v!=null);
    const r=LGCoach.settle(offs,hp?{need:5,within:0.05}:{});
    st.phase="idle";
    if(r.ok){ setLat(st.mode,r.delay); render(); say("Timing set up."); if(thenRun) startRun(); else closeTap(); }
    else { closeTap(); render(); say(hp?"The coach couldn't hear 5 steady strums. Strum once on each click and try again.":"The coach couldn't hear its clicks. Turn the volume up, keep the room quiet, and try again; or use headphones."); }
  }

  /* ---------- a run ---------- */
  let runGen=0;   /* counts Start taps, so a Start that was stopped while the microphone opened cannot carry on */
  let run=null;   /* {t0, spt, idx, bpm, mode, rounds:[...], round, carry:[], last, started, streak, cheerAt, clock, timer} */
  async function startRun(){
    if(st.phase!=="idle") return;
    flushRun(); run=null; clearResult();
    if(lat()==null) return startSetup(true);
    st.phase="count"; render();
    const gen=++runGen;
    if(!(await ensureMic())){ if(gen===runGen){ st.phase="idle"; render(); } return; }
    if(gen!==runGen) return;                           /* a newer Start has taken over */
    if(st.phase!=="count"){ closeTap(); return; }   /* stopped while the microphone was starting */
    const c=input.ctx, sr=input.sampleRate, d=lat();
    /* the ear takes a softer strum where the pattern expects one (within 0.08 s of a strum slot) */
    const ear=LGCoach.strumEar(sr,{expect:t=>{ if(!run) return false; const u=t-d, n=Math.round((u-run.t0)/run.spt);
      return n>=7 && run.pat[((n%8)+8)%8]!=="-" && Math.abs(u-(run.t0+n*run.spt))<0.08; }});
    const pat=PATTERNS[st.idx];
    const clock=LGClock.create({bpm:st.bpm,beatsPerBar:4,subdivision:2,
      onSchedule(t){ if(t.sub===0) tick(t.time,t.downbeat,clock.output,false); },
      onTick(t){ if(t.sub!==0) return; beatDot(t.beat); if(t.bar===0&&run) say("Count in: "+(t.beat+1)); else if(t.bar===1&&t.beat===0&&run&&!run.round) say("Strum when you're ready."); }});
    const t0=clock.start();
    run={t0,spt:60/st.bpm/2,idx:st.idx,pat:pat.steps,name:pat.name,bpm:st.bpm,mode:st.mode,rounds:[],round:null,carry:[],
      last:t0+8*(60/st.bpm/2),started:c.currentTime,wall:performance.now(),streak:0,cheerAt:0,clock,timer:0,saved:false,d,doneTo:-1e9,who:who()};
    listener=(x,f)=>{ ear.push(x,f).forEach(e=>strum(e.t-d)); };
    run.timer=setInterval(()=>step(c),100);
    if(typeof LGHands!=="undefined") LGHands.arm("coach",()=>stopRun("The live coach stopped by itself."),"The live coach stopped");
    st.phase="run"; $("f8Go").textContent="Stop";
    ["f8Minus","f8Plus","f8Slider","f8Redo"].forEach(id=>{ const el=$(id); if(el) el.disabled=true; });
    document.querySelectorAll("#f8Pat .chip,#f8Mode .chip").forEach(el=>el.disabled=true);
  }
  function slotOf(t){ return Math.round((t-run.t0)/run.spt); }
  function strum(t){
    if(!run) return;
    run.last=Math.max(run.last,t);
    const n=slotOf(t);
    if(n<8) return;                                     /* the count-in */
    /* live cheer: a run of strums on the beat of the pattern */
    const k=((n%8)+8)%8, off=t-(run.t0+n*run.spt);
    if(run.pat[k]!=="-"&&Math.abs(off)<=TOL){ run.streak++; const now=performance.now();
      if(run.streak>=6&&now-run.cheerAt>4000){ run.cheerAt=now; run.streak=0; cheer(CHEERS[Math.floor(Math.random()*CHEERS.length)]); } }
    else run.streak=0;
    if(t<run.doneTo) return;                            /* heard after its round was already judged */
    if(!run.round){ startRound(Math.floor(n/8)); }
    if(t>=run.round.end-run.spt/2){ run.carry.push(t); return; }
    run.round.strums.push(t);
  }
  function startRound(bar){
    const end=run.t0+(bar+BARS)*8*run.spt;
    run.round={bar,end,strums:[],n:run.rounds.length+1};
    say("Round "+run.round.n+": 8 bars. Keep going.");
  }
  function step(c){
    if(!run) return;
    const now=c.currentTime;
    /* a strum reaches the coach the measured delay d plus the ear's own wait after it was played */
    if(run.round && now-DECIDE-run.d>run.round.end+run.spt/2){
      run.doneTo=run.round.end-run.spt/2;
      finishRound();
      const carry=run.carry; run.carry=[];
      if(carry.length){ startRound(Math.floor(slotOf(carry[0])/8)); carry.forEach(t=>{ if(t>=run.round.end-run.spt/2) run.carry.push(t); else run.round.strums.push(t); }); }
      else say("Round "+run.rounds.length+" done. The next round starts on your next strum.");
    }
    if(now-Math.max(run.last,run.t0+8*run.spt)>QUIET) stopRun("No strums for 8 seconds, so the coach stopped.");
  }
  function finishRound(){
    const r=run.round; run.round=null;
    const steps=[]; for(let b=0;b<BARS;b++) for(let k=0;k<8;k++) steps.push({t:run.t0+((r.bar+b)*8+k)*run.spt,kind:run.pat[k]});
    const res=LGCoach.judge(steps,r.strums,{tol:TOL,step:run.spt});
    const early=res.marks.filter(m=>m.verdict==="early").length, late=res.marks.filter(m=>m.verdict==="late").length;
    const out={n:r.n,on:res.on,of:res.of,early,late,missed:res.missed.length,extra:res.extra,marks:res.marks,miss:res.missed,x:false};
    run.rounds.push(out); showResult(out);
  }

  function clearResult(){ const el=$("f8Result"); if(el) el.innerHTML=""; }
  /* ---------- the result after each round ---------- */
  const COL={on:"#048c0d",early:"#003c98",late:"#b07a1c"};  /* the app's green and blue, and amber: no red */
  function showResult(r){
    const el=$("f8Result"); if(!el||!run) return;
    const W=320, PAD=14, cw=(W-2*PAD)/8, rowH=7, H=26+BARS*rowH+8, sp=run.spt;
    let svg='<svg class="f8-line" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Your strums on a beat line: each row is a bar; early is left of its mark, late is right">';
    for(let k=0;k<8;k++){ const x=PAD+cw*(k+0.5); svg+='<line x1="'+x+'" y1="18" x2="'+x+'" y2="'+(H-4)+'" stroke="'+(run.pat[k]==="-"?"#efebe5":"#d9d3ca")+'" stroke-width="'+(k%2?1:1.6)+'"/>'+
      '<text x="'+x+'" y="11" text-anchor="middle" font-size="10" fill="#8a8178">'+(k%2?"&amp;":(k/2+1))+'</text>'; }
    const pos=(slot,off)=>{ const k=slot%8, b=Math.floor(slot/8); return [PAD+cw*(k+0.5)+Math.max(-0.5,Math.min(0.5,off/sp))*cw, 22+b*rowH+rowH/2]; };
    r.miss.forEach(s=>{ const p=pos(s,0); svg+='<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1]+'" r="2.6" fill="none" stroke="#cfc8be" stroke-width="1"/>'; });
    r.marks.forEach(m=>{ const p=pos(m.slot,m.off); svg+='<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1]+'" r="3" fill="'+COL[m.verdict]+'"/>'; });
    svg+='</svg>';
    el.innerHTML='<div class="f8-card'+(r.x?" f8-x":"")+'"><div class="f8-k">Round '+r.n+'</div>'+
      '<div class="f8-big">On the beat: '+r.on+' of '+r.of+' strums you played</div>'+
      (r.of?'<div class="f8-sub">'+r.early+' early, '+r.late+' late'+(r.missed?'. '+r.missed+' left out (shown faint, not counted)':'')+'.</div>':'<div class="f8-sub">The coach didn\'t hear strums on the pattern in this round.</div>')+
      svg+'<div class="f8-legend"><span><i style="background:'+COL.early+'"></i>Early</span><span><i style="background:'+COL.on+'"></i>On the beat</span><span><i style="background:'+COL.late+'"></i>Late</span></div>'+
      (run.saved?'':'<button type="button" class="btn ghost f8-right" aria-pressed="'+r.x+'">'+(r.x?"Left out of your counts. Count it again":"I played it right")+'</button>')+
      (r.x?'<div class="f8-sub">This round is kept but left out of your counts.</div>':'')+'</div>';
    const b=el.querySelector(".f8-right"); if(b) b.onclick=()=>{ if(run&&!run.saved){ r.x=!r.x; showResult(r); } };
    if(!r.shown){ r.shown=true; try{ el.scrollIntoView({block:"nearest",behavior:"smooth"}); }catch(_){} }
  }

  function stopRun(msg){
    if(setup){ try{ setup.clock.stop(); }catch(_){} clearInterval(setup.h); const e=setup.end; setup=null; if(e) e(); listener=null; closeTap(); st.phase="idle"; render(); if(msg) say(msg); return; }
    if(!run||run.stopped){ if(st.phase!=="idle"){ st.phase="idle"; closeTap(); render(); } return; }
    run.stopped=true;
    clearInterval(run.timer); try{ run.clock.stop(); }catch(_){}
    if(typeof LGHands!=="undefined") LGHands.disarm("coach");
    listener=null;
    const c=input&&input.ctx;
    if(run.round){ run.carry.forEach(t=>run.round.strums.push(t)); run.carry=[]; }
    if(run.round && run.round.strums.length>=4) finishRound(); else run.round=null;
    run.secs=Math.round((performance.now()-run.wall)/1000);
    closeTap(); st.phase="idle"; beatDot(-1);
    render(); say(msg||(run.rounds.length?"Stopped. Your counts are kept when you close the coach or start again.":"Stopped. Fewer than 4 strums in the round, so nothing was counted."));
  }
  /* saved when the next run starts, the coach closes or the app goes to the background,
     so "I played it right" can still change the last round */
  function flushRun(){
    if(!run||run.saved||!run.stopped) return;
    run.saved=true;
    const last=run.rounds[run.rounds.length-1]; if(last&&$("f8Result")&&$("f8Result").innerHTML) showResult(last);
    if(run.who!==who()) return;                   /* signed out or changed account since the run: not saved to the new one */
    const kept=run.rounds.filter(r=>!r.x), sum=k=>kept.reduce((a,r)=>a+r[k],0);
    if(run.rounds.length && typeof msAdd==="function")
      msAdd("strum",run.name,{c:1,on:sum("on"),of:sum("of"),e:sum("early"),l:sum("late"),m:sum("missed"),r:run.rounds.length,x:run.rounds.length-kept.length,p:PATTERNS[run.idx].id,md:run.mode==="hp"?"h":"s"},run.bpm);
    if(run.secs>=5 && typeof plAdd==="function") plAdd("playalong",run.secs);
    renderTrend();
  }

  /* ---------- your timing over time, on the Strum tab ---------- */
  function renderTrend(){
    const el=$("f8Trend"); if(!el) return;
    if(!allowed()||typeof msView!=="function"){ el.hidden=true; return; }
    const ok=v=>typeof v==="number"&&isFinite(v)&&v>=0&&v<100000;
    const list=msView("strum").filter(e=>e.n&&e.n.c===1&&ok(e.n.on)&&ok(e.n.of)&&e.n.of>0&&e.n.on<=e.n.of).sort((a,b)=>String(a.at).localeCompare(String(b.at))).slice(-20);
    if(!list.length){ el.hidden=true; return; }
    const W=300, H=70, P=6, pts=list.map((e,i)=>[list.length===1?W/2:P+i*(W-2*P)/(list.length-1), H-P-(e.n.on/e.n.of)*(H-2*P)]);
    const last=list[list.length-1];
    el.innerHTML='<h3 style="font-size:17px;margin-bottom:4px">Your timing over time</h3>'+
      '<p class="f8-sub">Strums on the beat, as a share of the strums you played, for your last '+(list.length===1?"run":list.length+" runs")+' with the live coach.</p>'+
      '<svg class="f8-trend" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Your share of strums on the beat, run by run">'+
      '<line x1="0" y1="'+P+'" x2="'+W+'" y2="'+P+'" stroke="#efebe5"/><line x1="0" y1="'+(H-P)+'" x2="'+W+'" y2="'+(H-P)+'" stroke="#efebe5"/>'+
      (pts.length>1?'<polyline points="'+pts.map(p=>p[0].toFixed(1)+","+p[1].toFixed(1)).join(" ")+'" fill="none" stroke="#048c0d" stroke-width="2"/>':'')+
      pts.map(p=>'<circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="3" fill="#048c0d"/>').join("")+'</svg>'+
      '<p class="f8-sub">Last run: '+last.n.on+' of '+last.n.of+' strums on the beat, '+escH(last.l)+(ok(last.t)?', '+Math.round(last.t)+' beats a minute':'')+'.</p>';
    el.hidden=false;
  }

  /* ---------- open and close ---------- */
  window.openCoach=function(idx,opts){
    opts=opts||{};
    build();
    if(typeof idx==="number"&&PATTERNS[idx]) st.idx=idx;
    if(opts.bpm) { st.bpm=clampBpm(opts.bpm); put(BPM_KEY,st.bpm); }
    if(st.phase==="idle"){ st.msg=""; if(run&&run.saved) run=null; }
    /* nothing else plays while the coach listens */
    try{ if(typeof seqStop==="function") seqStop(); }catch(_){}
    try{ if(typeof svFollowStop==="function") svFollowStop(); }catch(_){}
    render(); $("coachModal").classList.add("show");
    const go=$("f8Go"); if(go) go.focus({preventScroll:true});
  };
  window.closeCoach=function(){
    stopRun(""); flushRun();
    if(typeof LGMic!=="undefined"&&LGMic.cancel) LGMic.cancel();
    const m=$("coachModal"); if(m) m.classList.remove("show");
  };
  document.addEventListener("visibilitychange",()=>{ if(document.hidden){ stopRun(""); flushRun(); } });
  window.addEventListener("pagehide",()=>{ stopRun(""); flushRun(); });
  if(typeof LGClub!=="undefined"&&LGClub.onChange) LGClub.onChange(()=>{ if(st.phase!=="idle"&&(!allowed()||(run&&run.who!==who()))){ stopRun("The live coach stopped because your account changed."); } renderTrend(); if($("coachModal")&&$("coachModal").classList.contains("show")&&st.phase==="idle") render(); });
  window.addEventListener("load",()=>setTimeout(renderTrend,0));
  window.LGCoachUI={open:window.openCoach,close:window.closeCoach,renderTrend,state:st,get run(){ return run; }};
})();
