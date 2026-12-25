/* FC: the Lean Guitarist Club lock (docs/001-app-next-version-prd.md, section 5b).
   A signed-in buyer is in the club while their own row in public.access has
   club_until later than now. club_until and club_status are read on sign-in and
   each time the app comes back into view, and are never trusted past club_until.
   A missing column, a null, a failed read or being signed out all mean "not in
   the club". The same club card is used on every lock in the app:
   LGClub.card() returns it, openClub() opens the club sheet.
   Loaded after account.js (uses sb, sbUser, accessOk, showSignin, closeSignin).
   FD (Cliff, 7 and 9 Dec 2026): two more fields on the same row. founder (GHL tag "app founding
   member"): the app is free for them; they see the founders' card instead of the club card and
   Joakim's locked lessons are hidden. library_granted (GHL tag "library granted"): the lesson
   library opens for them by hand. Neither makes anyone a club member. */

/* The club's join link. null until the club page or checkout is live (club sale
   session): the card then shows the price and "Opening soon" with nothing to tap.
   Turning it on is this one line, e.g. "https://offers.leanguitarist.com/club/". */
const CLUB_JOIN_URL="https://leanguitarist.com/club-checkout";
/* The rejoin checkout, for a former club member (Cliff, 17 Dec 2026: anyone who cancels and comes back
   joins on a separate checkout, no trial). Live since 17 Dec 2026, on Cliff's yes. A former member's Join
   buttons open it, and the cancel step says that rejoining costs more (js/assess.js). null turns both off
   again: everyone, former members included, then gets CLUB_JOIN_URL. The rejoin price is never written in
   the app: the checkout shows it. A former member is LGClub.isFormer(): signed in, not in the club now,
   club_status "cancelled". */
const CLUB_REJOIN_URL="https://leanguitarist.com/club-rejoin-3741";
const CLUB_PRICE="$1 for 7 days, then $19 a month. Cancel any time. Included while your membership is active. Charged in US dollars.";
const CLUB_CHECKOUT_KEY="lg_club_checkout"; /* when the player last left for the club page */

