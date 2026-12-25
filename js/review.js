/* F11: teacher review. "Send to a teacher" on a take (F10, js/record.js) opens the $47 checkout
   (GHL product "Teacher check", price "One review" $47, test-mode payment link). After the payment and the
   player's own yes, the app uploads that one take to n8n, which keeps it in private storage, emails
   the teacher a link to it and deletes it once the feedback is sent, or after 30 days at the latest.

   No recording is uploaded before the player has paid AND ticked the yes box AND tapped Send.
   The sheet shows "Checking your account..." until a fresh status answer arrives, and Send asks for
   the status again just before uploading, so a stale screen never sends a take without a paid review.
   The payment is found by n8n from the signed-in email (GHL payments); the app never decides it.

   n8n: "LEA112 | App - teacher review (status, send, feedback sent, clean-up)". Every call carries
   the player's sign-in token; n8n reads the email from the token and ignores any email sent with it.
     POST {action:"status"}                   -> {ok, paid, reviews:[{take_id,status,sent_at,delivered_at}]}
     POST multipart action=send, take, ...     -> {ok, review_id} or {ok:false, error}
   RV_CFG.checkout null keeps the Pay button on "Opening soon" (no checkout connected yet).
   Uses LGRec (js/record.js), sb, sbUser, esc, siBtn, closeSignin, showSignin, LS, toast. */

const RV_CFG={
  api:"https://n8n.srv895579.hstgr.cloud/webhook/lea112-teacher-review-8c2f5a17",
  /* The GHL checkout for the $47 review. Test mode only until Cliff's yes, the paid tier and the legal check. */
  checkout:"https://api.adzup.io/payment-link/6b13463321a48a3872d2c3f1",
  price:"$47",
  keepDays:30,
  maxBytes:15*1024*1024,   /* n8n takes uploads up to 16 MB */
  help:"info@leanguitarist.com"
};

