/* C2: the Core Chord Formula course and its two order bumps inside the app
   (docs/002-ccf-course-in-app.md, sections 3 and 4).
   A player who owns a product (public.my_products(), written by the buyer-list copy job) gets a shelf
   for it at the top of the Lessons tab: its lessons by module, ticks, "3 of 8 done", where to carry on,
   and the Bonus Vault with its downloads. A product lesson plays and ticks like any lesson (js/lessons.js,
   public.lesson_play, public.lesson_progress); Practise this comes from js/fp.js; Home's Today's lesson
   points to the next unfinished course lesson for an owner. The database lets only the owners read a
   product's lessons, play its videos or open its files, so nobody else is ever shown a shelf.
   Loaded after js/fp.js; js/lessons.js, js/fp.js and js/home.js call into it only when it is there. */

const C2_PRODUCTS=[
  {key:"core-chord-formula", name:"Core Chord Formula", k:"Your course"},
  {key:"finger-autopilot", name:"Finger Autopilot", k:"Your training"},
  {key:"rhythm-range-system", name:"Rhythm Range System", k:"Your training"}
];
const C2_CLUB_PRODUCT="core-chord-formula"; /* included for Club members while they are members (Cliff, 25 Dec 2026) */
const C2_COLS="id,shelf,product,module,position,title,seconds,summary,chords,practice_tool,practice_setting,practice_bpm,vault,words,downloads,links";
const C2_CACHE="lg_c2:";
const C2_TAGS=new Set(["p","h3","h4","ul","ol","li","strong","em","b","i","br","hr","a"]);
const C2_DROP=new Set(["script","style","iframe","object","embed","svg","form","template","noscript","img","video","audio","source","link","meta","input","button","textarea","select"]);

/* The lesson's words as safe markup (a whitelist, read through the browser's own parser, which loads
   and runs nothing): paragraphs, headings, lists, bold, italic and links to https or mail. */
