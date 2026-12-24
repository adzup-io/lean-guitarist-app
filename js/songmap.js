/* F7b song map: the play-along as a whole song with parts, cues and an ending, so songs that
   share the same chords still have a start, a middle and an end.

   Library songs: an arrangement made by the app (Intro, Verse 1, Chorus, Verse 2, Chorus, Outro)
   from the song's chord progression only. It is the app's own practice arrangement, not the
   record's structure. No recording, melody or lyrics of a library song are used.

   Songbook tunes: the public-domain Songbook songs in SB_TUNES (js/tunes.js) can also play their
   traditional tune on top (the Tune switch). Only songs checked as public domain are in that list.

   Hooks in js/playalong.js: paTick hands over to smTick while a plan is running, paDraw hands
   info with .sm to smDraw, paPlay calls smPrepare, paStop calls smStopped, openPlayAlong calls
   smOpenLibrary. Uses the sound helpers of playalong.js (paKick, paSnare, paHat, ...). */

/* per-song speed: the felt beat of the original recording, beats a minute, from public tempo
   lists (songbpm.com mostly; read 30 Nov 2026). A speed is a fact about the record, not part of
   the song. Songs not listed open at 80; over 140 plays at half speed (smBpmFor). */
const SM_TEMPO = {
  "Sweet Home Alabama|Lynyrd Skynyrd": 98,
  "Knockin' on Heaven's Door|Bob Dylan": 70,
  "Bad Moon Rising|CCR": 179,
  "Zombie|Cranberries": 84,
  "Wake Me Up When September Ends|Green Day": 105,
  "Good Riddance (Time of Your Life)|Green Day": 95,
  "Free Fallin'|Tom Petty": 84,
  "Used to Love Her|Guns N' Roses": 135,
  "Born in the U.S.A.|Bruce Springsteen": 122,
  "Rocky Mountain High|John Denver": 82,
  "Brown Eyed Girl|Van Morrison": 151,
  "Wonderful Tonight|Eric Clapton": 95,
  "Every Rose Has Its Thorn|Poison": 70,
  "What I Got|Sublime": 96,
  "Wild Thing|The Troggs": 102,
  "Louie Louie|The Kingsmen": 122,
  "La Bamba|Ritchie Valens": 150,
  "Blitzkrieg Bop|Ramones": 177,
  "Let It Be|Beatles": 72,
  "Hey Ya!|Outkast": 159,
  "Counting Stars|OneRepublic": 122,
  "Riptide|Vance Joy": 102,
  "Hey Soul Sister|Train": 97,
  "I'm Yours|Jason Mraz": 76,
  "Pumped Up Kicks|Foster the People": 128,
  "Radioactive|Imagine Dragons": 68,
  "Happier|Marshmello ft. Bastille": 100,
  "Love Yourself|Justin Bieber": 100,
  "Perfect|Ed Sheeran": 97,
  "Photograph|Ed Sheeran": 108,
  "Budapest|George Ezra": 128,
  "Ho Hey|The Lumineers": 80,
  "Shut Up and Dance|Walk the Moon": 128,
  "Cheerleader|OMI": 100,
  "Someone Like You|Adele": 68,
  "Stay With Me|Sam Smith": 84,
  "Viva La Vida|Coldplay": 138,
  "Yellow|Coldplay": 87,
  "The Scientist|Coldplay": 73,
  "Clocks|Coldplay": 131,
  "Wagon Wheel|Old Crow Medicine Show": 145,
  "Take Me Home, Country Roads|John Denver": 82,
  "Save Tonight|Eagle-Eye Cherry": 120,
  "Blowin' in the Wind|Bob Dylan": 88,
  "Mr. Tambourine Man|Bob Dylan": 87,
  "This Land Is Your Land|Woody Guthrie": 99,
  "Leaving on a Jet Plane|John Denver": 121,
  "Puff the Magic Dragon|Peter, Paul & Mary": 144,
  "If I Had a Hammer|Pete Seeger": 81,
  "Wish You Were Here|Pink Floyd": 61,
  "The Sound of Silence|Simon & Garfunkel": 107,
  "Scarborough Fair|Simon & Garfunkel": 129,
  "Hallelujah|Leonard Cohen": 57,
  "Stand By Me|Ben E. King": 119,
  "Lean on Me|Bill Withers": 75,
  "Three Little Birds|Bob Marley": 74,
  "Redemption Song|Bob Marley": 116,
  "No Woman No Cry|Bob Marley": 99,
  "Catch the Wind|Donovan": 87,
  "The Boxer|Simon & Garfunkel": 93,
  "Ring of Fire|Johnny Cash": 105,
  "Achy Breaky Heart|Billy Ray Cyrus": 122,
  "Jambalaya|Hank Williams": 165,
  "On the Road Again|Willie Nelson": 111,
  "Folsom Prison Blues|Johnny Cash": 102,
  "King of the Road|Roger Miller": 121,
  "You Are My Sunshine|Jimmie Davis": 120,
  "I Walk the Line|Johnny Cash": 99,
  "Jolene|Dolly Parton": 111,
  "Friends in Low Places|Garth Brooks": 109,
  "Cruise|Florida Georgia Line": 148,
  "Chicken Fried|Zac Brown Band": 85,
  "Toes|Zac Brown Band": 130,
  "Dirt Road Anthem|Jason Aldean": 127,
  "Fishing in the Dark|Nitty Gritty Dirt Band": 156,
  "Thank God I'm a Country Boy|John Denver": 106,
  "Home|Phillip Phillips": 121,
  "Twist and Shout|Beatles": 125,
  "Give Peace a Chance|John Lennon": 85,
  "Horse With No Name|America": 126,
  "Lively Up Yourself|Bob Marley": 129,
  "Rivers of Babylon|Melodians": 107,
  "Wonderful World|Sam Cooke": 129,
  "You've Got a Friend|Carole King": 85,
  "With or Without You|U2": 110,
  "One Love|Bob Marley": 76,
  "Don't Worry Be Happy|Bobby McFerrin": 138,
  "Peaceful Easy Feeling|Eagles": 143,
  "Take It Easy|Eagles": 139,
  "Country Road|James Taylor": 153,
  "Fire and Rain|James Taylor": 76,
  "Cat's in the Cradle|Harry Chapin": 78,
  "Ob-La-Di, Ob-La-Da|Beatles": 113,
  "I Can See Clearly Now|Johnny Nash": 122,
  "What's Up|4 Non Blondes": 134,
  "Summer of '69|Bryan Adams": 139,
  "Have You Ever Seen the Rain|CCR": 116,
  "Fortunate Son|CCR": 133,
  "Proud Mary|CCR": 121,
  "Stuck in the Middle With You|Stealers Wheel": 124,
  "Father and Son|Cat Stevens": 136,
  "Wild World|Cat Stevens": 76,
  "American Pie|Don McLean": 136,
  "Space Oddity|David Bowie": 69
};

