/* F4: the microphone, shared by every tool that listens (the tuner now; the live
   coach F8, record F10 and chord check F12 later). Sound is processed on the
   device only: this file never records, stores or sends audio anywhere.

   Interface (window.LGMic):
     LGMic.state()            -> "ask" | "notnow" | "ready" | "off" | "blocked" | "unsupported"
     LGMic.ask(opts)          -> Promise<boolean>. Shows our permission screen (opts.title,
                                 opts.text say what the tool listens for), then the browser's
                                 own prompt. Resolves true once the microphone may be used.
                                 Resolves true at once when it already may. "Not now" -> false.
     LGMic.open(opts)         -> Promise<input>. Needs state "ready" (call ask first).
                                 opts.fftSize (default 4096), opts.onEnd(reason) when the input
                                 stops by itself ("hidden", "off", "ended"). Rejects with
                                 name "AbortError" if the player left the app meanwhile.
                                 input = { ctx, analyser, sampleRate, stream, read(Float32Array), close() }
     LGMic.openPrivacy()      -> shows the microphone and privacy settings.
     LGMic.cancel()           -> hides an open microphone screen (a tool closing); a pending
                                 ask() resolves false and nothing is remembered.
     LGMic.onChange(fn)       -> fn(state) whenever the state changes.

   The only thing kept is the player's choice, on this device (localStorage
   "lg_mic"; not synced, not sent). */