function c2Safe(html){
  const t=document.createElement("template"); t.innerHTML=String(html==null?"":html);
  const out=document.createElement("div");
  (function walk(from,to){
    from.childNodes.forEach(n=>{
      if(n.nodeType===3){ to.appendChild(document.createTextNode(n.nodeValue)); return; }
      if(n.nodeType!==1) return;
      const tag=n.tagName.toLowerCase();
      if(C2_DROP.has(tag)) return;
      if(!C2_TAGS.has(tag)){ walk(n,to); return; }
      const e=document.createElement(tag);
      if(tag==="a"){ const h=String(n.getAttribute("href")||"").trim(); if(/^(https:\/\/|mailto:)[^\s"'<>`]+$/i.test(h)){ e.setAttribute("href",h); e.setAttribute("target","_blank"); e.setAttribute("rel","noopener noreferrer"); } }
      walk(n,e); to.appendChild(e);
    });
  })(t.content,out);
  return out.innerHTML;
}
/* "campfire-ready-checklist.pdf" -> "Campfire ready checklist" */
function c2FileTitle(path){
  const f=String(path||"").split("/").pop().replace(/\.pdf$/i,"").replace(/[-_]+/g," ").trim();
  return f?f.charAt(0).toUpperCase()+f.slice(1):"Download";
}
/* "Module 2: Doubling Your Catalog (Days 3-7)" -> "Module 2"; anything else as it is */
function c2ModuleShort(m){ const x=String(m||"").match(/^(Module\s+\d+)/i); return x?x[1]:String(m||""); }
/* The chord names a lesson's practice setting mentions, as the chord library names them
   ("E minor" -> Em): "C chord shape and the C-to-G change (...)" -> ["C","G"]. */
function c2Chords(text){
  const out=[], re=/(^|[^A-Za-z0-9])([A-G])(#|b)?(\s+minor\b|m\b)?(?![A-Za-z0-9#])/g; let m;
  while((m=re.exec(String(text||"")))){ const n=m[2]+(m[3]||"")+(m[4]?"m":""); if(out.indexOf(n)<0) out.push(n); }
  return out;
}
/* A product lesson's practice setting is a sentence from the card; Practise this (js/fp.js) wants chord
   names, so a copy of the lesson with them is what fp.js reads. Other lessons come back as they are. */
function c2ForFp(l,pairs){
  if(!l||l.shelf!=="product") return l;
  const tool=String(l.practice_tool||"").trim().toLowerCase();
  if(tool!=="chords"&&tool!=="drill") return l;
  let names=[];
  if(tool==="chords") names=c2Chords(l.practice_setting);
  else{ /* a drill sentence names its pair as "G-to-D" or "C to G"; otherwise the drill's first pair */
    const m=String(l.practice_setting||"").match(/\b([A-G][#b]?m?)\s*-?\s*to\s*-?\s*([A-G][#b]?m?)\b/);
    if(m&&(pairs||[]).indexOf(m[1]+"-"+m[2])>=0) names=[m[1],m[2]];
    else if(pairs&&pairs.length) names=String(pairs[0]).split("-");
  }
  return Object.assign({},l,{practice_setting:names.join(", ")});
}

const LGCourse=(()=>{
  let owned=[], list=[], dataFor="", loading=null, lastLoad=0, saved=false; /* saved: this device kept a copy for this player */
  const open={};  /* product key -> shelf open or not (the first shelf opens by default) */
  const LL=()=>typeof LGLessons!=="undefined"?LGLessons:null;
  function signedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
  function uid(){ return signedIn()?sbUser.id:""; }
  function inClub(){ return typeof LGClub!=="undefined"&&!!LGClub.isMember&&LGClub.isMember(); }
  /* the app does not know whether a member also bought the course, so the line is true for both */
  const clubNote=k=>k===C2_CLUB_PRODUCT&&inClub()?'<p class="fl-note">Included while you\'re in the Lean Guitarist Club. If you bought it, it\'s yours to keep.</p>':"";
  function err(task,e){ try{ if(window.LGOps) LGOps.logError(task,e); }catch(_){} }
  function cost(task){ try{ if(window.LGOps) LGOps.logCost(task,"supabase:call",1); }catch(_){} }
  /* the column or function not being there yet (before the SQL is run) is "no course", not an error */
  function missing(e){ const c=String((e&&e.code)||""); return c==="42P01"||c==="42703"||c==="PGRST205"||c==="PGRST202"||c==="PGRST204"||/does not exist|schema cache|could not find/i.test(String((e&&e.message)||"")); }

  /* what this device kept for this player, so the shelf draws at once and offline */
  function read(){
    const u=uid(); if(dataFor===u) return;
    dataFor=u; owned=[]; list=[]; lastLoad=0; saved=false;
    if(!u) return;
    try{ const c=JSON.parse(localStorage.getItem(C2_CACHE+u)); if(c&&Array.isArray(c.owned)&&Array.isArray(c.list)){ saved=true; owned=c.owned.filter(k=>typeof k==="string"); list=c.list.filter(l=>l&&l.id!=null&&l.product&&owned.indexOf(l.product)>=0); } }catch(_){}
  }
  function keep(){ const u=uid(); if(!u) return; try{ localStorage.setItem(C2_CACHE+u,JSON.stringify({at:Date.now(),owned,list})); }catch(_){} }
  /* what this player owns is known: read this session, or kept on this device (C5 shows no price before this) */
  function known(){ read(); return !!uid()&&(saved||lastLoad>0); }
  function stamp(){ return JSON.stringify([known(),owned,list.map(l=>[l.id,l.position,l.title,l.module,l.seconds,l.vault,l.words?1:0,(l.downloads||[]).length])]); }

  function load(force){
    read();
    if(!signedIn()) return Promise.resolve(list);
    if(loading) return loading;
    if(!force && lastLoad && Date.now()-lastLoad<300000) return Promise.resolve(list);
    const u=uid(), before=stamp();
    loading=(async()=>{
      cost("course: read shelves");
      try{
        const mine=await sb.rpc("my_products");
        if(mine.error) throw mine.error;
        const keys=(Array.isArray(mine.data)?mine.data:[]).filter(k=>typeof k==="string");
        let rows=[];
        if(keys.length){
          const r=await sb.from("lessons").select(C2_COLS).not("product","is",null).eq("published",true).order("product").order("position");
          if(r.error) throw r.error;
          rows=(r.data||[]).filter(l=>l&&l.id!=null&&l.position!=null&&keys.indexOf(l.product)>=0);
        }
        if(uid()!==u) return list;
        owned=keys; list=rows; lastLoad=Date.now(); keep();
      }catch(e){ if(missing(e)){ if(uid()===u){ owned=[]; list=[]; lastLoad=Date.now(); } } else err("course: read shelves",e); }
      return list;
    })();
    loading.finally(()=>{ loading=null; if(stamp()!==before){ const l=LL(); if(l&&l.redrawRows) l.redrawRows(); if(typeof renderHome==="function") renderHome(); if(typeof LGMore!=="undefined") LGMore.redraw(); } });
    return loading;
  }

  let wasMember=null, wasFor="";
  function clubChanged(){
    const m=inClub(), u=uid(), turned=wasFor===u&&wasMember!==null&&m!==wasMember;
    wasMember=m; wasFor=u;
    if(!turned) return load();
    return Promise.resolve(loading).then(()=>load(true)); /* a read already on its way may be from before the change */
  }

  const owns=k=>{ read(); return owned.indexOf(String(k||""))>=0; };
  const byId=id=>{ read(); return list.find(l=>l.id===id)||null; };
  const lessonsOf=k=>{ read(); return list.filter(l=>l.product===k).sort((a,b)=>a.position-b.position); };
  const playable=l=>!!l&&!l.vault&&Number(l.seconds)>0;   /* a lesson with a video: the ones that count in "3 of 8 done" */
  const step=l=>!!l&&!l.vault;   /* the welcome words count as a lesson to carry on to; the Bonus Vault does not */
  const name=k=>{ const p=C2_PRODUCTS.find(x=>x.key===k); return p?p.name:String(k||"").replace(/-/g," ").replace(/\b[a-z]/g,c=>c.toUpperCase()); };
  const isDone=id=>!!(LL()&&LL().isDone(id));
  function counts(k){ const v=lessonsOf(k).filter(playable); return {done:v.filter(l=>isDone(l.id)).length, total:v.length}; }
  /* the shelves, in a fixed order: the course first, then the bumps; a product this app does not know comes last */
  function shelves(){
    read();
    const keys=[...new Set(list.map(l=>l.product))];
    return keys.sort((a,b)=>{ const x=C2_PRODUCTS.findIndex(p=>p.key===a), y=C2_PRODUCTS.findIndex(p=>p.key===b); return (x<0?99:x)-(y<0?99:y); });
  }
  const nextAfter=l=>{ if(!l) return null; const ls=lessonsOf(l.product); const i=ls.findIndex(x=>x.id===l.id); return i>=0?ls[i+1]||null:null; };
  /* the first lesson in a shelf that is not ticked, welcome included (where to carry on) */
  const carryOn=k=>lessonsOf(k).find(l=>step(l)&&!isDone(l.id))||null;
  /* Home's Today's lesson for an owner: the first shelf with a lesson still to watch */
  function today(){ for(const k of shelves()){ const t=carryOn(k); if(t) return t; } return null; }
  function kicker(l){
    const m=c2ModuleShort(l.module), nm=name(l.product);
    return esc(nm)+(m&&m!==nm?" &middot; "+esc(m):"")+" &middot; lesson "+Number(l.position);
  }
  function fmt(s){ s=Math.max(0,Math.round(s)); return Math.floor(s/60)+":"+String(s%60).padStart(2,"0"); }

  /* ---------- the shelves on the Lessons tab ---------- */
  function row(l){
    const done=isDone(l.id), pr=LL()?LL().progress(l.id):{position_s:0};
    const meta=playable(l)?Math.max(1,Math.round(l.seconds/60))+" min"+(!done&&pr.position_s>5?" &middot; resume at "+fmt(pr.position_s):""):(l.vault?"Downloads":"Read");
    return '<button class="fl-row'+(done?" done":"")+'" type="button" onclick="flOpen('+Number(l.id)+')">'+
      '<span class="fl-num">'+Number(l.position)+'</span>'+
      '<span class="fl-txt"><b>'+esc(String(l.title))+'</b><small>'+meta+'</small></span>'+
      (done?'<span class="fl-tick" aria-label="Done">&#10003;</span>':"")+'</button>';
  }
  function shelf(k,i){
    const ls=lessonsOf(k), c=counts(k), meta=C2_PRODUCTS.find(p=>p.key===k)||{k:"Your training"};
    const isOpen=open[k]!==undefined?open[k]:i===0, t=carryOn(k);
    const sameModule=ls.every(l=>l.module===ls[0].module)&&(!ls[0].module||ls[0].module===name(k));
    let body="", mod=null;
    ls.forEach(l=>{ if(!sameModule&&l.module!==mod){ mod=l.module; body+='<div class="fl-lvl">'+esc(String(mod||""))+'</div>'; } body+=row(l); });
    let go="";
    if(c.total){
      const started=ls.some(l=>playable(l)&&(isDone(l.id)||(LL()&&LL().progress(l.id).position_s>5)));
      go=t?'<button class="btn ghost c2-go" type="button" onclick="flOpen('+Number(t.id)+')">'+(started?"Carry on: ":"Start: ")+esc(String(t.title))+'</button>'
        :(LL()&&signedIn()&&c.done===c.total?'<p class="fl-note">Every lesson done. Brilliant.</p>':"");
    }
    return '<details class="card c2-shelf" data-shelf="'+esc(k)+'"'+(isOpen?" open":"")+' ontoggle="c2Toggle(this)">'+
      '<summary><span class="k">'+esc(meta.k)+'</span><b>'+esc(name(k))+'</b>'+
      (c.total?'<small>'+c.done+' of '+c.total+' done</small>':"")+'</summary>'+
      (c.total?'<div class="bar"><i style="width:'+Math.round(100*c.done/c.total)+'%"></i></div>':"")+clubNote(k)+go+body+'</details>';
  }
  function shelvesHtml(){
    if(!signedIn()) return "";
    const ks=shelves(); if(!ks.length) return "";
    return '<div class="c2-shelves">'+ks.map(shelf).join("")+'</div>';
  }

  /* ---------- on a lesson's screen ---------- */
  function lockHtml(l){
    return '<div class="card fl-lock"><p>This lesson is part of '+esc(name(l&&l.product))+'. It opens for the account that bought it.</p></div>';
  }
  function extrasHtml(l){
    if(!l||l.shelf!=="product") return "";
    let h="";
    if(l.vault){
      const files=(l.downloads||[]), links=(l.links||[]);
      h+='<div class="card c2-vault"><b>Your downloads</b><small>'+(clubNote(l.product)?"":"Keep them forever. ")+'Tap one to open it, then print or save it.</small>'+
        files.map(f=>'<button class="fl-row c2-file" type="button" onclick="c2OpenFile('+esc(JSON.stringify(f))+')"><span class="fl-num">PDF</span><span class="fl-txt"><b>'+esc(c2FileTitle(f))+'</b></span></button>').join("")+
        links.filter(x=>/^https:\/\//i.test(String(x&&x.url||""))).map(x=>'<a class="fl-row c2-file" href="'+esc(String(x.url))+'" target="_blank" rel="noopener noreferrer"><span class="fl-num">&#8599;</span><span class="fl-txt"><b>'+esc(String(x.title||"Open the link"))+'</b></span></a>').join("")+
        (files.length||links.length?"":'<p class="fl-note">Nothing here yet.</p>')+'</div>';
    }
    if(l.words){ const w=c2Safe(l.words); if(w) h+='<div class="card c2-words">'+w+'</div>'; }
    return h;
  }
  /* Practise this reads the lesson through this, so a product lesson's sentence becomes chord names */
  const forFp=l=>c2ForFp(l,typeof DR_PAIRS!=="undefined"?DR_PAIRS:[]);

  function reset(){ dataFor=""; read(); }
  return { load, clubChanged, owns, known, byId, list:()=>{ read(); return list; }, lessonsOf, playable, hasVideo:playable, counts, shelves, next:nextAfter, carryOn, today,
    kicker, lockHtml, extrasHtml, shelvesHtml, forFp, name, reset, owned:()=>{ read(); return owned.slice(); },
    toggle:(k,o)=>{ open[k]=!!o; } };
})();

function c2Toggle(el){ if(el&&el.dataset) LGCourse.toggle(el.dataset.shelf,el.open); }
/* a Bonus Vault file: the same signed link as the printables (js/fp.js), which storage gives only to the owner */
function c2OpenFile(path){
  const folder=String(path||"").split("/")[0];
  const owns=typeof LGCourse!=="undefined"&&LGCourse.owns(folder);
  if(typeof fpOpen==="function") fpOpen(String(path||""),c2FileTitle(path),owns,owns?"":"This download opens for the account that bought it.");
}

LGCourse.load();
/* Core Chord Formula comes with the Club (docs/sql/011): joining or leaving changes what this player owns, so
   it is read again at once, not from the last five minutes. */
if(typeof LGClub!=="undefined"&&LGClub.onChange) LGClub.onChange(()=>LGCourse.clubChanged());
if(typeof module!=="undefined") module.exports={c2FileTitle,c2ModuleShort,c2Chords,c2ForFp,C2_PRODUCTS};