if(pa.map===undefined) pa.map=true; /* the song map is on unless the player turns it off */
let smPlan=null;          /* the running (or previewed) plan */
let smEvents=null;        /* melody notes by eighth-note step: {stepIndex: [{off, dur, midi}]} */

function smBpmFor(s){
  let b=SM_TEMPO[s.title+"|"+s.artist];
  if(!b) return 80;
  while(b>140) b/=2;        /* very fast songs play at half speed: same feel, easier to strum */
  while(b<50) b*=2;
  return Math.round(b);
}

/* ---------- plans ----------
   plan = {bpb: beats a bar, bars: [{part, inPart, beats: [chord per beat], ci: [box per beat],
           kind, fill, crash, ring}], parts: [{name, start, len, kind}], melody: [{beat, dur, midi}],
           groove, pat} */
function smFinish(plan){
  const bars=plan.bars, parts=plan.parts;
  parts.forEach((p,pi)=>{
    const first=bars[p.start], last=bars[p.start+p.len-1];
    if(p.kind==="chorus"||p.kind==="outro") first.crash=true;
    if(pi<parts.length-1 && p.len>1) last.fill=true;
  });
  const end=bars[bars.length-1]; end.ring=true; end.fill=false;
  return plan;
}
function smLibraryPlan(chords){
  const n=chords.length, reps=n<=2?4:2, plan={bpb:4,bars:[],parts:[],melody:[]};
  const rep=k=>{ let a=[]; for(let r=0;r<k;r++) a=a.concat(chords.map((c,i)=>({c:c,i:i}))); return a; };
  function add(name,kind,list){
    const start=plan.bars.length;
    list.forEach((x,j)=>plan.bars.push({part:plan.parts.length,inPart:j,beats:[x.c,x.c,x.c,x.c],ci:[x.i,x.i,x.i,x.i],kind:kind}));
    plan.parts.push({name:name,start:start,len:list.length,kind:kind});
  }
  add("Intro","intro",[{c:chords[0],i:0},{c:chords[1%n],i:1%n}]);
  add("Verse 1","verse",rep(reps));
  add("Chorus","chorus",rep(reps));
  add("Verse 2","verse",rep(reps));
  add("Chorus","chorus",rep(reps));
  add("Outro","outro",rep(1).concat([{c:chords[0],i:0}]));
  return smFinish(plan);
}
/* a Songbook tune: {bpb, bpm, sections: [{name, pickup: [[midi,beats],...], bars: [{c:[chord per beat], n:[[midi or 0 for a rest, beats],...]}]}]} */
function smTunePlan(tune,boxes){
  const bpb=tune.bpb, plan={bpb:bpb,bars:[],parts:[],melody:[]};
  const first=tune.sections[0].bars[0].c[0];
  const box=c=>Math.max(0,boxes.indexOf(c));
  function addBars(name,kind,list){
    const start=plan.bars.length;
    list.forEach((b,j)=>{ const beats=[]; for(let k=0;k<bpb;k++) beats.push(b.c[Math.min(k,b.c.length-1)]);
      plan.bars.push({part:plan.parts.length,inPart:j,beats:beats,ci:beats.map(box),kind:kind}); });
    plan.parts.push({name:name,start:start,len:list.length,kind:kind});
    return start;
  }
  function addNotes(startBar,list){
    let beat=startBar*bpb;
    list.forEach(b=>{ let x=beat; b.n.forEach(nt=>{ if(nt[0]) plan.melody.push({beat:x,dur:nt[1],midi:nt[0]}); x+=nt[1]; }); beat+=bpb; });
  }
  function addPickup(startBar,pick){
    if(!pick||!pick.length) return;
    const len=pick.reduce((a,p)=>a+p[1],0), at=startBar*bpb-len;
    /* the notes held into the pickup are cut short, so the tune never plays two notes at once */
    plan.melody=plan.melody.filter(e=>e.beat<at).map(e=>(e.beat+e.dur>at?Object.assign({},e,{dur:at-e.beat}):e));
    let x=at; pick.forEach(p=>{ if(p[0]) plan.melody.push({beat:x,dur:p[1],midi:p[0]}); x+=p[1]; });
  }
  addBars("Intro","intro",[{c:[first]},{c:[first]}]);
  const order=[], hasChorus=tune.sections.length>1;
  tune.sections.forEach(s=>order.push(s)); tune.sections.forEach(s=>order.push(s));
  let verseNo=0;
  order.forEach(s=>{
    const isChorus=/chorus/i.test(s.name);
    const name=isChorus?"Chorus":(hasChorus?"Verse "+(++verseNo):"Verse "+(++verseNo));
    const start=addBars(name,isChorus?"chorus":"verse",s.bars);
    addPickup(start,s.pickup); addNotes(start,s.bars);
  });
  return smFinish(plan);
}

