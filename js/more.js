/* C5: the app as the one place to cross-sell (docs/002-ccf-course-in-app.md, feature C5; plan and
   mock-up settled by Cliff 9 and 11 Dec 2026: https://claude.ai/artifact/ESuxVs86kqUwG4P6wVc5jX).
   - Every offer comes from public.offers, which the n8n job "LEA112 | App - offers from Baserow
     (every 30 min)" fills from the Baserow Offers list (table 812). No price is typed here: a card
     whose row is not in the table does not show, except a held offer with its own words (c5Held) (Framework/Product_Delivery/Members_Hub.md section 3).
   - Lessons: a "Courses" section on top (the owned shelves from js/course.js, then a locked card for
     each course the player does not own), the "Club library" below, and a link to the More screen.
   - More from Lean Guitarist (#more): every offer, the ones still to get first, then "Yours".
   - One card shape everywhere: picture, name, one line, one button. The price is said once, on the
     button. A locked card has a lock on its picture; tapping it says "Tap the button below to get it."
   - Recommended next, one at a time and never to an owner: on a Core Chord Formula lesson in Module 3,
     Finger Autopilot; in Module 4, Rhythm Range System; on Home once every lesson is done, the club.
   - After a course checkout: "Waiting for your purchase" on Home and More until the buyer list shows
     it (checked every 20 seconds for 3 minutes, then on Check again), for 90 minutes at most: the order
     reaches the buyer list through two n8n jobs that each run every 30 minutes. If the wait ends
     first, the card says "Already paid?" above its button for a day, so nobody pays twice.
   - Core Chord Formula is never priced to a founder or a club member (they have it, or get it).
   Loaded after js/course.js and js/club.js; js/lessons.js, js/home.js and js/assess.js call into it
   only when it is there. */

const C5_COURSES=["core-chord-formula","finger-autopilot","rhythm-range-system"];
/* never sold or shown in the app, whatever the Offers list says ("Remove Same day guitarist from the app", Cliff, 22 Dec 2026) */
const C5_NEVER=["same-day-guitarist","teacher-check-4"]; /* the 4 teacher checks: hidden while the teacher check is held in C5_SOON (Cliff, 25 Dec 2026) */
/* shown with no checkout, its button reading "Opening soon" here and on the teacher check screens (js/assess.js): the Coaching Room until its group
   times are set (Cliff, 23 Dec 2026). Take the key out to sell it again; the Offers list row stays as it is. */
const C5_SOON=["coaching-room","teacher-check"];
/* what a held offer says instead of its Offers list row. The teacher check is "Coming soon" until the video version is
   built (Cliff, 25 Dec 2026): no price, no checkout, and no word on how or when it happens. To sell it as before, take
   "teacher-check" out of C5_SOON and "teacher-check-4" out of C5_NEVER; js/assess.js and js/onboard.js follow C5_SOON. */
const C5_SOON_AS={"teacher-check":{name:"Personalized teacher check", line:"A teacher's feedback on your own playing.", button:"Coming soon", price:0}};
const C5_CACHE="lg_c5_offers", C5_CACHE_MS=3*86400000; /* an old copy is not shown: its prices and links may have changed */
const C5_TRIP="lg_c5_trip", C5_LATE="lg_c5_late";
const C5_TRIP_MS=90*60000, C5_LATE_MS=24*3600000, C5_POLL_MS=20000, C5_POLL_FOR_MS=180000;
const C5_HELP="info@leanguitarist.com";
/* the module's number in "Module 3: The Unlock (Days 8-14)" -> 3; anything else -> 0 */
function c5ModuleNo(m){ const x=String(m||"").match(/^\s*Module\s+(\d+)/i); return x?Number(x[1]):0; }
/* Which Recommended next a Core Chord Formula lesson shows, by its module (before ownership is checked) */
function c5RecFor(l){
  if(!l||l.product!=="core-chord-formula") return null;
  const n=c5ModuleNo(l.module);
  if(n===3) return {key:"finger-autopilot", why:"Want your fingers to find each chord without looking?"};
  if(n===4) return {key:"rhythm-range-system", why:"Want the same chords to sound like different songs?"};
  return null;
}
/* A held offer with its own words (C5_SOON_AS) shows even when the Offers list has no row for it: the list's job drops a row
   with no checkout, and a held offer has none. An empty list stays empty, so "couldn't load" still says so. */
