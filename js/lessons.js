/* FL: the Lean Guitarist Club lesson library (docs/001-app-next-version-prd.md, sections 1, 4 and 5b).
   The Lessons tab (8 levels of 10 in course order, skill filters, shelves for the weekly class
   replays and new training), the lesson screen with the Bunny Stream player, done at 90% watched
   or by hand, and the Today's lesson card on Home (flTodayCard, called by js/home.js).
   Lessons come from public.lessons (anyone can read the published titles). A lesson's player
   address comes from public.lesson_play(), which gives it only to a club member, or to any
   signed-in buyer for the free taster, signed for 6 hours. Progress is public.lesson_progress,
   one row per player and lesson, so a tick shows on every device. Watched minutes go into the
   practice log as kind "lesson" (plAdd), so they count towards the streak.
   Loaded after club.js and practice-log.js, before home.js. */

const FL_CACHE_KEY="lg_lessons";        /* the published list, so the tab draws at once and offline */
const FL_CHUNK=1;                        /* seconds per part in the watched record */
const FL_DONE_SHARE=0.9;                 /* done at 90% watched */
const FL_PLAYERJS="https://assets.mediadelivery.net/playerjs/player-0.1.0.min.js";
const FL_SHELVES=[
  {id:"course", label:"Course"},
  {id:"replay", label:"Class replays", empty:"The weekly live class replays land here after each class."},
  {id:"training", label:"New training", empty:"New training made from the library lands here."}
];
const FL_SKILLS=["getting started","picking","chord shapes","chord changes","rhythm","reading","scales","arpeggios","songs"];