/* ---------- sounds that playalong.js does not have ---------- */
function smCrash(t,v){
  const s=ctx.createBufferSource(); s.buffer=noiseBuf; s.loop=true;
  const f=ctx.createBiquadFilter(); f.type="highpass"; f.frequency.value=5200; f.Q.value=0.4;
  const g=ctx.createGain(); g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.34*v,t+0.004); g.gain.exponentialRampToValueAtTime(0.001,t+1.6);
  s.connect(f).connect(g).connect(paBus.drums); s.start(t); s.stop(t+1.65);
}
function smTom(t,v,hi){
  const o=ctx.createOscillator(), g=ctx.createGain(); o.type="sine";
  const f0=hi?210:150; o.frequency.setValueAtTime(f0,t); o.frequency.exponentialRampToValueAtTime(f0*0.6,t+0.18);
  g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.55*v,t+0.004); g.gain.exponentialRampToValueAtTime(0.001,t+0.24);
  o.connect(g).connect(paBus.drums); o.start(t); o.stop(t+0.26);
}
function smLead(t,midi,dur){
  const f=440*Math.pow(2,(midi-69)/12), end=t+Math.max(0.08,dur*0.94);
  const o=ctx.createOscillator(); o.type="triangle"; o.frequency.value=f;
  const o2=ctx.createOscillator(); o2.type="sine"; o2.frequency.value=f*2;
  const lfo=ctx.createOscillator(), ld=ctx.createGain(); lfo.frequency.value=5.2; ld.gain.value=6; lfo.connect(ld); ld.connect(o.detune);
  const g=ctx.createGain(), g2=ctx.createGain();
  g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.3,t+0.03); g.gain.setValueAtTime(0.26,end-0.04); g.gain.exponentialRampToValueAtTime(0.0001,end+0.06);
  g2.gain.value=0.06;
  o.connect(g); o2.connect(g2).connect(g); g.connect(paBus.melody);
  [o,o2,lfo].forEach(x=>{ x.start(t); x.stop(end+0.08); });
  paBassNotes.push({g:g,start:t,end:end+0.06,peak:0.3}); /* so a speed change ends it before the new beat grid (paCutBass) */
}
/* a chord strum for any chord name: the guitar shape when the app has one, else the chord's notes */
function smStrum(t,chord,dir,v){
  if(CHORDS[chord]){ paGuide(t,chord,dir); return; }
  let f=(typeof chordNoteFreqs==="function"?chordNoteFreqs(chord):[]).slice();
  if(!f.length) return; f=[f[0]/2].concat(f); if(dir==="U") f.reverse();
  const save=master; master=paBus.guide;
  try{ f.forEach((fr,i)=>pluck(fr,t+i*0.012,(dir==="U"?0.7:0.9)*(v||1))); } finally { master=save; }
}