(function(){
  const KEY="lg_mic";
  const POLICY="https://leanguitarist.com/privacy-policy";
  let browserPerm="prompt";          // "granted" | "denied" | "prompt", from the Permissions API where it exists
  let stream=null;                   // one shared stream for every open input
  const inputs=new Set();
  const listeners=[];
  let sheetResolve=null;

  const supported=()=>!!(window.isSecureContext!==false&&navigator.mediaDevices&&navigator.mediaDevices.getUserMedia);
  /* Kept in memory too, so the choice holds for this visit when the browser
     blocks storage (some private modes). */
  let memPref=null;
  const pref=()=>{ if(memPref!==null) return memPref; try{return localStorage.getItem(KEY)||""}catch(e){return ""} };
  const setPref=v=>{ memPref=v; try{localStorage.setItem(KEY,v)}catch(e){} emit(); };

  function state(){
    if(!supported()) return "unsupported";
    const p=pref();
    if(p==="off") return "off";
    if(browserPerm==="denied") return "blocked";
    if(p==="yes") return "ready";
    if(p==="notnow") return "notnow";
    return "ask";
  }
  function emit(){ const s=state(); listeners.slice().forEach(fn=>{try{fn(s)}catch(e){}}); }
  function onChange(fn){ listeners.push(fn); }

  /* The Permissions API tells us when the browser already allows or blocks the
     microphone (not every browser supports the "microphone" name; then we learn
     it from getUserMedia). */
  try{
    if(navigator.permissions&&navigator.permissions.query){
      navigator.permissions.query({name:"microphone"}).then(st=>{
        browserPerm=st.state; emit();
        st.onchange=()=>{ browserPerm=st.state; if(st.state!=="granted") stopAll("off"); emit(); };
      }).catch(()=>{});
    }
  }catch(e){}

  function audioCtx(){
    if(typeof ensureAudio==="function"){ ensureAudio(); if(typeof ctx!=="undefined"&&ctx) return ctx; }
    if(!audioCtx._own){ const AC=window.AudioContext||window.webkitAudioContext; audioCtx._own=new AC(); }
    if(audioCtx._own.state==="suspended") audioCtx._own.resume();
    return audioCtx._own;
  }

  /* Raw sound for measuring: the phone's voice clean-up would bend the notes. */
  const CONSTRAINTS={audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false};

  /* One request at a time: a second caller waits for the same one. A request
     that finishes after the player left the app, or after the microphone was
     switched off, is stopped at once and reported as cancelled ("AbortError"). */
  let pending=null, gen=0;
  function getStream(){
    if(stream&&stream.getAudioTracks().some(t=>t.readyState==="live")) return Promise.resolve(stream);
    if(pending) return pending;
    const mine=gen;
    pending=(async()=>{
      let s;
      /* iPhone: record and play together while the microphone is open (core.js LGSound). */
      if(typeof LGSound!=="undefined") LGSound.recording(true);
      try{
        try{ s=await navigator.mediaDevices.getUserMedia(CONSTRAINTS); }
        catch(e){
          /* Some browsers refuse the clean-up switches; retry with defaults. */
          if(e&&(e.name==="OverconstrainedError"||e.name==="TypeError")) s=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
          else throw e;
        }
      } catch(e){ if(typeof LGSound!=="undefined"&&!stream) LGSound.recording(false); throw e; }
      finally { pending=null; }
      browserPerm="granted";
      if(mine!==gen||document.hidden){
        s.getTracks().forEach(t=>{try{t.stop()}catch(e){}});
        if(typeof LGSound!=="undefined"&&!stream) LGSound.recording(false);
        /* The browser said yes, but the app was left meanwhile. (A browser's own
           AbortError, such as a dismissed prompt, has no lgGranted mark.) */
        const e=new Error("microphone request cancelled"); e.name="AbortError"; e.lgGranted=true; throw e;
      }
      stream=s;
      if(typeof LGSound!=="undefined") LGSound.recording(true);   /* again: a stopStream() while the request waited set it back */
      s.getAudioTracks().forEach(t=>{ t.onended=()=>{ if(stream===s) stopAll("ended"); }; });
      return s;
    })();
    return pending;
  }
  function stopStream(){
    if(stream){ stream.getTracks().forEach(t=>{try{t.stop()}catch(e){}}); stream=null; }
    if(typeof LGSound!=="undefined") LGSound.recording(false);
  }
  function stopAll(reason){
    gen++;                                // cancels a request still waiting
    const list=[...inputs]; inputs.clear();
    list.forEach(i=>{ i._dead=true; try{i._src.disconnect()}catch(e){} if(i._onEnd){try{i._onEnd(reason)}catch(e){}} });
    stopStream();
  }

  async function open(opts){
    opts=opts||{};
    if(state()!=="ready") throw new Error("microphone-not-ready");
    const c=audioCtx();
    let s;
    try{ s=await getStream(); }
    catch(e){ const n=e&&e.name; if(n==="NotAllowedError"||n==="SecurityError"){ browserPerm="denied"; emit(); } throw e; }
    if(state()!=="ready"){ if(!inputs.size) stopStream(); throw new Error("microphone-not-ready"); }
    const src=c.createMediaStreamSource(s);
    const an=c.createAnalyser(); an.fftSize=opts.fftSize||4096; an.smoothingTimeConstant=0;
    src.connect(an);                      // never connected to the speakers
    const input={ctx:c,analyser:an,sampleRate:c.sampleRate,stream:s,_src:src,_onEnd:opts.onEnd,_dead:false,
      read(buf){ if(input._dead) return false; an.getFloatTimeDomainData(buf); return true; },
      close(){ if(input._dead) return; input._dead=true; inputs.delete(input); try{src.disconnect()}catch(e){} if(!inputs.size) stopStream(); }};
    inputs.add(input);
    return input;
  }

  /* Leaving the app (another tab, the home screen) switches the microphone off,
     so the phone's "microphone in use" light never stays on behind the player. */
  document.addEventListener("visibilitychange",()=>{ if(document.hidden) stopAll("hidden"); });

  /* ---------- the screens ---------- */
  function sheet(){
    let el=document.getElementById("micSheet");
    if(el) return el;
    el=document.createElement("div"); el.id="micSheet"; el.className="micsheet";
    el.innerHTML='<div class="micbox" role="dialog" aria-modal="true" aria-labelledby="micTitle"><div id="micBody"></div></div>';
    /* A tap on the dimmed background or Escape counts as "Not now" (or "Done"). */
    el.addEventListener("click",e=>{ if(e.target===el) dismiss(); });
    el.addEventListener("keydown",e=>{ if(e.key==="Escape"){ e.stopPropagation(); dismiss(); } });
    document.body.appendChild(el);
    return el;
  }
  function showSheet(html){
    const el=sheet(); document.getElementById("micBody").innerHTML=html; el.classList.add("show");
    const t=document.getElementById("micTitle"); if(t){ t.setAttribute("tabindex","-1"); t.focus({preventScroll:true}); }
  }
  let sheetMode="";                       // "ask" or "privacy"
  function dismiss(){ if(sheetMode==="privacy") closePrivacy(); else notNow(); }
  /* For a tool that closes while its sheet is open: hide it, remember nothing. */
  function cancel(){ act++; privacyReturn=null; closeSheet(false); }
  function closeSheet(result){
    const el=document.getElementById("micSheet"); if(el) el.classList.remove("show");
    const r=sheetResolve; sheetResolve=null; if(r) r(result);
  }
  const MIC_SVG='<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15zm6-3.5a6 6 0 0 1-12 0H4a8 8 0 0 0 7 7.9V22h2v-2.6a8 8 0 0 0 7-7.9z"/></svg>';
  const STAYS='<ul class="micpoints">'+
    '<li><b>Sound stays on this device.</b> Your phone or computer works out the notes itself.</li>'+
    '<li><b>Nothing is uploaded.</b> No sound goes to us, to an AI or anywhere else. Only the takes you record (in Record and listen, or with Record on in Play along) are kept, on this device.</li>'+
    '<li><b>It only listens while the tool is open,</b> and stops when you close it or leave the app.</li></ul>';

  function blockedHelp(){
    return '<p class="micsmall">Your browser is blocking the microphone for this app. To allow it: on an iPhone, tap <b>aA</b> (or the page menu) in the address bar, then <b>Website Settings</b>, <b>Microphone</b>, <b>Allow</b>. In Chrome, tap the icon left of the web address, then <b>Permissions</b>, <b>Microphone</b>. Then come back and try again.</p>';
  }

  function permScreen(opts,err){
    const st=state();
    const title=opts.title||"Let the app hear your guitar";
    const text=opts.text||"The app listens to the notes you play so it can help you on the spot.";
    let h='<div class="micicon">'+MIC_SVG+'</div><div class="mick">Microphone</div>'+
      '<h2 class="mich" id="micTitle">'+title+'</h2><p class="micp">'+text+'</p>'+STAYS;
    if(err==="blocked"||st==="blocked") h+=blockedHelp()+'<button type="button" class="btn micbtn" onclick="LGMic._allow()">Try again</button>';
    else if(err==="nomic") h+='<p class="micsmall micerr">We couldn\'t find a microphone on this device. Plug one in or try your phone.</p><button type="button" class="btn micbtn" onclick="LGMic._allow()">Try again</button>';
    else if(err) h+='<p class="micsmall micerr">The microphone didn\'t start. Close other apps that use it, then try again.</p><button type="button" class="btn micbtn" onclick="LGMic._allow()">Try again</button>';
    else h+='<button type="button" class="btn micbtn" id="micAllow" onclick="LGMic._allow()">Allow microphone</button>'+
      '<p class="micsmall">Your browser will ask next. Tap <b>Allow</b> there too.</p>';
    h+='<button type="button" class="btn ghost micbtn" onclick="LGMic._notNow()">Not now</button>'+
      '<button type="button" class="miclink" onclick="LGMic.openPrivacy()">Privacy settings</button>';
    sheetMode="ask"; showSheet(h);
  }
  let lastOpts={};
  function ask(opts){
    opts=opts||{}; lastOpts=opts;
    const st=state();
    if(st==="ready") return Promise.resolve(true);
    if(st==="unsupported"){
      sheetMode="ask";
      showSheet('<div class="micicon">'+MIC_SVG+'</div><h2 class="mich" id="micTitle">Listening isn\'t available here</h2>'+
        '<p class="micp">This browser can\'t share the microphone with the app. Try Safari on an iPhone, or Chrome. Tap mode still works: tap a string to hear its note.</p>'+
        '<button type="button" class="btn micbtn" onclick="LGMic._notNow()">OK</button>');
      return new Promise(r=>{ sheetResolve=r; });
    }
    if(sheetResolve){ const r=sheetResolve; sheetResolve=null; r(false); }
    permScreen(opts);
    return new Promise(r=>{ sheetResolve=r; });
  }
  /* Each Allow or switch press gets a number; "Not now", Done, a background tap,
     Escape or a tool closing moves the number on, so a browser answer that
     arrives after the player backed out changes nothing and shows nothing. */
  let act=0;
  const stale=my=>{ if(my===act) return false; if(!inputs.size) stopStream(); return true; };
  async function allow(){
    const my=++act;
    const b=document.getElementById("micAllow"); if(b){ b.disabled=true; b.textContent="Waiting for your browser..."; }
    try{
      audioCtx();                         // inside the tap, so the sound engine may start on iPhone
      await getStream();
      if(stale(my)) return;
      setPref("yes");
      if(!inputs.size) stopStream();      // open() takes it again; the browser remembers the yes
      closeSheet(true);
    }catch(e){
      if(stale(my)) return;
      const n=e&&e.name;
      if(n==="AbortError"&&e.lgGranted){ setPref("yes"); closeSheet(true); return; }   // allowed, then left the app
      if(n==="AbortError"){ permScreen(lastOpts); return; }                            // prompt dismissed: ask again, remember nothing
      if(n==="NotAllowedError"||n==="SecurityError"||n==="PermissionDeniedError"){ browserPerm="denied"; emit(); permScreen(lastOpts,"blocked"); }
      else if(n==="NotFoundError"||n==="DevicesNotFoundError") permScreen(lastOpts,"nomic");
      else permScreen(lastOpts,"failed");
      if(window.LGOps&&LGOps.logError) try{LGOps.logError("mic",e)}catch(_){}
    }
  }
  function notNow(){ act++; if(pref()!=="off") setPref("notnow"); closeSheet(false); }

  function privacyScreen(){
    const st=state();
    const on=st==="ready"||(pref()==="yes");
    let status;
    if(st==="unsupported") status="This browser can't share the microphone with the app.";
    else if(st==="blocked") status="Your browser is blocking the microphone for this app.";
    else if(on) status="On. Tools listen only while they are open.";
    else status="Off. The tuner plays each string's note for you to tune by ear.";
    let h='<div class="mick">Settings</div><h2 class="mich" id="micTitle">Microphone and privacy</h2>'+
      '<div class="microw"><span><b>Use the microphone</b><small>'+status+'</small></span>'+
      (st==="unsupported"?'':'<button type="button" class="micsw" role="switch" aria-checked="'+(on&&st!=="blocked")+'" aria-label="Use the microphone" onclick="LGMic._toggle()"></button>')+'</div>'+
      (st==="blocked"?blockedHelp():'')+
      '<h3 class="mich3">What happens to the sound</h3>'+STAYS+
      '<h3 class="mich3">What is kept</h3><p class="micp">Your choice on this switch, on this device. Takes you record (in Record and listen, or with Record on in Play along) stay on this device only: up to 20, a new one replacing your oldest take not marked Keep, until you delete them there.</p>'+
      '<h3 class="mich3">Camera</h3><p class="micp">Not used. If camera features come later, each will be its own choice, off until you turn it on.</p>'+
      '<p class="micsmall">Turning this off stops the app listening. To remove the browser\'s own permission too, use your browser\'s settings for this website. See our <a href="'+POLICY+'" target="_blank" rel="noopener">Privacy policy</a>.</p>'+
      '<button type="button" class="btn micbtn" onclick="LGMic._closePrivacy()">Done</button>';
    sheetMode="privacy"; showSheet(h);
  }
  let privacyReturn=null;
  function openPrivacy(){
    /* Opened from the permission screen: come back to it afterwards. */
    privacyReturn=sheetResolve?lastOpts:null;
    privacyScreen();
  }
  async function toggle(){
    const st=state();
    const my=++act;
    if(st==="ready"||pref()==="yes"&&st!=="blocked"){ setPref("off"); stopAll("off"); privacyScreen(); return; }
    const sw=document.querySelector("#micBody .micsw"); if(sw) sw.disabled=true;
    try{ audioCtx(); await getStream(); if(stale(my)) return; setPref("yes"); if(!inputs.size) stopStream(); }
    catch(e){ if(stale(my)) return; const n=e&&e.name; if(n==="AbortError"&&e.lgGranted) setPref("yes"); else if(n==="AbortError"){ /* prompt dismissed: no change */ } else { if(n==="NotAllowedError"||n==="SecurityError"){ browserPerm="denied"; } setPref("notnow"); } }
    privacyScreen();
  }
  function closePrivacy(){
    act++;
    if(privacyReturn&&sheetResolve){
      const o=privacyReturn; privacyReturn=null;
      if(state()==="ready") closeSheet(true); else permScreen(o);
      return;
    }
    closeSheet(state()==="ready");
  }

  window.LGMic={state,ask,open,openPrivacy,onChange,cancel,
    _allow:allow,_notNow:notNow,_toggle:toggle,_closePrivacy:closePrivacy};
})();