const LGClub=(()=>{
  /* until: ms since 1970 or null; forUser: the user id the read was for; okFor: the user id whose
     read last came back (a failed first read leaves "not a member", which is not known to be true) */
  let until=null, status=null, forUser="", okFor="", reading=null, readingFor="", timer=null;
  let founder=false, granted=false; /* FD */
  /* shown: what the screen last drew, so a lapse is redrawn even when the row is unchanged */
  let shown={member:false, until:null, status:null, user:"", founder:false, granted:false, known:false};
  let pollTimer=null, endTimer=null, waiting=null; /* waiting: {since, slow, user, at} while access is on its way */
  const TRIP_MS=30*60000; /* the waiting card ends 30 minutes after the trip to the club page */
  const subs=[];
  const cfg={pollMs:20000, pollForMs:180000};
  const DAY=864e5;

  function signedIn(){ return !!(typeof sb!=="undefined" && sb && sbUser && accessOk); }
  function uidNow(){ return signedIn()?sbUser.id:""; }
  function mine(){ return signedIn() && forUser===sbUser.id; }
  function known(){ return mine() && okFor===forUser; } /* C5: no buy button for the club or the course before this */
  function isMember(){ return mine() && until!=null && until>Date.now(); }
  /* FD: a founder; the library opened by hand; the library open for any reason */
  function isFounder(){ return mine() && founder; }
  function isGranted(){ return mine() && granted; }
  function hasLibrary(){ return isMember() || isGranted(); }
  /* A former club member: not in the club now, and the access feed says their membership was
     cancelled. A member (trial, active, or cancelled but still inside the time paid for) is never one. */
  function isFormer(){ return mine() && !isMember() && status==="cancelled"; }
  function emit(){
    shown={member:isMember(), until, status, user:uidNow(), founder:isFounder(), granted:isGranted(), known:known()};
    subs.forEach(fn=>{ try{ fn(); }catch(e){ opsErr("club: redraw",e); } });
  }
  function changed(){ return shown.member!==isMember() || shown.until!==until || shown.status!==status || shown.user!==uidNow() || shown.founder!==isFounder() || shown.granted!==isGranted() || shown.known!==known(); }
  /* Locks again on the dot when club_until passes while the app stays open. Long
     waits are split into steps of a day at most (browsers cap a timer near 24.8 days). */
  function arm(){
    if(timer){ clearTimeout(timer); timer=null; }
    if(!isMember()) return;
    const ms=until-Date.now();
    timer=setTimeout(()=>{ timer=null; if(isMember()) arm(); else emit(); }, Math.min(ms+500, DAY));
  }
  function set(u,s,uid,f,g){
    if(uid!==forUser && waiting && waiting.user!==uid) stopWaiting(false); /* another player now */
    until=u; status=s; forUser=uid||""; founder=!!f; granted=!!g;
    arm();
    if(isMember()) stopWaiting(false);
    if(changed()) emit();
  }
  /* Reads club_until and club_status for the signed-in player. Resolves to isMember().
     One read at a time per player; a read for a player who has since signed out is dropped. */
  function refresh(){
    if(!signedIn()){
      if(waiting) stopWaiting(false);
      if(until!=null||status!=null||forUser) set(null,null,"");
      else if(changed()) emit();
      return Promise.resolve(false);
    }
    const uid=sbUser.id, email=String(sbUser.email||"").trim().toLowerCase();
    if(reading && readingFor===uid) return reading;
    const r=(async()=>{
      opsCost("club: read access");
      let res;
      try{ res=await sb.from("access").select("club_until,club_status,founder,library_granted").eq("email",email).maybeSingle(); }catch(e){ res={error:e}; }
      if(!signedIn()||sbUser.id!==uid) return false;
      /* FD: founder and library_granted. Until docs/sql/006-fd-founders.sql has run they are not
         on the table (42703): read the club columns alone, neither a founder nor granted. */
      if(res.error && String(res.error.code||"")==="42703"){
        opsCost("club: read access (club columns only)");
        try{ res=await sb.from("access").select("club_until,club_status").eq("email",email).maybeSingle(); }catch(e){ res={error:e}; }
        if(!signedIn()||sbUser.id!==uid) return false;
      }
      if(res.error){
        /* 42703: the club columns are not on the table yet. That is "not in the club", not an error. */
        if(String(res.error.code||"")==="42703"){ okFor=uid; set(null,null,uid); return false; }
        opsErr("club: read access",res.error);
        /* keep what we knew; isMember() still stops at club_until */
        if(forUser!==uid){ okFor=""; set(null,null,uid); } else if(changed()) emit();
        return isMember();
      }
      const row=res.data||{};
      const t=row.club_until?Date.parse(row.club_until):NaN;
      const st=["trial","active","cancelled","past_due"].includes(row.club_status)?row.club_status:null;
      okFor=uid;
      set(isNaN(t)?null:t, st, uid, row.founder===true, row.library_granted===true);
      return isMember();
    })();
    reading=r; readingFor=uid;
    r.finally(()=>{ if(reading===r){ reading=null; readingFor=""; } });
    return r;
  }

  /* ---------- after the player went to the club page ----------
     The trip is kept with the player who made it ("" when signed out), for 30 minutes. */
  function wentToCheckout(){ try{ localStorage.setItem(CLUB_CHECKOUT_KEY,JSON.stringify({at:Date.now(), user:uidNow()})); }catch(_){} }
  function trip(){
    let t=null; try{ t=JSON.parse(localStorage.getItem(CLUB_CHECKOUT_KEY)); }catch(_){}
    if(typeof t==="number") t={at:t, user:""};
    return t&&t.at?t:null;
  }
  function clearCheckout(){ try{ localStorage.removeItem(CLUB_CHECKOUT_KEY); }catch(_){} }
  /* Back from the club page: "on its way", checking every 20 seconds for about
     3 minutes, then "it can take up to 30 minutes". */
  function startWaiting(at){
    if(isMember()){ clearCheckout(); return; }
    if(Date.now()-at>=TRIP_MS){ stopWaiting(); return; }
    if(!waiting) waiting={since:Date.now(), slow:false, user:uidNow(), at};
    if(!pollTimer) pollTimer=setInterval(tick,cfg.pollMs);
    if(endTimer) clearTimeout(endTimer);
    endTimer=setTimeout(()=>{ endTimer=null; stopWaiting(); }, Math.max(0, waiting.at+TRIP_MS-Date.now()));
    emit();
  }
  /* Ends the waiting card once its 30 minutes are up (Check again uses it too). */
  function expire(){ if(waiting && Date.now()-waiting.at>=TRIP_MS) stopWaiting(); }
  function tick(){
    if(!waiting) return;
    if(!signedIn()||sbUser.id!==waiting.user){ stopWaiting(); return; }
    if(Date.now()-waiting.since>=cfg.pollForMs){
      if(pollTimer){ clearInterval(pollTimer); pollTimer=null; }
      waiting.slow=true; emit(); return;
    }
    refresh();
  }
  function stopWaiting(redraw){
    if(pollTimer){ clearInterval(pollTimer); pollTimer=null; }
    if(endTimer){ clearTimeout(endTimer); endTimer=null; }
    const had=!!waiting; waiting=null; clearCheckout();
    if(had && redraw!==false) emit();
  }
  /* Coming back to the app: read the club again. A trip to the club page in the
     last 30 minutes by this player (or made signed out) shows "on its way";
     an older trip, or another player's, ends it and the Join card returns. */
  function onReturn(){
    if(document.visibilityState==="hidden") return;
    const t=trip(), me=uidNow();
    const back=!!t && Date.now()-t.at<TRIP_MS && (!t.user || t.user===me) && !!me;
    if(t && !back && (Date.now()-t.at>=TRIP_MS || (t.user && t.user!==me))) clearCheckout();
    if(!back && waiting) stopWaiting();
    refresh().then(m=>{
      if(uidNow()!==me) return; /* another player since: their own sign-in runs this again */
      if(m){ stopWaiting(); return; }
      const t2=trip(); /* the trip must still be this player's and still current */
      if(back && t2 && t2.at===t.at && Date.now()-t2.at<TRIP_MS) startWaiting(t2.at);
    });
  }
  document.addEventListener("visibilitychange",onReturn);
  window.addEventListener("pageshow",e=>{ if(e.persisted) onReturn(); });

  const api={
    JOIN_URL:CLUB_JOIN_URL,
    REJOIN_URL:CLUB_REJOIN_URL,
    /* the rejoin checkout is used: it is set and this player is a former member */
    rejoining:()=>!!api.REJOIN_URL && isFormer(),
    /* where every Join button goes: the rejoin checkout for a former member once it is set, else JOIN_URL */
    joinUrl:()=>api.rejoining()?api.REJOIN_URL:api.JOIN_URL,
    known, isMember, isFounder, isGranted, hasLibrary, isFormer, refresh, onReturn, wentToCheckout, stopWaiting, expire, cfg,
    until:()=>isMember()&&until!=null?new Date(until):null,
    /* the end date even after it passed, for the account screen */
    endDate:()=>mine()&&until!=null?new Date(until):null,
    status:()=>mine()?status:null,
    waiting:()=>waiting&&waiting.user===uidNow()?{slow:waiting.slow}:null,
    onChange:fn=>{ subs.push(fn); }
  };
  return api;
})();

