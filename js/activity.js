/* ============ F13: PLAYER ACTIVITY RECORD (PostHog) ============
   docs/001-app-next-version-prd.md, section 5 (row F13) and 5d ("Privacy").
   PostHog itself is added by Netlify's snippet injection at the end of <body> (project 630321,
   US Cloud). This file only talks to it:
   - identify on sign-in, with the account number (the Supabase user id) only: no email, no name;
   - reset on sign-out, so the next player on the same phone starts as someone new;
   - the app's own events, each with a short fixed list of properties (LGActivity.EVENTS);
   - session recordings for 1 session in 5, with the text that shows an email masked;
   - every event checked before it leaves the phone: an email address or a sign-in token in any
     property is taken out.
   Other features send their events through LGActivity.track(name, props) (milestones: F14;
   the weekly board and points: F15). Nothing here changes what the player sees, and if
   PostHog is blocked or missing every call does nothing. */
(function(){
  "use strict";
  /* The events and the only properties each may carry. */
  const EVENTS={
    app_opened:["signed_in","standalone"],
    practice_logged:["kind","seconds","plan_day"],
    plan_day_ticked:["day"],
    lesson_done:["lesson","how"],
    milestone_earned:["code"],
    board_joined:["name_style"],
    points_switched:["on"],
    /* the stuck-point feedback loop (docs/003-stuck-feedback-loop.md section 4), sent from js/usage.js */
    screen_opened:["screen"],
    screen_left:["screen","seconds"],
    lesson_paused:["lesson","position_s","share"],
    lesson_left:["lesson","position_s","share"],
    exercise_retried:["lesson","exercise","tempo","target"],
    drill_done:["pair","changes","best_before"],
    chord_check_done:["chord","strings","rings","muted","wrong","finger"],
    routine_stopped:["step","seconds"],
    song_stopped:["song","part","tempo"]
  };
  /* PostHog project 630321 (US Cloud). The project key is a public client key, kept in code like
     the Supabase publishable key in js/account.js. PH_KEY empty: the key the page already has is
     used (Netlify's snippet), and without a snippet nothing loads. The snippet's key answers
     "invalid or has expired" (checked 18 Dec 2026), so PH_KEY must be set from PostHog's project
     settings before this goes live (docs/003-stuck-feedback-loop.md, S2). */
  const PH_KEY="";
  const PH_HOST="https://us.i.posthog.com";
  /* "Usage data" (requirements decision 11): on unless the player turned it off. Kept on the phone
     so it holds before sign-in; js/usage.js syncs it with player_settings.usage_data. */
  const USAGE_KEY="lg_usage_data";
  function usageOn(){ try{ return localStorage.getItem(USAGE_KEY)!=="0"; }catch(_){ return true; } }
  const RECORD_ONE_IN=5;              /* recordings: 1 session in 5 */
  const REOPEN_MS=30*60*1000;         /* back after 30 minutes away counts as opening the app again */
  const MASK=["#loginGate",".rmmail",".rmnote",".ph-mask"].join(",");  /* text that can show an email or a first name */
  const EMAIL_RE=/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  const TOKEN_RE=/((?:access|refresh|provider)_token|token_hash|code)=[^&#\s"]*/gi;

  let ready=false, queue=[], who=null, hiddenAt=0, sampledFor="";

  function ph(){ const p=window.posthog; return (p && typeof p.capture==="function") ? p : null; }
  function run(fn){ if(ready){ try{ const p=ph(); if(p) fn(p); }catch(_){} } else queue.push(fn); }

  /* ---- what may leave the phone ---- */
  function clean(v){
    if(typeof v==="string") return v.replace(EMAIL_RE,"[email]").replace(TOKEN_RE,"$1=[removed]");
    if(Array.isArray(v)) return v.map(clean);
    if(v && typeof v==="object"){ const o={}; Object.keys(v).forEach(k=>{ o[k]=clean(v[k]); }); return o; }
    return v;
  }
  const PERSON_KEYS=/^(email|\$email|name|\$name|first_name|last_name|phone)$/i;
  function beforeSend(ev){
    if(!ev) return ev;
    try{
      if(ev.properties) ev.properties=clean(ev.properties);
      /* person properties too: $initial_current_url holds the sign-in link's #access_token */
      ["$set","$set_once"].forEach(k=>{ if(ev[k] && typeof ev[k]==="object") ev[k]=clean(ev[k]); });
      ["$set","$set_once"].forEach(k=>{ const s=ev[k]||(ev.properties&&ev.properties[k]);
        if(s && typeof s==="object") Object.keys(s).forEach(x=>{ if(PERSON_KEYS.test(x)) delete s[x]; }); });
    }catch(_){}
    return ev;
  }
  function props(name,p){
    const allow=EVENTS[name]||[], out={};
    allow.forEach(k=>{ if(p && p[k]!==undefined && p[k]!==null){ const v=p[k];
      out[k]=(typeof v==="number"||typeof v==="boolean")?v:String(v).slice(0,40); } });
    return out;
  }

  function track(name,p){
    if(!EVENTS[name] || !usageOn()) return false;
    const pr=props(name,p);
    run(x=>x.capture(name,pr));
    return true;
  }

  /* ---- who is playing ---- */
  /* Kept on the phone so a sign-out before this visit's account check still resets. */
  const WHO_KEY="lg_ph_who";
  function whoGet(){ try{ return localStorage.getItem(WHO_KEY); }catch(_){ return null; } }
  function whoSet(v){ try{ if(v) localStorage.setItem(WHO_KEY,"1"); else localStorage.removeItem(WHO_KEY); }catch(_){} }
  function identify(user){
    const id=user && user.id ? String(user.id) : "";
    if(!/^[0-9a-f-]{36}$/i.test(id) || who===id) return;
    who=id; whoSet(true);
    if(!usageOn()) return;
    run(x=>x.identify(id));   /* the account number only: no person properties */
  }
  function forget(){
    if(who===null && !whoGet()) return;
    who=null; whoSet(false);
    run(x=>x.reset());
  }

  /* ---- recordings: 1 session in 5, decided from the session's own id ---- */
  function oneIn(id,n){ let h=2166136261; for(let i=0;i<id.length;i++){ h^=id.charCodeAt(i); h=Math.imul(h,16777619); } return ((h>>>0)%n)===0; }
  function sample(id){
    if(!id || id===sampledFor) return;
    sampledFor=id;
    const p=ph(); if(!p) return;
    if(!usageOn()){ try{ p.stopSessionRecording(); }catch(_){} return; }
    try{ if(oneIn(String(id),RECORD_ONE_IN)) p.startSessionRecording(); else p.stopSessionRecording(); }catch(_){}
  }

  /* ---- the snippet's own init gets the cleaning from its very first event ----
     This file loads before Netlify's PostHog snippet, so it can add before_send and the
     recording masks to the snippet's posthog.init call; set_config in start() then only
     repeats them. Without this the first $pageview, sent at init, would leave uncleaned. */
  /* advanced_disable_flags: the app uses no feature flags (the 1-in-5 recording choice is made
     here), and the /flags request sends person properties, $initial_current_url with the sign-in
     link's #access_token among them, without passing through before_send. */
  const INIT_EXTRA={ before_send:beforeSend, mask_all_element_attributes:true, advanced_disable_flags:true, advanced_disable_decide:true };
  function hookInit(v){
    if(v && typeof v.init==="function" && !v.__lgInit){
      const i=v.init;
      v.init=function(k,c,n){ const cfg=Object.assign({},c,INIT_EXTRA);
        cfg.session_recording=Object.assign({},c&&c.session_recording,{maskAllInputs:true, maskTextSelector:MASK});
        return i.call(this,PH_KEY||k,cfg,n); };
      try{ Object.defineProperty(v,"__lgInit",{value:1}); }catch(_){ v.__lgInit=1; }
    }
    return v;
  }
  (function watchPosthog(){
    try{
      const d=Object.getOwnPropertyDescriptor(window,"posthog");
      if(d && !d.configurable) return;
      if(d && !d.get && d.value && d.value.__loaded) return;      /* already started: nothing to add */
      let cur=d && !d.get ? d.value : undefined; const g=d&&d.get, st=d&&d.set;
      Object.defineProperty(window,"posthog",{configurable:true,
        get(){ return hookInit(g ? g.call(window) : cur); },
        set(v){ if(st) st.call(window,v); else cur=v; }});
    }catch(_){}
  })();

  /* ---- PostHog loaded from here (S2), so the app no longer needs Netlify's snippet ----
     The stub queues every call until PostHog's own script (array.js) has loaded, as PostHog's
     standard snippet does. Nothing loads while "Usage data" is off, and nothing loads twice: a
     page that already has posthog (the snippet, while it is still injected) is left as it is. */
  const STUB=["init","capture","identify","reset","register","set_config","startSessionRecording",
    "stopSessionRecording","opt_out_capturing","opt_in_capturing","onSessionId"];
  function load(){
    if(window.posthog || !PH_KEY || !usageOn()) return false;
    const st=[]; st._i=[]; st.__SV=1;
    STUB.forEach(m=>{ if(m!=="init") st[m]=function(){ st.push([m].concat([].slice.call(arguments))); }; });
    st.init=function(k,c,n){ st._i.push([k,c,n]); };
    window.posthog=st;
    const s=document.createElement("script"); s.async=true; s.crossOrigin="anonymous";
    s.src=PH_HOST.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js";
    (document.head||document.documentElement).appendChild(s);
    window.posthog.init(PH_KEY,{api_host:PH_HOST, defaults:"2026-05-30", person_profiles:"identified_only",
      session_recording:{maskAllInputs:true}});
    window.posthog.register({brand:"LEA112", site:"member-toolkit"});
    return true;
  }
  /* "Usage data" switched: off stops capture and recording at once; on starts them again. */
  function setUsage(on){
    try{ if(on) localStorage.removeItem(USAGE_KEY); else localStorage.setItem(USAGE_KEY,"0"); }catch(_){}
    if(on){ if(!window.posthog) load(); const p=ph(); if(p){ try{ p.opt_in_capturing(); }catch(_){} } if(sampledFor){ const id=sampledFor; sampledFor=""; sample(id); } start(); }
    else { const p=ph(); if(p){ try{ p.stopSessionRecording(); p.opt_out_capturing(); }catch(_){} } }
    return on;
  }

  /* ---- start once the snippet has made window.posthog ---- */
  function start(){
    if(ready) return;
    const p=ph(); if(!p) return;
    if(!usageOn()){ try{ p.opt_out_capturing(); }catch(_){} }
    try{
      p.set_config({
        before_send:beforeSend,
        session_recording:{maskAllInputs:true, maskTextSelector:MASK},
        mask_all_element_attributes:true
      });
      if(typeof p.onSessionId==="function") p.onSessionId(sample);
    }catch(_){}
    ready=true;
    const q=queue; queue=[]; q.forEach(fn=>{ try{ fn(p); }catch(_){} });
  }
  function opened(){
    const standalone=!!((window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)||navigator.standalone);
    track("app_opened",{signed_in:!!(typeof sbUser!=="undefined"&&sbUser&&typeof accessOk!=="undefined"&&accessOk), standalone});
  }

  /* ---- hooks into the existing code (wrapped, so those files stay as they are) ---- */
  function wrap(name,after){
    const f=window[name]; if(typeof f!=="function") return;
    window[name]=function(){ const r=f.apply(this,arguments); try{ after(r,arguments); }catch(_){} return r; };
  }
  /* Sign-in: the buyer check passed (account.js startSession resolves {status:"ok"}). */
  wrap("startSession",(r,args)=>{ const user=args[0];
    if(r && typeof r.then==="function") r.then(x=>{ if(x && x.status==="ok") identify(user); }).catch(()=>{}); });
  /* Sign-out: on this device (Sign out, not a buyer) or from another tab or an ended session. */
  wrap("clearSignedIn",()=>forget());
  wrap("onAuthChange",(r,args)=>{ if(args[0]==="SIGNED_OUT" && !args[1]) forget(); });
  /* Practice: every entry the practice log keeps (js/practice-log.js plAdd returns it). */
  wrap("plAdd",e=>{
    if(!e) return;
    if(e.k==="tick") track("plan_day_ticked",{day:e.r});
    else track("practice_logged",{kind:e.k, seconds:e.s, plan_day:e.r});
  });

  /* A player already signed in on this device (a stored session) is the same person again;
     PostHog keeps them identified between visits, and identify() is called once more when
     the buyer check passes. */
  function boot(){
    load();
    start();
    if(!ready){ let n=0; const t=setInterval(()=>{ start(); if(ready||++n>40) clearInterval(t); },250); }
    opened();
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="hidden") hiddenAt=Date.now();
    else if(hiddenAt && Date.now()-hiddenAt>=REOPEN_MS){ hiddenAt=0; opened(); }
  });
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",boot); else setTimeout(boot,0);

  /* PostHog's own script loaded by load() calls init from its queue; hookInit adds the cleaning. */
  window.LGActivity={
    EVENTS, track, identify, forget, usageOn, setUsage, PH_KEY,
    lessonDone:(id,how)=>track("lesson_done",{lesson:id, how:how||"hand"}),
    milestone:code=>track("milestone_earned",{code}),
    /* for the tests */
    _clean:clean, _beforeSend:beforeSend, _oneIn:oneIn, _state:()=>({ready, queued:queue.length, who, sampledFor}), _load:load
  };
})();
