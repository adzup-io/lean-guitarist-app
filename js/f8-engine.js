/* F8: the live coach's ear and judge (docs/001-app-next-version-prd.md, F8 "Live strum coach").
   Pure: no page, no microphone, so the tests run it on recordings. js/f8.js feeds it the
   microphone's samples with their exact place on the audio clock (an AudioWorklet), so a
   strum's time is known to about a millisecond, not to the 0.02 s of a polled look.

     const ear = LGCoach.strumEar(sampleRate)
     ear.push(samples, startFrame) -> [{t, odf, level}]  one entry per strum heard, t in seconds
                                     on the audio clock (startFrame = the first sample's frame)
     const ck = LGCoach.clickEar(sampleRate)   the same for the coach's own click (the timing setup)
     LGCoach.judge(steps, strums, opts)        which strums were on the beat
     LGCoach.settle(offsets)                   the timing setup's answer from 8 measured offsets

   How a strum is found (the strum ear, further down): every 2.5 ms the sound from 200 Hz to
   8 kHz is split into about 140 frequency slots, and each slot's level is compared with its own
   level a moment before; the rises are added up. A strum makes many slots rise together, even
   on top of a chord that is still ringing; the ring, a fan or a hum does not rise, so it does
   not count. The coach's click is a short 4 kHz tick; its band is left out, so the coach does
   not hear itself on the phone speaker.
   Nothing here records or keeps sound. */
