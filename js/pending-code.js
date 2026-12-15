/* The email waiting for its sign-in code, kept on this device for an hour.
   A buyer who leaves to read the code and comes back by opening the app again
   (the email's link, a home-screen icon, or a phone that reloaded the tab) gets
   a fresh page. Without this the email was only in memory, so the gate showed
   "enter email" again and the code they held could never be entered (buyer
   report, 1 Dec 2026). js/account.js saves the email after a code is sent,
   reads it when the gate opens signed out, and clears it on sign-in, on "Use a
   different email" and on sign-out. Only the email and the time are kept. */
const LGPendingCode=(function(){
  const KEY="lg-pending-code";
  const MAX_AGE=60*60*1000; /* 60 minutes */
  function store(s){ if(s) return s; try{ return window.localStorage; }catch(_){ return null; } }
  function save(email,now,s){
    const st=store(s); const em=String(email||"").trim();
    if(!st||!em) return;
    const at=typeof now==="number"?now:Date.now();
    try{ st.setItem(KEY,JSON.stringify({email:em,at:at})); }catch(_){ return; }
    if(!s) expireLater(at);
  }
  /* drop: only the saved email (an expired or broken entry). clear: the email and the
     current send (Use a different email, sign-in, sign-out). */
  function drop(st){ try{ st.removeItem(KEY); }catch(_){} }
  function clear(s){ const st=store(s); if(!st) return; drop(st); try{ st.removeItem("lg-pending-code-req"); }catch(_){} }
  /* While the page stays open, the entry is removed when its hour is up (a page
     cannot remove anything while it is closed: then the next start removes it). */
  let timer=null;
  function expireLater(at){
    if(typeof setTimeout!=="function") return;
    if(timer){ clearTimeout(timer); timer=null; }
    const left=at+MAX_AGE-Date.now();
    timer=setTimeout(()=>{ timer=null; load(); },Math.max(0,left)); /* load() removes it at 60 minutes, and only an expired entry */
    if(timer&&timer.unref) timer.unref(); /* node tests: never keeps the process alive */
  }
  /* The saved email, or "" when there is none, it is unreadable or it is older
     than an hour (an old or broken entry is removed). */
  function load(now,s){
    const st=store(s); if(!st) return "";
    let v=null;
    try{ v=JSON.parse(st.getItem(KEY)||"null"); }catch(_){ v=null; }
    if(!v) { drop(st); return ""; }
    const t=typeof now==="number"?now:Date.now();
    const ok=typeof v.email==="string" && v.email.indexOf("@")>0 && typeof v.at==="number" && t-v.at>=0 && t-v.at<MAX_AGE;
    if(!ok){ drop(st); return ""; }
    if(!s) expireLater(v.at);
    return v.email;
  }
  /* Which send is current, shared by every tab of this app (outside check round 3):
     begin() marks a new send as current; a send may save only while it is still
     current (saveIf), so an older send that answers late never overwrites a newer
     one or an entry cleared by Use a different email, sign-in or sign-out (clear()
     ends the current send too). It does not depend on the old entry, so a resend
     that answers just after the hour still starts a fresh hour. */
  const REQ="lg-pending-code-req";
  function begin(s){
    const st=store(s); const id=Date.now().toString(36)+Math.random().toString(36).slice(2,10);
    if(!st) return id;
    try{ st.setItem(REQ,id); }catch(_){ }
    return id;
  }
  function current(id,s){
    const st=store(s); if(!st) return true;
    try{ const v=st.getItem(REQ); return v===null?false:v===id; }catch(_){ return true; } /* storage unreadable: nothing is kept anyway */
  }
  function saveIf(id,email,now,s){ if(!current(id,s)) return false; save(email,now,s); return true; }
  return {KEY,REQ,MAX_AGE,save,load,clear,begin,current,saveIf};
})();
if(typeof module!=="undefined" && module.exports) module.exports={LGPendingCode};
