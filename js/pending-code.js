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
    try{ st.setItem(KEY,JSON.stringify({email:em,at:typeof now==="number"?now:Date.now()})); }catch(_){}
  }
  function clear(s){ const st=store(s); if(!st) return; try{ st.removeItem(KEY); }catch(_){} }
  /* The saved email, or "" when there is none, it is unreadable or it is older
     than an hour (an old or broken entry is removed). */
  function load(now,s){
    const st=store(s); if(!st) return "";
    let v=null;
    try{ v=JSON.parse(st.getItem(KEY)||"null"); }catch(_){ v=null; }
    if(!v) { clear(st); return ""; }
    const t=typeof now==="number"?now:Date.now();
    const ok=typeof v.email==="string" && v.email.indexOf("@")>0 && typeof v.at==="number" && t-v.at>=0 && t-v.at<MAX_AGE;
    if(!ok){ clear(st); return ""; }
    return v.email;
  }
  return {KEY,MAX_AGE,save,load,clear};
})();
if(typeof module!=="undefined" && module.exports) module.exports={LGPendingCode};