(function(root){
  /* ---------- filters (RBJ biquads, direct form II transposed) ---------- */
  function biquad(type,f,q,sr){
    const w=2*Math.PI*f/sr, c=Math.cos(w), s=Math.sin(w), a=s/(2*q);
    let b0,b1,b2,a0,a1,a2;
    if(type==="lp"){ b0=(1-c)/2; b1=1-c; b2=(1-c)/2; }
    else if(type==="hp"){ b0=(1+c)/2; b1=-(1+c); b2=(1+c)/2; }
    else if(type==="notch"){ b0=1; b1=-2*c; b2=1; }
    else { b0=a; b1=0; b2=-a; }                      /* band pass, 0 dB at the centre */
    a0=1+a; a1=-2*c; a2=1-a;
    return {b0:b0/a0,b1:b1/a0,b2:b2/a0,a1:a1/a0,a2:a2/a0,z1:0,z2:0};
  }
  function run(f,x){ const y=f.b0*x+f.z1; f.z1=f.b1*x-f.a1*y+f.z2; f.z2=f.b2*x-f.a2*y; return y; }

  const BANDS=[[200,400],[400,800],[800,1600],[1600,2400]];
  const CLICK_HZ=4000;

  /* An onset finder over per-hop band levels: shared by the strum ear and the click ear. */
  function finder(sr,o){
    const hop=Math.max(16,Math.round(sr*0.00125)), hopS=hop/sr;
    const nb=o.bands.length;
    /* each band's level is over at least two of its slowest waves (and 3 hops), so it does not flicker */
    const WINB=o.lows.map(lo=>Math.max(3,Math.ceil(2/lo/(hop/sr)))), WIN=Math.max(...WINB);
    const LOOK0=Math.round(0.015/hopS), LOOK1=Math.round(0.05/hopS);
    const KEEP=Math.round(1.6/hopS);
    const acc=new Float64Array(nb), recent=[];       /* recent: the last WIN hops' energies per band */
    const dbH=[], odfH=[], lvlH=[], hfH=[];          /* per hop, newest last */
    let inHop=0, frame=0, hopIdx=0, lastOnsetT=-1e9, cand=null, med=0, medAt=0, armed=true, quietHops=0;
    const out=[];
    function hopDone(){
      const e=new Float64Array(nb); for(let b=0;b<nb;b++){ e[b]=acc[b]; acc[b]=0; }
      recent.push(e); if(recent.length>WIN) recent.shift();
      const db=new Float32Array(nb); let all=0;
      for(let b=0;b<nb;b++){ let s=0; const m=Math.min(WINB[b],recent.length); for(let k=recent.length-m;k<recent.length;k++) s+=recent[k][b]; s/=m*hop; db[b]=10*Math.log10(s+1e-14); all+=s; }
      const lvl=10*Math.log10(all+1e-14);
      /* the rise: each band now against its average level 15 to 50 ms ago (a ringing chord's
         wobble stays near its average; a new strum jumps above it) */
      let odf=0, hfr=0; const n=dbH.length;
      if(n>LOOK1){
        for(let b=0;b<nb;b++){ let m=0; for(let k=n-LOOK1;k<=n-LOOK0;k++) m+=dbH[k][b]; m/=LOOK1-LOOK0+1;
          if(b===o.hf){ hfr=db[b]-m; continue; }        /* the top band only times the strum */
          if(db[b]>m+o.dead) odf+=Math.min(o.cap,db[b]-m-o.dead); }
      }
      dbH.push(db); odfH.push(odf); lvlH.push(lvl); hfH.push(hfr);
      if(dbH.length>KEEP){ dbH.shift(); odfH.shift(); lvlH.shift(); hfH.shift(); }
      const endT=(frame)/sr;                         /* this hop ends at this time */
      /* the usual rise over the last 1.5 s, refreshed every 0.1 s */
      if(hopIdx-medAt>=80){ medAt=hopIdx; const s=odfH.slice(-Math.round(1.5/hopS)).sort((a,b)=>a-b); med=s.length?s[Math.floor(s.length*0.6)]:0; }
      const thr=Math.max(o.min,med*o.k);
      /* hop numbers count from the start; the arrays keep the last KEEP hops, so hop h is at h-base */
      if(cand){
        if(odf>cand.peak){ cand.peak=odf; cand.peakAt=hopIdx; }
        if(hopIdx-cand.start>=o.settle) finish();
      } else if(armed && odf>=thr && lvl>o.floor && endT-lastOnsetT>=o.refract){
        cand={start:hopIdx,peak:odf,peakAt:hopIdx,lvl}; armed=false; quietHops=0;
      }
      /* one strum, one count: the rise must fall back below half the threshold for 10 ms first */
      if(!armed && !cand){ if(odf<thr*0.5) quietHops++; else quietHops=0; if(quietHops*hopS>=0.01) armed=true; }
      hopIdx++;
    }
    /* the start of the rise: going back from the peak while the rise stays above a third of it */
    function finish(){
      const c=cand; cand=null;
      const base=hopIdx-(odfH.length-1);              /* the hop number of odfH[0] */
      let i=c.peakAt; const stop=Math.max(base+1,c.start-Math.round(0.02/hopS));
      while(i-1>=stop && odfH[i-1-base]>=c.peak*o.frac) i--;
      /* the pick's bright hit: where the top band jumped, up to 60 ms before the rise (a strum
         that lands on a ringing chord rises below 3 kHz only once it is louder than the ring) */
      if(o.hf!=null){
        const lo=Math.max(base+1,i-Math.round(0.06/hopS)), hi=Math.min(hopIdx,i+Math.round(0.005/hopS));
        let pk=-1, pv=o.hfMin;
        for(let h=lo;h<=hi;h++){ const v=hfH[h-base]; if(v>pv){ pv=v; pk=h; } }
        if(pk>=0){ let j=pk; while(j-1>=lo && hfH[j-1-base]>=pv*o.frac) j--; i=Math.min(i,j); }
      }
      const t=(frame-(hopIdx-i)*hop)/sr - hop*o.lead/sr;  /* the end of hop i, less the window's lead */
      if(t-lastOnsetT<o.refract) return;
      lastOnsetT=t;
      out.push({t,odf:Math.round(c.peak),level:Math.round(lvlH[c.peakAt-base]||c.lvl)});
    }
    function push(x,startFrame,filt){
      out.length=0;
      if(startFrame!=null && frame===0) frame=startFrame;
      for(let i=0;i<x.length;i++){
        filt(x[i],acc); frame++; inHop++;
        if(inHop>=hop){ inHop=0; hopDone(); }
      }
      return out.slice();
    }
    return {push,hopS,get frame(){return frame;}};
  }

  /* a plain radix-2 FFT, in place */
  function fft(re,im){
    const n=re.length;
    for(let i=1,j=0;i<n;i++){ let bit=n>>1; for(;j&bit;bit>>=1) j^=bit; j^=bit; if(i<j){ let t=re[i]; re[i]=re[j]; re[j]=t; t=im[i]; im[i]=im[j]; im[j]=t; } }
    for(let len=2;len<=n;len<<=1){ const ang=-2*Math.PI/len, wr=Math.cos(ang), wi=Math.sin(ang), half=len>>1;
      for(let i=0;i<n;i+=len){ let cr=1, ci=0; for(let k=0;k<half;k++){ const a=i+k, b=a+half, xr=re[b]*cr-im[b]*ci, xi=re[b]*ci+im[b]*cr; re[b]=re[a]-xr; im[b]=im[a]-xi; re[a]+=xr; im[a]+=xi; const t=cr*wr-ci*wi; ci=cr*wi+ci*wr; cr=t; } } }
  }

  /* The strum ear: spectral flux. Every 2.5 ms the last 21 ms of sound is split into about 140
     frequency slots (200 Hz to 8 kHz, the click's 3.5 to 4.6 kHz left out). Each slot's level,
     averaged over the newest 3 looks, is compared with its own average over 6 looks ending 10 ms
     before them; the rises are added up. A new strum adds energy in many slots at once, even on
     top of a chord that is still ringing. The ring itself, a fan or a hum adds none, and the
     averaging evens out the ring's own wobble, which is what used to hide a soft up strum played
     right after a loud one. A strum is a peak of that sum standing clear of its usual level, at
     most one per 0.09 s. */
  function strumEar(sampleRate,opts){
    const sr=sampleRate||48000; opts=opts||{};
    const N=sr>60000?2048:sr>30000?1024:512, hop=Math.max(32,Math.round(sr*0.0025)), hopS=hop/sr;
    const k0=Math.max(1,Math.floor(200/(sr/N))), k1=Math.min(N/2-2,Math.ceil(8000/(sr/N)));
    const c0=Math.floor(3500/(sr/N)), c1=Math.ceil(4600/(sr/N));
    const LAG=Math.max(1,Math.round((opts.lag||0.01)/hopS));
    const win=new Float32Array(N); for(let i=0;i<N;i++) win[i]=0.5-0.5*Math.cos(2*Math.PI*i/(N-1));
    const ring=new Float32Array(N); let rp=0, filled=0, inHop=0, frame=0;
    const re=new Float64Array(N), im=new Float64Array(N);
    const AFT=opts.aft||3, BEF=opts.bef||6;            /* looks averaged after and before the lag */
    const HIST=AFT+LAG+BEF-1, specs=[];                /* the log spectra the two averages reach back over */
    const sA=new Float64Array(N/2+2), sB=new Float64Array(N/2+2);   /* their running sums, slot by slot */
    const fl=[], lv=[], hi=[], dn=[];                  /* per hop, last 2 s: flux, level, the flux above the click's band, the falls */
    const KEEP=Math.round(2/hopS), PRE=Math.round(0.03/hopS), POST=Math.round((opts.post||0.0075)/hopS), WAIT=Math.round((opts.after||0.13)/hopS);
    const AVG=Math.round(0.1/hopS), BACK=Math.round(0.03/hopS);
    /* A peak counts at MIN, and above the last 0.1 s's middle (median) flux times K plus half of
       MIN. The middle, not the average: at 160 bpm the strum before is inside that 0.1 s, and its
       own pulse must not raise the bar for the next one. Tuned on the F8 test tracks (Joakim's
       strums at 40 to 160 bpm, quiet, fan, talking, speaker click): MIN 39 everywhere, 0.45 of it
       (EXP) within 0.08 s of a strum the pattern expects. */
    const EXP=opts.exp!=null?opts.exp:0.45, MIN=opts.min!=null?opts.min:39, K=opts.k!=null?opts.k:1.0, REF=opts.refract||0.09, FLOOR=opts.floor!=null?opts.floor:-70;
    const RISE=opts.rise!=null?opts.rise:0.5;          /* the rise starts where the flux is under half its peak */
    const LEAD=opts.lead!=null?opts.lead:0.0145;       /* the flux peaks this long after the attack starts */
    /* a peak with a rise more than BIG times its own within AHEAD after it is the first string
       touched; the strum is the bigger rise, which gets its own turn */
    const AHEAD=Math.round((opts.ahead!=null?opts.ahead:0.05)/hopS), BIG=opts.big||1.25;
    /* a soft peak (under MIN) has to pass two more checks.
       LIFT: the sound really got louder, by 3 dB over the 30 ms before it.
       Not a voice: with no chord ringing under it (almost nothing falling: under V_FALL of the
       rise) and quieter than V_LEVEL, a pick across strings puts between V_LOW and V_HIGH of its
       rise above the click's band. A spoken vowel puts next to nothing there, an "s" or "t"
       nearly all of it. This check starts only once some sound has risen above the click's
       band at all (bright): a microphone that carries nothing above 4.6 kHz, as some headsets
       do, would otherwise have every soft strum taken for a vowel. */
    const LIFT=opts.lift!=null?opts.lift:3;
    const V_FALL=opts.vfall!=null?opts.vfall:0.08, V_LEVEL=opts.vlevel!=null?opts.vlevel:-31, V_LOW=opts.vlow!=null?opts.vlow:0.07, V_HIGH=opts.vhigh!=null?opts.vhigh:0.6;
    const BRIGHT=opts.bright!=null?opts.bright:5;       /* a rise this big above the click's band: the microphone carries highs */
    const GAP=0.05;                                    /* two strums' heard times are never closer than this */
    let lastT=-1e9, lastPeak=-1e9, lift=99, bright=false; const out=[];
    /* the fine level for timing: 200 Hz to 8 kHz, the click's note cut out, every 1.25 ms over 2.5 ms */
    const fh=biquad("hp",200,0.707,sr), fn1=biquad("notch",CLICK_HZ,3,sr), fn2=biquad("notch",CLICK_HZ,3,sr);
    const fhop=Math.max(16,Math.round(sr*0.00125)), fhopS=fhop/sr, FKEEP=Math.round(2/fhopS);
    const env=[]; let facc=0, fin=0, fprev=0;
    /* when the strum is heard, on the fine level. The chord still ringing from the strum before is
       taken away first: its power is the least power in the 15 ms before the rise starts, and only
       the power above it counts as this strum. Then, from the start of the flux rise, the first
       moment within 6 dB of this strum's own loudest (up to 120 ms after the flux peak): the moment
       the full chord arrives, the same rule and the same 6 dB as the test tracks' truth. Also sets
       lift: how far the sound rose, in dB, over its average in the 30 ms before the rise. */
    function when(tRise,tPeak){
      const endT=frame/sr, idx=t=>env.length-1-Math.round((endT-t)/fhopS), P=i=>Math.pow(10,env[i]/10);
      const s=Math.max(1,idx(tRise)), b=Math.min(env.length-1,idx(tPeak+(opts.win||0.12)));
      lift=99;
      if(b<=s) return tPeak;
      let base=Infinity; for(let i=Math.max(0,s-Math.round(0.015/fhopS));i<=s;i++) base=Math.min(base,P(i));
      let pk=0, pki=s; for(let i=s;i<=b;i++){ const e=P(i)-base; if(e>pk){ pk=e; pki=i; } }
      let before=0, c=0; for(let i=Math.max(0,s-Math.round(0.03/fhopS));i<=s;i++){ before+=P(i); c++; }
      lift=10*Math.log10((pk+base)/(before/c));
      const lim=pk*Math.pow(10,-(opts.drop||6)/10);
      let i=s; while(i<pki && P(i)-base<lim) i++;
      return endT-(env.length-1-i)*fhopS;
    }
    function hopDone(){
      for(let i=0;i<N;i++){ re[i]=ring[(rp+i)%N]*win[i]; im[i]=0; }
      fft(re,im);
      const L=new Float32Array(k1+2); let pw=0;
      for(let k=k0-1;k<=k1+1;k++){ const m=re[k]*re[k]+im[k]*im[k]; L[k]=Math.log(1+ 2000*Math.sqrt(m)/N); if(k>=k0&&k<=k1) pw+=m; }
      /* the newest spectrum joins the "after" sum and the one AFT hops old leaves it; the one now
         LAG hops behind the "after" looks joins the "before" sum and the oldest leaves that */
      specs.push(L); const ns=specs.length;
      for(let k=k0;k<=k1;k++) sA[k]+=L[k];
      if(ns>AFT){ const o=specs[ns-1-AFT]; for(let k=k0;k<=k1;k++) sA[k]-=o[k]; }
      if(ns>=AFT+LAG){ const o=specs[ns-AFT-LAG]; for(let k=k0;k<=k1;k++) sB[k]+=o[k]; }
      if(ns>HIST){ const o=specs[0]; for(let k=k0;k<=k1;k++) sB[k]-=o[k]; specs.shift(); }
      let f=0, fHi=0, fDn=0;
      if(specs.length>=HIST){
        for(let k=k0;k<=k1;k++){ if(k>=c0&&k<=c1) continue; const d=sA[k]/AFT-sB[k]/BEF; if(d>0){ f+=d; if(k>c1) fHi+=d; } else fDn-=d; } }
      if(fHi>=BRIGHT) bright=true;
      fl.push(f); lv.push(10*Math.log10(pw/(N*N)*4+1e-14)); hi.push(fHi); dn.push(fDn);
      if(fl.length>KEEP){ fl.shift(); lv.shift(); hi.shift(); dn.shift(); }
      /* is the hop WAIT hops ago a peak? (the decision waits 130 ms, for the fine level after it) */
      const n=fl.length-1-Math.max(POST,WAIT); if(n<PRE+1) return;
      const v=fl[n];
      for(let j=n-PRE;j<=n+POST;j++) if(j!==n&&fl[j]>v) return;
      for(let j=n+1;j<=Math.min(fl.length-1,n+AHEAD);j++) if(fl[j]>v*BIG) return;
      const a=Math.max(0,n-AVG), q=fl.slice(a,n).sort((x,y)=>x-y), m=q.length?q[Math.floor(q.length/2)]:0;
      const tAt=h=>(frame-(fl.length-1-h)*hop)/sr-LEAD;
      /* where the coach expects a strum of the pattern (opts.expect(t) true), a softer strum is
         enough: the bar drops to EXP of itself there and stays where it is everywhere else */
      const mn=(opts.expect&&opts.expect(tAt(n)))?MIN*EXP:MIN;
      if(v<mn||v<m*K+mn*0.5||lv[n]<FLOOR) return;
      /* the start of the flux rise: back from the peak while the flux stays above half of it (at most 30 ms) */
      let j=n; while(j-1>=n-BACK && fl[j-1]>=v*RISE) j--;
      const t=when(tAt(j),tAt(n));
      if(v<MIN){
        if(lift<LIFT) return;
        if(bright&&lv[n]<V_LEVEL&&dn[n]<v*V_FALL&&(hi[n]<=v*V_LOW||hi[n]>=v*V_HIGH)) return;
      }
      /* at most one strum per REF, counted between flux peaks (a slow strum's heard time can sit
         well after its first touch, so heard times alone would let its two halves through) */
      if(tAt(n)-lastPeak<REF||t-lastT<GAP) return;
      lastPeak=tAt(n); lastT=t; out.push({t,odf:Math.round(v),level:Math.round(lv[n])});
    }
    function push(x,startFrame){
      out.length=0;
      if(startFrame!=null&&frame===0) frame=startFrame;
      for(let i=0;i<x.length;i++){
        const y=run(fn2,run(fn1,run(fh,x[i]))); facc+=y*y;
        if(++fin>=fhop){ fin=0; const e=10*Math.log10((facc+fprev)/(2*fhop)+1e-14); fprev=facc; facc=0; env.push(e); if(env.length>FKEEP) env.shift(); }
        ring[rp]=x[i]; rp=(rp+1)%N; frame++; if(filled<N) filled++; if(++inHop>=hop){ inHop=0; if(filled>=N) hopDone(); } }
      return out.slice();
    }
    return {push,hopS};
  }

  /* The coach's click: a 4 kHz tick, found by its own band only (the timing setup). */
  function clickEar(sampleRate,opts){
    const sr=sampleRate||48000; opts=opts||{};
    const b1=biquad("bp",CLICK_HZ,5,sr), b2=biquad("bp",CLICK_HZ,5,sr);
    const f=finder(sr,{bands:[0],lows:[2000],cap:40,dead:0,min:opts.min!=null?opts.min:15,k:3,floor:opts.floor!=null?opts.floor:-90,refract:0.2,settle:8,frac:0.33,lead:1.5});
    function filt(x,acc){ const v=run(b2,run(b1,x)); acc[0]+=v*v; }
    return {push:(x,sf)=>f.push(x,sf,filt),hopS:f.hopS};
  }

  /* ---------- the judge ----------
     steps: the pattern's slots in this round, [{t, kind:"D"|"U"|"x"|"-"}] (t: when the
     player hears it, seconds). strums: heard times, already corrected for the phone's delay.
     Each strum goes to the nearest slot; a strum nearest a rest slot, or a second strum on a
     slot already taken by a closer one, is extra and left out (Q11). A slot nobody strummed is
     "missed": shown faintly, never counted against the player.
     -> {marks:[{slot, t, off, verdict:"on"|"early"|"late"}], missed:[slot], extra, on, of} */
  function judge(steps,strums,opts){
    const tol=(opts&&opts.tol)||0.06;
    const step=(opts&&opts.step)||(steps.length>1?(steps[steps.length-1].t-steps[0].t)/(steps.length-1):1);
    const best={};
    let extra=0;
    for(const t of strums){
      let k=-1, d=Infinity;
      for(let i=0;i<steps.length;i++){ const v=Math.abs(t-steps[i].t); if(v<d){ d=v; k=i; } }
      if(k<0||steps[k].kind==="-"){ extra++; continue; }
      /* beyond half a slot from the nearest slot (before the first or after the last) it is not this round's */
      if(d>step/2){ extra++; continue; }
      if(best[k]!=null){ if(Math.abs(best[k]-steps[k].t)<=d){ extra++; continue; } extra++; }
      best[k]=t;
    }
    const marks=[], missed=[]; let on=0;
    steps.forEach((s,i)=>{
      if(s.kind==="-") return;
      if(best[i]==null){ missed.push(i); return; }
      const off=best[i]-s.t, verdict=Math.abs(off)<=tol?"on":off<0?"early":"late";
      if(verdict==="on") on++;
      marks.push({slot:i,t:best[i],off,verdict});
    });
    return {marks,missed,extra,on,of:marks.length};
  }

  /* The timing setup: 8 offsets (heard minus played). Needs 6 that agree within 0.03 s;
     the answer is their median. -> {ok, delay, spread, n} */
  function settle(offsets,opts){
    const need=(opts&&opts.need)||6, within=(opts&&opts.within)||0.03;
    const xs=offsets.filter(v=>isFinite(v)&&v>=-0.05&&v<=0.6).sort((a,b)=>a-b);
    if(xs.length<need) return {ok:false,n:xs.length};
    let bestRun=null;
    for(let i=0;i<xs.length;i++){ let j=i; while(j+1<xs.length&&xs[j+1]-xs[i]<=within) j++; if(!bestRun||j-i>bestRun[1]-bestRun[0]) bestRun=[i,j]; }
    const run=xs.slice(bestRun[0],bestRun[1]+1);
    if(run.length<need) return {ok:false,n:run.length};
    const delay=run[Math.floor(run.length/2)];
    return {ok:true,delay:Math.max(0,delay),spread:run[run.length-1]-run[0],n:run.length};
  }

  const api={strumEar,clickEar,judge,settle,CLICK_HZ,BANDS};
  if(typeof module!=="undefined"&&module.exports) module.exports=api;
  else root.LGCoach=api;
})(typeof window!=="undefined"?window:this);
