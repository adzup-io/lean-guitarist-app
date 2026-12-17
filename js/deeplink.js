/* A link to one lesson: app.leanguitarist.com/#lesson-<lessons.id>, for the buttons in the members'
   portal, and #lessons (the lesson library). Signed in and allowed, the lesson opens; a locked or
   unknown id stays on the Lessons tab. Signed out, the wanted lesson is kept on this device for an
   hour, so it opens after the 6-digit code, or after the emailed link, which starts the app again
   without the address. Only the lesson's number and the time are kept.
   Loaded after lessons.js, course.js and home.js, before main.js. */
const LGDeepLink=(function(){
  const KEY="lg-wanted-lesson";
  const MAX_AGE=60*60*1000; /* 60 minutes, as the sign-in code (js/pending-code.js) */
  let mem=null, run=0;      /* mem: the same entry, for a browser that refuses storage */

  const parse=hash=>{ const m=/^#lesson-(\d{1,15})$/.exec(String(hash||"")); return m?Number(m[1]):null; };
  function store(){ try{ return window.localStorage; }catch(_){ return null; } }
  function clear(){ mem=null; try{ store().removeItem(KEY); }catch(_){} }
  function save(id){ mem={id, at:Date.now()}; try{ store().setItem(KEY,JSON.stringify(mem)); }catch(_){} }
  /* the wanted lesson's id, or null when there is none or it is over an hour old */
  function wanted(){
    let v=mem;
    if(!v){ try{ v=JSON.parse(store().getItem(KEY)||"null"); }catch(_){ v=null; } }
    if(!v) return null;
    const age=Date.now()-v.at;
    if(!(Number.isInteger(v.id) && age>=0 && age<MAX_AGE)){ clear(); return null; }
    return v.id;
  }

  function signedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
  /* Opens the wanted lesson once the player is signed in and what they may watch has been read. */
  async function openWanted(){
    if(!signedIn()) return;
    const id=wanted(); if(id==null) return;
    const mine=++run;
    try{
      if(typeof LGClub!=="undefined") await LGClub.refresh();
      await LGLessons.load();     /* a read already on its way, which may have started signed out */
      await LGLessons.load(true); /* the signed-in list, and the owner's course lessons */
    }catch(e){ try{ if(window.LGOps) LGOps.logError("lessons: open from a link",e); }catch(_){} }
    if(mine!==run || !signedIn() || wanted()!==id) return;
    clear();
    if((document.querySelector(".tab.active")||{}).id!=="t-lessons") return; /* the player has moved on */
    const l=LGLessons.byId(id);
    if(l && LGLessons.canPlay(l)) LGLessons.open(id);
  }

  /* true when the address was one of ours */
  function follow(){
    const h=location.hash;
    if(h!=="#lessons" && h.indexOf("#lesson-")!==0) return false;
    if(!document.getElementById("t-lessons")) return false;
    const id=parse(h);
    if(id==null) clear(); else save(id);
    /* #lesson-<id> is used once: left in the address it would reopen the lesson when the tuner
       closes (history.back) */
    if(h!=="#lessons"){ try{ history.replaceState(null,"",location.pathname+location.search); }catch(_){} }
    switchTab("lessons"); /* signed out, this only picks the tab behind the sign-in gate */
    openWanted();
    return true;
  }
  /* On start: the address, else a lesson asked for before signing in (the emailed link). */
  function start(){
    if(follow() || location.hash==="#tuner" || wanted()==null) return;
    switchTab("lessons");
    openWanted();
  }

  window.addEventListener("hashchange",follow);
  if(typeof LGClub!=="undefined") LGClub.onChange(()=>{ openWanted(); }); /* runs on sign-in */
  setTimeout(start,0);
  return {KEY, MAX_AGE, parse, save, wanted, clear, follow, start, openWanted};
})();
if(typeof module!=="undefined" && module.exports) module.exports={LGDeepLink};
