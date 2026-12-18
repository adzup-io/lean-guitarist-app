/* F10: record and listen back (the t-record tab, from Tools, and "Record" in play-along).
   The player records a take and listens to it. Takes are kept on this device only, in
   IndexedDB ("lg_takes"): nothing is uploaded, synced or sent anywhere.

   Hands-free (docs/001-app-next-version-prd.md, "The hands-free rule"): one tap on Start
   before playing, then 4 count-in clicks, recording starts on the 1, and it stops by itself
   when the player stops playing for 4 seconds (or after 6 minutes). Nothing heard at all in
   the first 20 seconds: nothing is kept. In play-along, the take starts with Play along and
   ends when play-along ends (the song map ends by itself, a loop stops by itself).

   Kept: at most 20 takes per player on this device. A new take past 20 replaces the oldest
   take the player has not marked Keep; with 20 kept, a new take waits until one is deleted.
   Each take is shown only to the account that recorded it (sbUser.id), or, signed out, to
   the takes recorded signed out.

   Playback is one <audio> element, unlocked inside the Start tap, so the take can play back
   by itself when it ends (iPhone allows play() only on an element first played in a tap).
   A media element plays with the iPhone's silent switch on (core.js LGSound).

     LGRec.open()             opens the tab
     LGRec.paStart(playFn)    play-along's Play with Record on (asks for the microphone first)
     LGRec.paStopped()        play-along stopped: the take ends
     LGRec.list()             Promise<[take meta]> for this player, newest first
     LGRec.play(id) / LGRec.stopPlayback()
     LGRec.remove(id) / LGRec.keep(id)
   Uses LGMic (js/mic.js), LS, esc, ensureAudio, ctx, master, toast, plAdd, sbUser. */
