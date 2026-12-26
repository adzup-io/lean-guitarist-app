/* F11, the video teacher check: the parts both sides share (docs/005-f11-video-teacher-check.md).
   Used by the student's screens (js/teacher-check.js) and the teacher's page (teacher.html, js/teacher.js).

     LGTCVideo.api(sb, body)        one call to the n8n job, with the person's own sign-in
     LGTCVideo.rpc(sb, name, args)  one database function (docs/sql/012-f11-teacher-check.sql)
     LGTCVideo.send(blob, url, onShare, signal)   uploads in pieces and carries on after a lost signal
     LGTCVideo.play(video, url)     plays Mux's stream (iPhone and Mac by themselves, others through hls.js)
     LGTCVideo.length(file)         seconds, or null when this browser can't tell
     LGTCVideo.recorder(opts)       camera and microphone, 4 clicks, stops by itself at 5 minutes
     LGTCVideo.keep / kept / drop   the video waiting on this device, so paying in another tab can't lose it

   Nothing here decides who may see a video: the database and the n8n job do. */

const TCV={ api:"https://n8n.srv895579.hstgr.cloud/webhook/lea112-teacher-check-5e1c7b93d40a", max:300, slack:5, piece:8*1024*1024, bytes:2*1024*1024*1024,
  hls:"https://cdn.jsdelivr.net/npm/hls.js@1.7.5/dist/hls.light.min.js" };

