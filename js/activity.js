/* ============ F13 and S2: PLAYER ACTIVITY RECORD (PostHog) ============
   docs/001-app-next-version-prd.md, section 5 (row F13) and 5d ("Privacy");
   docs/003-stuck-feedback-loop.md, decisions 1, 2, 3 and 11 and section 4 (part S2).

   Who is recorded: only a player who is signed in, is on the buyer list, and has said yes to
   "Usage data" (asked once at first sign-in, off until a yes; the switch is on the Account screen; saved in public.player_settings.usage_data,
   docs/sql/009-s2-usage-data.sql). Until all three are known, PostHog's library is not even
   loaded, so nothing leaves the phone. Signed out, or the switch off: nothing is sent.

   This file loads PostHog itself (project 630321, US Cloud; the project key is a public,
   write-only client key, like the Supabase publishable key in js/account.js) and then:
   - identify with the account number (the Supabase user id) only: no email, no name;
   - reset on sign-out, so the next player on the same phone starts as someone new;
   - the app's own events, each with a short fixed list of properties (LGActivity.EVENTS);
   - session recordings for 1 session in 5, with typed fields and the text that shows an email masked;
   - every event checked before it leaves the phone: an email address or a sign-in token in any
     property is taken out (recordings are compressed by then: the masking protects those).
   Other features send their events through LGActivity.track(name, props) (milestones: F14;
   the weekly board and points: F15). Most hooks wrap the app's own functions from here, so those
   files stay as they are; js/lessons.js calls lessonPaused and lessonLeft. Nothing here changes
   what the player sees apart from the "Usage data" switch, and if PostHog is blocked or missing
   every call does nothing. */
