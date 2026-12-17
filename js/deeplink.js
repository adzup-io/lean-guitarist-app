/* A link to one lesson: app.leanguitarist.com/#lesson-<lessons.id>, for the buttons in the members'
   portal, and #lessons (the lesson library). Signed in and allowed, the lesson opens; a locked or
   unknown id stays on the Lessons tab. Signed out, the wanted lesson is kept on this device for an
   hour, so it opens after the 6-digit code, or after the emailed link, which starts the app again
   without the address. Only the lesson's number and the time are kept.
   Loaded after lessons.js, course.js and home.js, before main.js. */
const LGDeepLink=(function(){
  const KEY="lg-wanted-lesson";
  const MAX_AGE=60*60*1000; /* 60 minutes, as the sign-in code (js/pending-code.js) */
  /* pend: the lesson THIS tab was asked for. Storage only carries it to a fresh page load (the emailed
     link), so another tab opening its own copy never takes this one's away, and a tab that was never
     asked opens nothing. */
  let pend=null, run=0;
  let moved=false, timer=null; /* moved: the player tapped somewhere else while the lesson was on its way */

  const parse=hash=>{ const m=/^#lesson-(\d{1,15})$/.exec(String(hash||"")); return m?Number(m[1]):null; };
  const current=v=>{ const age=Date.now()-(v&&v.at); return !!v && Number.isInteger(v.id) && age>=0 && age<MAX_AGE; };
  function store(){ try{ return window.localStorage; }catch(_){ return null; } }
  function clear(){ pend=null; try{ store().removeItem(KEY); }catch(_){} }
  function save(id){ pend={id, at:Date.now()}; try{ store().setItem(KEY,JSON.stringify(pend)); }catch(_){} }
  /* what an earlier page load kept, or null when there is nothing or it is over an hour old */
  function kept(){
    let v=null; try{ v=JSON.parse(store().getItem(KEY)||"null"); }catch(_){}
    if(!v) return null;
    if(!current(v)){ clear(); return null; }
    return v;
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
  /* On start: the address, else a lesson asked for before signing in (the emailed link). */
  function start(){
    if(follow() || location.hash==="#tuner") return;
    pend=kept(); if(!pend) return;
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