/* ---------- grooves for 3 beats a bar (waltz); 4-beat bars use PA_GROOVES ---------- */
const SM_WALTZ={k:"x-----", r:"--x-x-", h:"x-x-x-", bass:"R---F-", blen:2};
const SM_WALTZ_STRUM={steps:["D","-","D","U","D","U"],name:"Waltz"};
const SM_TUNE_STRUM4={steps:["D","-","D","U","-","U","D","-"],name:"Folk"}; /* The Folk Roll (js/data.js); tests/strum-patterns.test.js keeps the two the same */

/* ---------- prepare at Play ---------- */
function smPrepare(){
  smPlan=null; smEvents=null;
  if(!pa.tune && !pa.map) return;
  smPlan=pa.tune? smTunePlan(pa.tune,pa.chords) : smLibraryPlan(pa.chords);
  if(pa.tune){ smPlan.groove=pa.tune.bpb===3?SM_WALTZ:PA_GROOVES.Folk; smPlan.pat=pa.tune.bpb===3?SM_WALTZ_STRUM:SM_TUNE_STRUM4; }
  else { smPlan.groove=pa.groove; smPlan.pat=pa.pat; }
  pa.runCount=pa.countIn? smPlan.bpb*2 : 0;
  if(pa.sv&&pa.sv.setSteps) pa.sv.setSteps(smPlan.pat.steps); /* the strum picture follows this plan's pattern */
  smEvents={};
  smPlan.melody.forEach(e=>{ const k=Math.floor(e.beat*2+1e-6); (smEvents[k]=smEvents[k]||[]).push({off:(e.beat*2-k)/2,dur:e.dur,midi:e.midi}); });
  paBus.melody=ctx.createGain(); paBus.melody.gain.value=pa.parts.tune===false?0:0.55; paBus.melody.connect(paRun);
  smRenderMap(-1,0);
}

