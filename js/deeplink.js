/* A link to one lesson: app.leanguitarist.com/#lesson-<lessons.id>, for the buttons in the members'
   portal, and #lessons (the lesson library). Signed in and allowed, the lesson opens; a locked or
   unknown id stays on the Lessons tab. Signed out, the wanted lesson is kept for an hour, so it opens
   after the 6-digit code, or after the emailed link, which starts the app again without the address.
   Where it is kept, and who may read it (outside check round 3: tabs never touch each other's lesson):
   - this tab's memory and its own session storage: the tab that was asked, and that tab reloading;
   - the browser's shared storage, one entry per request under its own key, written only while signed
     out. Only a page that starts from the emailed sign-in link reads it, and it takes the newest.
   A tab writes and removes its own request only (an entry over an hour old is tidied by anyone), so
   the library, another lesson or the plain app in another tab can neither erase a waiting lesson nor
   pick it up. Only the lesson's number, the time and a random request id are kept.
   Loaded after lessons.js, course.js and home.js, before main.js. */
const LGDeepLink=(function(){
  const KEY="lg-wanted-lesson";
  const MAX_AGE=60*60*1000; /* 60 minutes, as the sign-in code (js/pending-code.js) */
  /* pend: the lesson THIS tab was asked for, {id, at, rid}. rid names the request, so this tab only
     ever removes its own entry from the shared storage. */
  let pend=null, run=0;
  let moved=false, timer=null; /* moved: the player tapped somewhere else while the lesson was on its way */

  const parse=hash=>{ const m=/^#lesson-(\d{1,15})$/.exec(String(hash||"")); return m?Number(m[1]):null; };
  const current=v=>{ const age=Date.now()-(v&&v.at); return !!v && Number.isInteger(v.id) && age>=0 && age<MAX_AGE; };
  /* the emailed sign-in link lands on the app's address with the session in it */
  const signInReturn=hash=>/(^#|&)access_token=/.test(String(hash||""));
  /* read now: sign-in (js/account.js, started by main.js) takes the session out of the address */
  let fromEmail=false; try{ fromEmail=signInReturn(location.hash); }catch(_){}
  function shared(){ try{ return window.localStorage; }catch(_){ return null; } }
  function own(){ try{ return window.sessionStorage; }catch(_){ return null; } }
  const read=(st,k)=>{ try{ return JSON.parse(st.getItem(k)||"null"); }catch(_){ return null; } };
  const drop=(st,k)=>{ try{ st.removeItem(k); }catch(_){} };

  /* what this tab kept for itself before it reloaded, or null */
  function kept(){
    const v=read(own(),KEY);
    if(v && current(v) && /^[a-z0-9]+$/.test(String(v.rid||""))) return {id:v.id, at:v.at, rid:v.rid};
    drop(own(),KEY);
    return null;
  }
  /* every request still waiting in the shared storage, oldest first; an entry over an hour old or unreadable is removed */
  function waiting(){
    const st=shared(), keys=[], out=[];
    try{ for(let i=0;i<st.length;i++){ const k=st.key(i); if(k && k.indexOf(KEY+":")===0) keys.push(k); } }catch(_){}
    for(const k of keys){
      const v=read(st,k), rid=k.slice(KEY.length+1);
      if(current(v) && /^[a-z0-9]+$/.test(rid)) out.push({id:v.id, at:v.at, rid});
      else drop(st,k);
    }
    return out.sort((a,b)=>a.at-b.at);
  }
  /* forgets this tab's lesson: its own copies, never another tab's request */
  function clear(){
    const p=pend||kept(); pend=null;
    drop(own(),KEY);
    if(p) drop(shared(),KEY+":"+p.rid);
  }
  function save(id){
    clear(); /* an older lesson this tab was asked for goes first */
    pend={id, at:Date.now(), rid:Date.now().toString(36)+Math.random().toString(36).slice(2,10)};
    try{ own().setItem(KEY,JSON.stringify(pend)); }catch(_){}
    /* signed out: the emailed sign-in link starts the app in a new tab, which finds the lesson here */
    if(!signedIn()){ try{ shared().setItem(KEY+":"+pend.rid,JSON.stringify({id:pend.id, at:pend.at})); }catch(_){} }
  }
  /* the lesson this tab is still to open */
  function wanted(){ if(pend && !current(pend)) clear(); return pend?pend.id:null; }

  function signedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
  /* Opens the wanted lesson once the player is signed in and what they may watch has been read. */
  async function openWanted(){
    /* a tab in the background leaves the lesson for the one the player is looking at */
    if(!signedIn() || document.visibilityState==="hidden") return;
    const id=wanted(); if(id==null) return;
    const mine=++run;
    try{
      if(typeof LGClub!=="undefined") await LGClub.refresh();
      await LGLessons.load();     /* a read already on its way, which may have started signed out */
      await LGLessons.load(true); /* the signed-in list, and the owner's course lessons */
    }catch(e){ /* the lesson stays wanted, so the next try or a reload can still open it */
      try{ if(window.LGOps) LGOps.logError("lessons: open from a link",e); }catch(_){}
      return;
    }
    if(mine!==run || !signedIn() || wanted()!==id || document.visibilityState==="hidden") return;
    clear();
    if(moved) return;
    const l=LGLessons.byId(id);
    if(l && LGLessons.canPlay(l)) LGLessons.open(id);
    else switchTab("lessons");
  }
  /* sign-in settles in steps: look again for a minute while a lesson is still wanted */
  function watch(){
    if(timer) clearInterval(timer);
    let left=60;
    timer=setInterval(()=>{ if(--left<0 || wanted()==null){ clearInterval(timer); timer=null; return; } if(signedIn()){ clearInterval(timer); timer=null; openWanted(); } },1000);
    if(timer && timer.unref) timer.unref();
  }

  /* true when the address was one of ours */
  function follow(){
    const h=location.hash;
    if(h!=="#lessons" && h.indexOf("#lesson-")!==0) return false;
    if(!document.getElementById("t-lessons")) return false;
    const id=parse(h);
    if(id==null) clear(); else save(id);
    moved=false;
    /* #lesson-<id> is used once: left in the address it would reopen the lesson when the tuner
       closes (history.back) */
    if(h!=="#lessons"){ try{ history.replaceState(null,"",location.pathname+location.search); }catch(_){} }
    switchTab("lessons"); /* signed out, this only picks the tab behind the sign-in gate */
    openWanted();
    if(!signedIn()) watch();
    return true;
  }
  /* On start: the address; else the lesson this same tab was asked for before it reloaded; else, on
     the page the emailed sign-in link opens, the newest lesson asked for while signed out. Any other
     start (the plain app in another tab, the home-screen icon) opens as usual and takes nothing. */
  function start(){
    const all=waiting(); /* also tidies entries over an hour old */
    if(follow() || location.hash==="#tuner") return;
    pend=pend||kept();
    if(!pend && (fromEmail || signInReturn(location.hash)) && all.length){
      pend=all[all.length-1]; /* this page now carries that request, and removes it once the lesson has opened */
      try{ own().setItem(KEY,JSON.stringify(pend)); }catch(_){}
    }
    if(!pend) return;
    switchTab("lessons");
    openWanted();
    if(!signedIn()) watch();
  }

  window.addEventListener("hashchange",follow);
  if(document.addEventListener){
    document.addEventListener("visibilitychange",()=>{ openWanted(); });
    document.addEventListener("click",e=>{ if(e.isTrusted && e.target && e.target.closest && e.target.closest("#nav button, .hm-tool, .hm-stat")) moved=true; },true);
  }
  if(typeof LGClub!=="undefined") LGClub.onChange(()=>{ openWanted(); }); /* runs on sign-in */
  setTimeout(start,0);
  return {KEY, MAX_AGE, parse, save, wanted, clear, follow, start, openWanted};
})();
if(typeof module!=="undefined" && module.exports) module.exports={LGDeepLink};
