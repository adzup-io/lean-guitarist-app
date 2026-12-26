/* AS: the teacher check, the checkpoint offers and the cancel steps (Cliff, 1 Dec 2026;
   plan page https://claude.ai/artifact/Y8ZMKsE3UyzBbKjszJnUpw).
   - Every lesson page, club members only: a small "Teacher check" card.
   - The 8 checkpoints (after exercises 10, 44, 112, 153, 193, 209, 234 and 259): once the lesson
     that reaches one is done, a checkpoint card with the three offers and "Not now, carry on".
     Nothing is ever locked behind it.
   - The account screen, club members: "Manage my membership" opens the cancel steps
     (a month's pause, with "Cancel my membership" on every step).
   C5 (17 Dec 2026): the three offers' prices and buy links come from public.offers (js/more.js), which
   n8n fills from the Baserow Offers list (rows 451, 491 and 495); no price is typed here. An offer that
   is not in the table yet shows no price and its button reads "Opening soon".
   Loaded after club.js and lessons.js (uses LGClub, LGLessons, siBtn, closeSignin, clubDate, esc). */

const AS_CFG={
  name:"Teacher check",
  minutes:45,
  /* live: false keeps every buy, pause and cancel button on "Opening soon" or the email address.
     On since 3 Dec 2026 (Cliff's yes: calendar Active, payments Live, n8n jobs on). An offer with no url
     still reads "Opening soon". */
  live:true,
  single:{key:"teacher-check"},  /* Offers list row 451: Joakim's GHL calendar, paid at booking */
  pack:{key:"teacher-check-4"},  /* row 491: 4 teacher checks, within 12 months */
  gcr:{key:"coaching-room"},     /* row 495: The Guitar Coaching Room, 13 weeks; "Opening soon" while js/more.js holds it (C5_SOON) */
  leaveUrl:"https://n8n.srv895579.hstgr.cloud/webhook/lea112-club-leave-4b7e2d19", /* pause or cancel: n8n tags the contact and gives the team a task */
  help:"info@leanguitarist.com",
  checkpoints:[10,44,112,153,193,209,234,259]
};
const AS_USD="Charged in US dollars.";

