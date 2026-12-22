/* Shared state and storage, toast, audio and sequencer, shared render helpers,
   tab navigation. Loaded after data.js. Sign-in and sync live in js/account.js. */
/* ============ STATE / STORAGE ============ */
const LS={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch(e){return d}},
          set:(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){} if(typeof k==="string"&&k.indexOf("ccf_")===0&&typeof onLocalWrite==="function"){onLocalWrite(k);}}};
let setlist=LS.get("ccf_setlist",[]);
let mySongs=LS.get("ccf_mysongs",[]);
let sbState={view:"list"}; let sbPopChord="";
let practiceDone=LS.get("ccf_practice",{});
let campfireDone=LS.get("ccf_campfire",{});
let selectedStrumChord="G";

const songKey=s=>s.title+"|"+s.artist+"|"+s.genre;
function toast(msg){const t=document.getElementById("toast");t.textContent=msg;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),1400);}

/* ============ AUDIO ============ */
/* The iPhone silent switch. iOS Safari treats Web Audio as "ambient" sound by default,
   so with the ringer switch on silent every strum, click and note plays nothing.
   - iOS 16.4 and later: navigator.audioSession.type = "playback" makes the app's sound
     count as media playback, which plays with the switch on silent (as music and video do).
     While the tuner's microphone is open the type is "play-and-record" (what iOS picks
     for a recording page anyway), then back to "playback".
   - Older iPhones and iPads have no audioSession: a silent looping <audio> started inside
     the same tap moves the page's sound to media playback. It is paused when the app is
     left and started again by the next sound.
   Android and desktop Chrome have neither and are not touched. Desktop Safari has
   audioSession and gets "playback" too, which only names the kind of sound (a Mac has no
   silent switch). */
const LGSound=(function(){
  const as=navigator.audioSession;
  const ua=navigator.userAgent||"";
  const isIOS=/iP(hone|ad|od)/.test(ua)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
  let recording=false, el=null;
  function setType(t){ try{ if(as&&as.type!==t) as.type=t; }catch(e){} }
  function silentWav(){
    /* One second of silence: 8 kHz, 8-bit, mono (8-bit silence is the value 128). */
    const n=8000, b=new Uint8Array(44+n), v=new DataView(b.buffer);
    const str=(o,s)=>{ for(let i=0;i<s.length;i++) b[o+i]=s.charCodeAt(i); };
    str(0,"RIFF"); v.setUint32(4,36+n,true); str(8,"WAVE"); str(12,"fmt ");
    v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true);
    v.setUint32(24,8000,true); v.setUint32(28,8000,true); v.setUint16(32,1,true); v.setUint16(34,8,true);
    str(36,"data"); v.setUint32(40,n,true); b.fill(128,44);
    let s=""; for(let i=0;i<b.length;i++) s+=String.fromCharCode(b[i]);
    return "data:audio/wav;base64,"+btoa(s);
  }
  function unlock(){
    if(as){ setType(recording?"play-and-record":"playback"); return; }
    if(!isIOS||document.hidden) return;
    try{
      if(!el){
        el=document.createElement("audio");
        el.setAttribute("playsinline",""); el.setAttribute("webkit-playsinline",""); el.setAttribute("x-webkit-airplay","deny");
        el.disableRemotePlayback=true; el.loop=true; el.preload="auto"; el.src=silentWav();
        el.setAttribute("aria-hidden","true");
        el.style.cssText="position:absolute;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none";   /* off screen, not display:none, which some iOS versions won't play */
        (document.body||document.documentElement).appendChild(el);   /* some iOS versions only play an element in the page */
      }
      if(el.paused){ const p=el.play(); if(p&&p.catch) p.catch(()=>{}); }
    }catch(e){}
  }
  setType("playback");   /* no gesture needed; plays nothing by itself */
  /* Paused while the app is hidden; started again when it is shown, so a running metronome or
     play-along keeps its sound without a new tap (a refused play() waits for the next tap). */
  let wasOn=false;
  document.addEventListener("visibilitychange",()=>{
    if(!el) return;
    try{
      if(document.hidden){ wasOn=!el.paused; el.pause(); }
      else if(wasOn){ const p=el.play(); if(p&&p.catch) p.catch(()=>{}); }
    }catch(e){}
  });
  return {
    unlock,
    /* mic.js calls this as the microphone opens and closes. */
    recording(on){ recording=!!on; setType(recording?"play-and-record":"playback"); },
    type:()=>as?as.type:(el&&!el.paused?"silent-audio":"none")
  };
})();