/* ---------- rules with no screen (tests/tc-video.test.js) ---------- */
/* where the next piece starts, from the server's "Range: bytes=0-N" (nothing stored yet: no header) */
function tcvNext(range){ if(!range) return 0; const m=/^bytes=0-(\d+)$/.exec(String(range).trim()); return m?Number(m[1])+1:null; }
function tcvPiece(from,total,piece){ const end=Math.min(total,from+piece); return {from,end,header:"bytes "+from+"-"+(end-1)+"/"+total}; }
/* why a chosen file can't be sent, or "" */
function tcvRefuse(f){
  if(!f||!f.size) return "That file is empty. Choose another video.";
  if(f.type&&!/^video\//.test(f.type)) return "That isn't a video. Choose a video from your phone.";
  if(f.size>TCV.bytes) return "That video is too big to send. Record it here instead, or choose a smaller one.";
  if(f.secs!=null&&f.secs>TCV.max+TCV.slack) return "That video is longer than 5 minutes. Choose a shorter one, or trim it first.";
  return "";
}

const LGTCVideo=(()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const log=(what,e)=>{ try{ if(window.LGOps) LGOps.logError("teacher check: "+what,e); }catch(_){} };
  const fault=(code,m)=>Object.assign(new Error(m||code),{code});

  async function api(sb,body){
    const {data}=await sb.auth.getSession(), t=data&&data.session&&data.session.access_token;
    if(!t) throw fault("signed_out");
    const ac=new AbortController(), to=setTimeout(()=>ac.abort(),25000);
    try{
      const r=await fetch(TCV.api,{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+t},body:JSON.stringify(body),signal:ac.signal});
      const j=await r.json().catch(()=>null);
      if(!r.ok||!j||j.ok!==true) throw fault((j&&j.error)||"no_answer");
      return j;
    }catch(e){ throw e.code&&typeof e.code==="string"?e:fault("no_answer",String(e&&e.message)); }
    finally{ clearTimeout(to); }
  }
  async function rpc(sb,name,args){
    const {data,error}=await sb.rpc(name,args||{});
    if(error) throw fault(/^tc: /.test(error.message||"")?error.message.slice(4):"no_answer",error.message);
    return data;
  }

  /* One PUT. XMLHttpRequest, because fetch can't report how much has gone. */
  function put(url,blob,header,onBytes,signal){
    return new Promise((res,rej)=>{
      const x=new XMLHttpRequest(), stop=()=>x.abort();
      x.open("PUT",url); x.setRequestHeader("Content-Range",header); x.timeout=120000;
      if(onBytes) x.upload.onprogress=e=>onBytes(e.loaded);
      x.onload=()=>{ let range=null; try{ range=x.getResponseHeader("Range"); }catch(_){} res({status:x.status,range}); };
      x.onerror=()=>rej(fault("no_signal")); x.ontimeout=()=>rej(fault("no_signal")); x.onabort=()=>rej(fault("stopped"));
      if(signal){ if(signal.aborted) return rej(fault("stopped")); signal.addEventListener("abort",stop,{once:true}); }
      x.send(blob||null);
    });
  }
  /* Sends the video to the upload address. After a lost signal it asks the server how much arrived and
     carries on from there. Gives up after 8 failures in a row with nothing getting through ("no_signal"),
     and says "expired" when the address no longer works (the caller asks for a new one). */
  async function send(blob,url,onShare,signal){
    const total=blob.size, share=n=>{ if(onShare) onShare(Math.min(1,n/total)); };
    let at=null, fails=0, got=0; /* got: pieces known to have arrived, when the browser may not read the server's Range header */
    for(;;){
      try{
        if(at===null){
          const r=await put(url,null,"bytes */"+total,null,signal);
          if(r.status===200||r.status===201){ share(total); return; }
          if(r.status!==308) throw fault(r.status>=400&&r.status<500?"expired":"no_signal");
          const n=tcvNext(r.range); if(n===null||(!r.range&&got)) throw fault("expired"); at=n; share(at);
        }
        const p=tcvPiece(at,total,TCV.piece);
        const r=await put(url,blob.slice(p.from,p.end),p.header,n=>share(p.from+n),signal);
        if(r.status===200||r.status===201){ share(total); return; }
        if(r.status===308){ const n=r.range?tcvNext(r.range):p.end; if(n===null||n<=at) throw fault("no_signal"); at=got=n; fails=0; continue; }
        throw fault(r.status>=400&&r.status<500&&r.status!==408&&r.status!==429?"expired":"no_signal");
      }catch(e){
        if(e.code!=="no_signal"||++fails>8) throw e;
        at=null; await wait(Math.min(15000,1000*Math.pow(2,fails-1)));
        if(signal&&signal.aborted) throw fault("stopped");
      }
    }
  }

  let hlsP=null;
  function hls(){
    if(window.Hls) return Promise.resolve(window.Hls);
    return hlsP||(hlsP=new Promise((res,rej)=>{ const s=document.createElement("script"); s.src=TCV.hls; s.onload=()=>window.Hls?res(window.Hls):rej(fault("no_player")); s.onerror=()=>{ hlsP=null; s.remove(); rej(fault("no_player")); }; document.head.appendChild(s); }));
  }
  /* resolves once the picture can be shown; returns stop() */
  async function play(v,url){
    const ready=new Promise((res,rej)=>{ v.addEventListener("loadedmetadata",()=>res(),{once:true}); v.addEventListener("error",()=>rej(fault("no_video")),{once:true}); });
    ready.catch(()=>{});
    v.playsInline=true; v.preload="auto"; let h=null;
    /* Chrome 159 says it can play Mux's stream by itself, then fails (26 Dec 2026): only Apple's browsers are taken at their word */
    const own=!!v.canPlayType("application/vnd.apple.mpegurl"), apple=/^Apple/.test(navigator.vendor||""); let H=null;
    if(/\.m3u8(\?|$)/.test(url)&&!(own&&apple)){ try{ H=await hls(); }catch(e){ if(!own) throw e; } if(H&&!H.isSupported()) H=null; if(!H&&!own) throw fault("no_player"); }
    if(!H){ v.src=url; v.load(); await ready; }
    else{
      h=new H({maxBufferLength:60}); const bad=new Promise((_,rej)=>h.on(H.Events.ERROR,(_e,d)=>{ if(d.fatal) rej(fault("no_video",d.details)); })); bad.catch(()=>{});
      h.loadSource(url); h.attachMedia(v); await Promise.race([ready,bad]);
    }
    return ()=>{ try{ v.pause(); if(h) h.destroy(); else{ v.removeAttribute("src"); v.load(); } }catch(_){} };
  }

  function length(file){
    return new Promise(res=>{
      const v=document.createElement("video"), url=URL.createObjectURL(file); let done=false;
      const end=n=>{ if(done) return; done=true; URL.revokeObjectURL(url); v.removeAttribute("src"); res(n); };
      v.preload="metadata"; v.muted=true; v.onerror=()=>end(null);
      v.onloadedmetadata=()=>{ if(Number.isFinite(v.duration)) return end(v.duration); v.ondurationchange=()=>{ if(Number.isFinite(v.duration)) end(v.duration); }; v.currentTime=1e7; };
      setTimeout(()=>end(null),8000); v.src=url;
    });
  }

  /* ---------- filming ---------- */
  const canFilm=()=>!!(window.MediaRecorder&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia);
  function mime(){ for(const m of ["video/mp4;codecs=avc1.42E01E,mp4a.40.2","video/mp4","video/webm;codecs=vp9,opus","video/webm"]) try{ if(MediaRecorder.isTypeSupported(m)) return m; }catch(_){} return ""; }
  /* on(state, value): "ready" stream, "count" 4..1, "rec" seconds, "done" {blob, secs}, "error" code */
  function recorder(on){
    let stream=null, rec=null, parts=[], tick=null, t0=0, off=false, ac=null, secs=0, lock=null;
    const stopAll=()=>{ clearInterval(tick); if(stream) stream.getTracks().forEach(t=>t.stop()); stream=null; if(ac) try{ ac.close(); }catch(_){} ac=null; if(lock) try{ lock.release(); }catch(_){} lock=null; document.removeEventListener("visibilitychange",away); };
    /* a phone cuts the camera when the app is left: keep what was filmed so far */
    const away=()=>{ if(document.hidden) stop(); };
    async function open(facing){
      if(!canFilm()) return on("error","no_camera");
      if(stream) stream.getTracks().forEach(t=>t.stop());
      try{
        const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing||"user",width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30}},
          audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}}); /* a guitar, not a phone call */
        if(off){ s.getTracks().forEach(t=>t.stop()); return; }
        stream=s; on("ready",stream);
      }catch(e){ on("error",e&&(e.name==="NotAllowedError"||e.name==="SecurityError")?"not_allowed":e&&e.name==="NotFoundError"?"no_camera":"camera_busy"); }
    }
    function click(high){ if(!ac) return; const o=ac.createOscillator(), g=ac.createGain(), t=ac.currentTime; o.frequency.value=high?1500:1000; g.gain.setValueAtTime(.4,t); g.gain.exponentialRampToValueAtTime(.001,t+.06); o.connect(g).connect(ac.destination); o.start(t); o.stop(t+.07); }
    async function start(){
      if(!stream||rec) return;
      try{ ac=new (window.AudioContext||window.webkitAudioContext)(); ac.resume(); }catch(_){}
      try{ if(navigator.wakeLock) navigator.wakeLock.request("screen").then(l=>{ if(off) l.release(); else lock=l; }).catch(()=>{}); }catch(_){}
      rec=true;
      for(let n=4;n>0;n--){ if(off) return; on("count",n); click(n===4); await wait(667); }
      if(off||!stream) return;
      parts=[]; const m=mime();
      try{ rec=new MediaRecorder(stream,Object.assign({videoBitsPerSecond:2500000,audioBitsPerSecond:160000},m?{mimeType:m}:{})); }catch(e){ log("record",e); rec=null; return on("error","no_camera"); }
      rec.ondataavailable=e=>{ if(e.data&&e.data.size) parts.push(e.data); };
      rec.onerror=e=>{ log("record",e.error||e); stop(); };
      rec.onstop=()=>{ const type=(rec.mimeType||m||"video/mp4").split(";")[0], blob=new Blob(parts,{type}); stopAll(); if(off) return; if(secs<1||!blob.size) return on("error","too_short"); on("done",{blob,secs}); };
      rec.start(1000); t0=performance.now(); secs=0; on("rec",0); document.addEventListener("visibilitychange",away);
      tick=setInterval(()=>{ secs=Math.min(TCV.max,(performance.now()-t0)/1000); on("rec",secs); if(secs>=TCV.max) stop(); },200);
    }
    function stop(){ if(rec&&rec.state==="recording"){ secs=Math.min(TCV.max,(performance.now()-t0)/1000); clearInterval(tick); rec.stop(); } }
    return {open,start,stop,close(){ off=true; if(rec&&rec.state==="recording") rec.stop(); stopAll(); }};
  }

  /* ---------- the video waiting on this device ---------- */
  let dbp=null;
  function store(mode,work){
    if(!dbp) dbp=new Promise((res,rej)=>{ let r; try{ r=indexedDB.open("lg_tc",1); }catch(e){ return rej(e); } r.onupgradeneeded=()=>r.result.createObjectStore("v"); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
    dbp.catch(()=>{ dbp=null; });
    return dbp.then(d=>new Promise((res,rej)=>{ const t=d.transaction("v",mode), q=work(t.objectStore("v")); t.oncomplete=()=>res(q&&q.result); t.onerror=t.onabort=()=>rej(t.error||new Error("store")); }));
  }
  const keep=(who,row)=>store("readwrite",s=>s.put(row,who)).then(()=>true,e=>{ log("keep the video",e); return false; });
  const kept=who=>store("readonly",s=>s.get(who)).then(r=>r||null,()=>null);
  const drop=who=>store("readwrite",s=>s.delete(who)).catch(()=>{});

  const SAY={signed_out:"Sign in again to carry on.",try_later:"We couldn't check that just now. Wait a minute, then try again.",closed:"Teacher checks aren't open right now. If you've paid, email info@leanguitarist.com.",not_yours:"This video isn't on your account any more.",no_signal:"The signal dropped. Your video is still on this device.",no_camera:"We couldn't find a camera here. You can upload a video instead.",
    not_allowed:"The camera is blocked. Allow the camera and microphone for this app in your browser's settings, or upload a video instead.",camera_busy:"The camera didn't start. Close other apps that use it, then try again.",
    too_short:"That recording was too short. Try again.",no_player:"The video player didn't load. Check your connection and try again.",no_video:"The video didn't load. Check your connection and try again."};
  const words=e=>SAY[(e&&e.code)||e]||"Something didn't work. Check your connection and try again.";
  return {api,rpc,send,play,length,recorder,canFilm,keep,kept,drop,words,log,wait};
})();
if(typeof module!=="undefined") module.exports={tcvNext,tcvPiece,tcvRefuse,TCV};