const LGAssess=(()=>{
  /* Held at "Coming soon" (Cliff, 25 Dec 2026; the switch is C5_SOON in js/more.js): the lesson page shows one card with
     no price or button, no checkpoint card shows, and neither offers sheet opens. */
  function soon(){ return typeof C5_SOON!=="undefined" && C5_SOON.includes(AS_CFG.single.key); }
  function member(){ return typeof LGClub!=="undefined" && LGClub.isMember(); }
  function uid(){ return (typeof sbUser!=="undefined" && sbUser && sbUser.id) || ""; }
  /* the last exercise number a lesson reaches: "11 to 15" -> 15, "10a" -> 10, null -> 0 */
  function lastEx(l){ const m=String((l&&l.exercises)||"").match(/\d+/g); return m?Math.max.apply(null,m.map(Number)):0; }
  /* The checkpoint a course lesson completes, or 0: the first checkpoint past every earlier lesson's
     last exercise and no further than this lesson's. */
  function checkpointOf(l,list){
    if(!l||l.shelf!=="course"||(!list&&typeof LGLessons==="undefined")) return 0;
    const n=lastEx(l); if(!n) return 0;
    let before=0;
    (list||LGLessons.list()).forEach(x=>{ if(x.shelf==="course" && x.position<l.position) before=Math.max(before,lastEx(x)); });
    const c=AS_CFG.checkpoints.find(c=>c>before && c<=n);
    return c||0;
  }
  function skipKey(){ return "lg_as_skip:"+uid(); }
  /* skips are kept in memory first, so the card hides even when the phone refuses to store them */
  const skipMem={};
  function skipped(){ let a=[]; try{ const x=JSON.parse(localStorage.getItem(skipKey())); if(Array.isArray(x)) a=x; }catch(_){} return a.concat(skipMem[skipKey()]||[]); }
  function skip(c){ const k=skipKey(); (skipMem[k]=skipMem[k]||[]).push(c); const a=skipped(); try{ localStorage.setItem(k,JSON.stringify(a.filter((x,i)=>a.indexOf(x)===i))); }catch(_){} }

  /* an offer's price ("$47") and buy link from public.offers (js/more.js) */
  function money(n){ n=Number(n); return n>0?"$"+(Math.round(n*100)%100?n.toFixed(2):String(Math.round(n))):""; }
  function live(o){
    if(!o.key) return o;
    const x=typeof LGMore!=="undefined"?LGMore.offer(o.key):null;
    return x?{price:money(x.price), n:x.price, url:x.url}:{price:"", n:0, url:null};
  }
  function priceHtml(o){ const p=live(o).price; return p?'<span class="as-price">'+esc(p)+'</span>':""; }
  function save(){ const a=live(AS_CFG.single).n, b=live(AS_CFG.pack).n, s=4*a-b; return a&&b&&s>0?" Save "+money(s)+".":""; }
  function buy(o,label,cls){
    const fromTable=!!o.key; o=live(o);
    return (AS_CFG.live&&o.url)?'<a class="btn as-btn'+(cls?" "+cls:"")+'" href="'+esc(String(o.url))+'" target="_blank" rel="noopener">'+label+'</a>'
      :(fromTable&&typeof LGMore!=="undefined"&&LGMore.failed&&LGMore.failed())?'<button class="btn ghost as-btn" type="button" onclick="c5Retry()">The prices didn\'t load. Try again</button>' /* a failed read is not "Opening soon" */
      :'<button class="btn as-btn'+(cls?" "+cls:"")+'" type="button" disabled>Opening soon</button>';
  }
  function offers(){
    return '<div class="as-opt"><div class="as-row"><b>One teacher check</b>'+priceHtml(AS_CFG.single)+'</div>'+
        '<p>'+AS_CFG.minutes+' minutes on Zoom. A teacher watches you play, answers your questions and gives you a plan for what to work on next.</p>'+
        buy(AS_CFG.single,"Book my teacher check")+'</div>'+
      '<div class="as-opt"><div class="as-row"><b>4 teacher checks</b>'+priceHtml(AS_CFG.pack)+'</div>'+
        '<p>Use them any time within 12 months of purchase.'+save()+'</p>'+
        buy(AS_CFG.pack,"Get 4 teacher checks","ghost")+'</div>'+
      '<div class="as-opt"><div class="as-row"><b>The Guitar Coaching Room</b>'+priceHtml(AS_CFG.gcr)+'</div>'+
        '<p>13 weeks of live coaching in a group of 3: two 30-minute Zoom lessons with a teacher every week.</p>'+
        buy(AS_CFG.gcr,"Join the Coaching Room","ghost")+'</div>'+
      '<p class="as-usd">'+AS_USD+'</p>';
  }
  function guide(){
    return '<div class="as-guide"><b>Before your teacher check</b><ol>'+
      '<li>Join from a laptop or desktop, not a phone. The bigger screen lets you see the teacher\'s hands, and lets them see yours.</li>'+
      '<li>Tune up and have your guitar and pick ready.</li>'+
      '<li>In Zoom, turn on <b>Original sound for musicians</b> so your guitar comes through clearly. Look for it at the top of the meeting window and click it to On. If it isn\'t there, click the small arrow next to the microphone, choose <b>Audio settings</b>, then under <b>Audio profile</b> tick <b>Original sound for musicians</b>, <b>High-fidelity music mode</b> and <b>Echo cancellation</b>.</li>'+
      '<li>Have one exercise or song ready to play.</li></ol>'+
      '<p class="as-usd">Stuck on the setup? Email <span class="as-mail">'+esc(AS_CFG.help)+'</span> and we\'ll help.</p></div>';
  }

  /* ---------- the lesson page slot ---------- */
  function slotHtml(l){
    if(!member()||!l) return "";
    if(soon()) return '<div class="card as-card" id="asLesson"><div class="k">'+(typeof LGTeacherCheck!=="undefined"&&LGTeacherCheck.on()?"New":"Coming soon")+'</div><h3>'+esc(C5_SOON_AS[AS_CFG.single.key].name)+'</h3>'+
      '<p>'+esc(C5_SOON_AS[AS_CFG.single.key].line)+'</p>'+(typeof LGTeacherCheck!=="undefined"&&LGTeacherCheck.on()?LGTeacherCheck.button():"")+'</div>';
    const c=checkpointOf(l);
    if(c && LGLessons.isDone(l.id) && skipped().indexOf(c)<0){
      const i=AS_CFG.checkpoints.indexOf(c)+1;
      return '<div class="card as-card as-check" id="asCheck"><div class="k">Checkpoint '+i+' of '+AS_CFG.checkpoints.length+'</div>'+
        '<h3>You\'ve reached exercise '+c+'</h3>'+
        '<p>A good moment for a teacher check. It\'s optional: your next lessons are open either way.</p>'+
        offers()+
        '<button class="btn ghost as-btn" type="button" onclick="asOpen()">How to get ready</button>'+
        '<button class="silink as-skip" type="button" onclick="asSkip('+c+')">Not now, carry on</button></div>';
    }
    return '<div class="card as-card" id="asLesson"><div class="k">'+esc(AS_CFG.name)+'</div>'+
      '<h3>Get a teacher\'s plan for your next level</h3>'+
      '<p>'+AS_CFG.minutes+' minutes on Zoom with a Lean Guitarist teacher. Play what you\'re working on, and leave with what to fix and what to practise next.</p>'+
      '<button class="btn ghost as-btn" type="button" onclick="asOpen()">See the options</button></div>';
  }
  let slotLesson=null;
  function extras(l){ slotLesson=l?l.id:null; watch(); return '<div id="asSlot">'+slotHtml(l)+'</div>'; }
  function refresh(){
    const s=document.getElementById("asSlot"); if(!s||slotLesson==null||typeof LGLessons==="undefined") return;
    const h=slotHtml(LGLessons.byId(slotLesson));
    // compare with what was last written, not innerHTML: the browser writes some markup back differently
    // (disabled becomes disabled=""), and a mismatch would redraw forever under the watcher below
    if(s.__as!==h){ s.__as=h; s.innerHTML=h; }
  }
  /* The lesson ticks itself done without redrawing the screen: its meter changes, so watch that. */
  let mo=null;
  function watch(){
    if(mo) return;
    try{ mo=new MutationObserver(()=>{ if(document.getElementById("asSlot")) refresh(); }); }catch(_){ return; }
    const t=document.getElementById("t-lesson"); if(t) mo.observe(t,{subtree:true,childList:true,characterData:true});
  }
  if(typeof LGClub!=="undefined") LGClub.onChange(()=>{ refresh(); manageRedraw(); offersClose(); });
  /* the offers sheet is for members: it closes if club access ends while it is open */
  function offersClose(){
    const g=document.getElementById("loginGate"), b=document.getElementById("siBody");
    if(!member()&&g&&b&&g.style.display!=="none"&&b.querySelector(".as-sheet:not(.as-manage):not(.as-single)")&&typeof closeSignin==="function") closeSignin();
  }

  /* ---------- the sheet ---------- */
  function sheet(html){
    const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b) return;
    b.innerHTML=html; g.style.display="flex";
    const first=b.querySelector("a,button:not([disabled])"); if(first){ try{ first.focus({preventScroll:true}); }catch(_){} }
  }
  /* An open offers sheet is drawn again when its prices or links change (js/more.js: the first load, or Try again) */
  let sheetSig="";
  function sig(){ return JSON.stringify([AS_CFG.single,AS_CFG.pack,AS_CFG.gcr].map(live))+(typeof LGMore!=="undefined"&&LGMore.failed&&LGMore.failed()); }
  function sheetRefresh(){
    const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b||g.style.display==="none") return;
    const s=b.querySelector(".as-sheet:not(.as-manage)"); if(!s||sig()===sheetSig) return;
    if(s.classList.contains("as-single")) openSingle(); else open();
  }
  function open(){
    if(!member()||soon()) return;
    sheetSig=sig();
    sheet('<div class="k as-sheet">'+esc(AS_CFG.name)+'</div>'+
      '<h2 class="gateh" id="siTitle">Get a teacher\'s plan for your next level</h2>'+
      '<p class="gatep">A Lean Guitarist teacher watches you play, answers your questions and tells you what to fix and what to practise to reach the next level.</p>'+
      offers()+guide()+siBtn("Not now","closeSignin()","ghost"));
  }

  /* The single teacher check on its own, for any signed-in player (js/onboard.js, the day-7 card for
     players who have ticked 4 or more plan days). The same offer, price and buy link as above. */
  function openSingle(){
    if(soon()) return;
    sheetSig=sig();
    sheet('<div class="k as-sheet as-single">'+esc(AS_CFG.name)+'</div>'+
      '<h2 class="gateh" id="siTitle">A week in. Want a teacher\'s eye on your playing?</h2>'+
      '<div class="as-opt"><div class="as-row"><b>One teacher check</b>'+priceHtml(AS_CFG.single)+'</div>'+
        '<p>'+AS_CFG.minutes+' minutes on Zoom. A teacher watches you play, answers your questions and gives you a plan for what to work on next.</p>'+
        buy(AS_CFG.single,"Book my teacher check")+'<p class="as-usd">'+AS_USD+'</p></div>'+
      guide()+siBtn("Not now","closeSignin()","ghost"));
  }

  /* ---------- the cancel steps ---------- */
  let manageStep="";
  /* Pause and cancel go to n8n with the member's sign-in token; n8n reads the email from the token. */
  let leaving=false; /* the request on its way: "pause", "cancel" or false */
  function leaveBtn(choice,label){
    if(!AS_CFG.live||!AS_CFG.leaveUrl) return '<p class="as-usd">To '+(choice==="pause"?"pause":"cancel")+', email <span class="as-mail">'+esc(AS_CFG.help)+'</span> from the email you joined with.</p>';
    /* while a request is on its way, every step shows it, so no button looks ready that would do nothing */
    return '<button class="btn sibtn as-btn" type="button" id="asLeave" data-choice="'+choice+'" onclick="asLeave(\''+choice+'\')"'+(leaving?' disabled':'')+'>'+label+'</button>'+
      '<p class="as-usd" id="asLeaveMsg" role="status">'+(leaving?'Sending your '+esc(leaving)+' request...':'')+'</p>';
  }
  /* A finished request reports on the screen in front. If that screen is another step, the step is drawn
     again so its own button works, and the result goes in its status line; the button is hidden only when
     it is the action that just went through. */
  function leaveDone(choice,html,ok){
    let b=document.getElementById("asLeave"), m=document.getElementById("asLeaveMsg");
    if(b&&b.dataset.choice!==choice){ manageRedraw(); b=document.getElementById("asLeave"); m=document.getElementById("asLeaveMsg"); }
    if(m) m.innerHTML=html;
    if(b&&b.dataset.choice===choice){ if(ok) b.hidden=true; else b.disabled=false; }
  }
  async function leave(choice){
    if(leaving) return; leaving=choice;
    const b=document.getElementById("asLeave"), m=document.getElementById("asLeaveMsg");
    if(b) b.disabled=true; if(m) m.textContent="Sending your "+choice+" request...";
    const ac=typeof AbortController==="function"?new AbortController():null, to=ac?setTimeout(()=>ac.abort(),20000):0;
    let html="", ok=false;
    try{
      try{ if(window.LGOps) LGOps.logCost("club: "+choice,"n8n:call",1); }catch(_){}
      const {data}=await sb.auth.getSession();
      const tok=data&&data.session&&data.session.access_token; if(!tok) throw new Error("no session");
      const r=await fetch(AS_CFG.leaveUrl,{method:"POST",headers:{"content-type":"application/json","authorization":"Bearer "+tok},body:JSON.stringify({email:String((sbUser&&sbUser.email)||""),choice}),signal:ac?ac.signal:undefined});
      if(!r.ok){ let t=""; try{ t=(await r.text()).slice(0,160); }catch(_){} throw new Error("leave "+r.status+" "+t); }
      ok=true;
      html=choice==="pause"?"Done. Your membership pauses within 1 working day. We'll email you if anything changes.":"Done. We cancel your membership within 1 working day. It stays open until the end of the time you've paid for.";
    }catch(e){
      try{ if(window.LGOps) LGOps.logError("club: "+choice,e); }catch(_){}
      html=(e&&e.name==="AbortError"?"We couldn't confirm your "+choice+" request.":"Your "+choice+" request didn't go through.")+" Try again, or email <span class=\"as-mail\">"+esc(AS_CFG.help)+"</span>.";
    }finally{ clearTimeout(to); leaving=false; }
    leaveDone(choice,html,ok);
  }
  function manage(step){
    const end=LGClub.endDate(), st=LGClub.status();
    if(!member()||!end){ manageStep=""; if(typeof showSignin==="function") showSignin("account"); return; }
    if(!step) step=(st==="trial"||st==="cancelled")?(st==="cancelled"?"cancelled":"cancel"):"pause";
    manageStep=step;
    const head='<div class="k as-sheet as-manage">Your membership</div>';
    if(step==="cancelled"){
      sheet(head+'<h2 class="gateh" id="siTitle">You\'ve cancelled</h2><p class="gatep">'+esc(clubLine())+'</p>'+siBtn("Back to the app","closeSignin()"));
      return;
    }
    if(step==="pause"){
      sheet(head+'<h2 class="gateh" id="siTitle">Before you go</h2>'+
        '<p class="gatep">Busy month? Pause instead and keep your progress.</p>'+
        '<div class="as-opt"><b>Pause for one month</b><p>No charge while you\'re paused. Your membership pauses within 1 working day and restarts one month after that, at $19 a month. Cancel any time before then.</p><p class="as-usd">'+AS_USD+'</p>'+
        leaveBtn("pause","Pause my membership")+'</div>'+
        siBtn("Cancel my club","asManage('cancel')","ghost"));
      return;
    }
    /* cancel */
    sheet(head+'<h2 class="gateh" id="siTitle">Cancel my membership</h2>'+
      '<p class="gatep">Your club lessons, weekly class and new training stay open until '+esc(clubDate(end))+', the end of the time you\'ve paid for. If the Core Chord Formula course came with your membership, it closes then too. Any course you\'ve bought stays yours, and so does your progress.</p>'+
      /* Cliff, 6 and 17 Dec 2026: said here only, before the member confirms; never a price number
         (LEA112_LGC_Product_Info.md, copy table "Leaving and rejoining"). Shown only once the rejoin
         checkout is live (CLUB_REJOIN_URL set in js/club.js): the line must not show before a rejoin
         checkout exists (adzup-framework Framework/Offer_Creation/Offer_Enhancers.md section 3). */
      (LGClub.REJOIN_URL?'<p class="gatep as-rejoin">If you leave, rejoining later costs more than your founding price.</p>':'')+
      leaveBtn("cancel","Cancel my membership")+
      siBtn("Keep my membership","closeSignin()"));
  }
  function manageRedraw(){
    const g=document.getElementById("loginGate"), b=document.getElementById("siBody");
    if(!manageStep||!g||!b||g.style.display==="none"||!b.querySelector(".as-manage")) return;
    manage(member()?manageStep:"");
  }

  return { soon, extras, refresh, sheetRefresh, open, openSingle, price:()=>live(AS_CFG.single).price, manage, leave, checkpointOf, lastEx, skip:c=>{ skip(c); refresh(); }, _clearSkips:()=>{ Object.keys(skipMem).forEach(k=>delete skipMem[k]); }, cfg:AS_CFG };
})();

function asLessonExtras(l){ return LGAssess.extras(l); }
function asOpen(){ LGAssess.open(); }
function asSkip(c){ LGAssess.skip(c); }
function asManage(step){ LGAssess.manage(step); }
function asLeave(choice){ LGAssess.leave(choice); }
