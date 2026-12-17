/* FP: "Practise this" and the printables (docs/001-app-next-version-prd.md, section 5b).
   On the lesson screen (js/lessons.js calls fpLessonHtml) a lesson with a practice tool gets a
   "Practise this" button that opens that tool already set; a lesson with none shows no button.
   A lesson with book pages gets its pages from the G4 Senior Level 1 book, and the Lessons tab
   (fpListHtml) lists the 8 club stage practice sheets. Both are files in the private Supabase
   storage bucket "printables", opened with a link signed for 10 minutes. The storage policy
   (docs/sql/005-fp-printables.sql) lets only a club member sign one, or any buyer for the pages
   of the free taster lesson. Loaded after lessons.js and drill.js. */

const FP_DEFAULT_BPM=60;     /* scales, arpeggios and songs without a tempo on the card */
const FP_LINK_SECONDS=600;   /* a signed link works for 10 minutes */
const FP_BUCKET="printables";
const FP_STAGES=[            /* the club stages by exercise number (course map, 1 Dec 2026) */
  {n:1, from:1,   to:10,  check:"E minor rings clean"},
  {n:2, from:10,  to:44,  check:"Em to Am arpeggios in time"},   /* 10a starts stage 2 */
  {n:3, from:45,  to:112, check:"Rests on time"},
  {n:4, from:113, to:153, check:"Arpeggio patterns with string skips"},
  {n:5, from:154, to:193, check:"G, Em, C and D in time"},
  {n:6, from:194, to:209, check:"Power chords with muting"},
  {n:7, from:210, to:234, check:"Two-octave G major scale"},
  {n:8, from:235, to:259, check:"The E minor pentatonic scale and the two-octave G arpeggio (exercise 259), up and down in eighth notes, clean and in time"} /* Cliff, 2 Dec 2026 */
];

/* ---------- what a lesson's button does (pure: no page) ---------- */
function fpChords(s){ return String(s||"").split(/[,;/]+| and /).map(x=>x.trim()).filter(Boolean); }
function fpBpm(l){ const b=Number(l&&l.practice_bpm); return b>=40&&b<=200?Math.round(b):FP_DEFAULT_BPM; }
/* The drill's pair for a lesson: the first of the drill's pairs whose two chords the lesson names. */
function fpPair(chords,pairs){ return (pairs||[]).find(p=>{ const [a,b]=p.split("-"); return chords.indexOf(a)>=0&&chords.indexOf(b)>=0; })||null; }
function fpSong(title,songs){ const t=String(title||"").trim().toLowerCase(); return t?(songs||[]).find(s=>String(s.title).toLowerCase()===t)||null:null; }
/* -> {kind, label, arg} or null (no button). hasShape(name) says whether the chord library can draw it. */
function fpAction(l,env){
  if(!l) return null;
  const tool=String(l.practice_tool||"").trim().toLowerCase(), set=String(l.practice_setting||"").trim();
  const metro={kind:"metronome", label:"Metronome at "+fpBpm(l)+" bpm", arg:fpBpm(l)};
  const chord=cs=>{ const c=cs.find(x=>env.hasShape(x)); return c?{kind:"chord", label:"Chord library: "+c, arg:c}:metro; };
  switch(tool){
    case "tuner": return {kind:"tuner", label:"Tuner"};
    case "metronome": return metro;
    case "chords": return chord(fpChords(set));
    case "drill": { const cs=fpChords(set), p=fpPair(cs,env.pairs);
      return p?{kind:"drill", label:"Chord drill: "+p.split("-").join(" and "), arg:p}:chord(cs); }
    case "strums": { const pt=(env.patterns||[]).find(x=>x.id.toLowerCase()===set.toLowerCase());
      return pt?{kind:"strum", label:"Strum pattern: "+pt.name, arg:pt.id}:{kind:"strum", label:"Strum patterns", arg:""}; }
    case "play-along": { const s=fpSong(set,env.songs); return s?{kind:"song", label:"Play along: "+s.title, arg:s}:metro; }
    case "printable": return l.printable_path?{kind:"print", label:"Your practice sheet", arg:l.printable_path}:null;
    default: return null;
  }
}
/* The stage a lesson's first exercise falls in ("10a" counts from stage 2). */
function fpStageOf(exercises){
  const m=String(exercises||"").match(/(\d+)\s*([a-z]?)/i); if(!m) return null;
  const n=Number(m[1]), sub=m[2];
  if(n===10&&sub) return 2;
  const s=FP_STAGES.find(x=>n>=x.from&&n<=x.to); return s?s.n:null;
}
function fpStagePath(n){ return "stages/stage-"+n+".pdf"; }

/* ---------- the page ---------- */
function fpEnv(){
  return {
    pairs: typeof DR_PAIRS!=="undefined"?DR_PAIRS:[],
    patterns: typeof PATTERNS!=="undefined"?PATTERNS:[],
    songs: typeof SONGS!=="undefined"?SONGS:[],
    /* a real diagram only: "near" means the library would show another chord instead (power chords today) */
    hasShape: n=>{ const sh=typeof chordShape==="function"?chordShape(n):null; return !!sh&&sh.kind!=="near"; }
  };
}
function fpSignedIn(){ return !!(typeof sb!=="undefined"&&sb&&typeof sbUser!=="undefined"&&sbUser&&typeof accessOk!=="undefined"&&accessOk); }
function fpMember(){ return typeof LGClub!=="undefined"&&(LGClub.hasLibrary?LGClub.hasLibrary():LGClub.isMember()); } /* FD: the library opened by hand reads the printables too */
function fpCanPrint(l){ return fpSignedIn()&&(fpMember()||!!(l&&l.free)||!!(l&&l.shelf==="product")); } /* C2: a product lesson is only ever read by its owner */
/* C2: a product lesson's practice sentence read as chord names (js/course.js) */
function fpRead(l){ return (l&&l.shelf==="product"&&typeof LGCourse!=="undefined")?LGCourse.forFp(l):l; }