const LGLessons=(()=>{
  let list=[], loaded=false, loading=null, lastLoad=0;
  let prog={}, progFor="", progLoading=null, lastProg=0, progLoadedFor="";
  const filt={shelf:"course", level:0, skill:""};
  let cur=null;      /* the lesson on screen: {id, url, expires, reason, player, last, dur, pending, flushT} */
  const saving={};   /* lesson id -> promise chain, one save at a time per lesson */

  function signedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
  function uid(){ return signedIn()?sbUser.id:""; }
  function member(){ return typeof LGClub!=="undefined" && LGClub.isMember(); }
  /* FD: the library is open (club or granted by hand); a founder without it sees only the free lessons */
  function library(){ return typeof LGClub!=="undefined" && (LGClub.hasLibrary?LGClub.hasLibrary():LGClub.isMember()); }
  function founderOnly(){ return typeof LGClub!=="undefined" && !!LGClub.isFounder && LGClub.isFounder() && !library(); }
  function hidden(l){ return founderOnly() && !l.free && l.shelf!=="product"; }
  function lockCard(title){ return founderOnly()&&typeof founderCard==="function"?founderCard():(typeof clubCard==="function"?clubCard({title}):""); }
  function err(task,e){ try{ if(window.LGOps) LGOps.logError(task,e); }catch(_){} }
  function cost(task){ try{ if(window.LGOps) LGOps.logCost(task,"supabase:call",1); }catch(_){} }
  /* The table not being there yet (before the SQL is run) is "no lessons yet", not an error. */
  function missingTable(e){ const c=String((e&&e.code)||""); return c==="42P01"||c==="PGRST205"||c==="PGRST202"||/does not exist|schema cache/i.test(String((e&&e.message)||"")); }

  /* ---------- the list ---------- */
  try{ const c=JSON.parse(localStorage.getItem(FL_CACHE_KEY)); if(c&&Array.isArray(c.list)){ list=c.list; } }catch(_){}
  function load(force){
    if(loading) return loading;
    if(!force && loaded && Date.now()-lastLoad<300000) return Promise.resolve(list);
    if(typeof sb==="undefined"||!sb) return Promise.resolve(list);
    loading=(async()=>{
      cost("lessons: read list");
      try{
        /* signed out: titles only (section 5b); signed in: the lesson details too */
        const cols=signedIn()?"id,shelf,position,level,skill,title,exercises,seconds,summary,chords,app_tools,practice_tool,practice_setting,practice_bpm,book_pages,printable_path,free":"id,shelf,position,level,skill,title,free";
        const {data,error}=await sb.from("lessons").select(cols).eq("published",true).order("shelf").order("position");
        if(error) throw error;
        list=(data||[]).filter(l=>l&&l.id!=null&&l.position!=null&&l.shelf!=="product"); /* C2: a product's lessons are read by js/course.js */
        loaded=true; lastLoad=Date.now();
        try{ localStorage.setItem(FL_CACHE_KEY,JSON.stringify({at:Date.now(), list})); }catch(_){}
      }catch(e){ if(missingTable(e)){ list=[]; loaded=true; lastLoad=Date.now(); } else err("lessons: read list",e); }
      if(typeof LGCourse!=="undefined") await LGCourse.load(force); /* C2: the shelves of the products this player owns */
      return list;
    })();
    const before=JSON.stringify(list.map(l=>[l.id,l.position,l.title,l.free]));
    loading.finally(()=>{ loading=null; redraw(); if(typeof renderHome==="function" && JSON.stringify(list.map(l=>[l.id,l.position,l.title,l.free]))!==before) renderHome(); });
    return loading;
  }
  const byId=id=>list.find(l=>l.id===id)||(typeof LGCourse!=="undefined"?LGCourse.byId(id):null)||null; /* C2: a product lesson */
  const course=()=>list.filter(l=>l.shelf==="course"&&!hidden(l));
  function levels(){ return [...new Set(course().map(l=>l.level).filter(Boolean))].sort((a,b)=>a-b); }

  /* ---------- progress ---------- */
  function progKey(u){ return "lg_lesson_prog:"+u; }
  function progRead(){
    const u=uid(); if(progFor===u) return;
    progFor=u; prog={};
    if(u){ try{ const p=JSON.parse(localStorage.getItem(progKey(u))); if(p&&typeof p==="object") prog=p; }catch(_){} }
  }
  function progKeep(){ const u=uid(); if(!u) return; try{ localStorage.setItem(progKey(u),JSON.stringify(prog)); }catch(_){} }
  function loadProg(force){
    progRead();
    if(!signedIn()) return Promise.resolve(prog);
    if(progLoading) return progLoading;
    if(!force && Date.now()-lastProg<15000) return Promise.resolve(prog);
    const u=uid();
    progLoading=(async()=>{
      cost("lessons: read progress");
      try{
        const {data,error}=await sb.from("lesson_progress").select("lesson_id,position_s,seen,watched_s,done_at,updated_at,rev");
        if(error) throw error;
        if(uid()!==u) return prog;
        lastProg=Date.now();
        const got={};
        (data||[]).forEach(r=>{ got[r.lesson_id]=r; });
        /* keep what this device has not saved yet; take the account's copy for everything else */
        Object.keys(prog).forEach(id=>{ const p=prog[id]; if(p&&p.dirty){ const r=got[id]||{};
          /* undone on another device since this device's record was built: its seconds and its
             automatic tick are dropped, a by-hand Mark as done or undo is kept */
          if((r.rev||0)>(p.rev||0)){ const hand=p.mark==="done"||p.mark==="undo"; got[id]=Object.assign({},r,{position_s:p.position_s, done_at:hand?p.done_at:(r.done_at||null), dirty:hand, mark:hand?p.mark:null}); }
          else got[id]=Object.assign({},p,{seen:p.mark==="undo"?p.seen:orHex(p.seen,r.seen), done_at:p.mark?p.done_at:(r.done_at||null), rev:r.rev||p.rev||0}); } });
        Object.keys(got).forEach(id=>{ const r=got[id]; got[id]={position_s:r.position_s||0, seen:r.seen||"", watched_s:r.watched_s||0, done_at:r.done_at||null, dirty:!!r.dirty, mark:r.mark||null, rev:r.rev||0}; });
        const doneBefore=doneKey(), first=progLoadedFor!==u;
        prog=got; progKeep(); progLoadedFor=u;
        /* Home's Today's lesson waits for this, so it is drawn when progress first arrives for this
           sign-in, and again whenever the account's done lessons change */
        if(typeof renderHome==="function" && (first || doneKey()!==doneBefore)) setTimeout(renderHome,0);
        Object.keys(prog).forEach(id=>{ if(prog[id].dirty) save(Number(id)); });
      }catch(e){ if(!missingTable(e)) err("lessons: read progress",e); }
      return prog;
    })();
    progLoading.finally(()=>{ progLoading=null; redraw(); });
    return progLoading;
  }
  function p(id){ progRead(); return prog[id]||{position_s:0, seen:"", watched_s:0, done_at:null}; }
  function doneKey(){ return Object.keys(prog).filter(id=>prog[id]&&prog[id].done_at).sort().join(","); }
  const isDone=id=>!!p(id).done_at;

  /* The watched record: one bit for each second, as hex. */
  function setBit(hex,i){ const ci=i>>2; let a=hex.padEnd(ci+1,"0").split(""); a[ci]=(parseInt(a[ci],16)|(1<<(i&3))).toString(16); return a.join(""); }
  function bitsOn(hex){ let n=0; for(const c of String(hex||"")){ let v=parseInt(c,16)||0; while(v){ n+=v&1; v>>=1; } } return n; }
  function orHex(a,b){ a=String(a||""); b=String(b||""); const n=Math.max(a.length,b.length); let o=""; for(let i=0;i<n;i++) o+=((parseInt(a[i]||"0",16)|parseInt(b[i]||"0",16))).toString(16); return o; }
  function share(id,dur){ const parts=Math.max(1,Math.ceil((dur||(byId(id)||{}).seconds||0)/FL_CHUNK)); return Math.min(1,bitsOn(p(id).seen)/parts); }

  /* Saves one lesson's progress through public.lesson_progress_save(), which joins the seconds
     watched to the account's in one step, so two devices saving together never undo each other.
     The done date changes only with a mark: "done" or "undo" (by hand) or "auto" (90% watched). */
  function save(id){
    if(!signedIn()) return Promise.resolve(false);
    const run=(saving[id]||Promise.resolve()).then(()=>doSave(id),()=>doSave(id));
    saving[id]=run.catch(()=>false);
    return run;
  }
  async function doSave(id){
    if(!signedIn()) return false;
    const u=uid(), mine=prog[id]; if(!mine||!mine.dirty) return true;
    const snap=JSON.parse(JSON.stringify(mine));
    cost("lessons: save progress");
    try{
      const {data,error}=await sb.rpc("lesson_progress_save",{p_lesson:id, p_seen:snap.seen||"", p_position:Math.max(0,Math.min(21600,Math.round(snap.position_s||0))), p_mark:snap.mark||null, p_rev:snap.rev||0});
      if(error) throw error;
      if(uid()!==u||!data) return false;
      const now=prog[id]||{};
      const same=JSON.stringify(now)===JSON.stringify(snap);
      const mark=now.mark===snap.mark?null:now.mark; /* a mark is sent once */
      /* anything that changed while the save was on its way stays waiting for the next one */
      const rev=data.rev||0, stored={position_s:data.position_s||0, seen:data.seen||"", watched_s:data.watched_s||0, done_at:data.done_at||null, dirty:false, mark:null, rev};
      /* saved from before an undo made on another device: take the account's record (a later
         by-hand mark still goes) */
      if(data.stale) prog[id]=(mark==="done"||mark==="undo")?Object.assign(stored,{done_at:now.done_at, dirty:true, mark}):stored;
      else prog[id]=same?stored
        :Object.assign({},now,{seen:mark==="undo"?now.seen:orHex(data.seen,now.seen), done_at:mark?now.done_at:(data.done_at||null), watched_s:data.watched_s||0, dirty:true, mark, rev});
      progKeep();
      if(!!(snap.done_at)!==!!(prog[id].done_at)){ redraw(); if(typeof renderHome==="function") renderHome(); } /* e.g. ticked by the database from two devices' seconds */
      if(prog[id].dirty) setTimeout(()=>save(id),0);
      return true;
    }catch(e){ if(!missingTable(e)) err("lessons: save progress",e); return false; }
  }
  function change(id,fn){ progRead(); const x=Object.assign({position_s:0,seen:"",watched_s:0,done_at:null,mark:null},prog[id]||{}); fn(x); x.dirty=true; prog[id]=x; progKeep(); }
  function setDone(id,on){
    change(id,x=>{ x.mark=on?"done":"undo"; x.done_at=on?new Date().toISOString():null; if(!on) x.seen=""; });
    save(id); redraw(); if(typeof renderHome==="function") renderHome();
    if(on && window.LGActivity) LGActivity.lessonDone(id,"hand"); /* F13 */
  }

  /* ---------- who can play what ---------- */
  /* C2: a product lesson opens for the player who owns its product (the database decides; this only draws it) */
  function canPlay(l){ if(l&&l.shelf==="product") return signedIn() && typeof LGCourse!=="undefined" && LGCourse.owns(l.product); return !!l && signedIn() && (library()||l.free); }
  function today(){
    if(signedIn() && progLoadedFor!==uid()) return null; /* never from progress that has not arrived yet */
    if(typeof LGCourse!=="undefined"){ const t=LGCourse.today(); if(t) return t; } /* C2: an owner's next course lesson comes first */
    const c=course(); if(!c.length) return null;
    return c.find(l=>!isDone(l.id))||null;
  }
  /* The club library's own next lesson. Home uses today(), which prefers an owner's course. */
  function clubNext(){
    if(signedIn() && progLoadedFor!==uid()) return null;
    const c=course(); if(!c.length) return null;
    return c.find(l=>!isDone(l.id))||null;
  }

  /* ---------- the player ---------- */
  let pjs=null;
  function playerLib(){
    if(window.playerjs) return Promise.resolve(window.playerjs);
    if(pjs) return pjs;
    pjs=new Promise((ok,no)=>{ const s=document.createElement("script"); s.src=FL_PLAYERJS; s.async=true; s.onload=()=>window.playerjs?ok(window.playerjs):no(new Error("player.js loaded without playerjs")); s.onerror=()=>no(new Error("player.js did not load")); document.head.appendChild(s); });
    pjs.catch(()=>{ pjs=null; });
    return pjs;
  }
  async function getUrl(id){
    cost("lessons: player address");
    const {data,error}=await sb.rpc("lesson_play",{p_lesson:id});
    if(error) throw error;
    return data||{ok:false,reason:"missing"};
  }
  function addSeen(id,from,to){
    if(!(to>from)) return;
    change(id,x=>{ for(let i=Math.floor(from/FL_CHUNK); i<=Math.floor(Math.max(from,to-0.01)/FL_CHUNK); i++) x.seen=setBit(x.seen,i); x.position_s=Math.round(to); });
  }
  function onTime(sec,dur){
    if(!cur||!cur.player) return;
    const id=cur.id; if(dur>0) cur.dur=dur;
    const last=cur.last;
    /* credited only while the player says it is playing, and only for a step forward of at most
       2.5 s since the last report (reports come about 4 times a second); a seek starts afresh */
    if(cur.playing && last!=null && sec>last && sec-last<=2.5){ addSeen(id,last,sec); cur.play+=sec-last; }
    else change(id,x=>{ x.position_s=Math.round(sec); });
    cur.last=sec;
    if(!isDone(id) && share(id,cur.dur)>=FL_DONE_SHARE){
      change(id,x=>{ x.done_at=new Date().toISOString(); x.mark="auto"; });
      save(id); toast("Lesson done. Nice work"); drawMeter(); redraw(); if(typeof renderHome==="function") renderHome();
      if(window.LGActivity) LGActivity.lessonDone(id,"watched"); /* F13 */
    }
    if(!cur.flushT) cur.flushT=setTimeout(()=>{ if(cur) cur.flushT=null; flush(false); },15000);
    drawMeter();
  }
  /* Saves where the player got to and logs the minutes watched (whole seconds only). */
  function flush(final){
    if(!cur) return;
    if(cur.flushT){ clearTimeout(cur.flushT); cur.flushT=null; }
    const secs=Math.floor(cur.play||0);
    if(secs>=1 && typeof plAdd==="function"){ cur.play-=secs; plAdd("lesson",secs); }
    if(prog[cur.id]&&prog[cur.id].dirty) save(cur.id);
    if(final) cur.last=null;
  }
  /* the stuck-point feedback loop (docs/003-stuck-feedback-loop.md section 4): where the player paused or left */
  function stuckEv(name){ try{ if(cur && window.LGActivity && !(name==="lesson_left" && isDone(cur.id))) LGActivity.track(name,{lesson:cur.id, position_s:Math.round(p(cur.id).position_s||0), share:Math.round(share(cur.id,cur.dur)*100)/100}); }catch(_){} }
  function stopPlayer(){
    if(!cur) return;
    stuckEv("lesson_left");
    flush(true);
    try{ if(cur.player) cur.player.off&&cur.player.off("timeupdate"); }catch(_){}
    const f=document.getElementById("flFrame"); if(f) f.src="about:blank";
    cur=null;
  }
  async function startPlayer(id){
    const box=document.getElementById("flPlayer"); if(!box) return;
    const l=byId(id); if(!l) return;
    cur={id, last:null, play:0, dur:l.seconds||0, player:null, flushT:null};
    const me=cur;
    box.innerHTML='<div class="fl-wait">Loading the lesson...</div>';
    let r;
    try{ r=await getUrl(id); }catch(e){ if(cur!==me) return; err("lessons: player address",e); box.innerHTML='<div class="fl-wait">We couldn\'t load this lesson. Check your connection and try again.<button class="btn ghost fl-retry" type="button" onclick="flRetry()">Try again</button></div>'; return; }
    if(cur!==me) return;
    if(!r.ok){ box.innerHTML=lockHtml(l,r.reason); return; }
    const src=r.url+(r.url.indexOf("?")<0?"?":"&")+"autoplay=false&preload=true&responsive=true";
    /* player.js first, so the player is listening before the frame says it is ready */
    let lib=null; try{ lib=await playerLib(); }catch(e){ err("lessons: player events",e); }
    if(cur!==me) return;
    box.innerHTML='<div class="fl-frame"><iframe id="flFrame" title="'+esc(l.title)+'" src="'+esc(src)+'" allow="accelerometer;gyroscope;autoplay;encrypted-media;picture-in-picture;fullscreen" allowfullscreen></iframe></div>';
    if(!lib) return;
    try{
      const pl=new lib.Player(document.getElementById("flFrame"));
      me.player=pl;
      pl.on("ready",async()=>{
        if(cur!==me) return;
        /* resume from the account's position, so a fresh device waits for it first. Under 5 s
           starts at the beginning; a lesson ticked done whose position is in its last 10 s starts
           again; an unfinished lesson always resumes where it got to. */
        if(signedIn() && progLoadedFor!==uid()) { try{ await loadProg(true); }catch(_){} if(cur!==me) return; }
        const at=p(id).position_s||0, d=me.dur||l.seconds||0;
        if(at>5 && (!d || at<d-10 || !isDone(id))) try{ pl.setCurrentTime(at); }catch(_){}
        pl.on("timeupdate",t=>{ if(cur===me) onTime(Number(t&&t.seconds)||0, Number(t&&t.duration)||0); });
        pl.on("play",()=>{ if(cur===me){ me.playing=true; me.last=null; } });
        pl.on("pause",()=>{ if(cur===me){ me.playing=false; flush(false); cur.last=null; stuckEv("lesson_paused"); } });
        pl.on("ended",()=>{ if(cur===me){ me.playing=false; flush(false); cur.last=null; drawMeter(); askComplete(id); } });
        pl.on("seeked",()=>{ if(cur===me){ me.last=null; } });
      });
    }catch(e){ err("lessons: player events",e); }
  }

  /* ---------- screens ---------- */
  /* "Exercises 11 to 15 · 6 min · picking", leaving out what is not known (signed out: the skill only) */
  function meta(l){ return [l.exercises?"Exercises "+esc(String(l.exercises)):"", l.seconds?Math.max(1,Math.round(l.seconds/60))+" min":"", l.skill?esc(String(l.skill)):""].filter(Boolean).join(" &middot; "); }
  function tick(id){ return isDone(id)?'<span class="fl-tick" aria-label="Done">&#10003;</span>':""; }
  function lockHtml(l,reason){
    if(!signedIn() || reason==="signin"){
      return '<p class="fl-note fl-signnote">Sign in or join to watch. Lesson 1 is free for every Lean Guitarist student who signs in, and every lesson opens in the Lean Guitarist Club.</p>'+
        (typeof clubCard==="function"?clubCard({title:"Join the Lean Guitarist Club"}):'<button class="btn" type="button" onclick="showSignin(\'signin\')">Sign in</button>');
    }
    if(reason==="notbuyer") return '<div class="card fl-lock"><p>This email isn\'t on our buyer list, so lessons can\'t open here. Contact info@leanguitarist.com if you bought with it.</p></div>';
    if(reason==="product"&&typeof LGCourse!=="undefined") return LGCourse.lockHtml(l); /* C2 */
    if(reason==="missing"||reason==="unavailable") return '<div class="card fl-lock"><p>This lesson isn\'t ready to watch yet. Please try again later.</p></div>';
    return lockCard("Join the Lean Guitarist Club to watch this lesson");
  }
  /* FE: "3 of 5 exercises" on the row (js/exercises.js), once one is ticked */
  function exNote(l){ const n=typeof LGExercises!=="undefined"?LGExercises.rowNote(l):""; return n?' &middot; <span class="fe-rownote">'+esc(n)+'</span>':""; }
  function row(l){
    const lock=!canPlay(l), free=l.free&&!library();
    return '<button class="fl-row'+(isDone(l.id)?" done":"")+'" type="button" onclick="flOpen('+Number(l.id)+')">'+
      '<span class="fl-num">'+(l.shelf==="course"?Number(l.position):"&#9654;")+'</span>'+
      '<span class="fl-txt"><b>'+esc(String(l.title))+'</b><small>'+meta(l)+exNote(l)+'</small></span>'+
      (isDone(l.id)?tick(l.id):free?'<span class="fl-free">Free</span>':lock?'<span class="fl-lockico" aria-label="Locked"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zm-7-2a2 2 0 0 1 4 0v2h-4z"/></svg></span>':'')+
      '</button>';
  }
  function chips(items,on,fn){ return '<div class="chips">'+items.map(([v,label])=>'<button class="chip'+(v===on?" on":"")+'" type="button" onclick="'+fn+'('+JSON.stringify(v).replace(/"/g,"&quot;")+')">'+esc(String(label))+'</button>').join("")+'</div>'; }
  function renderList(){
    const box=document.getElementById("t-lessons"); if(!box) return;
    const c=course(), done=c.filter(l=>isDone(l.id)).length;
    let shown=list.filter(l=>l.shelf===filt.shelf&&!hidden(l));
    if(filt.shelf==="course"){ if(filt.level) shown=shown.filter(l=>l.level===filt.level); if(filt.skill) shown=shown.filter(l=>l.skill===filt.skill); }
    const sh=FL_SHELVES.find(s=>s.id===filt.shelf)||FL_SHELVES[0];
    const lv=levels(), skills=FL_SKILLS.filter(s=>c.some(l=>l.skill===s));
    const t=clubNext();
    box.innerHTML=
      '<div class="tabhead"><div class="k">Lean Guitarist Club</div><h2>Lessons</h2>'+
      '<p>Joakim\'s lessons, step by step. Watch one, play along with the exercises, and tick it off.</p></div>'+
      (typeof LGCourse!=="undefined"?LGCourse.shelvesHtml():"")+ /* C2: a shelf for each product the player owns, above the club library */
      (library()?"":lockCard("Join the Lean Guitarist Club to open every lesson")+
        (signedIn()&&c.some(l=>l.free)?'<p class="fl-note">Lesson 1 is free to try.</p>':""))+
      (c.length?'<div class="card fl-sum"><b>'+done+' of '+c.length+' lessons done</b><div class="bar"><i style="width:'+Math.round(100*done/c.length)+'%"></i></div>'+
        (t?'<button class="btn ghost fl-next" type="button" onclick="flOpen('+Number(t.id)+')">Next: '+esc(String(t.title))+'</button>':(signedIn()&&progLoadedFor!==uid())?'<p class="fl-note">Loading your progress...</p>':'<p class="fl-note">Every lesson done. Brilliant.</p>')+'</div>':"")+
      (typeof LGOnboard!=="undefined"&&filt.shelf==="course"?LGOnboard.lesson1Html("lessons"):"")+ /* OB: the portal card, hidden once this course is in the app */
      (typeof fpListHtml==="function"?fpListHtml():"")+ /* FP: the stage practice sheets */
      chips(FL_SHELVES.map(s=>[s.id,s.label]),filt.shelf,"flShelf")+
      (filt.shelf==="course"&&lv.length>1?chips([[0,"All levels"]].concat(lv.map(n=>[n,"Level "+n])),filt.level,"flLevel"):"")+
      (filt.shelf==="course"&&skills.length>1?chips([["","All skills"]].concat(skills.map(s=>[s,s.charAt(0).toUpperCase()+s.slice(1)])),filt.skill,"flSkill"):"")+
      '<div class="count" id="flCount">'+(shown.length?shown.length+(shown.length===1?" lesson":" lessons"):"")+'</div>'+
      '<div id="flList">'+(shown.length?groupRows(shown):'<div class="card fl-empty">'+(filt.shelf==="course"?(loaded||list.length?"No lessons match. Try All levels and All skills.":"Loading the lessons..."):esc(sh.empty||""))+'</div>')+'</div>';
  }
  function groupRows(ls){
    if(filt.shelf!=="course") return ls.map(row).join("");
    let out="", lvl=null;
    ls.forEach(l=>{ if(l.level!==lvl){ lvl=l.level; out+='<div class="fl-lvl">Level '+Number(lvl)+'</div>'; } out+=row(l); });
    return out;
  }
  function drawMeter(){
    const m=document.getElementById("flMeter"); if(!m||!cur) return;
    const id=cur.id, pc=Math.round(100*share(id,cur.dur));
    m.innerHTML='<div class="bar"><i style="width:'+pc+'%"></i></div><span>'+(isDone(id)?"Done":pc+"% watched")+'</span>';
    const b=document.getElementById("flDone"); if(b) b.innerHTML=isDone(id)?"&#10003; Done (tap to undo)":"Mark as done";
    const a=document.getElementById("flAsk"); if(a&&isDone(id)) a.innerHTML="";
  }
  function renderLesson(id){
    const box=document.getElementById("t-lesson"); if(!box) return;
    const l=byId(id);
    if(!l){ box.innerHTML='<button class="silink fl-back" type="button" onclick="switchTab(\'lessons\')">&larr; All lessons</button><div class="card fl-empty">This lesson isn\'t in the library right now.</div>'; return; }
    if(hidden(l)){ /* FD: a founder who opens a club lesson by its address sees only the founders' card and the way to the free lesson */
      const f=list.find(x=>x.free&&!hidden(x));
      box.innerHTML='<button class="silink fl-back" type="button" onclick="switchTab(\'lessons\')">&larr; All lessons</button>'+
        '<div class="tabhead"><div class="k">Lean Guitarist Club</div><h2>This lesson is in the Lean Guitarist Club</h2></div>'+
        '<div id="flPlayer">'+lockCard()+'</div>'+
        (f?'<button class="btn ghost fl-nextbtn" type="button" onclick="flOpen('+Number(f.id)+')">Watch the free lesson: '+esc(String(f.title))+'</button>':"");
      return;
    }
    const sh=FL_SHELVES.find(s=>s.id===l.shelf)||FL_SHELVES[0];
    const prod=l.shelf==="product"&&typeof LGCourse!=="undefined"; /* C2: a course lesson has its own shelf, words and downloads */
    const noVideo=prod&&(l.vault||!(Number(l.seconds)>0)); /* C2: the Bonus Vault and a words-only lesson (Welcome) have no player */
    const nextL=prod?LGCourse.next(l):list.filter(x=>x.shelf===l.shelf && x.position>l.position && !hidden(x))[0]; /* FD: never a hidden lesson */
    box.innerHTML=
      '<button class="silink fl-back" type="button" onclick="switchTab(\'lessons\')">&larr; All lessons</button>'+
      '<div class="tabhead"><div class="k">'+(l.shelf==="product"&&typeof LGCourse!=="undefined"?LGCourse.kicker(l):l.shelf==="course"?"Level "+Number(l.level)+" &middot; lesson "+Number(l.position):esc(sh.label))+'</div><h2>'+esc(String(l.title))+'</h2>'+
      '<p>'+meta(l)+'</p></div>'+
      '<div id="flPlayer">'+(canPlay(l)?(noVideo?"":'<div class="fl-wait">Loading the lesson...</div>'):lockHtml(l,!signedIn()?"signin":(prod?"product":"club")))+'</div>'+
      (canPlay(l)&&noVideo&&!l.vault?'<button class="btn ghost fl-done" id="flDone" type="button" onclick="flToggleDone('+Number(l.id)+')">'+(isDone(l.id)?"&#10003; Done (tap to undo)":"Mark as done")+'</button>':"")+
      (canPlay(l)&&!noVideo?'<div class="fl-meter" id="flMeter"></div><div id="flAsk"></div><button class="btn ghost fl-done" id="flDone" type="button" onclick="flToggleDone('+Number(l.id)+')"></button>':"")+
      (prod?LGCourse.extrasHtml(l):"")+
      (!prod&&typeof LGExercises!=="undefined"?LGExercises.section(l):"")+
      (!prod&&typeof LGLadder!=="undefined"?LGLadder.section(l):"")+ /* FM: the tempo ladder */
      (typeof fpLessonHtml==="function"?fpLessonHtml(l):"")+ /* FP: Practise this and the printables */
      (signedIn()&&l.summary?'<div class="card fl-about"><b>What it teaches</b><p>'+esc(String(l.summary))+'</p>'+(l.chords?'<p class="fl-chords"><b>Chords:</b> '+esc(String(l.chords))+'</p>':"")+'</div>':"")+
      (!prod&&typeof asLessonExtras==="function"?asLessonExtras(l):"")+
      (nextL?'<button class="btn fl-nextbtn" type="button" onclick="flOpen('+Number(nextL.id)+')">Next lesson: '+esc(String(nextL.title))+'</button>':"");
    if(canPlay(l)&&!noVideo){ cur=null; drawMeterFor(l.id); startPlayer(l.id); }
  }
  /* OB: the video reached its end and the lesson is not ticked: ask for Mark complete. */
  function askComplete(id){
    const box=document.getElementById("flAsk"); if(!box||isDone(id)) return;
    box.innerHTML='<div class="card fl-ask" role="status"><b>Finished the lesson?</b><p>Mark it complete so your progress shows on every device you sign in on.</p>'+
      '<button class="btn" type="button" onclick="flAskComplete('+Number(id)+')">&#10003; Mark complete</button></div>';
  }
  function drawMeterFor(id){ cur={id, dur:(byId(id)||{}).seconds||0, last:null, play:0, player:null}; drawMeter(); }

  let openId=null;
  function redraw(){
    const tab=(document.querySelector(".tab.active")||{}).id;
    if(tab==="t-lessons") renderList();
    else if(tab==="t-lesson" && openId!=null){ if(cur) drawMeter(); else renderLesson(openId); }
  }
  function open(id){
    stopPlayer(); openId=Number(id);
    switchTab("lesson");
  }
  function shown(tab){
    if(tab==="lesson"){ if(openId==null){ switchTab("lessons"); return; } renderLesson(openId); return; }
    stopPlayer();
    if(tab==="lessons"){ renderList(); load(); loadProg(); if(typeof LGExercises!=="undefined") LGExercises.load(true); }
  }
  /* Signed in or out, or the club changed: the list, the lesson and Home show it. */
  let seenUser=null, seenMember=null;
  function onAccount(){
    const u=uid(), m=member()+"|"+library()+"|"+founderOnly(); /* FD: founder or granted changes redraw too */
    if(u===seenUser && m===seenMember) return;
    const wasPlaying=cur&&cur.player;
    const userChanged=u!==seenUser;
    seenUser=u; seenMember=m; progRead();
    if(userChanged) load(true); /* the lesson details come with sign-in */
    if(u) loadProg(true);
    const tab=(document.querySelector(".tab.active")||{}).id;
    if(tab==="t-lesson" && openId!=null){ if(!wasPlaying||!canPlay(byId(openId))){ stopPlayer(); renderLesson(openId); } }
    else redraw();
  }
  document.addEventListener("visibilitychange",()=>{
    if(document.visibilityState==="hidden"){ if(cur) flush(false); Object.keys(prog).forEach(id=>{ if(prog[id].dirty) save(Number(id)); }); return; }
    if(signedIn()) loadProg(); load();
  });
  window.addEventListener("pagehide",()=>{ if(cur) flush(false); });
  if(typeof LGClub!=="undefined") LGClub.onChange(onAccount);

  return {
    load, loadProg, open, shown, redraw, onAccount, setDone, today, byId, isDone, canPlay,
    redrawRows:()=>{ if((document.querySelector(".tab.active")||{}).id==="t-lessons") renderList(); },
    list:()=>list, progress:id=>p(id), share,
    shelf:v=>{ filt.shelf=v; filt.level=0; filt.skill=""; renderList(); },
    level:v=>{ filt.level=Number(v)||0; renderList(); },
    skill:v=>{ filt.skill=String(v||""); renderList(); },
    retry:()=>{ if(openId!=null){ stopPlayer(); renderLesson(openId); } },
    _onTime:onTime, _cur:()=>cur
  };
})();

/* The #lessons address opens the Lessons tab: the "Open the lesson library" button in the
   members' portal (m.leanguitarist.com) links to app.leanguitarist.com/#lessons. Signed out,
   it only picks the tab behind the sign-in gate, so the list shows once the person signs in. */
function flFromAddress(){ if(location.hash==="#lessons" && document.getElementById("t-lessons")) switchTab("lessons"); }
window.addEventListener("hashchange",flFromAddress);
setTimeout(flFromAddress,0);

function flOpen(id){ LGLessons.open(id); }
function flShelf(v){ LGLessons.shelf(v); }
function flLevel(v){ LGLessons.level(v); }
function flSkill(v){ LGLessons.skill(v); }
function flRetry(){ LGLessons.retry(); }
function flToggleDone(id){ LGLessons.setDone(id,!LGLessons.isDone(id)); }
function flAskComplete(id){ if(!LGLessons.isDone(id)) LGLessons.setDone(id,true); toast("Lesson complete. Nice work"); }

/* Home: the Today's lesson card (js/home.js renderHome). The first course lesson, in order,
   that is not done. It also notices a sign-in or sign-out (renderHome runs after each). */
function flTodayCard(){
  LGLessons.load(); LGLessons.onAccount();
  const t=LGLessons.today(); if(!t) return "";
  const open=LGLessons.canPlay(t);
  return '<button class="card fl-today" type="button" onclick="flOpen('+Number(t.id)+')">'+
    '<span class="k">Today\'s lesson &middot; '+(t.shelf==="product"&&typeof LGCourse!=="undefined"?LGCourse.kicker(t).replace(/ &middot; lesson/," lesson"):"level "+Number(t.level)+", lesson "+Number(t.position))+'</span>'+
    '<b>'+esc(String(t.title))+'</b>'+
    '<small>'+[t.exercises?"Exercises "+esc(String(t.exercises)):"", t.seconds?Math.max(1,Math.round(t.seconds/60))+" min":"", open?"":t.free?"free to try":"in the Lean Guitarist Club"].filter(Boolean).join(" &middot; ")+'</small>'+
    '<span class="btn fl-watch">'+(open?"Watch":"See the lesson")+'</span></button>';
}
LGLessons.load();
