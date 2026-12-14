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

console.log(fails?fails+" failed":"all passed");
process.exit(fails?1:0);
