/* The email waiting for its sign-in code survives a reload for an hour (js/pending-code.js).
   Run: node tests/pending-code.test.js
   Buyer report, 1 Dec 2026: the app reopened on "enter email" after the code was sent. */
global.window={};
const {LGPendingCode:P}=require("../js/pending-code.js");
let fails=0;
function eq(name,got,want){
  const ok=JSON.stringify(got)===JSON.stringify(want);
  if(!ok) fails++;
  console.log((ok?"pass ":"FAIL ")+name+(ok?"":"  got "+JSON.stringify(got)+" want "+JSON.stringify(want)));
}
function mem(){ const d={}; return {d,getItem:k=>k in d?d[k]:null,setItem:(k,v)=>{d[k]=String(v);},removeItem:k=>{delete d[k];}}; }
const T=Date.UTC(2026,11,15,9,0,0), MIN=60*1000;

let s=mem();
eq("nothing saved: no email", P.load(T,s), "");
P.save("  buyer@example.com ",T,s);
eq("saved under lg-pending-code as {email, at}", JSON.parse(s.d["lg-pending-code"]), {email:"buyer@example.com",at:T});
eq("read back straight away (the page reloaded)", P.load(T,s), "buyer@example.com");
eq("read back after 59 minutes", P.load(T+59*MIN,s), "buyer@example.com");
eq("reading it does not remove it (a second reload still works)", P.load(T+59*MIN,s), "buyer@example.com");
eq("gone at 60 minutes", P.load(T+60*MIN,s), "");
eq("...and the old entry was removed", s.d["lg-pending-code"], undefined);

s=mem(); P.save("a@b.co",T,s); P.save("a@b.co",T+50*MIN,s);
eq("a new code (Send a new code) starts the hour again", P.load(T+100*MIN,s), "a@b.co");

s=mem(); P.save("a@b.co",T,s); P.clear(s);
eq("cleared (signed in, Use a different email, signed out)", P.load(T,s), "");

s=mem(); P.save("",T,s);
eq("an empty email is not saved", s.d["lg-pending-code"], undefined);

s=mem(); s.d["lg-pending-code"]="{not json";
eq("a broken entry reads as none", P.load(T,s), "");
eq("...and is removed", s.d["lg-pending-code"], undefined);
s.d["lg-pending-code"]=JSON.stringify({email:"nope",at:T});
eq("an entry with no real email reads as none", P.load(T,s), "");
s.d["lg-pending-code"]=JSON.stringify({email:"a@b.co",at:T+5*MIN});
eq("an entry from the future (clock changed) reads as none", P.load(T,s), "");

const throwing={getItem(){throw new Error("blocked");},setItem(){throw new Error("blocked");},removeItem(){throw new Error("blocked");}};
eq("storage that throws (private mode): no crash, no email", (P.save("a@b.co",T,throwing),P.load(T,throwing)), "");

/* Which send is current (shared by every tab): outside check round 3 */
s=mem(); let a=P.begin(s), b2=P.begin(s);
eq("an older send answering after a newer one does not save", P.saveIf(a,"old@b.co",T,s), false);
eq("...and the newer one does", P.saveIf(b2,"new@b.co",T,s), true);
eq("...so the newer email is kept", P.load(T,s), "new@b.co");
s=mem(); a=P.begin(s); P.save("a@b.co",T,s); const r=P.begin(s); P.clear(s);
eq("a send whose entry was cleared (Use a different email, sign-in, sign-out) does not save", P.saveIf(r,"a@b.co",T,s), false);
eq("...and nothing is restored", P.load(T,s), "");
s=mem(); P.save("a@b.co",T,s); const late=P.begin(s);
eq("the old entry expiring meanwhile does not stop a resend", P.load(T+61*MIN,s), "");
eq("...the resend answering after the hour saves", P.saveIf(late,"a@b.co",T+61*MIN,s), true);
eq("...and starts a fresh hour", P.load(T+100*MIN,s), "a@b.co");
s=mem(); const keep=P.begin(s); P.load(T,s);
eq("reading with nothing saved does not end a send in flight", P.saveIf(keep,"a@b.co",T,s), true);

console.log(fails?fails+" failed":"all passed");
process.exit(fails?1:0);