/* ---------- one eighth-note step while a plan runs ---------- */
function smTick(t,step){
  const P=smPlan, spb=P.bpb*2, COUNT=pa.runCount, sd=60/pa.bpm/2;
  if(step<COUNT){ if(step%2===0){ paCount(t,step===0); paUi(t,{sm:1,count:P.bpb-step/2}); } return; }
  const s=step-COUNT, bi=Math.floor(s/spb), i=s%spb;
  if(bi>=P.bars.length){ if(!P.ended){ P.ended=true; paUi(t,{sm:1,end:1}); } return; } /* the first tick past the end, even after a stall skipped some */
  const bar=P.bars[bi], beat=Math.floor(i/2), chord=bar.beats[beat], g=P.groove;
  const vol={intro:0.6,verse:0.85,chorus:1.1,outro:0.85}[bar.kind]||0.85;
  /* melody, if this step has notes */
  const ev=smEvents[s]; if(ev) ev.forEach(e=>smLead(t+e.off*2*sd,e.midi,e.dur*2*sd));
  if(i%2===0) paUi(t,{sm:1,bi:bi,beat:beat,ci:bar.ci[beat]});
  if(bar.ring){
    if(pa.sv) pa.sv.mark(t,s,sd,i===0?"D":"-"); /* the strum picture: one strum, then still */
    if(i===0){ smCrash(t,1); paKick(t,1); paBass(t,chord,sd*spb*0.98,false,1); smStrum(t,chord,"D",1); }
    return;
  }
  if(bar.crash&&i===0) smCrash(t,bar.kind==="chorus"?1:0.8);
  const fillNow=bar.fill && i>=spb-4;
  if(fillNow){
    const k=i-(spb-4); /* the last two beats: a rising roll of snare and toms */
    if(k<2) smTom(t,0.7+0.1*k,true); else smTom(t,0.85,false);
    paSnare(t,0.55+0.15*k);
  } else {
    if(g.k&&g.k[i]==="x") paKick(t,(i===0?1:0.85)*Math.min(1,vol+0.1));
    if(bar.kind!=="intro"){ if(g.s&&g.s[i]==="x") paSnare(t,vol); if(g.r&&g.r[i]==="x") paRim(t,vol); }
    if(g.h&&g.h[i]==="x") paHat(t,(i%2?0.7:1)*vol);
    if(g.z&&g.z[i]==="x") paShaker(t,(i%2?0.7:1)*vol);
    if(bar.kind==="chorus"&&!g.z) paShaker(t,i%2?0.55:0.8);
  }
  const b=g.bass[i]; if(b==="R"||b==="F") paBass(t,chord,sd*Math.min(g.blen,spb-i)*0.95,b==="F",(i===0?1:0.85)*(bar.kind==="intro"?0.8:1));
  let d=P.pat.steps[i];
  if(d!=="D"&&d!=="U"&&i%2===0&&beat>0&&chord!==bar.beats[beat-1]) d="D"; /* a chord change is always strummed when it lands */
  if(d==="D"||d==="U") smStrum(t,chord,d,bar.kind==="intro"?0.8:1);
  if(pa.sv) pa.sv.mark(t,s,sd,d!==P.pat.steps[i]?d:undefined); /* the strum picture shows what is played: a forced strum on a chord change included */
}