let ctx, master, noiseBuf;
function ensureAudio(){
  LGSound.unlock();
  if(ctx) { if(ctx.state==="suspended") ctx.resume(); return; }
  const AC=window.AudioContext||window.webkitAudioContext;
  ctx=new AC();
  master=ctx.createGain(); master.gain.value=0.85; master.connect(ctx.destination);
  const len=ctx.sampleRate*0.2; noiseBuf=ctx.createBuffer(1,len,ctx.sampleRate);
  const d=noiseBuf.getChannelData(0); for(let i=0;i<len;i++) d[i]=Math.random()*2-1;
}
function chordFreqs(shape){const f=[];shape.forEach((fr,i)=>{if(fr!==null)f.push(OPEN[i]*Math.pow(2,fr/12));});return f;}
function pluck(freq,time,vel){
  const o=ctx.createOscillator(); o.type="triangle"; o.frequency.value=freq;
  const o2=ctx.createOscillator(); o2.type="sine"; o2.frequency.value=freq*2; o2.detune.value=4;
  const g=ctx.createGain(); const g2=ctx.createGain();
  g.gain.setValueAtTime(0,time); g.gain.linearRampToValueAtTime(0.16*vel,time+0.006);
  g.gain.exponentialRampToValueAtTime(0.0008,time+1.4);
  g2.gain.setValueAtTime(0,time); g2.gain.linearRampToValueAtTime(0.05*vel,time+0.006);
  g2.gain.exponentialRampToValueAtTime(0.0006,time+0.7);
  o.connect(g).connect(master); o2.connect(g2).connect(master);
  o.start(time);o.stop(time+1.45); o2.start(time);o2.stop(time+0.75);
}
function strum(chord,dir,time,vel){
  ensureAudio(); time=time||ctx.currentTime; vel=vel||1;
  const sh=(CHORDS[chord]||CHORDS.G).shape; let f=chordFreqs(sh); if(dir==="up")f=f.slice().reverse();
  f.forEach((fr,i)=>pluck(fr,time+i*0.013,vel*(dir==="up"?0.8:1)));
}
function chuck(time){
  ensureAudio(); time=time||ctx.currentTime;
  const s=ctx.createBufferSource(); s.buffer=noiseBuf;
  const bp=ctx.createBiquadFilter(); bp.type="bandpass"; bp.frequency.value=320; bp.Q.value=1.2;
  const g=ctx.createGain(); g.gain.setValueAtTime(0.14,time); g.gain.exponentialRampToValueAtTime(0.001,time+0.09);
  s.connect(bp).connect(g).connect(master); s.start(time); s.stop(time+0.12);
}

/* sequencer */
let seq={on:false,t:null,i:0,steps:[],bpm:90,hl:null,id:null};
function seqStop(){ if(seq.t)clearTimeout(seq.t); if(seq.hl)seq.hl(-1); const id=seq.id; seq={on:false,t:null,i:0,steps:[],bpm:90,hl:null,id:null}; return id; }
function seqStart(id,steps,bpm,hl){
  seqStop(); ensureAudio(); seq.on=true; seq.id=id; seq.steps=steps; seq.bpm=bpm; seq.hl=hl; seq.i=0;
  const tick=()=>{
    if(!seq.on)return;
    const st=seq.steps[seq.i%seq.steps.length];
    const t=ctx.currentTime+0.03;
    if(st.dir==="D")strum(st.chord,"down",t);
    else if(st.dir==="U")strum(st.chord,"up",t,0.85);
    else if(st.dir==="x")chuck(t);
    if(seq.hl)seq.hl(seq.i%seq.steps.length);
    seq.i++;
    seq.t=setTimeout(tick,(60/seq.bpm/2)*1000);
  };
  tick();
}