/* The block under the lesson's player. */
function fpLessonHtml(l){
  if(!l||!fpSignedIn()) return "";
  const a=fpAction(fpRead(l),fpEnv()), canSheet=fpCanPrint(l);
  const pages=l.printable_path&&!(a&&a.kind==="print");
  if(!a&&!l.printable_path) return "";
  const showGo=a&&!(a.kind==="print"&&!canSheet); /* a sheet the player cannot open gets the club note, not a button */
  return '<div class="card fp-box">'+
    (showGo?'<button class="btn fp-go" id="fpGo" type="button" onclick="fpPractise('+Number(l.id)+')">Practise this</button><small class="fp-what">'+esc(a.label)+'</small>':"")+
    (pages?(canSheet?'<button class="btn ghost fp-pages" id="fpPages" type="button" onclick="fpOpenSheet('+Number(l.id)+')">Book pages ('+esc(String(l.book_pages||""))+')</button>'
      :'<p class="fp-note">The book pages for this lesson open in the Lean Guitarist Club.</p>'):"")+
    (a&&a.kind==="print"&&!canSheet?'<p class="fp-note">The practice sheet opens in the Lean Guitarist Club.</p>':"")+
    '</div>';
}
/* The stage practice sheets on the Lessons tab (club members). */
function fpListHtml(){
  if(!fpSignedIn()||!fpMember()) return "";
  return '<details class="card fp-stages"><summary><b>Stage practice sheets</b><small>Print one, tick each exercise, note your start and clean tempo.</small></summary>'+
    FP_STAGES.filter(s=>s.check).map(s=> /* a stage shows once its checkpoint is approved */'<button class="fp-stage" type="button" onclick="fpOpenStage('+s.n+')"><span class="fl-num">'+s.n+'</span><span class="fl-txt"><b>Stage '+s.n+'</b><small>Exercises '+s.from+(s.n===2?"a":"")+' to '+s.to+(s.check?" &middot; checkpoint: "+esc(s.check):"")+'</small></span></button>').join("")+
    '</details>';
}

function fpPractise(id){
  const l=LGLessons.byId(Number(id)); const a=fpAction(fpRead(l),fpEnv()); if(!a) return;
  try{ if(window.LGOps) LGOps.logCost("practise this: "+a.kind,"app:open",0); }catch(_){}
  switch(a.kind){
    case "tuner": if(typeof openTuner==="function") openTuner(); else if(window.LGTuner) LGTuner.open(); break;
    case "metronome": openMetronome(a.arg); break;
    case "chord": openChordDetail(a.arg); break;
    case "drill": drillOpen(a.arg); break;
    case "strum": if(a.arg) goPattern(a.arg); else switchTab("strum"); break;
    case "song": openPlayAlong(encodeURIComponent(songKey(a.arg))); break;
    case "print": fpOpenSheet(l.id); break;
  }
}

/* Opens a printable: a link signed by Supabase storage, refused by its policy for anyone the
   club does not cover. The tab is opened at the tap (so a phone does not block it) and sent to
   the link once it arrives. */
async function fpOpen(path,what,allowed,refused){
  if(!fpSignedIn()){ if(typeof showSignin==="function") showSignin("signin"); return; }
  let w=null; try{ w=window.open("","_blank"); if(w){ w.document.write("<p style='font:16px system-ui;padding:24px'>Opening "+esc(what)+"...</p>"); w.document.close(); } }catch(_){ w=null; }
  try{
    try{ if(window.LGOps) LGOps.logCost("printables: signed link","supabase:call",1); }catch(_){}
    const {data,error}=await sb.storage.from(FP_BUCKET).createSignedUrl(path,FP_LINK_SECONDS);
    if(error||!data||!data.signedUrl) throw error||new Error("no signed link");
    /* the new tab when it opened; the same tab only when the browser blocked the new one (a tab the
       player closed while waiting means they changed their mind: the lesson stays) */
    if(w&&!w.closed) w.location.href=data.signedUrl; else if(!w) location.href=data.signedUrl;
  }catch(e){
    try{ if(w&&!w.closed) w.close(); }catch(_){}
    /* storage refusing a non-member is the policy working, not an error; a file the player may open
       (a member's, or the free taster's pages) that fails is a real failure: say try again */
    /* a caller that brings its own refusal sentence (a course file) is allowed only by its own rule, not by the club */
    const mayOpen=refused?!!allowed:(fpMember()||!!allowed);
    try{ if(window.LGOps&&mayOpen) LGOps.logError("printables: signed link",e); }catch(_){}
    toast(mayOpen?"We couldn't open that sheet. Check your connection and try again.":(refused||"Printables open in the Lean Guitarist Club."));
  }
}
function fpOpenSheet(id){ const l=LGLessons.byId(Number(id)); if(l&&l.printable_path) fpOpen(l.printable_path,"the book pages",!!l.free); }
function fpOpenStage(n){ fpOpen(fpStagePath(Number(n)),"stage "+Number(n)); }

if(typeof module!=="undefined") module.exports={fpAction,fpStageOf,fpPair,fpChords,fpBpm,fpStagePath,FP_STAGES};