const LGReview=(()=>{
  const st={take:null, step:"", paid:0, reviews:[], loading:false, sending:false, sendingId:"", fresh:false, note:"", msg:"", polls:null, pollUntil:0, loadedFor:""};
  const $=id=>document.getElementById(id);
  function uid(){ return (typeof sbUser!=="undefined"&&sbUser&&sbUser.id)||""; }
  function email(){ return String((typeof sbUser!=="undefined"&&sbUser&&sbUser.email)||""); }
  /* The checkout opens with the app's sign-in email already filled in, so the payment lands on the
     account n8n checks (a browser's autofill had put another email there in Cliff's first test). */
  function payUrl(){ const e=email(); return RV_CFG.checkout+(e?(RV_CFG.checkout.indexOf("?")<0?"?":"&")+"email="+encodeURIComponent(e):""); }
  function signedIn(){ return !!uid() && typeof sb!=="undefined" && !!sb; }
  function logErr(what,e){ try{ if(window.LGOps) LGOps.logError("review: "+what,e); }catch(_){} }

  /* the takes this player has sent, remembered on this phone too, so the row says so at once */
  function sentKey(who){ return "lg_rv_sent:"+(who||uid()); }
  function sentLocal(who){ let o={}; try{ const x=JSON.parse(localStorage.getItem(sentKey(who))); if(x&&typeof x==="object") o=x; }catch(_){} return o; }
  function markSent(id,who){ const o=sentLocal(who); o[id]=Date.now(); try{ localStorage.setItem(sentKey(who),JSON.stringify(o)); }catch(_){} }
  function reviewOf(id){
    const r=st.reviews.find(x=>x.take_id===id); if(r) return r;
    const at=sentLocal()[id]; return at?{take_id:id,status:"sent",sent_at:new Date(at).toISOString()}:null;
  }

  /* the token of the account that started the action; refuses if the session has changed to someone else */
  async function token(me){
    const {data}=await sb.auth.getSession();
    const s=data&&data.session, t=s&&s.access_token; if(!t) throw new Error("no session");
    if(me&&(!s.user||s.user.id!==me)) throw Object.assign(new Error("account changed"),{changed:true});
    return t;
  }
  async function call(body,isForm,me){
    const ac=typeof AbortController==="function"?new AbortController():null, to=ac?setTimeout(()=>ac.abort(),isForm?120000:20000):0;
    try{
      const tok=await token(me||uid());
      const r=await fetch(RV_CFG.api,{method:"POST",headers:isForm?{"authorization":"Bearer "+tok}:{"content-type":"application/json","authorization":"Bearer "+tok},
        body:isForm?body:JSON.stringify(body),signal:ac?ac.signal:undefined});
      let j=null; try{ j=await r.json(); }catch(_){}
      if(!r.ok||!j) throw Object.assign(new Error("review "+r.status+" "+((j&&j.error)||"")),{status:r.status,body:j});
      return j;
    }finally{ clearTimeout(to); }
  }

  /* reads what this player has paid for and sent */
  async function load(){
    if(!signedIn()) return;
    const me=uid();
    st.loading=true;
    try{
      const j=await call({action:"status"},false,me);
      if(uid()!==me) return;
      st.paid=Math.max(0,Number(j.paid)||0); st.reviews=Array.isArray(j.reviews)?j.reviews:[]; st.loadedFor=me; st.fresh=true;
    }catch(e){ logErr("status",e); throw e; }
    finally{ st.loading=false; }
  }

  /* ---------- the chip on each take ---------- */
  function chip(t){
    if(!signedIn()||!t) return "";
    const r=reviewOf(t.id);
    if(r) return '<span class="chip rv-sent'+(r.status==="delivered"?" done":"")+'">'+(r.status==="delivered"?"Feedback sent":"Sent to a teacher")+'</span>';
    return '<button type="button" class="chip rv-chip" onclick="LGReview.open(\''+esc(t.id)+'\')">Send to a teacher</button>';
  }

  /* ---------- the sheet ---------- */
  function sheet(html){
    const g=$("loginGate"), b=$("siBody"); if(!g||!b) return;
    b.innerHTML='<div class="rv-sheet">'+html+'</div>'; g.style.display="flex";
    const first=b.querySelector("textarea,input,a,button:not([disabled])"); if(first&&first.tagName!=="TEXTAREA"){ try{ first.focus({preventScroll:true}); }catch(_){} }
  }
  function shown(){ const g=$("loginGate"), b=$("siBody"); return !!(g&&b&&g.style.display!=="none"&&b.querySelector(".rv-sheet")); }
  function takeLine(t){
    const name=t.label?esc(t.label):"Take "+(t.n||"");
    const s=Math.round(t.secs||0);
    return '<div class="rv-take"><b>'+name+'</b><small>'+Math.floor(s/60)+":"+String(s%60).padStart(2,"0")+(t.from==="playalong"?" &middot; with play-along":"")+'</small></div>';
  }
  const PRIVACY='<div class="rv-privacy"><b>Where your take goes</b><ul>'+
    '<li>No recording is uploaded until you have paid, ticked the yes box and tapped Send.</li>'+
    '<li>Then only this take is uploaded, to the Lean Guitarist app\'s private storage. Only the teacher reviewing it gets a link to it.</li>'+
    '<li>It is deleted as soon as your feedback is sent, and after '+RV_CFG.keepDays+' days at the latest. The copy on this phone stays until you delete it.</li></ul></div>';

  function draw(){
    const t=st.take; if(!t) return;
    const head='<div class="k">Teacher review</div>';
    if(!signedIn()){ sheet(head+'<h2 class="gateh" id="siTitle">Sign in to send a take</h2><p class="gatep">A teacher review needs your account, so we know where to send your feedback.</p>'+siBtn("Sign in","showSignin('signin')")+siBtn("Not now","closeSignin()","ghost")); return; }
    const r=reviewOf(t.id);
    if(st.step==="done"||r){
      sheet(head+'<h2 class="gateh" id="siTitle">Your take is with a teacher</h2>'+takeLine(t)+
        '<p class="gatep">A Lean Guitarist teacher listens to it and records a feedback video for you. We email it to <b>'+esc(email())+'</b> as soon as it\'s ready.</p>'+
        '<p class="rv-small">Your take is deleted from our storage once your feedback is sent, and after '+RV_CFG.keepDays+' days at the latest.</p>'+
        siBtn("Back to my takes","closeSignin()"));
      return;
    }
    if(!st.fresh){
      /* no Pay and no Send until this account's status has just been read */
      sheet(head+'<h2 class="gateh" id="siTitle">Send this take to a teacher</h2>'+takeLine(t)+
        '<p class="gatep" role="status">'+(st.loading||!st.msg?"Checking your account...":esc(st.msg))+'</p>'+
        (st.loading?'':siBtn("Try again","LGReview.open('"+esc(t.id)+"')"))+siBtn("Close","closeSignin()","ghost"));
      return;
    }
    if(st.paid>0){
      sheet(head+'<h2 class="gateh" id="siTitle">Your review is paid. Send this take?</h2>'+takeLine(t)+
        '<label class="rv-label" for="rvNote">Anything you\'d like the teacher to listen for? (optional)</label>'+
        '<textarea id="rvNote" class="rv-note" maxlength="600" rows="3" placeholder="For example: my chord changes in the chorus">'+esc(st.note)+'</textarea>'+
        PRIVACY+
        '<label class="rv-yes"><input type="checkbox" id="rvYes" onchange="LGReview.yes(this.checked)"'+(st.sending?' disabled':'')+'> <span>Yes, upload this take and send it to a Lean Guitarist teacher.</span></label>'+
        '<button type="button" class="btn sibtn" id="rvSend" onclick="LGReview.send()" disabled>'+(st.sending?"Sending your take...":"Send my take")+'</button>'+
        '<p class="rv-msg" id="rvMsg" role="status">'+esc(st.msg)+'</p>'+
        siBtn("Not now","closeSignin()","ghost"));
      return;
    }
    const pay=RV_CFG.checkout?'<a class="btn sibtn" id="rvPay" href="'+esc(payUrl())+'" target="_blank" rel="noopener" onclick="LGReview.paying()">Pay '+RV_CFG.price+'</a>'
      :'<button class="btn sibtn" type="button" id="rvPay" disabled>Opening soon</button>';
    sheet(head+'<h2 class="gateh" id="siTitle">Get a teacher\'s feedback on this take</h2>'+takeLine(t)+
      '<p class="gatep">A Lean Guitarist teacher listens to your take and records a feedback video for you: what\'s going well and what to work on next. We email it to <b>'+esc(email())+'</b>.</p>'+
      '<div class="rv-price"><b>One teacher review</b><span>'+RV_CFG.price+'</span></div>'+
      '<p class="rv-small">Paid once. Charged in US dollars. The checkout opens with <b>'+esc(email())+'</b> filled in. Keep that email (not another one your browser suggests) so we can match your payment.</p>'+
      PRIVACY+pay+
      '<p class="rv-msg" id="rvMsg" role="status">'+esc(st.msg)+'</p>'+
      (RV_CFG.checkout?'<button type="button" class="btn ghost sibtn" id="rvCheck" onclick="LGReview.check()">I\'ve paid</button>':'')+
      siBtn("Not now","closeSignin()","ghost"));
  }

  async function open(id){
    if(typeof LGRec==="undefined") return;
    let takes=[]; try{ takes=await LGRec.list(); }catch(e){ logErr("list",e); }
    const t=takes.find(x=>x.id===id); if(!t){ if(typeof toast==="function") toast("That take couldn't be found"); return; }
    /* one upload at a time: while a take is sending, its sheet stays its own */
    if(st.sending&&st.sendingId!==id){ if(typeof toast==="function") toast("Your other take is still sending. Try again in a moment."); return; }
    if(typeof LGRec.stopPlayback==="function") LGRec.stopPlayback(true);
    const same=st.take&&st.take.id===id;
    st.take=t;
    if(!st.sending){ st.step=""; st.msg=""; if(!same) st.note=""; st.fresh=false; }
    if(st.loadedFor!==uid()){ st.paid=0; st.reviews=[]; st.loadedFor=""; }
    draw();
    if(!signedIn()||st.sending) return;
    try{ await load(); }catch(e){ st.msg="We couldn't check your account just now. Check your connection and try again."; }
    if(st.take&&st.take.id===id&&shown()) draw();
  }

  /* after Pay: look again when the player comes back, then every 15 seconds for 3 minutes */
  function paying(){
    st.msg="Finish paying in the new tab, then come back here."; const m=$("rvMsg"); if(m) m.textContent=st.msg;
    st.pollUntil=Date.now()+180000;
    clearInterval(st.polls); st.polls=setInterval(()=>{ if(Date.now()>st.pollUntil||!shown()||st.paid>0){ clearInterval(st.polls); st.polls=null; return; } if(!document.hidden) check(true); },15000);
  }
  async function check(quiet){
    if(st.loading) return;
    const id=st.take&&st.take.id;
    if(!quiet){ st.msg="Checking for your payment..."; const m=$("rvMsg"); if(m) m.textContent=st.msg; }
    try{ await load(); }catch(e){ if(!quiet){ st.msg="We couldn't check just now. Try again in a moment."; } if(shown()&&!quiet) draw(); return; }
    if(!st.take||st.take.id!==id||!shown()) return;
    if(st.paid>0){ st.msg=""; draw(); return; }
    if(!quiet){ st.msg=Date.now()<st.pollUntil?"We haven't seen your payment yet. It can take a minute; we'll keep checking.":"We haven't found a payment from "+email()+" yet. Paid with another email? Email "+RV_CFG.help+" and we'll sort it out."; const m=$("rvMsg"); if(m) m.textContent=st.msg; }
  }
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden&&shown()&&st.pollUntil>Date.now()&&st.paid===0) check(true); });

  function yes(on){ const b=$("rvSend"); if(b) b.disabled=!on||st.sending; }

  async function send(){
    const t=st.take, box=$("rvYes"); if(!t||st.sending) return;
    if(!box||!box.checked){ yes(false); return; }   /* the yes is the box itself, never assumed */
    const me=uid(), note=String(($("rvNote")||{}).value||"").slice(0,600);
    st.note=note; st.sending=true; st.sendingId=t.id; st.msg="Sending your take...";
    const b=$("rvSend"), m=$("rvMsg"); if(b){ b.disabled=true; b.textContent="Sending your take..."; } if(box) box.disabled=true; if(m) m.textContent=st.msg;
    try{
      /* ask again just before uploading: a review used up in another tab or on another phone stops here,
         before any audio leaves the phone */
      const changed=()=>Object.assign(new Error("account changed"),{changed:true});
      const s=await call({action:"status"},false,me);
      if(uid()!==me) throw changed();
      st.paid=Math.max(0,Number(s.paid)||0); st.reviews=Array.isArray(s.reviews)?s.reviews:st.reviews;
      if(!reviewOf(t.id)){   /* not sent yet (if it was, it is marked sent below, with no second upload) */
      if(st.paid<1) throw Object.assign(new Error("no paid review"),{body:{error:"no_paid_review"}});
      const buf=await LGRec.audio(t.id);
      if(!buf) throw Object.assign(new Error("take gone"),{user:"That take couldn't be read on this phone. It may have been deleted."});
      const blob=new Blob([buf],{type:t.mime||"audio/webm"});
      if(blob.size>RV_CFG.maxBytes) throw Object.assign(new Error("too big"),{user:"That take is too long to send. Record a shorter one (up to about 5 minutes)."});
      const ext=/mp4|aac|m4a/.test(blob.type)?"m4a":/ogg/.test(blob.type)?"ogg":/wav/.test(blob.type)?"wav":/mpeg/.test(blob.type)?"mp3":"webm";
      const f=new FormData();
      f.append("action","send"); f.append("consent","yes"); f.append("take_id",t.id); f.append("note",note);
      f.append("secs",String(t.secs||0)); f.append("kind",String(t.kind||"")); f.append("label",String(t.label||t.song||""));
      f.append("take",blob,"take."+ext);
      try{ if(window.LGOps) LGOps.logCost("teacher review: send","n8n:call",1); }catch(_){}
      const j=await call(f,true,me);
      /* only n8n's explicit yes counts as sent */
      if(!j||j.ok!==true||!(j.sent===true||j.already===true)) throw Object.assign(new Error("send not confirmed"),{body:j});
      /* sent, but the phone has since switched account: keep the receipt with the account that sent it,
         and show nothing of that take to the new account */
      if(uid()!==me){ markSent(t.id,me); throw Object.assign(new Error("sent, account changed"),{changed:true,user:"Your take was sent from the account you were signed in with before. Sign in with that account to see it."}); }
      if(j.sent===true) st.paid=Math.max(0,st.paid-1);
      st.reviews=st.reviews.concat([Object.assign({take_id:t.id,status:"sent",sent_at:new Date().toISOString()},j.review||{})]);
      }
      markSent(t.id,me);
      st.step="done"; st.msg=""; st.note="";
      if(typeof LGRec.render==="function") LGRec.render();
    }catch(e){
      const err=e&&e.body&&e.body.error;
      if(err!=="no_paid_review"&&!(e&&e.changed)) logErr("send",e);   /* those two are answers, not faults */
      st.msg=e&&e.user?e.user:err==="no_paid_review"?"We couldn't find an unused paid review on your account. Email "+RV_CFG.help+" and we'll sort it out."
        :e&&e.changed?"You signed in with another account, so nothing was sent. Open the take again to send it from this account."
        :e&&e.name==="AbortError"?"Sending took too long. Check your connection and try again. You won't be charged twice.":"Your take didn't send. Check your connection and try again. You won't be charged twice.";
      if(err==="no_paid_review") st.paid=0;
      if(e&&e.changed){ st.take=null; st.msg=""; if(shown()&&typeof closeSignin==="function") closeSignin(); if(typeof toast==="function") toast(e.user||"You signed in with another account, so nothing was sent."); }
    }finally{ st.sending=false; st.sendingId=""; }
    /* redraw only if the sheet still shows the take this send was for */
    if(shown()&&st.take&&st.take.id===t.id){ draw(); const m2=$("rvMsg"); if(m2&&st.step!=="done") m2.textContent=st.msg; }
  }

  /* reload the player's reviews when the Record tab shows, so the chips say what was sent */
  async function refresh(){
    if(!signedIn()||st.loading) return;
    try{ await load(); if(typeof LGRec.render==="function") LGRec.render(); }catch(_){}
  }

  return { chip, open, paying, check:()=>check(false), yes, send, refresh, cfg:RV_CFG, _state:()=>st };
})();