/* ---------- drawing ---------- */
function smRenderMap(bi,beat){
  const el=document.getElementById("smMap"); if(!el) return;
  const P=smPlan;
  const nw=document.getElementById("smNow"), cue=document.getElementById("smCue");
  if(!P||(!pa.map&&!pa.tune)){ el.innerHTML=""; el.hidden=true; if(nw){ nw.textContent=""; nw.hidden=true; } if(cue) cue.hidden=true; return; }
  el.hidden=false; if(nw) nw.hidden=false; if(cue) cue.hidden=false;
  let pi=-1; if(bi>=0) pi=P.bars[bi].part;
  el.innerHTML=P.parts.map((p,k)=>{
    const cls=k===pi?" now":(pi>=0&&k<pi?" done":"");
    const w=k<pi?100:(k===pi?((P.bars[bi].inPart+(beat+1)/P.bpb)/p.len*100):0);
    return '<div class="smpart'+cls+'"><span>'+esc(p.name.replace(/ \d+$/,""))+'</span><small>'+p.len+' bars</small><i style="width:'+w.toFixed(1)+'%"></i></div>';
  }).join("");
}
function smDraw(info){
  if(!pa.open) return;
  const st=document.getElementById("paStatus"), nw=document.getElementById("smNow"), cue=document.getElementById("smCue");
  if(info.count!=null){ if(nw) nw.textContent="Count-in"; if(st) st.textContent=String(info.count); if(cue) cue.textContent=""; smRenderMap(-1,0); paMark(-1,-1); return; }
  if(info.end){
    paStop();
    if(nw) nw.textContent="Song done";
    const total=smPlan?smPlan.bars.length:0;
    if(st) st.textContent="That was the whole song: "+total+" bars. Press Play along to go again.";
    if(cue) cue.textContent="";
    return;
  }
  const P=smPlan, bar=P.bars[info.bi], part=P.parts[bar.part], next=P.parts[bar.part+1];
  smRenderMap(info.bi,info.beat);
  if(nw) nw.textContent=part.name;
  if(st) st.textContent="bar "+(bar.inPart+1)+" of "+part.len+"  ·  bar "+(info.bi+1)+" of "+P.bars.length+" in the song";
  if(cue) cue.textContent= bar.ring ? "Last chord: let it ring" : (bar.fill&&next ? next.name.replace(/ \d+$/,"")+" next" : (bar.crash&&bar.inPart===0&&part.kind==="chorus" ? "Chorus" : ""));
  paMark(info.ci,info.beat);
}
function smStopped(){
  const nw=document.getElementById("smNow"), cue=document.getElementById("smCue");
  if(nw) nw.textContent=""; if(cue) cue.textContent="";
  if(smPlan) smRenderMap(-1,0);
}

/* ---------- opening ---------- */
/* the extra lines of the play-along card: the map, the part name and the cue */
function smCardTop(){ return '<div class="smmap" id="smMap" aria-label="Song map"></div><div class="smnow" id="smNow"></div><div class="smcue" id="smCue" aria-live="polite"></div>'; }
function smOpenLibrary(s){
  pa.tune=null;
  smPlan=pa.map? smLibraryPlan(pa.chords) : null; smRenderMap(-1,0);
}
function smMapToggle(btn){
  pa.map=!pa.map; btn.classList.toggle("on",pa.map);
  const was=pa.playing; if(was) paStop();
  smPlan=pa.map? smLibraryPlan(pa.chords) : null; smRenderMap(-1,0);
  const st=document.getElementById("paStatus"); if(st) st.textContent=pa.map?"The whole song, with an intro, verses, choruses and an ending.":"The chords loop, and stop by themselves after the time on the Stops by itself button.";
  if(was) paPlay(); /* playing goes on, from the top, in the new mode */
}
function smTuneToggle(btn){
  pa.parts.tune=pa.parts.tune===false; btn.classList.toggle("on",pa.parts.tune!==false);
  if(paBus&&paBus.melody) paBus.melody.gain.setTargetAtTime(pa.parts.tune===false?0:0.55,ctx.currentTime,0.02);
}

