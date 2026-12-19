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

/* ---------- the strum ear on made-up chords (the cases the first version got wrong) ---------- */
/* a chord: 18 partials of three notes, each a little out of tune with itself so the ring wobbles
   as a real one does, a 4 ms rise and a 0.5 s fall, plus the pick's short bright scrape */
function chord(x,t,gain,seed){
  const r=noise(seed), s0=Math.round(t*sr), notes=[110,164.8,220];
  const parts=[]; notes.forEach(f=>{ for(let h=1;h<=6;h++) parts.push({f:f*h*(1+0.004*r()),a:1/h,ph:r()*Math.PI}); });
  let lp=0;
  for(let i=0;i<0.9*sr&&s0+i<x.length;i++){ const u=i/sr, env=Math.min(1,i/(0.004*sr))*Math.exp(-u/0.5);
    let v=0; for(const p of parts) v+=p.a*Math.sin(2*Math.PI*p.f*u+p.ph);
    lp=0.5*lp+0.5*r(); x[s0+i]+=gain*(0.12*env*v+0.25*Math.exp(-u/0.012)*Math.min(1,i/(0.002*sr))*(r()-lp)); }
}
function hiss(secs){ const x=new Float32Array(Math.round(secs*sr)), rnd=noise(11); for(let i=0;i<x.length;i++) x[i]=rnd()*0.0005; return x; }
function hear(x,slots){ const ear=C.strumEar(sr,slots?{expect:t=>slots.some(s=>Math.abs(t-s)<0.08)}:{}); return listen(ear,x); }
{ /* 160 bpm: a loud down strum, then a soft up strum 0.1875 s later on top of its ring, 8 times */
  const step=60/160/2, at=[]; for(let i=0;i<16;i++) at.push(1+i*step);
  const x=hiss(5); at.forEach((t,i)=>chord(x,t,i%2?0.22:1,300+i));
  const got=hear(x,at), far=at.filter(t=>!got.some(g=>Math.abs(g-t-0.004)<=0.02));
  ok("160 bpm: every soft up strum on a ringing chord is heard within 0.02 s",far.length===0,{far,got});
  ok("160 bpm: no strum is heard twice or made up",got.length===at.length,{got}); }
{ /* one strum, then its chord left to ring for 3 s: the ring's wobble is not a strum */
  const x=hiss(4.5), slots=[]; for(let i=0;i<16;i++) slots.push(1+i*0.1875); chord(x,1,1,500);
  const got=hear(x,slots);
  ok("a chord left to ring is one strum",got.length===1&&Math.abs(got[0]-1.004)<=0.02,{got}); }
{ /* one strum, so the ear knows the microphone carries highs; then, once its chord has died
     away, someone says a vowel on five beats (150 Hz voice, nothing above 3 kHz, 20 ms rise,
     quieter than a strum). The voice check is what keeps these out: without it they are strums. */
  const x=hiss(8), says=[4,4.5,5,5.5,6], slots=[1].concat(says); chord(x,1,1,600);
  says.forEach((t,j)=>{ const s0=Math.round(t*sr); for(let i=0;i<0.25*sr;i++){ const u=i/sr, env=Math.min(1,u/0.02)*Math.exp(-u/0.12); let v=0; for(let h=1;h<=18;h++) v+=Math.sin(2*Math.PI*150*h*u+j+h)/(1+Math.pow(h/5,2)); x[s0+i]+=0.012*env*v; } });
  const got=hear(x,slots), off=listen(C.strumEar(sr,{vlevel:-1e9,expect:t=>slots.some(s=>Math.abs(t-s)<0.08)}),x);
  ok("a voice on the beat is not a strum",got.length===1&&Math.abs(got[0]-1.004)<=0.02,{got});
  ok("(that sound would be strums without the voice check)",off.length>1,{off}); }
{ /* a microphone that carries no highs (a low-passed input, as some headsets give): soft strums,
     each on its own with nothing ringing under it, are still heard, not taken for vowels */
  const x=hiss(14), at=[]; for(let i=0;i<8;i++) at.push(1+i*1.5); at.forEach((t,i)=>chord(x,t,0.2,700+i));
  const a=1-Math.exp(-2*Math.PI*1800/sr); for(let p=0;p<6;p++){ let y=0; for(let i=0;i<x.length;i++){ y+=a*(x[i]-y); x[i]=y; } }
  const got=hear(x,at);
  ok("a microphone with no highs still hears soft strums",at.every(t=>got.some(g=>Math.abs(g-t)<0.06))&&got.length===at.length,{got}); }
{ /* a fan (steady low rumble and hiss) with nothing played */
  const x=hiss(4), rnd=noise(3); let lp=0; for(let i=0;i<x.length;i++){ lp=0.98*lp+0.02*rnd(); x[i]+=0.05*lp+0.002*rnd()+0.004*Math.sin(2*Math.PI*120*i/sr); }
  const slots=[]; for(let i=0;i<12;i++) slots.push(1+i*0.25);
  ok("a fan alone is no strum",hear(x,slots).length===0,{}); }

console.log(fails?fails+" failed":"all passed");
process.exit(fails?1:0);