/* ---------- wording ---------- */
const CLUB_MONTHS=["January","February","March","April","May","June","July","August","September","October","November","December"];
function clubDate(d){ return d.getDate()+" "+CLUB_MONTHS[d.getMonth()]+" "+d.getFullYear(); }
/* One line on the player's club membership, for the account screen and Home. */
function clubLine(){
  const end=LGClub.endDate(), st=LGClub.status();
  if(!LGClub.isMember()){
    if(LGClub.isFounder()&&LGClub.isGranted()) return "You're a founding member: the app is free for you. Joakim's lesson library is open for you."; /* FD */
    if(LGClub.isGranted()) return "Joakim's lesson library is open for you."; /* FD */
    if(LGClub.isFounder()) return "You're a founding member: the app is free for you. Joakim's lesson library is a paid upgrade."; /* FD */
    if(end && end<=new Date()) return "Your Lean Guitarist Club membership ended on "+clubDate(end)+".";
    return "You're not in the Lean Guitarist Club yet.";
  }
  const d=clubDate(end);
  if(st==="trial") return "You're on your 7-day trial, open until "+d+".";
  if(st==="active") return "Your membership is active, open until "+d+".";
  if(st==="cancelled") return "You've cancelled. Your membership stays open until "+d+".";
  if(st==="past_due") return "Your last payment didn't go through. Your membership stays open until "+d+".";
  return "Your membership is open until "+d+".";
}

/* The price line on the club card and sheet. Left out for a former member going to the rejoin checkout:
   the $1 week is not theirs, and the rejoin checkout shows its own price before they pay. */
function clubPriceLine(){ return LGClub.rejoining()?'':'<p class="fc-price">'+esc(CLUB_PRICE)+'</p>'; }

/* ---------- the club card (one card on every lock) ----------
   opts.title: what the lock is on (default "Lean Guitarist Club"). */