(function(){
  "use strict";
  const PH_KEY="phc_mrF97JRg6A9g3prw3YWXC8EDmxrrhwek2uZzTqQnbynm";
  const PH_HOST="https://us.i.posthog.com";
  const PH_LIB="https://us-assets.i.posthog.com/static/1.467.5/array.js";   /* one fixed version: muteRetries() and the masking are tested against it, so it changes only with a pull request */
  const PRIVACY_URL="https://leanguitarist.com/privacy-policy";

  /* The events and the only properties each may carry. */
  const EVENTS={
    app_opened:["signed_in","standalone"],
    practice_logged:["kind","seconds","plan_day"],
    plan_day_ticked:["day"],
    lesson_done:["lesson","how"],
    milestone_earned:["code"],
    board_joined:["name_style"],
    points_switched:["on"],
    /* S2 (docs/003-stuck-feedback-loop.md, section 4) */
    screen_opened:["screen"],
    screen_left:["screen","seconds"],
    lesson_paused:["lesson","position_s","share"],
    lesson_left:["lesson","position_s","share"],
    exercise_retried:["lesson","exercise","tempo","target"],
    drill_done:["pair","changes","best_before","by_ear"],
    chord_check_done:["chord","strings","ringing","muted","wrong","finger"],
    routine_stopped:["step","seconds","plan_day"],
    song_stopped:["song","part","tempo","seconds"]
  };
  const RECORD_ONE_IN=5;              /* recordings: 1 session in 5 */
  const REOPEN_MS=30*60*1000;         /* back after 30 minutes away counts as opening the app again */
  const QUEUE_MAX=60;                 /* events kept while the player's choice is not known yet */
  const EMAIL_RE=/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  const TOKEN_RE=/((?:access|refresh|provider)_token|token_hash|code)=[^&#\s"]*/gi;

  let ready=false, queue=[], who=null, hiddenAt=0, sampledFor="", leaving=false;
  let usageOn=null;                   /* this player's "Usage data" choice: null until it is known */
  let lib=null, starting=null, gen=0; /* gen: goes up on every sign-in, sign-out and switch, so a late answer is dropped */
  let needAsk=false;                  /* this player has never answered the question: it is on screen, nothing is loaded */
  let hold=false;                     /* events wait only for a signed-in buyer, from the buyer check passing until the choice is known and PostHog has started; nothing from before sign-in is kept */
  let openedFor=null, sentN=0, checkedAt=0;
  let stopped=false;                  /* true from the moment sending must stop */
  let outN=0, attempt=0; const OUT_CAP=3000;
  const EVENT_CAP=600;                /* the most app events one visit sends (a stuck control or a loop cannot run up PostHog usage) */

  function ph(){ const p=window.posthog; return (p && !p.__lgBlock && typeof p.capture==="function") ? p : null; }
  function run(fn){
    if(ready){ if(++sentN>EVENT_CAP) return; try{ const p=ph(); if(p) fn(p); }catch(_){} }
    else if(hold && usageOn===true){ queue.push(fn);   /* only once this player's Yes is known: nothing done before it waits */ if(queue.length>QUEUE_MAX) queue.shift(); }
  }

  /* ---- what may leave the phone ---- */
  function clean(v){
    if(typeof v==="string" && v.charCodeAt(0)===31 && v.charCodeAt(1)===139) return v;   /* a compressed piece of a recording: hidden by the masking in config(), and changing it would only break it */
    if(typeof v==="string") return v.replace(EMAIL_RE,"[email]").replace(TOKEN_RE,"$1=[removed]");
    if(Array.isArray(v)) return v.map(clean);
    if(v && typeof v==="object"){ const o={}; Object.keys(v).forEach(k=>{ o[k]=clean(v[k]); }); return o; }
    return v;
  }
  /* The library puts the phone's time zone (a city's name, "Australia/Brisbane") and language on every event: the
     privacy policy names neither, so both are taken off (found by the fresh reader, 23 Dec 2026). */
  const PLACE_KEYS=/^\$(initial_)?(timezone|timezone_offset|browser_language|browser_language_prefix)$/;
  const PERSON_KEYS=/^(email|\$email|name|\$name|first_name|last_name|phone)$/i;
  function beforeSend(ev){
    if(!ev) return ev;
    if(stopped) return null;          /* switched off or signed out: see halt() */
    if(++outN>OUT_CAP) return null;   /* everything PostHog sends in one visit, its own tap records included */
    /* PostHog works out a city, postcode and map position from the IP address unless told not to: the
       privacy policy does not name a location, so every event says no (found in PostHog, 22 Dec 2026) */
    ev.properties=Object.assign({},ev.properties,{$geoip_disable:true});
    [ev.properties,ev.$set,ev.$set_once,ev.properties.$set,ev.properties.$set_once].forEach(o=>{
      if(o && typeof o==="object") Object.keys(o).forEach(k=>{ if(PLACE_KEYS.test(k)) delete o[k]; }); });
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
      out[k]=(typeof v==="number"||typeof v==="boolean")?v:String(v).slice(0,80); } });
    return out;
  }

  function track(name,p){
    if(!EVENTS[name]) return false;
    const pr=props(name,p), now=leaving;
    /* while the page is going away the event is sent at once, so it is not lost with the page */
    run(x=>{ if(now) x.capture(name,pr,{transport:"sendBeacon"}); else x.capture(name,pr); });
    return true;
  }

  /* ---- PostHog's library: loaded by this file, and only for a player it may record ----
     Netlify used to add PostHog's snippet to the page; until that snippet is taken out it must not
     start PostHog by itself (it would record signed-out visitors and players with the switch off).
     The stand-in below makes that snippet do nothing: it sees __SV and leaves window.posthog alone,
     and its init and register calls land on these empty functions. */
  function block(){
    try{
      const p=window.posthog;
      if(p && p.__lgBlock) return;
      /* a PostHog this file did not start (the old snippet ran first): told to stop, whoever is on the page */
      if(p && p.__loaded){ if(!ready){ try{ p.stopSessionRecording(); }catch(_){} try{ p.opt_out_capturing(); }catch(_){} } return; }
      const nop=function(){};
      window.posthog={__SV:1, __lgBlock:1, _i:[], init:nop, register:nop, capture:nop, identify:nop, reset:nop, people:{}};
    }catch(_){}
  }
  block();
  function loadLib(){
    if(lib) return lib;
    lib=new Promise((res,rej)=>{
      try{
        if(window.posthog && window.posthog.__lgBlock) window.posthog=undefined;
        const s=document.createElement("script");
        s.src=PH_LIB; s.async=true; s.crossOrigin="anonymous";
        s.onload=()=>res();
        s.onerror=()=>{ lib=null; block(); rej(new Error("PostHog did not load")); };
        (document.head||document.documentElement).appendChild(s);
      }catch(e){ lib=null; block(); rej(e); }
    });
    return lib;
  }
  /* advanced_disable_flags: the app uses no feature flags (the 1-in-5 recording choice is made
     here), and the /flags request sends person properties, $initial_current_url with the sign-in
     link's #access_token among them, without passing through before_send. */
  /* With the /flags request off, PostHog's library never learns from its server that the project
     records sessions, so no recording could start (found 18 Dec 2026: 25 visits, none recorded).
     The library reads the same answer from this object when it is there, so the app hands it the
     recording settings itself and no extra request is made. The same answer turns tap capture on: without
     autocapture_opt_out:false the library sent no taps at all (found by the fresh reader, 23 Dec 2026). */
  function remoteConfig(){
    try{ const w=window; w._POSTHOG_REMOTE_CONFIG=w._POSTHOG_REMOTE_CONFIG||{};
      w._POSTHOG_REMOTE_CONFIG[PH_KEY]={ config:{ autocapture_opt_out:false, sessionRecording:{ endpoint:"/s/", recorderVersion:"v2", scriptConfig:{script:"posthog-recorder"} }, supportedCompression:["gzip","gzip-js"] }, siteApps:[] };
    }catch(_){}
  }
  /* Recordings copy each element's attributes too, and some hold words (a song's title in data-k, a label
     in aria-label, a link's address): every attribute that can is emptied. States the styles need
     ("true", "false", a short number) and the look (class, id, style, pictures) stay, so never put a player's words in a class or an id. */
  function hideAttr(name,value,el){
    const n=String(name).toLowerCase(), v=String(value);
    if(/^(true|false|\d{1,4})$/.test(v)) return value;
    if(/^(data-|aria-|on)/.test(n) || /^(title|alt|value|placeholder|label|name|content|download|srcdoc|action)$/.test(n)) return "";
    if(/^(xlink:)?href$/.test(n)){ const t=String((el&&el.tagName)||"").toLowerCase(); if(t==="a"||t==="area"||t==="base") return ""; }
    return value;
  }
  function config(){
    return { api_host:PH_HOST, defaults:"2026-05-30", person_profiles:"identified_only",
      before_send:beforeSend, mask_all_element_attributes:true, mask_all_text:true,   /* taps are recorded without the text of what was tapped */
      advanced_disable_flags:true, advanced_disable_decide:true,
      persistence_name:"lg_app",   /* the app's own storage name: the website uses the same project, and under the shared name the app would read the website's cookie and join a player's website visits to their account number (found 23 Dec 2026) */
      cross_subdomain_cookie:false,   /* the account number stays with the app: by default its cookie goes to every leanguitarist.com address, the website too, even with the switch off */
      request_batching:false,   /* each event goes at once: a queue would still be sent up to 3 seconds after the switch went off */
      disable_session_recording:true,   /* no visit is recorded unless sample() picks it (1 in 5) */
      enable_recording_console_log:false,   /* the project has console capture on; the app's own log lines are not for PostHog */
      session_recording:{maskAllInputs:true, maskTextSelector:"*", maskAttributeFn:hideAttr} };   /* recordings show the screens and the taps with every piece of text hidden: text a player typed is shown back in many places (own songs, setlist, notes) */
  }

  /* ---- recordings: 1 session in 5, decided from the session's own id ---- */
  function oneIn(id,n){ let h=2166136261; for(let i=0;i<id.length;i++){ h^=id.charCodeAt(i); h=Math.imul(h,16777619); } return ((h>>>0)%n)===0; }
  function sample(id){
    if(!id || id===sampledFor || !ready) return;
    sampledFor=id;
    const p=ph(); if(!p) return;
    try{ if(oneIn(String(id),RECORD_ONE_IN)) p.startSessionRecording(); else p.stopSessionRecording(); }catch(_){}
  }

  /* ---- start and stop ---- */
  /* PostHog's library keeps a request that failed (a weak connection) and sends it again later, past
     before_send and past its own opt-out, so events could still go out after the switch went off
     (found by the fresh reader, 23 Dec 2026). Every request asks this limiter first; while sending is
     stopped it says no, and the waiting request is dropped. */
  function muteRetries(p){
    try{ const rl=p.rateLimiter; if(!rl || rl.__lg || typeof rl.isServerRateLimited!=="function") return;
      const f=rl.isServerRateLimited;
      rl.isServerRateLimited=function(){ return stopped || f.apply(this,arguments); };
      rl.__lg=1;
    }catch(_){}
  }
  /* A request that failed before a stop must not go out after the next start either (player A's under A's number once
     player B has signed in, or after Off then On). Each request is marked with the run it was made in; one from
     an earlier run is dropped, waiting or already on its way when the stop came (found by the fresh reader, 23 Dec 2026).
     tests/click/s2-off.mjs checks this against the real library. */
  let runN=0;
  function dropOldRetries(p){
    try{ const k=Object.keys(p).find(x=>p[x] && typeof p[x].retriableRequest==="function"), q=k&&p[k];
      if(!q || q.__lg || typeof p._send_request!=="function") return;
      const old=o=>!!o && o.lgRun!==undefined && o.lgRun!==runN, f=q.retriableRequest, s=p._send_request;
      q.retriableRequest=function(o){ if(old(o)) return; if(o && o.lgRun===undefined) o.lgRun=runN; return f.apply(this,arguments); };
      p._send_request=function(o){ if(old(o)) return; return s.apply(this,arguments); };   /* a spare guard: the library's own unload path, not used while request_batching is off */
      q.__lg=1;
    }catch(_){}
  }
  /* The last player signed out while PostHog was not loaded (their switch was off), so their account number
     is still kept on this phone: dropped before anything of the new player's is sent. */
  function dropOther(p,id){ try{ const u=typeof p.get_property==="function" ? p.get_property("$user_id") : null; if(u && u!==id) p.reset(true); }catch(_){} }
  /* Starts PostHog for the signed-in player `id`, whose switch is on. */
  function begin(id){
    if(ready || starting) return starting;
    const mine=()=>who===id && usageOn===true;
    starting=loadLib().then(()=>{
      starting=null;
      if(!mine()){ if(who && who!==id && usageOn===true) begin(who); return; }   /* another player signed in while the library was loading */
      const p=window.posthog; if(!p || typeof p.init!=="function") return;
      stopped=false;
      if(!p.__loaded){ remoteConfig(); p.init(PH_KEY,config()); }
      muteRetries(p); dropOldRetries(p); dropOther(p,id);
      /* a player who switched it off, or a sign-out, on this phone earlier */
      try{ if(typeof p.has_opted_out_capturing==="function" && p.has_opted_out_capturing()) p.opt_in_capturing({captureEventName:false}); }catch(_){}
      try{ p.register({brand:"LEA112", site:"member-toolkit"}); }catch(_){}
      try{ p.identify(id); }catch(_){}   /* the account number only: no person properties */
      ready=true;
      try{ if(typeof p.onSessionId==="function") p.onSessionId(sample); }catch(_){}
      /* the visit starts here for PostHog: nothing from before the sign-in or before a Yes is sent */
      if(openedFor!==id) opened();
      if(curScreen){ screenAt=Date.now(); track("screen_opened",{screen:curScreen}); }
      const q=queue; queue=[]; q.forEach(fn=>{ if(++sentN>EVENT_CAP) return; try{ fn(p); }catch(_){} });
    }).catch(()=>{ starting=null; });
    return starting;
  }
  /* Stops sending from this phone: the switch went off, or the player signed out. */
  function halt(reset){
    /* first of all: PostHog's library hands over the recording it still holds when it is stopped or opted
       out, so a recorded visit sent one more piece after the switch went off (found 22 Dec 2026) */
    stopped=true; runN++;
    gen++; queue=[]; sampledFor="";
    const p=ph(), was=ready; ready=false;
    if(!p || (!was && !p.__loaded)) return;
    try{ p.stopSessionRecording(); }catch(_){}
    if(reset){ try{ p.reset(true); }catch(_){} }   /* true: a new device number too, so two players on one phone are not linked by it */
    try{ p.opt_out_capturing(); }catch(_){}
  }

  /* ---- the "Usage data" switch ----
     Kept on this phone per player ("lg_usage:<account number>": {on, dirty}) and in
     player_settings.usage_data. A choice made here that is not saved yet (dirty) wins over the
     account's and is sent again at the next sign-in. */
  function useKey(u){ return "lg_usage:"+u; }
  function useGet(u){ try{ const v=JSON.parse(localStorage.getItem(useKey(u))||"null"); return v && typeof v.on==="boolean" ? v : null; }catch(_){ return null; } }
  function useSet(u,v){ try{ localStorage.setItem(useKey(u),JSON.stringify(v)); }catch(_){} }
  function ops(kind,task,x){ try{ if(window.LGOps){ if(kind==="err") LGOps.logError(task,x); else LGOps.logCost(task,"supabase:call",1); } }catch(_){} }
  function db(){ return (typeof sb!=="undefined" && sb) ? sb : null; }
  /* the column or the table is not there yet (the SQL file not run): the switch still works on this phone */
  function noColumn(e){ const c=String((e&&e.code)||""); return c==="42703"||c==="42P01"||c==="PGRST204"||c==="PGRST205"||/usage_data|does not exist|schema cache/i.test(String((e&&e.message)||"")); }
  /* one save at a time, in the order the player chose: an older On can never land after a newer Off */
  let saving=Promise.resolve();
  function useSave(u,on){ const next=saving.then(()=>useSaveNow(u,on),()=>useSaveNow(u,on)); saving=next.catch(()=>{}); return next; }
  async function useSaveNow(u,on){
    const s=db(); if(!s) return false;
    const cur0=useGet(u); if(cur0 && cur0.on!==on) return false;   /* the player has chosen again since: only the latest choice is written */
    ops("cost","usage data: save");
    try{
      const {error}=await s.from("player_settings").upsert({user_id:u, usage_data:on},{onConflict:"user_id"});
      if(error){ if(noColumn(error)) return "device";   /* the SQL file not run yet: kept on this phone (still marked unsaved), not an error */
        ops("err","usage data: save",error); return false; }
      const cur=useGet(u); if(cur && cur.on===on) useSet(u,{on, dirty:false});
      return true;
    }catch(e){ ops("err","usage data: save",e); return false; }
  }
  /* The player's choice: true (yes), false (not now, or switched off), "ask" when the player has never
     been asked (requirements decision 11 as changed 18 Dec 2026: the app asks before it tracks), or
     null when it cannot be known now. Only true loads or sends anything. */
  async function useLoad(u,live){
    const ok=()=>!live || live();   /* the caller still wants this answer: only then is anything written */
    const local=useGet(u);
    /* the account cannot be read: only a choice made on this phone and not yet saved counts; an
       answer copied from the account earlier may be out of date (an Off given on another device) */
    const kept=()=>local && local.dirty ? local.on : null;
    /* an unsaved "off" on this phone holds at once. An unsaved "on" is checked against the account
       first: a "no" given on another device since then wins (when the two disagree, no wins). */
    if(local && local.dirty && local.on===false){ if(ok()) useSave(u,false); return false; }
    const s=db(); if(!s) return kept();
    ops("cost","usage data: read");
    try{
      const {data,error}=await s.from("player_settings").select("usage_data").eq("user_id",u).maybeSingle();
      if(error){ if(!noColumn(error)) ops("err","usage data: read",error); const l=useGet(u); return l && l.dirty ? l.on : (noColumn(error) ? (l ? l.on : "ask") : null); }
      if(!ok()) return null;
      const v=data?data.usage_data:null;
      const now=useGet(u);
      if(now && now.dirty){
        if(now.on===true && v===false && local && local.dirty && local.on===true){ useSet(u,{on:false, dirty:false}); return false; }  /* the unsaved "on" from an earlier visit, and the account says no */
        useSave(u,now.on); return now.on;                               /* answered or switched while the read was on its way, or an unsaved choice to send */
      }
      if(v===true || v===false){ useSet(u,{on:v, dirty:false}); return v; }
      /* no row, or no answer in the account yet: this phone's own answer if it has one (sent again), else ask */
      if(now){ useSet(u,{on:now.on, dirty:true}); useSave(u,now.on); return now.on; }
      return "ask";
    }catch(e){ ops("err","usage data: read",e); return kept(); }
  }
  /* An Off given on another device stops this one too: the choice is read again when the app comes back on
     screen and every 5 minutes while it stays open. A local choice made meanwhile (gen) wins over a late answer. */
  function recheck(){
    if(!who || needAsk) return;
    /* not known yet (the account could not be read): tried again every minute, with nothing loaded or sent meanwhile */
    if(Date.now()-checkedAt<(usageOn===null?60000:300000)) return;
    try{ if(document.visibilityState==="hidden") return; }catch(_){}
    if(usageOn===null){ decide(who); return; }
    const id=who, g=gen; checkedAt=Date.now();
    const live=()=>g===gen && who===id && !needAsk;
    useLoad(id,live).then(on=>{ if(!live() || on==="ask") return;
      if(on===usageOn){ if(on===true && !ready) begin(id); return; }   /* the library did not load earlier: tried again */
      if(on===null){ if(usageOn===true){ usageOn=null; halt(false); drawSwitch(); } return; }   /* the account cannot be read: tracking pauses until it can */
      usageOn=on; if(on===true){ gen++; begin(id); } else halt(false); drawSwitch(); }).catch(()=>{});
  }
  try{ setInterval(recheck,60000); }catch(_){}
  function decide(id){
    const g=++gen; checkedAt=Date.now();
    return useLoad(id,()=>g===gen && who===id).then(on=>{
      if(g!==gen || who!==id) return;
      if(on==="ask"){ usageOn=false; needAsk=true; hold=false; halt(false); drawAsk(); }
      else{ usageOn=on; needAsk=false; if(on===true) begin(id); else halt(false); }
      drawSwitch();
    }).catch(()=>{});
  }

  /* ---- who is playing ---- */
  /* Kept on the phone so a sign-out before this visit's account check still resets. */
  const WHO_KEY="lg_ph_who";
  function whoGet(){ try{ return localStorage.getItem(WHO_KEY); }catch(_){ return null; } }
  function whoSet(v){ try{ if(v) localStorage.setItem(WHO_KEY,"1"); else localStorage.removeItem(WHO_KEY); }catch(_){} }
  function identify(user){
    const id=user && user.id ? String(user.id) : "";
    if(!/^[0-9a-f-]{36}$/i.test(id) || who===id) return;
    /* another player on this phone with no sign-out between (a sign-in link opened in a second tab):
       the first player's PostHog identity is dropped before anything of the new player's is decided */
    if(who!==null){ queue=[]; halt(true); }
    who=id; whoSet(true); usageOn=null; hold=true; needAsk=false; askGone();
    return decide(id);
  }
  function forget(){
    attempt++;   /* first, so a sign-out always cancels a buyer check still on its way */
    if(who===null && !whoGet()) return;
    who=null; whoSet(false); usageOn=null; hold=false; openedFor=null; needAsk=false; askGone();
    halt(true);
  }

  function setUsage(on,say){
    const id=who; if(!id) return;
    needAsk=false; askGone();
    usageOn=on; useSet(id,{on, dirty:true});
    if(on){ gen++; begin(id); }
    else halt(false);
    drawSwitch();
    const g=gen;
    useSave(id,on).then(ok=>{ if(!say || g!==gen || who!==id) return;
      try{ if(typeof toast==="function") toast(ok==="device"?(on?"Usage data on, on this device":"Usage data off, on this device"):ok?(on?"Usage data on":"Usage data off"):(on?"Usage data on, on this device. We couldn't save it to your account":"Usage data off on this device. We'll save it to your account when you're back online")); }catch(_){} });
  }
  function toggleUsage(){ setUsage(usageOn!==true,true); }

  /* ---- the question, asked once (decision 11): nothing is loaded or sent before a Yes ----
     Wording: adzup-framework Projects/LEA112_Lean_Guitarist/Brand_Core/LEA112_Privacy_Wording_App_Usage.md, Option 5.
     "Not now" is an answer too: it is saved, the switch stays off and the question does not come back.
     The card sits under the sign-in and Account screens (z-index below .gate), so it shows once the app does, and under every
     pop-up and overlay (60 and up), so it never covers the player's controls. */
  const POLICY_NOTE=true;   /* Option 9's one line above the question (the wording file's table: it goes live with part S2). Set false to take it out */
  function answer(yes){ if(!who || !needAsk) return; setUsage(!!yes,false); }
  function askGone(){ try{ const el=document.getElementById("udAsk"); if(el && el.parentNode) el.parentNode.removeChild(el); askRoom(0); }catch(_){} }
  /* room under every screen while the card is up, so the last button on a page can be scrolled clear of it */
  function askRoom(h){ try{ const m=document.querySelector("main"); if(m && m.style) m.style.paddingBottom=h?(h+28)+"px":""; }catch(_){} }
  function askHtml(){
    return (POLICY_NOTE?'<p class="sismall" id="udAskNote" style="margin:0 0 8px">We\'ve updated our privacy policy. <a href="'+PRIVACY_URL+'" target="_blank" rel="noopener">Read it</a></p>':'')+
      '<p id="udAskT" style="margin:0 0 12px;font-size:15px;line-height:1.45"><b>Help us make the app better?</b> We\'ll see how you use it, never your name, email or what you type.</p>'+
      '<div style="display:flex;gap:10px"><button type="button" class="btn" id="udYes" style="flex:1;justify-content:center" onclick="LGActivity.answer(true)">Yes</button>'+
      '<button type="button" class="btn ghost" id="udNo" style="flex:1;justify-content:center" onclick="LGActivity.answer(false)">Not now</button></div>';
  }
  function drawAsk(){
    try{
      if(!who || !needAsk || document.getElementById("udAsk") || !document.body) return;
      const el=document.createElement("div");
      el.id="udAsk"; el.className="ph-no-capture"; el.setAttribute("role","region"); el.setAttribute("aria-labelledby","udAskT");
      el.style.cssText="position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:50;max-width:520px;margin:0 auto;background:var(--paper,#fff);color:var(--ink,#141414);border:1px solid var(--line,#e3ddd6);border-radius:16px;padding:14px 16px;box-shadow:0 10px 30px rgba(0,0,0,.2)";
      el.innerHTML=askHtml();
      document.body.appendChild(el);
      askRoom(el.offsetHeight||0);
    }catch(_){}
  }

  /* The switch and its line on the Account screen (js/account.js showSignin("account")). */
  /* ph-no-capture: PostHog does not record the tap on the switch itself, so the tap that turns it off sends nothing after it */
  function switchHtml(){
    const on=usageOn===true;
    return '<div class="rmrow" id="udRow"><span id="udLbl">Usage data</span>'+
      '<button type="button" class="rmsw ph-no-capture" id="udSw" role="switch" aria-checked="'+on+'" aria-labelledby="udLbl" onclick="LGActivity.toggleUsage()"></button></div>'+
      '<p class="sismall" id="udNote" style="margin-bottom:12px">On: our analytics tool records how you use the app under your account number, never your name, your email or anything you type, so we can fix what\'s hard, and we may email you a question if you look stuck. Off: the analytics tool and those emails both stop. '+
      '<a href="'+PRIVACY_URL+'" target="_blank" rel="noopener">Privacy policy</a></p>';
  }
  function drawSwitch(){
    try{
      const g=document.getElementById("loginGate"), b=document.getElementById("siBody");
      if(!g || !b || !g.dataset || g.dataset.screen!=="account" || !who) return;
      const sw=document.getElementById("udSw");
      if(sw){ sw.setAttribute("aria-checked",String(usageOn===true)); return; }
      const out=Array.prototype.filter.call(b.querySelectorAll("button"),x=>/signOut\(\)/.test(x.getAttribute("onclick")||""))[0];
      const box=document.createElement("div"); box.id="udBox"; box.innerHTML=switchHtml();
      if(out) b.insertBefore(box,out); else b.appendChild(box);
    }catch(_){}
  }

  /* ---- hooks into the existing code (wrapped, so those files stay as they are) ---- */
  function wrap(name,after,before){
    const f=window[name]; if(typeof f!=="function") return;
    window[name]=function(){
      let b; if(before){ try{ b=before(arguments); }catch(_){} }
      const r=f.apply(this,arguments);
      try{ after(r,arguments,b); }catch(_){}
      return r; };
  }
  /* Sign-in: the buyer check passed (account.js startSession resolves {status:"ok"}). */
  wrap("startSession",(r,args)=>{ const user=args[0];
    const n=attempt;   /* set in the before-hook below: only the latest sign-in attempt's answer counts */
    if(r && typeof r.then==="function") r.then(x=>{ if(n!==attempt) return; if(x && x.status==="ok") identify(user); }).catch(()=>{}); },
    /* before the buyer check even starts: a different account than the one being recorded ends that recording now */
    a=>{ const u=a[0]; if(who!==null && u && u.id && String(u.id)!==who) forget(); attempt++; });
  /* Sign-out: on this device (Sign out, not a buyer) or from another tab or an ended session. */
  wrap("clearSignedIn",()=>forget());
  wrap("onAuthChange",(r,args)=>{ if(args[0]==="SIGNED_OUT" && !args[1]) forget(); });
  wrap("showSignin",()=>drawSwitch());
  /* Practice: every entry the practice log keeps (js/practice-log.js plAdd returns it). */
  wrap("plAdd",e=>{
    if(!e) return;
    if(e.k==="tick") track("plan_day_ticked",{day:e.r});
    else track("practice_logged",{kind:e.k, seconds:e.s, plan_day:e.r});
  });

  /* ---- S2: screens (the app's tabs, js/core.js switchTab) ---- */
  let curScreen="", screenAt=0;
  function activeTab(){ try{ const t=document.querySelector(".tab.active"); return t && t.id ? String(t.id).slice(2) : ""; }catch(_){ return ""; } }
  function screenLeave(){
    if(!curScreen || !screenAt) return;
    const secs=Math.min(86400,Math.max(0,Math.round((Date.now()-screenAt)/1000)));
    screenAt=0;
    track("screen_left",{screen:curScreen, seconds:secs});
  }
  function screenShow(id){
    if(!id) return;
    if(id===curScreen && screenAt) return;
    if(id!==curScreen) screenLeave();
    curScreen=id; screenAt=Date.now();
    track("screen_opened",{screen:id});
  }
  /* read from the page after the switch, so a tab that sends the player on (a lesson with none open) counts once */
  wrap("switchTab",()=>screenShow(activeTab()));

  /* ---- S2: lessons (called from js/lessons.js) ---- */
  function lessonAt(id){
    let pos=0, sh=0;
    try{ if(typeof LGLessons!=="undefined"){ pos=Number((LGLessons.progress(id)||{}).position_s)||0; sh=Math.round((Number(LGLessons.share(id))||0)*100)/100; } }catch(_){}
    return {lesson:id, position_s:Math.round(pos), share:sh};
  }
  function lessonPaused(id){ return track("lesson_paused",lessonAt(id)); }
  function lessonLeft(id){ return track("lesson_left",lessonAt(id)); }

  /* ---- S2: the tempo ladder's "Not yet" (js/tempoladder.js): the same exercise again at the same tempo ---- */
  wrap("fmNotYet",()=>{
    const c=typeof LGLadder!=="undefined" && LGLadder.current ? LGLadder.current() : null;
    if(c) track("exercise_retried",{lesson:c.lesson, exercise:c.ex, tempo:c.bpm, target:c.t});
  });

  /* ---- S2: a finished minute of the chord change drill (js/drill.js drFinish) ---- */
  wrap("drFinish",(r,a,was)=>{
    if(!was || typeof dr==="undefined" || dr.phase!=="done" || !dr.result) return;
    track("drill_done",{pair:dr.pair, changes:dr.result.n, best_before:dr.result.prevBest, by_ear:!!dr.result.byEar});
  },()=>typeof dr!=="undefined" && dr.phase==="run");

  /* ---- S2: a finished chord check (js/chordcheck.js ccSave) ---- */
  wrap("ccSave",()=>{
    if(typeof cc==="undefined" || typeof ccShape!=="function") return;
    const sh=ccShape(); if(!sh) return;
    const name=s=>typeof ccStringName==="function"?ccStringName(s):String(s);
    const fingers=typeof CC_FINGERS!=="undefined"?CC_FINGERS:[];
    const played=sh.frets.map((f,s)=>f==null?null:s).filter(s=>s!=null);
    const by=k=>played.filter(s=>cc.res[s] && cc.res[s].result===k);
    /* the finger the check names first: the muted or wrong string's own finger, or the one leaning on an open string */
    let finger="";
    played.some(s=>{ const r=cc.res[s]; if(!r || (r.result!=="muted" && r.result!=="wrong")) return false;
      if(sh.frets[s]>0) finger=fingers[sh.fingers[s]]||"";
      else if(r.result==="muted"){ const n=[s-1,s+1].filter(x=>x>=0 && x<6 && sh.frets[x]>0 && sh.fingers[x])[0]; if(n!=null) finger=fingers[sh.fingers[n]]||""; }
      return !!finger; });
    track("chord_check_done",{chord:cc.chord, strings:played.length, ringing:by("rings").length,
      muted:by("muted").map(name).join(","), wrong:by("wrong").map(name).join(","), finger});
  });

  /* ---- S2: the 10-minute routine stopped before its end (js/routine.js): Pause, Close or Finish early ---- */
  const RT_NAMES={tune:"tune", change:"changes", strum:"strum", song:"song"};
  function rtSnap(needRunning){
    if(typeof rt==="undefined" || !rt || rt.done || typeof rtState!=="function" || typeof RT_STEPS==="undefined") return null;
    if(needRunning && !rt.stepAt) return null;
    const s=rtState(rt,Date.now()); if(s.done) return null;
    const id=(RT_STEPS[s.step]||{}).id;
    return {step:RT_NAMES[id]||String(id||""), seconds:s.counted.reduce((a,b)=>a+b,0)+(rt.prior||0), plan_day:rt.day||0, _run:String(rt.id||"")};
  }
  /* once per stop: Pause and then "End the routine" (or Close) with no practice between is one stop, not two */
  let rtLast="";
  const rtSent=(r,a,snap)=>{ if(!snap) return;
    const k=snap._run+":"+snap.step+":"+snap.seconds;   /* the run's id as it was before the control ran (Close clears the run) */
    if(k===rtLast) return; rtLast=k;
    track("routine_stopped",{step:snap.step, seconds:snap.seconds, plan_day:snap.plan_day}); };
  wrap("rtPause",rtSent,()=>rtSnap(true));
  wrap("rtClose",rtSent,()=>rtSnap(false));
  wrap("rtFinish",rtSent,()=>rtSnap(false));

  /* the song map's own stop at the end of the song (js/songmap.js smDraw, info.end) */
  let songEnding=false;
  wrap("smDraw",()=>{ songEnding=false; },a=>{ songEnding=!!(a[0] && a[0].end); });
  /* ---- S2: a play-along stopped (js/playalong.js paStop), with the part of the song map it had reached ---- */
  wrap("paStop",(r,a,snap)=>{ if(snap) track("song_stopped",snap); },()=>{
    if(typeof pa==="undefined" || !pa || !pa.playing || songEnding) return null;   /* a song played to its end is not a stop */
    let part=""; try{ const n=document.getElementById("smNow"); part=n?String(n.textContent||"").trim():""; }catch(_){}
    /* only a song from the app's own list is named; anything else is sent as "other", never its title */
    let song="other"; try{
      const own=typeof SONGS!=="undefined" && SONGS.indexOf(pa.song)>=0;   /* the play-along's own song list */
      const pd=pa.tune && typeof SB_SONGS!=="undefined" && SB_SONGS.some(x=>x && x.title===pa.song.title);   /* a Songbook public-domain song with its tune */
      if(pa.song && (own || pd) && typeof songKey==="function") song=String(songKey(pa.song)||"other").replace(/\|undefined$/,""); }catch(_){}   /* a Songbook song has no style */
    if(song==="other") part="";   /* the part of a song that is not named is not sent either */
    return {song, part, tempo:Number(pa.bpm)||0,
      seconds:pa.started?Math.max(0,Math.round((Date.now()-pa.started)/1000)):0};
  });

  function opened(){
    if(!ready) return;                 /* app_opened is a signed-in buyer's, sent once PostHog has started for them */
    openedFor=who;
    const standalone=!!((window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)||navigator.standalone);
    track("app_opened",{signed_in:!!(typeof sbUser!=="undefined"&&sbUser&&typeof accessOk!=="undefined"&&accessOk), standalone});
  }
  function lessonOpen(){ try{ const c=typeof LGLessons!=="undefined" && LGLessons._cur ? LGLessons._cur() : null; return c && c.player ? c.id : null; }catch(_){ return null; } }

  /* A player already signed in on this device (a stored session) is identified again when this
     visit's buyer check passes; until then, and with the switch off, nothing is sent. */
  function boot(){
    opened();
    screenShow(activeTab()||"home");
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="hidden"){ hiddenAt=Date.now(); leaving=true; try{ screenLeave(); } finally{ leaving=false; } }
    else{
      if(hiddenAt && Date.now()-hiddenAt>=REOPEN_MS) opened();
      hiddenAt=0;
      recheck();
      if(curScreen && !screenAt){ screenAt=Date.now(); track("screen_opened",{screen:curScreen}); }
    }
  });
  window.addEventListener("resize",()=>{ const el=document.getElementById("udAsk"); if(el) askRoom(el.offsetHeight||0); });   /* a turned phone: the card's height changes with its width */
  window.addEventListener("pagehide",()=>{ leaving=true; try{ const id=lessonOpen(); if(id!=null) lessonLeft(id); screenLeave(); } finally{ leaving=false; } });
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",boot); else setTimeout(boot,0);

  window.LGActivity={
    EVENTS, track, identify, forget, toggleUsage,
    usageOn:()=>usageOn,
    lessonDone:(id,how)=>track("lesson_done",{lesson:id, how:how||"hand"}),
    lessonPaused, lessonLeft,
    milestone:code=>track("milestone_earned",{code}),
    /* for the tests */
    _clean:clean, _beforeSend:beforeSend, _oneIn:oneIn, _config:config,
    answer,
    _state:()=>({ready, queued:queue.length, who, sampledFor, usageOn, ask:needAsk})
  };
})();