/* shared render helpers (chord box, escaping, play/stop icons) */
function chordSVG(shape){
  const W=126,H=150,x0=20,dx=17,y0=30,dy=26,frets=4;
  let s=`<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  s+=`<rect x="${x0}" y="${y0}" width="${dx*5}" height="${dy*frets}" fill="#fff"/>`;
  for(let f=0;f<=frets;f++){const y=y0+f*dy;s+=`<line x1="${x0}" y1="${y}" x2="${x0+dx*5}" y2="${y}" stroke="#cbb89a" stroke-width="${f===0?4:1.4}"/>`;}
  for(let i=0;i<6;i++){const x=x0+i*dx;s+=`<line x1="${x}" y1="${y0}" x2="${x}" y2="${y0+dy*frets}" stroke="#b9a98c" stroke-width="1.4"/>`;}
  for(let i=0;i<6;i++){const x=x0+i*dx,v=shape[i];
    if(v===null)s+=`<text x="${x}" y="${y0-7}" text-anchor="middle" font-size="13" fill="#b6ada0" font-family="Open Sans">x</text>`;
    else if(v===0)s+=`<circle cx="${x}" cy="${y0-11}" r="4.5" fill="none" stroke="#555" stroke-width="1.4"/>`;
  }
  for(let i=0;i<6;i++){const v=shape[i];if(v&&v>0){const x=x0+i*dx,y=y0+(v-0.5)*dy;s+=`<circle cx="${x}" cy="${y}" r="7.5" fill="#d30e0f"/>`;}}
  s+=`</svg>`; return s;
}
function esc(t){return t.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
const PLAY_SVG=`<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
const STOP_SVG=`<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`;

/* ============ NAV ============ */
/* nav:<n> = one of the 5 bottom buttons, in that order. parent:"tools" = opened from
   the Tools screen, with desc as its line there. A new tool adds one entry like the
   chords one (F3, see docs/001-app-next-version-prd.md, tracker row F3). */
const TABS=[
 {id:"home",label:"Home",nav:1,icon:`<path d="M12 3 2 11h3v9h5v-6h4v6h5v-9h3z"/>`},
 {id:"lessons",label:"Lessons",nav:1.5,icon:`<path d="M4 5h11a2 2 0 0 1 2 2v12H6a2 2 0 0 1-2-2zm4 3v6l5-3zM19 8h1.5v12.5H7V19h12z"/>`},
 {id:"lesson",label:"Lesson",parent:"lessons",icon:""},
 {id:"more",label:"More from Lean Guitarist",parent:"lessons",icon:""},
 {id:"tools",label:"Tools",nav:4,icon:`<path d="M22.7 19 13.6 9.9a6.3 6.3 0 0 0-1.5-6.7A6.5 6.5 0 0 0 5 1.8l4.3 4.3-3 3L1.8 4.9a6.4 6.4 0 0 0 1.4 7.2 6.3 6.3 0 0 0 6.7 1.5l9.1 9.1a1 1 0 0 0 1.4 0l2.3-2.3a1 1 0 0 0 0-1.4z"/>`},
 {id:"routine",label:"10-minute routine",parent:"tools",desc:"Today's routine from the practice plan, step by step",icon:`<path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 11h-5v-2h3V6h2z"/>`},
 {id:"drill",label:"Chord drill",parent:"tools",desc:"One minute, two chords: count your changes",icon:`<path d="M7 7h10l-3-3 1.4-1.4L21 8l-5.6 5.4L14 12l3-3H7zm10 10H7l3 3-1.4 1.4L3 16l5.6-5.4L10 12l-3 3h10z"/>`},
 {id:"record",label:"Record and listen",parent:"tools",desc:"Record a take, then hear how it really sounds",icon:`<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0-6a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"/>`},
 {id:"check",label:"Chord check",parent:"tools",desc:"Pick each string: find a muted one",icon:`<path d="M5 3h2v18H5zm4 0h2v18H9zm4 0h2v18h-2zm4 0h2v9h-2zm1.6 12.6L21 18l-4 4-2.4-2.4 1.4-1.4 1 1 2.6-2.6z"/>`},
 {id:"chords",label:"Chords",parent:"tools",desc:"Your four chords: shapes and sound",icon:`<path d="M6 3v13.5a3 3 0 1 0 2 2.8V8h9V5H8V3z"/>`},
 {id:"songs",label:"Songs",nav:3,icon:`<path d="M4 6h13v2H4zm0 5h13v2H4zm0 5h9v2H4zM19 5v8.2a2.6 2.6 0 1 0 1.6 2.4V5z"/>`},
 {id:"songbook",label:"Songbook",parent:"tools",desc:"Whole songs with chords, transpose and scroll",icon:`<path d="M4 4h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2-1.5H4zM20 4h-7a2 2 0 0 0-2 2v13a2 2 0 0 1 2-1.5h7z"/>`},
 {id:"strum",label:"Strum",parent:"tools",desc:"Strumming patterns to hear and play along",icon:`<path d="M4 7h2v10H4zm4 2h2v6H8zm4-3h2v12h-2zm4 4h2v4h-2zm4-2h2v8h-2z"/>`},
 {id:"practice",label:"Practice",nav:2,icon:`<path d="M19 3h-4.2A3 3 0 0 0 9.2 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-7 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2zm-1.3 14.7l-3-3 1.4-1.4 1.6 1.6 3.9-3.9 1.4 1.4z"/>`},
 {id:"fingers",label:"Fingers",parent:"tools",desc:"Practice timer and the sore finger survival kit",icon:`<path d="M9 11V4.5a1.5 1.5 0 0 1 3 0V10h1V2.5a1.5 1.5 0 0 1 3 0V11l2 1v6a4 4 0 0 1-4 4h-3a5 5 0 0 1-4.5-2.8L4 14s1-1.4 2.6-.6L8 14V5.5a1.5 1.5 0 0 1 3 0"/>`},
 {id:"ready",label:"Progress",nav:5,icon:`<path d="M12 2l2.2 5.5L20 8l-4 4 1 6-5-2.8L7 18l1-6-4-4 5.8-.5z"/>`}
];
function renderNav(){
  const cur=(document.querySelector(".tab.active")||{id:"t-home"}).id.slice(2), top=(TABS.find(t=>t.id===cur)||{}).parent||cur;
  document.getElementById("nav").innerHTML=TABS.filter(t=>t.nav).sort((a,b)=>a.nav-b.nav).map(t=>
    `<button id="nav-${t.id}" class="${t.id===top?"on":""}" onclick="switchTab('${t.id}')"><svg viewBox="0 0 24 24" fill="currentColor">${t.icon}</svg><span>${t.label}</span></button>`).join("");
}
function switchTab(id){
  seqStop(); if(sbState&&sbState.timer){clearInterval(sbState.timer);sbState.scroll=false;} document.querySelectorAll(".play.playing,[id^='patbtn-'].playing").forEach(b=>{b.classList.remove("playing");b.innerHTML=PLAY_SVG;});
  document.querySelectorAll(".tab").forEach(s=>s.classList.remove("active"));
  document.getElementById("t-"+id).classList.add("active");
  const top=(TABS.find(t=>t.id===id)||{}).parent||id;
  document.querySelectorAll("#nav button").forEach(b=>b.classList.toggle("on",b.id==="nav-"+top));
  if(typeof onTabShown==="function") onTabShown(id);
  window.scrollTo({top:0,behavior:"instant"});
}