function clubCard(opts){
  opts=opts||{};
  const signedIn=!!(typeof sb!=="undefined"&&sb&&sbUser&&accessOk);
  const w=signedIn?LGClub.waiting():null; /* signed out: the card asks to sign in or join */
  const title=esc(String(opts.title||"Join the Lean Guitarist Club"));
  if(w) return '<div class="card fc-card fc-wait" role="status"><div class="k">Lean Guitarist Club</div>'+
    '<h3>Your club access is on its way</h3>'+
    '<p>'+(w.slow?"It can take up to 30 minutes to reach the app. Come back a little later, signed in with the email you joined with.":"We're checking every 20 seconds. Stay signed in with the email you joined with.")+'</p>'+
    (w.slow?'<button class="btn ghost fc-btn" type="button" onclick="clubCheckNow()">Check again</button>':'')+
    '</div>';
  return '<div class="card fc-card"><div class="k">Lean Guitarist Club</div>'+
    '<h3>'+title+'</h3>'+
    '<p>The lesson library, the weekly live class replays and new training. The Core Chord Formula course is included while you\'re a member. If you\'ve bought it, it\'s yours to keep.</p>'+
    clubPriceLine()+
    (LGClub.joinUrl()?'<button class="btn fc-btn" type="button" onclick="openClub()">Join the Lean Guitarist Club</button>':'<p class="fc-soon">Opening soon</p>')+
    (signedIn?'':'<button class="btn ghost fc-btn" type="button" onclick="showSignin(\'signin\')">Already a member? Sign in</button>')+
    '</div>';
}
/* What a member sees where the card would be. */
function clubOpenCard(){
  return '<div class="card fc-card fc-in"><div class="k">Lean Guitarist Club</div>'+
    '<h3>You\'re in the Lean Guitarist Club</h3><p>'+esc(clubLine())+'</p></div>';
}
function clubHomeCard(){
  if(LGClub.isMember()) return clubOpenCard();
  if(LGClub.isFounder()) return founderCard(); /* a founder keeps the founders' card, library opened or not (Cliff, 12 Dec 2026) */
  if(LGClub.isGranted()) return libraryOpenCard();
  return clubCard();
}
/* FD: founderCard() and libraryOpenCard() live in js/fd.js */

/* ---------- the club sheet ---------- */
function openClub(){
  const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b) return;
  if(LGClub.isMember()){
    b.innerHTML='<div class="k fc-sheet">Lean Guitarist Club</div>'+
      '<h2 class="gateh" id="siTitle">You\'re in the club</h2>'+
      '<p class="gatep">'+esc(clubLine())+'</p>'+
      siBtn("Back to the app","closeSignin()");
  } else {
    b.innerHTML='<div class="k fc-sheet">Lean Guitarist Club</div>'+
      '<h2 class="gateh" id="siTitle">Join the Lean Guitarist Club</h2>'+
      '<ul class="fc-list"><li>The lesson library, step by step</li><li>The weekly live class replays</li><li>New training made from the library</li><li>The Core Chord Formula course, included while you\'re a member (yours to keep if you\'ve bought it)</li></ul>'+
      clubPriceLine()+
      (LGClub.joinUrl()?'<a class="btn sibtn" id="fcJoin" href="'+esc(String(LGClub.joinUrl()))+'" target="_blank" rel="noopener" onclick="clubGo()">'+(LGClub.rejoining()?'Join the club':'Join for $1')+'</a>'+
      '<p class="sismall">Join with the email you use in this app, so your membership finds you here.</p>':'<p class="fc-soon">Opening soon</p>')+
      siBtn("Not now","closeSignin()","ghost");
  }
  g.style.display="flex";
  const first=b.querySelector("a,button"); if(first){ try{ first.focus({preventScroll:true}); }catch(_){} }
}
function clubGo(){ LGClub.wentToCheckout(); setTimeout(closeSignin,0); }
function clubCheckNow(){
  if(!(typeof sb!=="undefined"&&sb&&sbUser&&accessOk)){ showSignin("signin"); return; }
  toast("Checking...");
  LGClub.refresh().then(m=>{ if(m){ LGClub.stopWaiting(); toast("You're in the club"); return; } LGClub.expire(); toast(LGClub.waiting()?"Not there yet. It can take up to 30 minutes":"Not there yet"); });
}

/* Redraw what shows the club when it changes. */
LGClub.onChange(()=>{
  if(typeof renderHome==="function") renderHome();
  const b=document.getElementById("siBody"), g=document.getElementById("loginGate");
  if(!b || !g || g.style.display==="none") return;
  if(b.querySelector("#fcAcct")) showSignin("account");
  else if(b.querySelector(".fc-sheet")) openClub(); /* an open club sheet shows the change too */
});