(function(){
  const DB_NAME="lg_takes", MAX=20, MAX_SECS=360, QUIET_END=4, NOTHING_SECS=20, COUNT_BPM=90, TAIL=0.8;
  const KINDS=[["song","A song"],["drill","A drill"],["strum","Strumming"],["any","Anything"]];
  const LOG_KIND={song:"song",drill:"drill",strum:"song",any:"song"};
  const $=id=>document.getElementById(id);
  const kindOk=k=>KINDS.some(x=>x[0]===k);
  const st={phase:"idle",            /* idle, ask, count, rec, saving */
    kind:(function(){ const k=LS.get("lg_rec_kind","any"); return kindOk(k)?k:"any"; })(),
    autoPlay:LS.get("lg_rec_autoplay",true)!==false,
    takes:[], loaded:false, msg:"", gen:0, input:null, rec:null, chunks:[], mime:"",
    from:"tool", song:null, recStart:0, heard:false, lastSound:0, floor:0, levels:[], poll:null,
    countTimers:[], recOwner:null, listOwner:undefined, confirmDel:null, confirmAll:false, playing:null, lastTake:null, paMsg:""};

  /* ---------- what this browser can do ---------- */
  function micOk(){ return typeof LGMic!=="undefined" && LGMic.state()!=="unsupported"; }
  function supported(){ return !!(window.MediaRecorder && window.indexedDB && micOk()); }
  function pickMime(){
    if(!window.MediaRecorder||!MediaRecorder.isTypeSupported) return "";
    const ua=navigator.userAgent||"", safari=/Safari/.test(ua)&&!/Chrome|CriOS|Chromium|Android|Edg|FxiOS/.test(ua);
    const list=safari?["audio/mp4","audio/webm;codecs=opus","audio/webm"]:["audio/webm;codecs=opus","audio/webm","audio/ogg;codecs=opus","audio/mp4"];
    for(const m of list){ try{ if(MediaRecorder.isTypeSupported(m)) return m; }catch(_){} }
    return "";
  }
  function owner(){ return (typeof sbUser!=="undefined"&&sbUser&&sbUser.id)?sbUser.id:null; }
  function logErr(what,e){ if(window.LGOps&&LGOps.logError) try{ LGOps.logError("record: "+what,e); }catch(_){} }

  /* ---------- the store: "meta" (small rows) and "audio" (the sound, by id) ---------- */
  let dbp=null;
  function db(){
    if(dbp) return dbp;
    dbp=new Promise((res,rej)=>{
      if(!window.indexedDB) return rej(new Error("no-indexeddb"));
      let r; try{ r=indexedDB.open(DB_NAME,1); }catch(e){ return rej(e); }
      r.onupgradeneeded=()=>{ const d=r.result; if(!d.objectStoreNames.contains("meta")) d.createObjectStore("meta",{keyPath:"id"}); if(!d.objectStoreNames.contains("audio")) d.createObjectStore("audio"); };
      r.onsuccess=()=>{ const d=r.result; d.onversionchange=()=>{ try{d.close()}catch(_){} dbp=null; }; res(d); };
      r.onerror=()=>rej(r.error||new Error("indexeddb-open"));
      r.onblocked=()=>rej(new Error("indexeddb-blocked"));
    });
    dbp.catch(()=>{ dbp=null; });
    return dbp;
  }
  /* one transaction; work(t, out) fills out.v; resolves out.v once the transaction is complete */
  function tx(stores,mode,work){
    return db().then(d=>new Promise((res,rej)=>{
      let t; try{ t=d.transaction(stores,mode); }catch(e){ return rej(e); }
      const out={v:undefined};
      t.oncomplete=()=>res(out.v);
      t.onerror=()=>rej(t.error||new Error("indexeddb"));
      t.onabort=()=>rej(t.error||new Error("indexeddb-abort"));
      try{ work(t,out); }catch(e){ try{t.abort()}catch(_){} rej(e); }
    }));
  }
  function listAll(){ return tx(["meta"],"readonly",(t,out)=>{ const r=t.objectStore("meta").getAll(); r.onsuccess=()=>{ out.v=r.result||[]; }; }); }
  function list(){
    const me=owner();
    return listAll().then(rows=>rows.filter(x=>(x.owner||null)===me).sort((a,b)=>b.at-a.at));
  }
  /* the sound of a take, only for the player it belongs to */
  function getAudio(id){
    const me=owner();
    return tx(["meta","audio"],"readonly",(t,out)=>{ const m=t.objectStore("meta").get(id);
      m.onsuccess=()=>{ if(!m.result||(m.result.owner||null)!==me) return; const r=t.objectStore("audio").get(id); r.onsuccess=()=>{ out.v=r.result; }; }; });
  }
  /* saves a take; past MAX, the oldest take not kept goes. Resolves {take, dropped} */
  /* one read-write transaction: the count, the choice of what goes and the write can't be split by another tab */
  async function save(meta,buf){
    const r=await tx(["meta","audio"],"readwrite",(t,out)=>{
      const ms=t.objectStore("meta"), q=ms.getAll();
      q.onsuccess=()=>{
        const mine=(q.result||[]).filter(x=>(x.owner||null)===(meta.owner||null));
        if(mine.length>=MAX && mine.every(x=>x.kept)){ out.v={allKept:true}; return; }
        const unkept=mine.filter(x=>!x.kept).sort((a,b)=>a.at-b.at);
        const drop=mine.length>=MAX?unkept.slice(0,mine.length-MAX+1):[];
        meta.n=mine.reduce((m,x)=>Math.max(m,x.n||0),0)+1;
        ms.put(meta); t.objectStore("audio").put(buf,meta.id);
        drop.forEach(x=>{ ms.delete(x.id); t.objectStore("audio").delete(x.id); });
        out.v={take:meta,dropped:drop};
      };
    });
    if(!r||r.allKept) throw Object.assign(new Error("all kept"),{name:"AllKept"});
    return r;
  }
  /* deletes only takes that belong to the player now signed in on this page */
  function removeIds(ids){
    const me=owner();
    return tx(["meta","audio"],"readwrite",t=>{ const ms=t.objectStore("meta");
      ids.forEach(id=>{ const r=ms.get(id); r.onsuccess=()=>{ if(r.result&&(r.result.owner||null)===me){ ms.delete(id); t.objectStore("audio").delete(id); } }; }); });
  }
  /* every take of the player signed in now, read and deleted in one transaction (takes saved in another tab too) */
  function removeAllMine(){
    const me=owner();
    return tx(["meta","audio"],"readwrite",(t,out)=>{ const ms=t.objectStore("meta"), q=ms.getAll();
      q.onsuccess=()=>{ const mine=(q.result||[]).filter(x=>(x.owner||null)===me); mine.forEach(x=>{ ms.delete(x.id); t.objectStore("audio").delete(x.id); }); out.v=mine.length; }; });
  }
  function setKept(id,kept){
    return tx(["meta"],"readwrite",t=>{ const s=t.objectStore("meta"), r=s.get(id); r.onsuccess=()=>{ const m=r.result; if(m&&(m.owner||null)===owner()){ m.kept=!!kept; s.put(m); } }; });
  }
  async function refresh(){
    const me=owner();
    try{ st.takes=await list(); st.loaded=true; st.listOwner=me; }
    catch(e){ logErr("list",e); st.takes=[]; st.loaded=true; st.msg="This browser won't keep takes (its storage is switched off, as in some private windows)."; }
    render();
  }

  /* ---------- playback: one <audio> element ---------- */
  let el=null, url=null, raf=0;
  const SILENT=(function(){
    const n=800, b=new Uint8Array(44+n), v=new DataView(b.buffer), s=(o,x)=>{ for(let i=0;i<x.length;i++) b[o+i]=x.charCodeAt(i); };
    s(0,"RIFF"); v.setUint32(4,36+n,true); s(8,"WAVE"); s(12,"fmt "); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true);
    v.setUint32(24,8000,true); v.setUint32(28,8000,true); v.setUint16(32,1,true); v.setUint16(34,8,true); s(36,"data"); v.setUint32(40,n,true); b.fill(128,44);
    let x=""; for(let i=0;i<b.length;i++) x+=String.fromCharCode(b[i]); return "data:audio/wav;base64,"+btoa(x);
  })();
  function audioEl(){
    if(el) return el;
    el=document.createElement("audio");
    el.setAttribute("playsinline",""); el.setAttribute("webkit-playsinline",""); el.preload="auto"; el.disableRemotePlayback=true;
    el.setAttribute("aria-hidden","true");
    el.style.cssText="position:absolute;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none";
    el.addEventListener("ended",()=>{ if(st.playing&&!st.playing.loading&&url&&el.src===url) stopPlayback(); });  /* not the unlock clip's end */
    el.addEventListener("error",()=>{ if(st.playing&&el.src&&el.src!==SILENT){ logErr("playback",el.error||new Error("media error")); stopPlayback(); toast("That take wouldn't play on this device"); } });
    (document.body||document.documentElement).appendChild(el);
    return el;
  }
  /* inside a tap: play silence once, so a later play() without a tap is allowed (iPhone) */
  function unlockEl(){
    if(st.playing) return;
    const a=audioEl();
    try{ a.src=SILENT; const p=a.play(); if(p&&p.then) p.then(()=>{ if(!st.playing) a.pause(); }).catch(()=>{}); }catch(_){}
  }
  async function play(id){
    if(ownerChanged()){ await accountChanged(); return; }
    const t=st.takes.find(x=>x.id===id); if(!t) return;
    if(st.playing&&st.playing.id===id){ stopPlayback(); return; }
    stopPlayback(true);
    if(st.phase!=="idle") return;
    if(typeof seqStop==="function") seqStop();
    if(typeof LGSound!=="undefined") LGSound.unlock();
    const a=audioEl();
    st.playing={id,secs:t.secs,loading:true}; render();
    /* start the element inside the tap (iPhone), then give it the take */
    try{ a.src=SILENT; const p=a.play(); if(p&&p.catch) p.catch(()=>{}); }catch(_){}
    let buf;
    try{ buf=await getAudio(id); }catch(e){ logErr("read take",e); }
    if(!st.playing||st.playing.id!==id) return;
    if(!buf){ st.playing=null; render(); toast("That take couldn't be read. It may have been removed"); return; }
    if(url) URL.revokeObjectURL(url);
    url=URL.createObjectURL(new Blob([buf],{type:t.mime||"audio/webm"}));
    a.src=url;
    try{ await a.play(); }
    catch(e){ if(!st.playing||st.playing.id!==id) return; logErr("play",e); st.playing=null; render(); toast("Tap Play again to listen"); return; }
    if(!st.playing||st.playing.id!==id) return;
    st.playing.loading=false; render(); tick();
  }
  function tick(){
    cancelAnimationFrame(raf);
    const p=st.playing; if(!p||!el) return;
    const cur=el.currentTime||0;
    if(!p.loading && el.src===url && cur>=p.secs+TAIL){ stopPlayback(); return; }
    const bar=$("recBar_"+p.id); if(bar) bar.style.width=Math.min(100,100*cur/Math.max(0.5,p.secs))+"%";
    const tm=$("recTime_"+p.id); if(tm) tm.textContent=fmtSecs(cur)+" / "+fmtSecs(p.secs);
    raf=requestAnimationFrame(tick);
  }
  function stopPlayback(quiet){
    cancelAnimationFrame(raf);
    const was=st.playing; st.playing=null;
    if(el){ try{ el.pause(); }catch(_){} }
    /* let go of the take's sound in the page, so a deleted take isn't held in memory */
    if(url){ if(el){ try{ el.removeAttribute("src"); el.load(); }catch(_){} } URL.revokeObjectURL(url); url=null; }
    if(was&&!quiet) render();
  }

  /* ---------- recording ---------- */
  function fmtSecs(s){ s=Math.max(0,Math.floor(s||0)); return Math.floor(s/60)+":"+String(s%60).padStart(2,"0"); }
  function click(t,hi){
    const o=ctx.createOscillator(), g=ctx.createGain(); o.type="square"; o.frequency.value=hi?1500:1000;
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.18,t+0.002); g.gain.exponentialRampToValueAtTime(0.001,t+0.05);
    o.connect(g).connect(master); o.start(t); o.stop(t+0.06);
  }
  /* the sound level in dB (full scale), from the microphone's last 2048 samples */
  const lvlBuf=new Float32Array(2048);
  function level(){
    if(!st.input||!st.input.read(lvlBuf)) return -100;
    let s=0; for(let i=0;i<lvlBuf.length;i++) s+=lvlBuf[i]*lvlBuf[i];
    return 10*Math.log10(s/lvlBuf.length+1e-12);
  }
  /* is the player playing? louder than the room by 12 dB, and not near silence */
  function loud(db){ return db>Math.max(-58,st.floor+12); }

  async function freeSpace(){
    try{ const mine=await list(); if(mine.length>=MAX&&mine.every(x=>x.kept)) return false; }catch(_){}
    return true;
  }
  /* asks for the microphone, opens it and gets the recorder ready. Resolves true or false. */
  async function arm(my){
    let ok=false;
    try{ ok=await LGMic.ask({title:"Let the app record your playing",text:"Record and listen keeps each take on this phone only, so you can hear yourself play. Nothing is uploaded, and you can delete a take any time."}); }
    catch(e){ logErr("ask",e); }
    if(my!==st.gen) return false;
    if(!ok){ st.msg="Recording needs the microphone. You can switch it on in Privacy settings."; return false; }
    st.mime=pickMime();
    let inp=null;
    try{
      /* kept local until this start is known to be current: an older open that answers late can't replace a newer one */
      inp=await LGMic.open({fftSize:2048,onEnd:r=>{ if(st.input!==inp) return; st.input=null; if(st.phase==="count"||st.phase==="rec") finish(r==="hidden"?"left":"micoff"); }});
    }catch(e){
      if(e&&e.name!=="AbortError") logErr("microphone",e);
      if(my===st.gen) st.msg="The microphone didn't start. Close other apps that use it, then try again.";
      return false;
    }
    if(my!==st.gen||!inp.stream){ try{ inp.close(); }catch(_){} if(my===st.gen) st.msg="Recording isn't available in this browser."; return false; }
    st.input=inp;
    return true;
  }
  function makeRecorder(){
    const opts=st.mime?{mimeType:st.mime,audioBitsPerSecond:96000}:{};
    let r;
    try{ r=new MediaRecorder(st.input.stream,opts); }catch(e){ r=new MediaRecorder(st.input.stream); }
    st.chunks=[];
    r.ondataavailable=e=>{ if(e.data&&e.data.size) st.chunks.push(e.data); };
    r.onerror=e=>logErr("recorder",e&&e.error||new Error("recorder error"));
    return r;
  }

  /* Start, on the Record tab: count-in, then record until the player stops playing */
  async function start(){
    if(st.phase!=="idle") return;
    st.msg=""; st.lastTake=null;
    if(!supported()){ st.msg=window.MediaRecorder?"This browser can't keep takes.":"Recording isn't available in this browser. On an iPhone, update iOS; on a computer, try Chrome."; render(); return; }
    stopPlayback(true);
    if(typeof seqStop==="function") seqStop();
    ensureAudio(); unlockEl();            /* inside the tap */
    const my=++st.gen; st.from="tool"; st.song=null; st.recOwner=owner();
    st.phase="ask"; render();
    if(!(await freeSpace())){ if(my===st.gen){ st.phase="idle"; st.msg="You've kept "+MAX+" takes. Delete one (or tap Kept on one so it can be replaced) to record a new take."; render(); } return; }
    const ok=await arm(my);
    if(my!==st.gen) return;
    if(!ok){ st.phase="idle"; render(); return; }
    if(!isShown()){ closeInput(); st.phase="idle"; render(); return; }
    /* 4 clicks, then record on the 1 */
    st.phase="count"; st.levels=[]; render();
    ensureAudio();
    const beat=60/COUNT_BPM, t0=ctx.currentTime+0.15;
    for(let i=0;i<4;i++){ click(t0+i*beat,i===0); st.countTimers.push(setTimeout(()=>{ const c=$("recCount"); if(c) c.textContent=String(4-i); },(0.15+i*beat)*1000)); }
    st.poll=setInterval(()=>{ st.levels.push(level()); },50);
    st.countTimers.push(setTimeout(()=>{ if(my===st.gen&&st.phase==="count") begin(my); },(0.15+3*beat)*1000));  /* on the 1, with the 4th click */
  }
  function begin(my){
    clearInterval(st.poll);
    /* the room's level: the quieter half of what was heard during the count-in (the clicks are loud) */
    const l=st.levels.slice().sort((a,b)=>a-b); st.floor=l.length?l[Math.floor(l.length*0.3)]:-70;
    if(!isFinite(st.floor)) st.floor=-70;
    try{ st.rec=makeRecorder(); st.rec.start(1000); }
    catch(e){ logErr("start recording",e); closeInput(); st.phase="idle"; st.msg="Recording didn't start on this device."; render(); return; }
    st.phase="rec"; st.recStart=performance.now()/1000; st.heard=false; st.loudRun=0; st.lastSound=st.recStart;
    render();
    st.poll=setInterval(()=>watch(my),50);
  }
  function watch(my){
    if(my!==st.gen||st.phase!=="rec") return;
    const now=performance.now()/1000, db=level(), el=now-st.recStart;
    /* playing starts only after sound lasts 3 checks in a row (about 150 ms): a count-in click heard
       through the phone's own speaker is about 50 ms, so it never counts as playing */
    if(loud(db)){ st.loudRun=(st.loudRun||0)+1; if(st.heard||st.loudRun>=3){ st.heard=true; st.lastSound=now; } } else st.loudRun=0;
    const m=$("recLevel"); if(m) m.style.width=Math.max(0,Math.min(100,(db+70)*1.6))+"%";
    const tm=$("recClock"); if(tm) tm.textContent=fmtSecs(el);
    if(el>=MAX_SECS){ finish("max"); return; }
    if(st.from!=="tool") return;           /* play-along: the take ends with the music */
    if(st.heard && now-st.lastSound>=QUIET_END){ finish("quiet"); return; }
    if(!st.heard && el>=NOTHING_SECS){ finish("nothing"); return; }
    const h=$("recHint"); if(h){ const t=st.heard?"Recording. Stop playing for "+QUIET_END+" seconds and it stops by itself.":"Recording. Start playing whenever you're ready."; if(h.textContent!==t) h.textContent=t; }
  }
  function closeInput(){ clearInterval(st.poll); st.poll=null; st.countTimers.forEach(clearTimeout); st.countTimers=[]; if(st.input){ try{ st.input.close(); }catch(_){} st.input=null; } }

  /* the take ends. why: quiet, max, stop, nothing, left, micoff, playalong */
  function finish(why){
    const from=st.from, song=st.song, kind=from==="playalong"?"song":st.kind;
    if(st.phase==="ask"){ st.gen++; st.phase="idle"; closeInput(); if(typeof LGMic!=="undefined") LGMic.cancel(); render(); return; }
    if(st.phase==="count"){ st.gen++; st.phase="idle"; closeInput(); if(why==="stop") st.msg="Stopped before recording began. Nothing was kept."; render(); return; }
    if(st.phase!=="rec") return;
    if(owner()!==st.recOwner){ discard(); return; }   /* the account changed before the watch saw it: nothing is kept */
    st.gen++;
    const now=performance.now()/1000, rawSecs=now-st.recStart;
    /* a take that ended by itself on quiet loses its silent tail (it still plays a little of it) */
    const secs=Math.max(0,Math.min(rawSecs, why==="quiet"?st.lastSound-st.recStart+TAIL:rawSecs));
    const heard=st.heard, rec=st.rec; st.rec=null;
    st.phase="saving"; render();
    const done=async()=>{
      closeInput();
      const parts=st.chunks; st.chunks=[];
      const keepIt=(from==="playalong"||heard) && secs>=1 && why!=="nothing" && parts.length;
      if(!keepIt){
        st.phase="idle";
        const m=why==="nothing"?"Nothing was heard, so nothing was kept. Play closer to the phone and try again.":"That take was too short to keep.";
        if(from==="playalong") paNote(m); else st.msg=m;
        render(); return;
      }
      const blob=new Blob(parts,{type:(rec&&rec.mimeType)||st.mime||"audio/webm"});
      let buf; try{ buf=await blob.arrayBuffer(); }catch(e){ logErr("read recording",e); }
      const meta={id:"t"+Date.now().toString(36)+Math.random().toString(36).slice(2,7), owner:st.recOwner, at:Date.now(),  /* the player who started it */
        kind, label:from==="playalong"&&song?song.title:null, song:song?song.title:null, from,
        secs:Math.round(secs*10)/10, mime:blob.type, bytes:blob.size, kept:false};
      let res=null, err=null;
      if(owner()!==meta.owner){ st.phase="idle"; const m="The account on this phone changed, so that take was not kept."; if(from==="playalong") paNote(m); else st.msg=m; render(); return; }
      if(buf) try{ res=await save(meta,buf); }catch(e){ err=e; }
      st.phase="idle";
      if(!res){
        const m=err&&err.name==="AllKept"?"You've kept "+MAX+" takes, so this one wasn't saved. Delete one to make room.":
          err&&/quota/i.test(err.name+" "+err.message)?"Your phone is out of space for takes. Delete a take and try again.":"This take couldn't be saved on this device.";
        if(err&&err.name!=="AllKept") logErr("save",err);
        if(from==="playalong") paNote(m); else st.msg=m;
        render(); return;
      }
      if(from==="tool"&&typeof plAdd==="function"&&secs>=1) try{ plAdd(LOG_KIND[kind]||"song",Math.round(secs)); }catch(_){}
      st.lastTake=res.take.id;
      st.msg=why==="left"?"You left the screen, so the take ended. It's saved below.":why==="max"?"Takes stop after "+(MAX_SECS/60)+" minutes. It's saved below.":why==="micoff"?"The microphone switched off, so the take ended. It's saved below.":"";
      if(res.dropped.length) st.msg=(st.msg?st.msg+" ":"")+"Your oldest take was removed to keep "+MAX+" (Keep stops that).";
      await refresh();
      if(from==="playalong"){ paTaken(res.take,res.dropped.length); return; }
      if(st.autoPlay&&(why==="quiet"||why==="max"||why==="stop")&&isShown()) play(res.take.id);
    };
    try{
      /* a short wait after stop: some Safari versions hand over the last piece of sound just after "stop" */
      if(rec&&rec.state!=="inactive"){ rec.onstop=()=>{ setTimeout(done,120); }; try{ rec.requestData(); }catch(_){} rec.stop(); }
      else done();
    }catch(e){ logErr("stop recording",e); done(); }
  }
  function stop(){ finish("stop"); }
  /* the account changed while a take was starting or recording: it stops and nothing is kept */
  function discard(){
    if(st.phase==="idle"||st.phase==="saving") return;
    const from=st.from, rec=st.rec; st.rec=null; st.gen++;
    if(rec){ rec.ondataavailable=null; rec.onstop=null; try{ if(rec.state!=="inactive") rec.stop(); }catch(_){} }
    st.chunks=[]; closeInput(); if(typeof LGMic!=="undefined") LGMic.cancel();
    st.phase="idle";
    const m="The account on this phone changed, so that take was stopped and not kept.";
    if(from==="playalong"){ paNote(m); if(typeof pa!=="undefined"&&pa.playing&&typeof paStop==="function") paStop(); } else st.msg=m;
    render();
  }

  /* ---------- play-along: Record ---------- */
  let paRec=false;
  function paToggleRec(btn){
    paRec=!paRec; if(btn){ btn.classList.toggle("on",paRec); btn.classList.toggle("red",paRec); btn.setAttribute("aria-pressed",String(paRec)); }
    paNote(paRec?"Record is on: your take starts with Play along and ends when the music stops. It stays on this phone.":"");
  }
  function paChip(){ return '<button type="button" class="chip rec-pachip '+(paRec?'on red':'')+'" aria-pressed="'+paRec+'" onclick="LGRec.paToggle(this)"><span class="rec-dot" aria-hidden="true"></span>Record</button>'; }
  function paNote(html){ st.paMsg=html; const n=$("paTake"); if(n) n.innerHTML=html?'<span>'+html+'</span>':''; }
  function paTaken(t,dropped){
    const n=$("paTake"); if(!n) return;
    n.innerHTML='<span><b>Take saved</b> ('+fmtSecs(t.secs)+') on this phone.'+(dropped?' Your oldest take was removed to keep '+MAX+'.':'')+'</span>'+
      '<span class="rec-parow"><button type="button" class="btn ghost" id="paListen" onclick="LGRec.play(\''+t.id+'\')">Listen back</button>'+
      '<button type="button" class="btn ghost" onclick="LGRec.allTakes()">All takes</button></span>';
  }
  /* Play along pressed with Record on: the microphone first (asked once), then the music and the take together */
  async function paStart(playFn){
    if(!paRec){ playFn(); return; }
    if(st.phase==="ask") return;            /* a second tap while the microphone starts: the first tap starts both */
    if(st.phase!=="idle"){ paNote("The last take is still saving. Playing without recording."); playFn(); return; }
    if(!supported()){ paNote("Recording isn't available in this browser. Playing without recording."); playFn(); return; }
    stopPlayback(true); ensureAudio(); unlockEl();
    const my=++st.gen; st.from="playalong"; st.song=(typeof pa!=="undefined"&&pa.song)||null; st.phase="ask"; st.recOwner=owner();
    paNote("Getting the microphone ready...");
    if(!(await freeSpace())){ if(my===st.gen){ st.phase="idle"; paNote("You've kept "+MAX+" takes. Delete one in Tools, Record and listen, to record again. Playing without recording."); playFn(); } return; }
    const ok=await arm(my);
    if(my!==st.gen) return;
    if(!ok){ st.phase="idle"; paNote((st.msg||"No microphone.")+" Playing without recording."); st.msg=""; playFn(); return; }
    if(typeof pa!=="undefined"&&!pa.open){ closeInput(); st.phase="idle"; return; }
    if(!paRec){ closeInput(); st.phase="idle"; paNote(""); playFn(); return; }   /* Record turned off while the microphone started: play, once, without recording */
    try{ st.rec=makeRecorder(); st.rec.start(1000); }
    catch(e){ logErr("start recording",e); closeInput(); st.phase="idle"; paNote("Recording didn't start on this device. Playing without recording."); playFn(); return; }
    st.phase="rec"; st.recStart=performance.now()/1000; st.heard=true; st.lastSound=st.recStart;
    st.poll=setInterval(()=>watch(my),50);
    paNote('<span class="rec-live"><span class="rec-dot" aria-hidden="true"></span>Recording</span> It stops when the music stops.');
    playFn();
  }
  function paStopped(){ if(st.from==="playalong"&&(st.phase==="rec"||st.phase==="ask")) finish("playalong"); }
  function allTakes(){ if(typeof closePlayAlong==="function") closePlayAlong(); open(); }

  /* ---------- another account signed in on this page ---------- */
  function ownerChanged(){ return st.loaded && st.listOwner!==undefined && st.listOwner!==owner(); }
  async function accountChanged(){ stopPlayback(true); st.confirmDel=null; st.confirmAll=false; st.lastTake=null; st.msg=""; st.takes=[]; await refresh(); }
  setInterval(()=>{
    if(ownerChanged()&&(isShown()||st.playing)) accountChanged();   /* first: it clears the message */
    if(st.phase!=="idle"&&st.phase!=="saving"&&owner()!==st.recOwner) discard();
  },1000);

  /* ---------- the screen ---------- */
  function isShown(){ const s=$("t-record"); return !!(s&&s.classList.contains("active")); }
  function open(){ if(typeof switchTab==="function") switchTab("record"); }
  function setKind(k){ if(!kindOk(k)||st.phase!=="idle") return; st.kind=k; LS.set("lg_rec_kind",k); render(); }
  function setAuto(){ st.autoPlay=!st.autoPlay; LS.set("lg_rec_autoplay",st.autoPlay); render(); }
  async function keep(id){
    if(ownerChanged()){ await accountChanged(); return; }
    const t=st.takes.find(x=>x.id===id); if(!t) return;
    try{ await setKept(id,!t.kept); }catch(e){ logErr("keep",e); toast("That didn't save. Try again"); }
    await refresh();
  }
  async function remove(id){
    if(ownerChanged()){ await accountChanged(); return; }
    if(st.confirmDel!==id){ st.confirmDel=id; render(); clearTimeout(remove._h); remove._h=setTimeout(()=>{ if(st.confirmDel===id){ st.confirmDel=null; render(); } },5000); return; }
    st.confirmDel=null;
    if(st.playing&&st.playing.id===id) stopPlayback(true);
    try{ await removeIds([id]); toast("Take deleted from this phone"); }catch(e){ logErr("delete",e); toast("That take couldn't be deleted. Try again"); }
    if(st.lastTake===id) st.lastTake=null;
    await refresh();
  }
  async function removeAll(){
    if(ownerChanged()){ await accountChanged(); return; }
    if(!st.confirmAll){ st.confirmAll=true; render(); clearTimeout(removeAll._h); removeAll._h=setTimeout(()=>{ st.confirmAll=false; render(); },5000); return; }
    st.confirmAll=false; stopPlayback(true);
    try{ await removeAllMine(); toast("All your takes are deleted from this phone"); }catch(e){ logErr("delete all",e); toast("Those takes couldn't be deleted. Try again"); }
    st.lastTake=null; await refresh();
  }
  function whenText(at){
    const d=new Date(at), now=new Date(), day=x=>x.toDateString();
    const time=d.toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}).toLowerCase();
    if(day(d)===day(now)) return "Today "+time;
    const y=new Date(now); y.setDate(now.getDate()-1);
    if(day(d)===day(y)) return "Yesterday "+time;
    return d.getDate()+" "+["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][d.getMonth()]+" "+time;
  }
  const PLAY_I='<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const PAUSE_I='<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z"/></svg>';
  function takeRow(t){
    const kname=(KINDS.find(k=>k[0]===t.kind)||KINDS[3])[1];
    const title=t.label?esc(t.label):"Take "+(t.n||"")+" &middot; "+kname;
    const playing=st.playing&&st.playing.id===t.id, del=st.confirmDel===t.id;
    return '<li class="rec-take'+(t.id===st.lastTake?' new':'')+(playing?' playing':'')+'">'+
      '<button type="button" class="rec-play" id="recPlay_'+t.id+'" onclick="LGRec.play(\''+t.id+'\')" aria-label="'+(playing?'Stop':'Play')+' '+title.replace(/&middot;/g,'')+'">'+(playing?PAUSE_I:PLAY_I)+'</button>'+
      '<div class="rec-info"><b>'+title+'</b><small>'+whenText(t.at)+' &middot; <span id="recTime_'+t.id+'">'+(playing?"0:00 / ":"")+fmtSecs(t.secs)+'</span>'+(t.from==="playalong"?' &middot; with play-along':'')+'</small>'+
      '<div class="rec-bar"><i id="recBar_'+t.id+'"></i></div></div>'+
      '<div class="rec-acts"><button type="button" class="chip rec-keep '+(t.kept?'on':'')+'" aria-pressed="'+!!t.kept+'" onclick="LGRec.keep(\''+t.id+'\')">'+(t.kept?'&#9733; Kept':'&#9734; Keep')+'</button>'+
      '<button type="button" class="chip rec-del'+(del?' on red':'')+'" onclick="LGRec.remove(\''+t.id+'\')">'+(del?'Delete? Tap again':'Delete')+'</button>'+
      (typeof LGReview!=="undefined"?LGReview.chip(t):'')+'</div></li>';
  }
  function render(){
    const box=$("recBox"); if(!box) return;
    const ph=st.phase, busy=ph!=="idle";
    let main;
    if(ph==="count") main='<div class="rec-stage"><div class="rec-big" id="recCount">4</div><p class="rec-hint">Count-in. Recording starts on the 1.</p></div>';
    else if(ph==="rec"&&st.from==="tool") main='<div class="rec-stage live"><div class="rec-live"><span class="rec-dot" aria-hidden="true"></span>Recording <b id="recClock">0:00</b></div>'+
      '<div class="f12-meter" aria-hidden="true"><i id="recLevel"></i></div><p class="rec-hint" id="recHint">Recording. Start playing whenever you\'re ready.</p></div>';
    else if(ph==="rec") main='<div class="rec-stage"><p class="rec-hint">Recording with play-along. It ends when the music stops.</p></div>';
    else if(ph==="saving") main='<div class="rec-stage"><p class="rec-hint">Saving your take on this phone...</p></div>';
    else if(ph==="ask") main='<div class="rec-stage"><p class="rec-hint">Getting the microphone ready...</p></div>';
    else main='<div class="rec-stage"><p class="rec-hint">Press Start, then pick up your guitar. 4 clicks count you in, and it stops by itself when you stop playing.</p></div>';
    const btn=(ph==="count"||ph==="rec")&&st.from==="tool"?'<button type="button" class="btn ghost" id="recStop" onclick="LGRec.stop()">Stop now</button>':
      '<button type="button" class="btn rec-go" id="recStart" onclick="LGRec.start()" '+(busy?'disabled':'')+'><span class="rec-dot" aria-hidden="true"></span>Start recording</button>';
    const n=st.takes.length, kept=st.takes.filter(x=>x.kept).length;
    box.innerHTML=
      '<div class="card rec-card">'+
        '<div class="rec-kinds" role="group" aria-label="What are you playing?"><span>What are you playing?</span>'+KINDS.map(k=>'<button type="button" class="chip '+(k[0]===st.kind?'on':'')+'" aria-pressed="'+(k[0]===st.kind)+'" onclick="LGRec.kind(\''+k[0]+'\')" '+(busy?'disabled':'')+'>'+k[1]+'</button>').join("")+'</div>'+
        main+
        (st.msg?'<p class="rec-msg" id="recMsg">'+esc(st.msg)+'</p>':'')+
        '<div class="f6-row">'+btn+'</div>'+
        '<div class="rec-opts"><button type="button" class="chip '+(st.autoPlay?'on':'')+'" aria-pressed="'+st.autoPlay+'" onclick="LGRec.auto()">Play it back by itself</button>'+
          (typeof LGMic!=="undefined"?'<button type="button" class="chip" onclick="LGMic.openPrivacy()">Microphone and privacy</button>':'')+'</div>'+
        '<p class="f6-note">To record over drums and bass, open a song\'s Play along and turn on Record.</p>'+
      '</div>'+
      '<div class="card rec-list"><div class="rec-lhead"><b>Your takes</b><small>'+(n?n+' of '+MAX+(kept?' &middot; '+kept+' kept':''):'')+'</small></div>'+
        (n?'<ul class="rec-takes" aria-live="polite">'+st.takes.map(takeRow).join("")+'</ul>':'<p class="f6-note">'+(st.loaded?'No takes yet. Your first one will show here.':'Loading...')+'</p>')+
        '<p class="f6-note">'+(typeof LGReview!=="undefined"?'Takes stay on this phone only: nothing is uploaded, and no one else hears them, unless you pay for a teacher review and choose to send one. ':'Takes stay on this phone only: nothing is uploaded, and no one else hears them. ')+'Up to '+MAX+' are kept; a new one replaces your oldest take that isn\'t marked Keep. Clearing your browser\'s data for this app removes them.</p>'+
        (n?'<button type="button" class="btn ghost rec-delall" onclick="LGRec.removeAll()">'+(st.confirmAll?'Delete all '+n+' takes? Tap again':'Delete all my takes')+'</button>':'')+
      '</div>';
    if(st.playing) tick();
  }

  /* leaving the tab ends a take (it is saved) and stops playback; showing it loads the list */
  (function(){
    const sec=$("t-record"); if(!sec||typeof MutationObserver==="undefined") return;
    let was=sec.classList.contains("active");
    new MutationObserver(()=>{
      const on=sec.classList.contains("active"); if(on===was) return; was=on;
      if(on){ refresh(); if(typeof LGReview!=="undefined") LGReview.refresh(); return; }
      if(st.from==="tool"&&st.phase!=="idle"&&st.phase!=="saving") finish("left");
      stopPlayback(true); st.confirmDel=null; st.confirmAll=false;
    }).observe(sec,{attributes:true,attributeFilter:["class"]});
  })();
  document.addEventListener("visibilitychange",()=>{ if(document.hidden) stopPlayback(); });

  window.LGRec={open,start,stop,play,stopPlayback,remove,removeAll,keep,kind:setKind,auto:setAuto,list,refresh,
    paStart,paStopped,paToggle:paToggleRec,paChip,allTakes,isOn:()=>paRec,
    state:()=>({phase:st.phase,from:st.from,takes:st.takes.length,playing:st.playing?st.playing.id:null,msg:st.msg,heard:st.heard,floor:st.floor}),
    MAX,MAX_SECS,_save:save,
    audio:getAudio, render};   /* F11 (js/review.js): the sound of a take for its own player, and a redraw */
  render();
})();