function c5Held(list){
  if(!list.length) return list;
  return list.concat(Object.keys(C5_SOON_AS).filter(k=>C5_SOON.includes(k)&&!list.some(o=>o.key===k))
    .map(k=>Object.assign({key:k, note:"", url:"", pic:"", sort:100},C5_SOON_AS[k])));
}
/* A safe https address, or "" */
function c5Url(u){ const s=String(u||"").trim(); return /^https:\/\/[^\s"'<>`]+$/.test(s)?s:""; }

const LGMore=(()=>{
  let offers=[], okAt=0, lastLoad=0, failed=false, loading=null, tip=null, waiting=null, pollTimer=null, endTimer=null;
  function signedIn(){ return !!(typeof sb!=="undefined"&&sb&&typeof sbUser!=="undefined"&&sbUser&&typeof accessOk!=="undefined"&&accessOk); }
  function uid(){ return signedIn()?sbUser.id:""; }
  function err(task,e){ try{ if(window.LGOps) LGOps.logError(task,e); }catch(_){} }
  function cost(task){ try{ if(window.LGOps) LGOps.logCost(task,"supabase:call",1); }catch(_){} }
  function missing(e){ const c=String((e&&e.code)||""); return c==="42P01"||c==="PGRST205"||/does not exist|schema cache|could not find/i.test(String((e&&e.message)||"")); }
  const club=()=>typeof LGClub!=="undefined"?LGClub:null;
  const course=()=>typeof LGCourse!=="undefined"?LGCourse:null;

  /* every row checked again before it is drawn: words without markup, https links, a button */
  function clean(rows){
    const l=(Array.isArray(rows)?rows:[]).filter(o=>o&&typeof o.key==="string"&&o.name&&o.line&&o.button&&c5Url(o.checkout_url))
      .map(o=>({key:o.key, name:String(o.name), line:String(o.line), button:String(o.button), note:o.note?String(o.note):"",
        price:Number(o.price)||0, url:c5Url(o.checkout_url), pic:c5Url(o.picture_url), sort:Number(o.sort)||100}));
    return c5Held(l).sort((a,b)=>a.sort-b.sort);
  }
  (function read(){ try{ const c=JSON.parse(localStorage.getItem(C5_CACHE)); if(c&&Array.isArray(c.rows)){ offers=clean(c.rows); okAt=Number(c.at)||0; } }catch(_){ offers=[]; } })();

  function load(force){
    if(!signedIn()) return Promise.resolve(offers);
    if(loading) return loading;
    if(!force&&lastLoad&&Date.now()-lastLoad<300000) return Promise.resolve(offers);
    const seen=()=>JSON.stringify(shown())+failed, before=seen(); /* what the player sees, so an expired copy coming back after a retry is redrawn too */
    loading=(async()=>{
      cost("more: read offers");
      try{
        const r=await sb.from("offers").select("key,name,line,button,note,price,checkout_url,picture_url,sort").order("sort");
        if(r.error) throw r.error;
        offers=clean(r.data); lastLoad=okAt=Date.now();
        failed=false;
        try{ localStorage.setItem(C5_CACHE,JSON.stringify({at:Date.now(), rows:r.data||[]})); }catch(_){}
      }catch(e){ if(missing(e)){ offers=[]; lastLoad=okAt=Date.now(); failed=false; } else { failed=true; err("more: read offers",e); } }
      return offers;
    })();
    loading.finally(()=>{ loading=null; if(seen()!==before||failed||before==="[]false") redrawAll(); /* also ends "Loading..." */ });
    return loading;
  }

  const fresh=()=>okAt>0&&Date.now()-okAt<C5_CACHE_MS; /* prices and links older than 3 days are never shown, even in a page left open */
  const down=()=>(failed||(okAt>0&&!fresh()))&&!(fresh()&&offers.length); /* a failed read, or a copy past its age: say so and offer Try again */
  /* a former club member rejoins on their own checkout, with no $1 week (js/club.js, Cliff 17 Dec 2026) */
  function view(o){
    if(C5_SOON.includes(o.key)) return Object.assign({},o,{button:"Opening soon", note:"", url:null, soon:true},C5_SOON_AS[o.key]);
    const c=club();
    return o.key==="club"&&c&&c.rejoining&&c.rejoining()?Object.assign({},o,{button:"Join the club", note:"", price:0, url:c5Url(c.joinUrl())}):o;
  }
  const offer=k=>{ const o=fresh()?offers.find(x=>x.key===k):null; return o?view(o):null; };
  function isCourse(k){ return C5_COURSES.indexOf(k)>=0; }
  /* owned: the product is on the buyer list, or (the club) the library is open */
  function owns(k){
    if(isCourse(k)) return !!(course()&&course().owns(k));
    if(k==="club") return !!(club()&&club().hasLibrary&&club().hasLibrary());
    return false;
  }
  /* Core Chord Formula is never priced to a founder or a club member (Cliff, 9 Dec 2026) */
  function hidden(k){
    if(C5_NEVER.includes(k)) return true;
    const o=fresh()?offers.find(x=>x.key===k):null; if(o&&/same\s*-?\s*day\s*-?\s*guitarist/i.test(String(o.name||""))) return true;
    if(k!=="core-chord-formula"||owns(k)) return false;
    const c=club(); return !!(c&&((c.isFounder&&c.isFounder())||(c.isMember&&c.isMember())));
  }
  /* Nothing is sold before the app knows this player does not have it: a course needs the owned products read,
     the club needs the club read, and Core Chord Formula needs both. A failed read shows no buy button. */
  function ready(k){
    if(owns(k)) return true;
    const c=club(), clubOk=!!(c&&c.known&&c.known());
    if(isCourse(k)) return !!(course()&&course().known())&&(k!=="core-chord-formula"||clubOk);
    return k!=="club"||clubOk;
  }
  const shown=()=>fresh()?offers.filter(o=>!hidden(o.key)&&ready(o.key)).map(view):[];

  /* ---------- the card ---------- */
  function picHtml(o,own){
    const img=o.pic?'<img src="'+esc(o.pic)+'" alt="" loading="lazy" decoding="async">':'<span class="c5-ph" aria-hidden="true">'+esc(o.name.charAt(0))+'</span>';
    if(own) return '<div class="c5-pic">'+img+'</div>';
    return '<button class="c5-pic" type="button" aria-label="Locked: '+esc(o.name)+'" onclick="c5Tip('+esc(JSON.stringify(o.key))+')">'+img+
      '<span class="c5-lock" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zm-7-2a2 2 0 0 1 4 0v2h-4z"/></svg></span></button>';
  }
  function openBtn(o){
    if(isCourse(o.key)){
      const c=course(), t=c&&c.carryOn(o.key), first=c&&c.lessonsOf(o.key)[0], go=t||first;
      return go?'<button class="btn ghost c5-btn" type="button" onclick="flOpen('+Number(go.id)+')">Open</button>':"";
    }
    if(o.key==="club") return '<button class="btn ghost c5-btn" type="button" onclick="c5Lessons()">Open the library</button>';
    return "";
  }
  /* back from the club checkout: the club's own "on its way" card stands in for the button, so nobody pays twice */
  const clubWait=()=>!!(club()&&club().waiting&&club().waiting());
  const courseWait=k=>!!waiting&&waiting.key===k&&signedIn()&&waiting.user===uid();
  function card(o,extra){
    const own=owns(o.key);
    if(o.key==="club"&&!own&&clubWait()&&typeof clubCard==="function") return clubCard();
    if(!own&&courseWait(o.key)) return ""; /* its "Waiting for your purchase" card stands in for it; the button is back when the wait ends */
    return '<div class="card c5-card'+(own?" c5-own":"")+'" data-offer="'+esc(o.key)+'">'+picHtml(o,own)+
      '<div class="c5-body"><h3>'+esc(o.name)+'</h3>'+(extra||'<p>'+esc(o.line)+'</p>')+
      (tip===o.key&&!own?'<p class="c5-tip" role="status">'+(o.soon?"This one isn\'t open yet.":"Tap the button below to get it.")+'</p>':"")+
      (!own&&late(o.key)?'<p class="c5-tip c5-late" role="status">Already paid? Email us at '+esc(C5_HELP)+' before buying again.</p>':"")+
      (own?openBtn(o):C5_SOON_AS[o.key]&&o.soon&&typeof LGTeacherCheck!=="undefined"&&LGTeacherCheck.on()?LGTeacherCheck.button():C5_SOON_AS[o.key]&&o.soon?'<p class="c5-soon">'+esc(o.button)+'</p>':o.soon?'<button class="btn c5-btn" type="button" disabled>Opening soon</button>':'<a class="btn c5-btn" href="'+esc(o.url)+'" target="_blank" rel="noopener" onclick="c5Go('+esc(JSON.stringify(o.key))+')" onauxclick="if(event.button===1)c5Go('+esc(JSON.stringify(o.key))+')">'+esc(o.button)+'</a>'+
        (o.note?'<p class="c5-note">'+esc(o.note)+'</p>':""))+
      '</div></div>';
  }

  /* ---------- Lessons: Courses on top, the Club library below, the More link at the bottom ---------- */
  function coursesHtml(){
    const c=course(); if(!c) return "";
    const shelves=c.shelvesHtml();
    const locked=signedIn()?shown().filter(o=>isCourse(o.key)&&!owns(o.key)):[];
    if(!shelves&&!locked.length) return "";
    return '<h3 class="c5-sec">Courses</h3>'+waitHtml()+shelves+locked.map(o=>card(o)).join("")+'<h3 class="c5-sec">Club library</h3>';
  }
  function linkHtml(){
    if(!signedIn()||(!shown().length&&!down())) return ""; /* kept after a failed load, so Try again on More can be reached */
    return '<button class="card c5-link" type="button" onclick="c5More()"><span><b>More from Lean Guitarist</b><small>'+(shown().some(o=>isCourse(o.key))?'Courses, the club':'The club')+(offer("teacher-check")&&!offer("teacher-check").soon?', teacher checks and live coaching':' and what\'s coming soon')+'</small></span><span class="c5-chev" aria-hidden="true">&rsaquo;</span></button>';
  }

  /* ---------- the More screen ---------- */
  function render(){
    const box=document.getElementById("t-more"); if(!box) return;
    let h='<button class="silink fl-back" type="button" onclick="c5Lessons()">&larr; Lessons</button>'+
      '<div class="tabhead"><div class="k">Lean Guitarist</div><h2>More from Lean Guitarist</h2></div>';
    if(!signedIn()){
      h+='<div class="card"><p>Sign in to see every Lean Guitarist offer.</p><button class="btn" type="button" onclick="showSignin(\'signin\')">Sign in</button></div>';
    }else{
      const list=shown(), rest=list.filter(o=>!owns(o.key)), mine=list.filter(o=>owns(o.key));
      h+=waitHtml();
      if(!list.length) h+=down()?'<div class="card c5-empty"><p>The offers didn\'t load. Check your connection and try again.</p><button class="btn ghost" type="button" onclick="c5Retry()">Try again</button></div>'
        :'<div class="card c5-empty">'+(lastLoad?"Nothing to show right now.":"Loading...")+'</div>';
      h+=rest.map(o=>card(o)).join("");
      if(mine.length) h+='<h3 class="c5-sec">Yours</h3>'+mine.map(o=>card(o)).join("");
      if(rest.length) h+='<p class="c5-foot">Prices in US dollars. Questions? Email <a href="mailto:'+esc(C5_HELP)+'">'+esc(C5_HELP)+'</a>.</p>';
    }
    box.innerHTML=h;
  }
  function isOpen(){ const t=document.querySelector(".tab.active"); return !!t&&t.id==="t-more"; }
  function redrawAll(){
    render(); /* the More screen too when hidden, so no stale card is left in it */
    if(typeof LGLessons!=="undefined"&&LGLessons.redrawRows) LGLessons.redrawRows();
    const t=document.querySelector(".tab.active");
    if(t&&t.id==="t-home"&&typeof renderHome==="function") renderHome();
    if(t&&t.id==="t-lesson"){ const s=document.getElementById("c5Rec"); if(s&&s.dataset.lesson&&typeof LGLessons!=="undefined"){ s.outerHTML=recHtml(LGLessons.byId(Number(s.dataset.lesson))); } }
    if(typeof LGAssess!=="undefined"&&LGAssess.refresh){ LGAssess.refresh(); if(LGAssess.sheetRefresh) LGAssess.sheetRefresh(); }
  }
  function shownTab(id){
    if(id!=="more") return;
    render(); load();
    const c=course(); if(c) c.load().then(()=>{ if(isOpen()) render(); });
  }

  /* ---------- Recommended next ---------- */
  function recLine(k,why){
    const o=offer(k); if(!o||o.soon||late(k)||owns(k)||hidden(k)||!ready(k)||!signedIn()||(k==="club"&&clubWait())||courseWait(k)) return "";
    return '<div class="card c5-rec" data-offer="'+esc(o.key)+'"><div class="k">Recommended next</div><h3>'+esc(o.name)+'</h3><p>'+esc(why)+'</p>'+
      '<a class="btn ghost c5-btn" href="'+esc(o.url)+'" target="_blank" rel="noopener" onclick="c5Go('+esc(JSON.stringify(o.key))+')" onauxclick="if(event.button===1)c5Go('+esc(JSON.stringify(o.key))+')">'+esc(o.button)+'</a>'+
      (o.note?'<p class="c5-note">'+esc(o.note)+'</p>':"")+'</div>';
  }
  function recHtml(l){
    const r=c5RecFor(l); const h=r?recLine(r.key,r.why):"";
    return '<div id="c5Rec" data-lesson="'+(l&&l.id!=null?Number(l.id):"")+'">'+h+'</div>';
  }
  /* Home, once every Core Chord Formula lesson is done: the club */
  function homeHtml(){
    if(!signedIn()) return waitHtml();
    let h=waitHtml();
    const c=course();
    if(c&&c.owns("core-chord-formula")){ const n=c.counts("core-chord-formula"); if(n.total&&n.done===n.total) h+=recLine("club","Core Chord Formula done. Keep going with the full club library."); }
    return h;
  }

  /* ---------- after a checkout ---------- */
  /* a wait that ended before the order arrived: "Already paid?" on that card for a day */
  function lateAll(){ let m=null; try{ m=JSON.parse(localStorage.getItem(C5_LATE)); }catch(_){} return m&&typeof m==="object"?m:{}; }
  const lateKey=(u,k)=>u+":"+k; /* per player and course: a shared phone keeps each player's own */
  function late(k){ const at=signedIn()?Number(lateAll()[lateKey(uid(),k)]):0; return at>0&&Date.now()-at<C5_LATE_MS&&!owns(k); }
  function markLate(t){
    if(!t||!t.key||!t.user||(t.user===uid()&&owns(t.key))) return;
    const m=lateAll(); Object.keys(m).forEach(x=>{ if(!(Date.now()-Number(m[x])<C5_LATE_MS)) delete m[x]; });
    m[lateKey(t.user,t.key)]=Date.now(); try{ localStorage.setItem(C5_LATE,JSON.stringify(m)); }catch(_){}
  }
  function trip(){ let t=null; try{ t=JSON.parse(localStorage.getItem(C5_TRIP)); }catch(_){} return t&&t.at&&t.key?t:null; }
  function clearTrip(w){ const t=trip(); if(w&&t&&(t.key!==w.key||t.at!==w.at)) return; /* a newer checkout's trip stays */ try{ localStorage.removeItem(C5_TRIP); }catch(_){} }
  function go(k){
    const c=club();
    if(k==="club"){ if(c&&c.wentToCheckout) c.wentToCheckout(); return; } /* the club has its own waiting card (js/club.js) */
    if(!isCourse(k)) return; /* a teacher check or the Coaching Room is confirmed by email: nothing to wait for here */
    const was=trip(); if(was&&(was.key!==k||was.user!==uid())) markLate(was); /* only one wait at a time: the course before it says "Already paid?" straight away */
    try{ localStorage.setItem(C5_TRIP,JSON.stringify({key:k, at:Date.now(), user:uid()})); }catch(_){}
  }
  function stopWaiting(redraw){
    if(pollTimer){ clearInterval(pollTimer); pollTimer=null; }
    if(endTimer){ clearTimeout(endTimer); endTimer=null; }
    const had=waiting; waiting=null; if(had) clearTrip(had);
    if(had&&redraw!==false) redrawAll();
  }
  function pause(){ if(pollTimer){ clearInterval(pollTimer); pollTimer=null; } if(endTimer){ clearTimeout(endTimer); endTimer=null; } const had=!!waiting; waiting=null; if(had) redrawAll(); }
  function arrived(){ return !!waiting&&owns(waiting.key); }
  async function checkNow(){
    if(!waiting) return false;
    const c=course(), before=offers.map(o=>owns(o.key)).join();
    if(c) await c.load(true);
    if(offers.map(o=>owns(o.key)).join()!==before&&!arrived()) redrawAll(); /* another course arrived: its card opens too */
    if(arrived()){ const o=offer(waiting.key), nm=o?o.name:(c?c.name(waiting.key):""); stopWaiting(); toast(nm+" is open. Enjoy"); return true; }
    return false;
  }
  function tick(){
    if(!waiting) return;
    if(!signedIn()){ pause(); return; } /* signed out or not signed in yet: the trip stays for when sign-in is back */
    if(uid()!==waiting.user){ stopWaiting(); return; }
    if(Date.now()-waiting.since>=C5_POLL_FOR_MS){ if(pollTimer){ clearInterval(pollTimer); pollTimer=null; } waiting.slow=true; redrawAll(); return; }
    checkNow();
  }
  function onReturn(){
    if(document.visibilityState==="hidden") return;
    if(signedIn()&&!fresh()){ redrawAll(); load(true); } /* back to a page left open past the prices' age: old buttons go, a fresh read starts */
    const t=trip(), me=uid();
    if(!t) return;
    if(Date.now()-t.at>=C5_TRIP_MS||(me&&t.user&&t.user!==me)){
      markLate(t); clearTrip(); redrawAll();
      const c=course(); if(me&&c) c.load(true).then(redrawAll,()=>{}); /* it may have arrived since: then the card opens */
      return;
    } /* too old, or another player's */
    if(!me) return; /* sign-in not back yet: the trip waits for it */
    if(owns(t.key)){ if(waiting&&waiting.key===t.key) stopWaiting(); else clearTrip(); return; } /* it arrived another way: the wait ends too */
    if(waiting&&(waiting.key!==t.key||waiting.at!==t.at)){ if(pollTimer){ clearInterval(pollTimer); pollTimer=null; } waiting=null; } /* a newer checkout replaces the wait */
    if(!waiting){ waiting={key:t.key, since:Date.now(), slow:false, user:me, at:t.at}; redrawAll(); }
    if(!pollTimer&&!waiting.slow) pollTimer=setInterval(tick,C5_POLL_MS);
    if(endTimer) clearTimeout(endTimer);
    endTimer=setTimeout(async()=>{
      endTimer=null; const w=waiting; if(!w) return;
      try{ await Promise.race([checkNow(),new Promise(r=>setTimeout(r,8000))]); }catch(_){} /* one last look before the wait ends */
      if(waiting!==w) return; /* it arrived, or a newer checkout took over */
      markLate({key:w.key, user:w.user}); stopWaiting();
    },Math.max(0,t.at+C5_TRIP_MS-Date.now()));
    checkNow();
  }
  function waitHtml(){
    if(!waiting||!signedIn()||waiting.user!==uid()) return "";
    const o=offer(waiting.key), nm=o?o.name:(course()?course().name(waiting.key):"Your purchase");
    return '<div class="card c5-wait" role="status"><div class="k">Waiting for your purchase</div>'+
      '<h3>'+esc(nm)+' opens here as soon as your order reaches us</h3>'+
      '<p>'+(waiting.slow?"It hasn't reached us yet. It opens here once it arrives: reopen the app or tap Check again. Stay signed in with the email you bought with. Questions? Email "+esc(C5_HELP)+".":"We're checking every 20 seconds. Stay signed in with the email you bought with.")+'</p>'+
      (waiting.slow?'<button class="btn ghost c5-btn" type="button" onclick="c5CheckNow()">Check again</button>':"")+'</div>';
  }

  document.addEventListener("visibilitychange",onReturn);
  window.addEventListener("pageshow",onReturn);
  if(club()&&club().onChange) club().onChange(()=>{ if(!signedIn()&&waiting) pause(); load(); onReturn(); redrawAll(); });

  return { load, offer, failed:()=>down(), offers:()=>shown().slice(), owns, hidden, card, coursesHtml, linkHtml, render, shown:shownTab, recHtml, homeHtml, go, onReturn, redraw:redrawAll,
    checkNow:()=>checkNow().then(ok=>{ if(!ok&&waiting) toast("Not there yet"); }),
    tip:k=>{ tip=tip===k?null:k; redrawAll(); }, _waiting:()=>waiting, _stop:stopWaiting };
})();

function c5More(){ if(typeof switchTab==="function"&&document.getElementById("t-more")){ switchTab("more"); } }
function c5Lessons(){ if(typeof switchTab==="function") switchTab("lessons"); }
function c5Go(k){ LGMore.go(k); }
function c5Tip(k){ LGMore.tip(k); }
function c5Retry(){ toast("Loading..."); LGMore.load(true); }
function c5CheckNow(){ toast("Checking..."); LGMore.checkNow(); }
/* The #more address opens the More screen: the "More from Lean Guitarist" button in the members'
   portal (m.leanguitarist.com) links to app.leanguitarist.com/#more.
   It is used once: left in the address it would reopen More when the tuner closes (history.back). */
function c5FromAddress(){
  if(location.hash!=="#more") return;
  try{ history.replaceState(null,"",location.pathname+location.search); }catch(_){}
  /* the newest request wins: a lesson link this tab was still waiting to open is forgotten */
  if(typeof LGDeepLink!=="undefined") LGDeepLink.clear();
  c5More();
}
window.addEventListener("hashchange",c5FromAddress);
/* once every file is in: js/deeplink.js loads after this one */
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",c5FromAddress);
else setTimeout(c5FromAddress,0);
LGMore.load();
setTimeout(()=>LGMore.onReturn(),0);
if(typeof module!=="undefined") module.exports={c5Held,c5ModuleNo,c5RecFor,c5Url,C5_COURSES,C5_NEVER,C5_SOON,C5_SOON_AS};