/* the Songbook's public-domain songs that have their tune in SB_TUNES */
function smTuneFor(title){ return (typeof SB_TUNES!=="undefined"&&SB_TUNES[title])||null; }
function openTuneAlong(i){
  const s=SB_SONGS[i]; const tune=s&&smTuneFor(s.title); if(!tune) return;
  if(pa.playing) paStop();
  pa.song={title:s.title,artist:s.author||""}; pa.tune=tune; /* the player's Song map choice is kept for library songs */
  const seen=[]; tune.sections.forEach(x=>x.bars.forEach(b=>b.c.forEach(c=>{ if(seen.indexOf(c)<0) seen.push(c); })));
  pa.chords=seen; pa.bpm=tune.bpm; pa.parts.tune=true;
  let ov=document.getElementById("paOverlay");
  if(!ov){ ov=document.createElement("div"); ov.id="paOverlay"; ov.className="paov"; ov.setAttribute("role","dialog"); ov.setAttribute("aria-modal","true");
    ov.addEventListener("click",e=>{ if(e.target===ov) closePlayAlong(); }); document.body.appendChild(ov); }
  const beats=[]; for(let k=1;k<=tune.bpb;k++) beats.push('<span>'+k+'</span>');
  ov.innerHTML='<div class="pacard">'
    +'<div class="patop"><div><div class="pak">Play along with the tune</div><h3>'+esc(s.title)+'</h3><div class="paa">'+esc(s.author||"Traditional")+' &middot; '+tune.bpb+' beats a bar</div></div>'
    +'<button class="paclose" onclick="closePlayAlong()" aria-label="Close">&times;</button></div>'
    +smCardTop()
    +'<div class="pachords" id="paChords">'+seen.map(c=>'<button class="pach" onclick="showChordPop(\''+esc(c)+'\')">'+esc(c)+'</button>').join("")+'</div>'
    +'<div class="pabeats" id="paBeats">'+beats.join("")+'</div>'
    +(typeof LGStrumVis!=="undefined"?'<canvas class="sv-canvas sv-compact" id="paSv" aria-label="Strum picture: a pick shows each strum, down or up, in time with the sound"></canvas>':'')
    +'<div class="pastatus" id="paStatus">The old tune plays on top. Chords change where the song changes them.</div>'
    +'<button class="btn pago" id="paGo" onclick="paToggle()"></button>'
    +'<div class="patempo"><span>Slow</span><input type="range" min="50" max="140" step="1" value="'+pa.bpm+'" oninput="paSpeed(this.value)" aria-label="Speed"><span>Fast</span><b><span id="paBpm">'+pa.bpm+'</span> bpm</b></div>'
    +'<div class="paparts">'
      +'<button class="chip on" onclick="smTuneToggle(this)">Tune</button>'
      +'<button class="chip '+(pa.parts.drums?'on':'')+'" onclick="paPart(\'drums\',this)">Drums</button>'
      +'<button class="chip '+(pa.parts.bass?'on':'')+'" onclick="paPart(\'bass\',this)">Bass</button>'
      +'<button class="chip '+(pa.parts.guide?'on':'')+'" onclick="paPart(\'guide\',this)">Guide chords</button>'
      +'<button class="chip '+(pa.countIn?'on':'')+'" onclick="paCountToggle(this)">Count-in</button>'
    +'</div>'
    +'<div class="panote">A public-domain song: the traditional tune, played by the app. Turn off Tune to sing it yourself.</div>'
    +'</div>';
  smPlan=smTunePlan(tune,seen); smRenderMap(-1,0);
  paButtons(); pa.open=true; ov.classList.add("show");
  pa.sv=(typeof LGStrumVis!=="undefined")?LGStrumVis.create(document.getElementById("paSv"),{steps:(tune.bpb===3?SM_WALTZ_STRUM:SM_TUNE_STRUM4).steps,compact:true}):null; /* the strum picture */
}
