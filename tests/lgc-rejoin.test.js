/* LGC rejoin (Cliff, 17 Dec 2026): who is a former club member, where every Join button goes, and the
   one cancel-screen line. Run: node tests/lgc-rejoin.test.js
   js/club.js is loaded with a stand-in Supabase that answers the player's access row. */
const fs=require("fs"), path=require("path"), vm=require("vm");
global.window={addEventListener(){}};
global.document={addEventListener(){},getElementById(){return null;},visibilityState:"visible"};
global.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
global.opsCost=()=>{}; global.opsErr=()=>{};
global.esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
global.siBtn=(l)=>"<button>"+l+"</button>";
let row=null;
global.sb={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:row})})})})};
global.sbUser=null; global.accessOk=false;
const src=fs.readFileSync(path.join(__dirname,"../js/club.js"),"utf8");
vm.runInThisContext(src+"\n;globalThis.LGClub=LGClub;globalThis.clubCard=clubCard;globalThis.CLUB_REJOIN_URL=CLUB_REJOIN_URL;", {filename:"club.js"});
let fails=0;
function eq(name,got,want){
  const ok=JSON.stringify(got)===JSON.stringify(want);
  if(!ok) fails++;
  console.log((ok?"pass ":"FAIL ")+name+(ok?"":"  got "+JSON.stringify(got)+" want "+JSON.stringify(want)));
}
const JOIN="https://leanguitarist.com/club-checkout", REJOIN="https://leanguitarist.com/club-rejoin-3741";
const day=864e5, iso=ms=>new Date(Date.now()+ms).toISOString();
async function as(r){ global.sbUser={id:"u1",email:"p@example.com"}; global.accessOk=true; row=r; await LGClub.refresh(); }
function out(){ global.sbUser=null; global.accessOk=false; row=null; return LGClub.refresh(); }
const states=[
  ["signed out", null, false],
  ["no club row (a buyer never in the club)", {club_until:null,club_status:null}, false],
  ["on the trial", {club_until:iso(5*day),club_status:"trial"}, false],
  ["active subscription (a cancelled duplicate checkout beside an active one is written active)", {club_until:iso(20*day),club_status:"active"}, false],
  ["cancelled but still inside the time paid for", {club_until:iso(3*day),club_status:"cancelled"}, false],
  ["cancelled and the time paid for has passed", {club_until:iso(-day),club_status:"cancelled"}, true],
  ["cancelled with no end date", {club_until:null,club_status:"cancelled"}, true],
  ["lapsed after a failed payment", {club_until:iso(-day),club_status:"past_due"}, false],
  ["club ended and the feed wrote no status", {club_until:iso(-day),club_status:null}, false]
];
(async()=>{
  eq("1. the rejoin checkout is set to the live rejoin page", CLUB_REJOIN_URL, REJOIN);
  let n=2;
  for(const [name,r,former] of states){
    if(r===null) await out(); else await as(r);
    LGClub.REJOIN_URL=null;
    eq((n++)+". rejoin not set, "+name+": Join goes to the club checkout", LGClub.joinUrl(), JOIN);
    eq((n++)+". "+name+": a former member", LGClub.isFormer(), former);
    LGClub.REJOIN_URL=REJOIN;
    eq((n++)+". rejoin set, "+name+": Join goes to "+(former?"the rejoin checkout":"the club checkout"), LGClub.joinUrl(), former?REJOIN:JOIN);
    const card=clubCard();
    eq((n++)+". rejoin set, "+name+": the card "+(former?"leaves out":"shows")+" the $1 week", /\$1 for 7 days/.test(card), !former || LGClub.isMember());
    LGClub.REJOIN_URL=null;
  }
  await out();
  /* the cancel line: once, in the cancel step only, with no price number; no rejoin price anywhere */
  const LINE="If you leave, rejoining later costs more than your founding price.";
  const files=[...fs.readdirSync(path.join(__dirname,"../js")).map(f=>"js/"+f), "index.html"];
  /* the rejoin price in any written form ($29, $ 29.00, US$29, USD 29, AUD 29, 29 dollars, 29 a month, 29/mo), in every
     file the app delivers; the teacher pack's "Save $29" (js/assess.js) is another product and is taken out first */
  const P29=/(\$|US\$|A\$|USD|AUD)\s*29(\.\d\d)?(?!\d)|(?<![\d.])29(\.\d\d)?\s*(USD|AUD|dollars?|a\s+month|per\s+month|\/\s*mo(nth)?)\b/i;
  const shipped=[...files, "sw.js", "manifest.webmanifest", ...fs.readdirSync(path.join(__dirname,"../css")).map(f=>"css/"+f)];
  const prices=shipped.filter(f=>P29.test(fs.readFileSync(path.join(__dirname,"..",f),"utf8").replace(/Save \$29\b/g,"")));
  eq((n++)+". the price check finds every form it is meant to", ["$29","$ 29.00","US$29","USD 29","AUD 29.00","29 dollars","29 a month","29/mo","29 per month"].every(x=>P29.test(x)) && !["$290","129 a month","Save $1","2.29"].some(x=>P29.test(x)), true);
  eq((n++)+". the cancel line is written once, in js/assess.js", files.filter(f=>fs.readFileSync(path.join(__dirname,"..",f),"utf8").includes(LINE)), ["js/assess.js"]);
  const asSrc=fs.readFileSync(path.join(__dirname,"../js/assess.js"),"utf8");
  eq((n++)+". it appears once in js/assess.js", asSrc.split(LINE).length-1, 1);
  const cancelStep=asSrc.slice(asSrc.indexOf("/* cancel */"), asSrc.indexOf("function manageRedraw"));
  eq((n++)+". it sits in the cancel step, before the Cancel my membership button", cancelStep.indexOf(LINE)>=0 && cancelStep.indexOf(LINE)<cancelStep.indexOf('leaveBtn("cancel"'), true);
  eq((n++)+". it shows only once the rejoin checkout is set (LGClub.REJOIN_URL)", /\(LGClub\.REJOIN_URL\?'<p class="gatep as-rejoin">If you leave/.test(cancelStep), true);
  eq((n++)+". no club rejoin price ($29 in any form) in any file the app delivers; the teacher pack Save $29 is another thing", prices, []);
  console.log(fails?fails+" failed":"all passed");
  process.exit(fails?1:0);
})();
