/* F8 live coach: the judge, the timing setup and the strum ear on made-up sound.
   Run: node tests/f8-engine.test.js
   The full check on Joakim's recorded strums uses private course audio and runs on the
   builder's Mac (see the F8 app record); this file only uses sound it makes itself. */
const C=require("../js/f8-engine.js");
let fails=0;
function ok(name,cond,info){ if(!cond) fails++; console.log((cond?"pass ":"FAIL ")+name+(cond?"":"  "+JSON.stringify(info))); }

/* ---------- the judge ---------- */
const spt=0.25, pat=["D","-","D","U","U","D","U","-"];
const steps=[]; for(let b=0;b<2;b++) for(let k=0;k<8;k++) steps.push({t:10+(b*8+k)*spt,kind:pat[k]});
const want=steps.filter(s=>s.kind!=="-");
{ const r=C.judge(steps,want.map(s=>s.t),{tol:0.06,step:spt});
  ok("every strum on the beat counts",r.on===12&&r.of===12&&r.missed.length===0&&r.extra===0,r); }
{ const ts=want.map((s,i)=>s.t+(i===0?-0.08:i===1?0.07:i===2?0.059:0));
  const r=C.judge(steps,ts,{tol:0.06,step:spt}), v=r.marks.slice(0,3).map(m=>m.verdict);
  ok("early, late and just inside 0.06 s",JSON.stringify(v)==='["early","late","on"]'&&r.on===10&&r.of===12,{v,r}); }
{ const ts=want.slice(2).map(s=>s.t);
  const r=C.judge(steps,ts,{tol:0.06,step:spt});
  ok("missed strums are not counted",r.of===10&&r.on===10&&r.missed.length===2,r); }
{ const ts=want.map(s=>s.t).concat([10+1*spt, 10+7*spt+0.01]);   /* two strums on rests */
  const r=C.judge(steps,ts,{tol:0.06,step:spt});
  ok("extra strums on rests are left out",r.of===12&&r.on===12&&r.extra===2,r); }
{ const ts=want.map(s=>s.t).concat([want[0].t+0.03]);              /* a double strum on one slot */
  const r=C.judge(steps,ts,{tol:0.06,step:spt});
  ok("a second strum on one slot is left out",r.of===12&&r.extra===1,r); }

/* ---------- the timing setup ---------- */
{ const r=C.settle([0.101,0.099,0.1,0.104,0.098,0.102,0.3,null]);
  ok("setup: 6 agreeing clicks give the delay",r.ok&&Math.abs(r.delay-0.101)<0.003,r); }
{ const r=C.settle([0.1,0.2,0.3,0.15,0.25,0.12]);
  ok("setup: scattered clicks are refused",!r.ok,r); }

/* ---------- the ears on made-up sound ---------- */
const sr=48000;
function noise(seed){ let s=seed>>>0; return ()=>{ s=(s*1664525+1013904223)>>>0; return s/4294967296*2-1; }; }
function make(secs,strums,clicks){
  const x=new Float32Array(Math.round(secs*sr)), rnd=noise(7);
  for(let i=0;i<x.length;i++) x[i]=rnd()*0.0003;                      /* hiss */
  strums.forEach((t,j)=>{ const r=noise(100+j), s0=Math.round(t*sr); let lp=0;  /* a strum: bright noise, 3 ms rise, 0.25 s fall */
    for(let i=0;i<0.5*sr&&s0+i<x.length;i++){ const a=Math.min(1,i/(0.003*sr))*Math.exp(-i/(0.25*sr)); lp=0.6*lp+0.4*r(); x[s0+i]+=0.3*a*lp; } });
  clicks.forEach(t=>{ const s0=Math.round(t*sr);                       /* the coach's click: 4 kHz, 35 ms */
    for(let i=0;i<0.035*sr&&s0+i<x.length;i++) x[s0+i]+=0.2*Math.min(1,i/(0.002*sr))*Math.exp(-i/(0.008*sr))*Math.sin(2*Math.PI*C.CLICK_HZ*i/sr); });
  return x;
}
function listen(ear,x){ const out=[]; for(let i=0;i<x.length;i+=128) ear.push(x.subarray(i,i+128),i).forEach(e=>out.push(e.t)); return out; }
const strumAt=[1,1.5,2,2.5,3,3.75,4.5];
const clickAt=[0.5,1.25,2.25,3.25,4.25,5.25];
{ const got=listen(C.strumEar(sr),make(6,strumAt,clickAt));
  const near=strumAt.map(t=>got.find(g=>Math.abs(g-t)<0.03));
  ok("strum ear hears each strum",near.every(v=>v!=null),{got});
  ok("strum ear leaves out the coach's clicks",got.length===strumAt.length,{got}); }
{ const got=listen(C.clickEar(sr),make(6,[],clickAt));
  ok("click ear hears each click within 0.01 s",clickAt.every(t=>got.some(g=>Math.abs(g-t)<0.01))&&got.length===clickAt.length,{got}); }

console.log(fails?fails+" failed":"all passed");
process.exit(fails?1:0);
