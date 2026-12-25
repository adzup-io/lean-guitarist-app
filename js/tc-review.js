/* F11, the video teacher check: the review screen (docs/005-f11-video-teacher-check.md).
   One component for both sides: the teacher comments on the student's video, the student reads it back.
   It works on a <video> element or anything with the same few parts (currentTime, duration, paused,
   play(), pause(), playbackRate), so the tests and the mock-up can run it with no video at all.

   How it behaves:
   - Start typing and the video pauses; the comment keeps that moment, even if the video is moved after.
   - "Mark a section" puts two handles on the timeline. I and O set them from the keyboard.
   - "Draw" draws on the paused picture. A drawing shows when its comment is opened, not while playing.
   - Opening a comment jumps to it. Opening a section plays that section on repeat until it is closed.
   - The student can have the video stop at each comment, tick a comment as practiced, and reply.
   It saves nothing itself: every change goes out through the callbacks, which return a promise. */

/* ---------- rules with no screen (tests/tc-review.test.js) ---------- */
const TC_COLORS=["#ffd400","#ff3b30","#ffffff"], TC_TOOLS=["pen","arrow","circle","box"], TC_SPEEDS=[0.25,0.5,0.75,1,1.25,1.5];
const TC_FRAME=1/30, TC_TEXT_MAX=1000, TC_SHAPES_MAX=40, TC_POINTS_MAX=400, TC_SECTION=5;
function tcTime(s){ s=Math.max(0,Math.floor((Number(s)||0)+1e-6)); return Math.floor(s/60)+":"+String(s%60).padStart(2,"0"); }
function tcLabel(n){ return n.a==null?"Whole video":n.b!=null?tcTime(n.a)+" to "+tcTime(n.b):tcTime(n.a); }
/* whole-video comments first, then by time, then by the order they were written */
function tcSort(notes){ return notes.slice().sort((x,y)=>(x.a==null?-1:x.a)-(y.a==null?-1:y.a)||String(x.at||"").localeCompare(String(y.at||""))); }
/* the comment before or after a moment; null at the ends */
function tcStep(notes,time,dir){
  const l=tcSort(notes).filter(n=>n.a!=null);
  if(dir>0) return l.find(n=>n.a>time+0.05)||null;
  return l.reverse().find(n=>n.a<time-0.05)||null;
}
/* the comment the video has just reached, going from one moment to the next */
function tcReached(notes,from,to){ return tcSort(notes).find(n=>n.a!=null&&n.a>from&&n.a<=to)||null; }
/* a section always runs forwards, inside the video, and lasts at least half a second */
function tcSection(a,b,dur){
  const min=Math.min(0.5,dur); a=Math.min(Math.max(0,Number(a)||0),dur); b=Math.min(Math.max(0,Number(b)||0),dur);
  if(b<a){ const c=a; a=b; b=c; }
  if(b-a<min){ b=Math.min(dur,a+min); a=Math.max(0,b-min); }
  return {a:a,b:b};
}
/* drawings come back from the database, so every part is checked before it is drawn */
function tcShapes(list){
  if(!Array.isArray(list)) return [];
  return list.slice(0,TC_SHAPES_MAX).map(s=>{
    if(!s||TC_TOOLS.indexOf(s.k)<0||!Array.isArray(s.p)) return null;
    const p=s.p.slice(0,TC_POINTS_MAX).filter(q=>Array.isArray(q)&&Number.isFinite(q[0])&&Number.isFinite(q[1]))
      .map(q=>[Math.min(1,Math.max(0,q[0])),Math.min(1,Math.max(0,q[1]))]);
    return p.length<2?null:{k:s.k,c:TC_COLORS.indexOf(s.c)>=0?s.c:TC_COLORS[0],p:s.k==="pen"?p:[p[0],p[p.length-1]]};
  }).filter(Boolean);
}
function tcSvg(shapes,w,h){
  const f=n=>Math.round(n*10)/10, sw=Math.max(3,w*0.007), hl=w*0.034;
  return tcShapes(shapes).map(s=>{
    const p=s.p.map(q=>[f(q[0]*w),f(q[1]*h)]), a=p[0], b=p[p.length-1];
    let d="";
    if(s.k==="pen") d='<polyline points="'+p.map(q=>q.join(",")).join(" ")+'"/>';
    else if(s.k==="circle") d='<ellipse cx="'+f((a[0]+b[0])/2)+'" cy="'+f((a[1]+b[1])/2)+'" rx="'+f(Math.abs(b[0]-a[0])/2)+'" ry="'+f(Math.abs(b[1]-a[1])/2)+'"/>';
    else if(s.k==="box") d='<rect x="'+Math.min(a[0],b[0])+'" y="'+Math.min(a[1],b[1])+'" width="'+f(Math.abs(b[0]-a[0]))+'" height="'+f(Math.abs(b[1]-a[1]))+'"/>';
    else { const g=Math.atan2(b[1]-a[1],b[0]-a[0]), t=q=>f(b[0]-hl*Math.cos(g+q))+" "+f(b[1]-hl*Math.sin(g+q)); d='<path d="M'+a.join(" ")+"L"+b.join(" ")+"M"+t(.5)+"L"+b.join(" ")+"L"+t(-.5)+'"/>'; }
    /* a dark edge under the colour, so a white or yellow line shows on a pale shirt */
    return '<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#000" stroke-opacity=".45" stroke-width="'+f(sw*1.7)+'">'+d+'</g><g stroke="'+s.c+'" stroke-width="'+f(sw)+'">'+d+"</g></g>";
  }).join("");
}

/* ---------- the screen ---------- */
const LGTCReview=(()=>{
  const E=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
  const ic=d=>'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+"</svg>";
  const I={play:ic('<path d="M7 4l13 8-13 8z" fill="currentColor"/>'),pause:ic('<path d="M8 5v14M16 5v14" stroke-width="4"/>'),
    back:ic('<path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/><path d="M13.6 9h-3l-.3 3c2.4-.8 3.5.3 3.3 1.6-.2 1.3-2 1.9-3.3 1"/>'),fwd:ic('<path d="M20 12a8 8 0 1 1-3-6.2M20 4v5h-5"/><path d="M13.6 9h-3l-.3 3c2.4-.8 3.5.3 3.3 1.6-.2 1.3-2 1.9-3.3 1"/>'),
    prev:ic('<path d="M15 6l-6 6 6 6M5 5v14"/>'),next:ic('<path d="M9 6l6 6-6 6M19 5v14"/>'),
    f1:ic('<path d="M14 6l-6 6 6 6"/>'),f2:ic('<path d="M10 6l6 6-6 6"/>'),
    pen:ic('<path d="M4 20l1-4L16 5l3 3L8 19z"/>'),arrow:ic('<path d="M5 19L19 5M10 5h9v9"/>'),circle:ic('<circle cx="12" cy="12" r="8"/>'),box:ic('<rect x="4" y="5" width="16" height="14"/>'),
    undo:ic('<path d="M4 9h10a6 6 0 0 1 0 12h-3M8 5L4 9l4 4"/>'),redo:ic('<path d="M20 9H10a6 6 0 0 0 0 12h3M16 5l4 4-4 4"/>'),
    sec:ic('<path d="M7 5H4v14h3M17 5h3v14h-3M8 12h8"/>'),keys:ic('<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8"/>'),tick:ic('<path d="M5 12l5 5L20 7"/>')};
  const KEYS=[["Space or K","Play or pause"],["J and L","Back or forward 5 seconds"],["Left and right arrow","One frame. With Shift, 1 second"],["< and >","Slower or faster"],["N and P","Next or previous comment"],["Esc","Leave a section, or put the pen down"]];
  const KEYS_T=[["C","Write a comment here"],["I and O","Set where a section starts and ends"],["D","Draw on the picture"],["Ctrl or Cmd + Z","Undo a drawing"],["Enter","Save the comment. Shift + Enter for a new line"]];

  /* o: media, pic (the element to show, often the <video>), ratio (width / height), duration, notes,
     me "teacher"|"student", canReply, readOnly, names {teacher, student}, draft,
     save(note), remove(id), reply(id,text), done(id,on), onDraft(draft), say(text) */
  function mount(root,o){
    const T=o.me==="teacher", w=T&&!o.readOnly, m=o.media, names=Object.assign({teacher:"Teacher",student:"Student"},o.names);
    const say=o.say||(()=>{}), dur=()=>Math.max(0.1,Number.isFinite(m.duration)&&m.duration>0?m.duration:o.duration||0.1);
    let notes=(o.notes||[]).map(n=>Object.assign({},n,{shapes:tcShapes(n.shapes)})), sel=null, win=null, loop=false, stops=!T, tool="", color=TC_COLORS[0];
    let filter="all", d=blank(), redo=[], drawing=null, drag=null, raf=0, lastT=0, busy=false, replying=null, sure=null, gone=false, helpOpen=false;
    function blank(){ return {id:null,a:null,b:null,whole:false,text:"",shapes:[],set:false}; }
    if(w&&o.draft&&(o.draft.text||(o.draft.shapes||[]).length)) d=Object.assign(blank(),o.draft,{shapes:tcShapes(o.draft.shapes),set:true});
    const W=1000, H=Math.round(1000/(o.ratio||16/9));

    root.innerHTML='<div class="tcr'+(T?" tcr-t":" tcr-s")+'"><div class="tcr-main">'+
      '<div class="tcr-stage" style="aspect-ratio:'+(o.ratio||16/9)+';--r:'+(o.ratio||16/9)+'"><div class="tcr-pic"></div><svg class="tcr-ink" viewBox="0 0 '+W+" "+H+'" preserveAspectRatio="none" aria-hidden="true"></svg><div class="tcr-cap" hidden></div></div>'+
      (w?'<div class="tcr-draw" role="group" aria-label="Drawing" hidden>'+TC_TOOLS.map(t=>'<button type="button" data-tool="'+t+'" aria-label="'+{pen:"Pen",arrow:"Arrow",circle:"Circle",box:"Box"}[t]+'">'+I[t]+"</button>").join("")+
        '<i></i>'+TC_COLORS.map((c,i)=>'<button type="button" class="tcr-col" data-col="'+c+'" aria-label="'+["Yellow","Red","White"][i]+'"><span style="background:'+c+'"></span></button>').join("")+
        '<i></i><button type="button" data-do="undo" aria-label="Undo">'+I.undo+'</button><button type="button" data-do="redo" aria-label="Redo">'+I.redo+'</button><button type="button" class="tcr-txt" data-do="drawend">Done drawing</button></div>':"")+
      '<div class="tcr-tl" role="slider" tabindex="0" aria-label="Video position" aria-valuemin="0"><span class="tcr-track"></span><span class="tcr-win" hidden></span><span class="tcr-fill"></span><span class="tcr-now"></span><div class="tcr-marks"></div>'+
        (w?'<span class="tcr-mid" hidden></span><span class="tcr-h" data-h="a" role="slider" tabindex="0" aria-label="Section start" hidden></span><span class="tcr-h" data-h="b" role="slider" tabindex="0" aria-label="Section end" hidden></span>':"")+'<div class="tcr-tip" hidden></div></div>'+
      '<div class="tcr-ctl"><button type="button" class="tcr-play" data-do="play"></button><time></time>'+
        '<span class="tcr-grp"><button type="button" data-do="b5" title="Back 5 seconds" aria-label="Back 5 seconds">'+I.back+'</button><button type="button" data-do="f5" title="Forward 5 seconds" aria-label="Forward 5 seconds">'+I.fwd+'</button></span>'+
        '<span class="tcr-grp tcr-fr"><button type="button" data-do="f-1" title="Back one frame" aria-label="Back one frame">'+I.f1+'</button><button type="button" data-do="f+1" title="Forward one frame" aria-label="Forward one frame">'+I.f2+'</button></span>'+
        '<label class="tcr-sp">Speed <select>'+TC_SPEEDS.map(s=>'<option value="'+s+'"'+(s===1?" selected":"")+">"+s+"x</option>").join("")+"</select></label>"+
        "<span class=\"tcr-sp\" aria-hidden=\"true\">Comment</span>"+'<span class="tcr-grp"><button type="button" data-do="prev" title="Previous comment" aria-label="Previous comment">'+I.prev+'</button><button type="button" data-do="next" title="Next comment" aria-label="Next comment">'+I.next+'</button></span>'+
        '<button type="button" class="tcr-key" data-do="keys" title="Keyboard shortcuts" aria-label="Keyboard shortcuts" aria-expanded="false">'+I.keys+"</button></div>"+
      '<div class="tcr-keys" hidden><dl>'+(w?KEYS.concat(KEYS_T):KEYS).map(k=>"<div><dt>"+E(k[0])+"</dt><dd>"+E(k[1])+"</dd></div>").join("")+"</dl></div>"+
      '<div class="tcr-winbar" hidden><span></span><button type="button" class="tcr-txt" data-do="leave">Play the whole video</button></div>'+
      (T?"":'<label class="tcr-stops"><input type="checkbox" checked> <span>Stop at each comment</span></label>')+
      (w?'<div class="tcr-new"><div class="tcr-when"><b></b><button type="button" class="tcr-txt" data-do="move" hidden></button></div>'+
        '<textarea rows="3" maxlength="'+TC_TEXT_MAX+'" aria-label="Your comment" placeholder="Type here to comment on this moment"></textarea>'+
        '<div class="tcr-row"><button type="button" data-do="section" aria-pressed="false">'+I.sec+'<span>Mark a section</span></button><button type="button" data-do="draw" aria-pressed="false">'+I.pen+'<span>Draw</span></button><button type="button" data-do="whole" aria-pressed="false"><span>Whole video</span></button><span class="tcr-gap"></span><button type="button" data-do="cancel" hidden><span>Cancel</span></button><button type="button" class="tcr-go" data-do="save" disabled><span>Save comment</span></button></div></div>':"")+
      '</div><section class="tcr-side" aria-label="Comments"><div class="tcr-sh"><h3></h3><select aria-label="Show"><option value="all">All</option><option value="draw">With a drawing</option><option value="open">Not practiced yet</option><option value="reply">With replies</option></select></div><div class="tcr-list"></div></section></div>';
    const q=s=>root.querySelector(s), qa=s=>Array.from(root.querySelectorAll(s));
    const pic=q(".tcr-pic"), ink=q(".tcr-ink"), cap=q(".tcr-cap"), tl=q(".tcr-tl"), ta=q(".tcr-new textarea");
    if(o.pic) pic.appendChild(o.pic);
    if(ta) ta.value=d.text;

    const now=()=>Math.min(dur(),Math.max(0,Number(m.currentTime)||0));
    const pct=t=>t/dur()*100+"%";
    const byId=id=>notes.find(n=>n.id===id)||null;
    const has=()=>!!(d.text.trim()||d.shapes.length||d.id||d.b!=null||d.whole);

    /* ---- what moves with the video ---- */
    function frame(){
      const t=now(), playing=!m.paused;
      q(".tcr-fill").style.width=q(".tcr-now").style.left=pct(t);
      tl.setAttribute("aria-valuemax",Math.round(dur())); tl.setAttribute("aria-valuenow",Math.round(t)); tl.setAttribute("aria-valuetext",tcTime(t)+" of "+tcTime(dur()));
      q(".tcr-ctl time").textContent=tcTime(t)+" / "+tcTime(dur());
      const p=q(".tcr-play"), want=playing?"Pause":"Play"; if(p.getAttribute("aria-label")!==want){ p.setAttribute("aria-label",want); p.innerHTML=playing?I.pause:I.play; }
      const s=sel&&byId(sel);
      /* the drawing being made, or the opened comment's drawing, and only on the still picture */
      const show=playing?[]:w&&has()&&d.a!=null&&Math.abs(t-d.a)<0.06?d.shapes:s&&s.a!=null&&Math.abs(t-s.a)<0.06&&s.id!==d.id?s.shapes:[];
      ink.innerHTML=tcSvg(show,W,H);
      const c=!T&&s&&!playing&&s.a!=null&&Math.abs(t-s.a)<0.06?s.text:""; cap.hidden=!c; if(cap.textContent!==c) cap.textContent=c;
      const live=playing?notes.filter(n=>n.a!=null&&t>=n.a&&t<=(n.b!=null?n.b:n.a+3)).map(n=>n.id):sel?[sel]:[];
      qa("[data-note]").forEach(e=>e.classList.toggle("on",live.indexOf(e.dataset.note)>=0));
      if(w) when();
    }
    function tick(){
      raf=0; if(gone) return;
      const t=now();
      if(!m.paused){
        if(win&&(t>=win.b||t<win.a-0.3)){ m.currentTime=win.a; lastT=win.a; }
        else if(stops&&!win&&t>lastT&&t-lastT<1){ const n=tcReached(notes,lastT,t); if(n){ m.pause(); open(n.id,true); return; } }
        lastT=now(); raf=requestAnimationFrame(tick);
      }
      frame();
    }
    const wake=()=>{ lastT=now(); if(!raf) raf=requestAnimationFrame(tick); };
    function play(){
      if(!m.paused){ m.pause(); return frame(); }
      if(tool) setTool("");
      if(now()>=dur()-0.05) m.currentTime=win?win.a:0;
      const r=m.play(); if(r&&r.catch) r.catch(()=>{ frame(); say("The video couldn't start. Tap play again."); });
      if(!win) sel=null;
      wake();
    }
    function seek(t,keep){ m.currentTime=Math.min(dur(),Math.max(0,t)); lastT=now(); if(!keep&&win&&(t<win.a-0.05||t>win.b+0.05)) leave(); if(!keep) sel=null; frame(); }
    function leave(){ win=null; bars(); }
    function bars(){ const b=q(".tcr-winbar"); b.hidden=!win; if(win) b.firstChild.textContent="Playing "+tcLabel(win)+" on repeat"; const e=q(".tcr-win"); e.hidden=!win; if(win){ e.style.left=pct(win.a); e.style.width=pct(win.b-win.a); } }
    function open(id,quiet){
      const n=byId(id); if(!n) return;
      m.pause(); if(tool) setTool(""); sel=id; win=n.a!=null&&n.b!=null&&!quiet?{a:n.a,b:n.b}:null;
      if(n.a!=null) seek(n.a,true); bars(); frame();
      const c=q('.tcr-list [data-note="'+CSS.escape(id)+'"]'), l=q(".tcr-list");
      if(c&&l.scrollHeight>l.clientHeight+4) l.scrollTop+=c.getBoundingClientRect().top-l.getBoundingClientRect().top-12;
    }

    /* ---- the comments and their marks ---- */
    function marks(){
      q(".tcr-marks").innerHTML=tcSort(notes).filter(n=>n.a!=null).map(n=>'<button type="button" tabindex="-1" aria-hidden="true" class="tcr-m'+(n.b!=null?" sec":"")+(n.shapes.length?" dr":"")+'" data-note="'+E(n.id)+'" style="left:'+pct(n.a)+(n.b!=null?";width:"+pct(n.b-n.a):"")+'"></button>').join("");
    }
    function list(){
      const l=tcSort(notes).filter(n=>filter==="draw"?n.shapes.length:filter==="open"?!n.done:filter==="reply"?(n.replies||[]).length:true);
      q(".tcr-sh h3").textContent=notes.length===1?"1 comment":notes.length+" comments";
      q(".tcr-sh select").hidden=notes.length<2;
      q(".tcr-list").innerHTML=l.map(n=>{
        const id=E(n.id), r=(n.replies||[]).map(x=>'<div class="tcr-re"><b>'+E(names[x.by]||names.student)+"</b> "+E(x.text)+"</div>").join("");
        const acts=[];
        if(!o.readOnly&&o.canReply) acts.push('<button type="button" data-re="'+id+'">Reply</button>');
        if(w) acts.push('<button type="button" data-ed="'+id+'">Edit</button>','<button type="button" data-rm="'+id+'">'+(sure===n.id?"Tap again to delete":"Delete")+"</button>");
        if(!T&&!o.readOnly) acts.unshift('<button type="button" class="tcr-dn" data-dn="'+id+'" aria-pressed="'+!!n.done+'">'+I.tick+"<span>"+(n.done?"Practiced":"Mark as practiced")+"</span></button>");
        return '<article class="tcr-c'+(n.done?" done":"")+'" data-note="'+id+'"><button type="button" class="tcr-o" data-open="'+id+'"><span class="tcr-tm">'+tcLabel(n)+(n.shapes.length?' <em>Drawing</em>':"")+(T&&n.done?" <em>Practiced</em>":"")+'</span><span class="tcr-x">'+E(n.text)+"</span></button>"+r+
          (replying===n.id?'<div class="tcr-rf"><textarea rows="2" maxlength="500" aria-label="Your reply"></textarea><button type="button" class="tcr-go" data-rs="'+id+'">Send reply</button></div>':"")+
          (acts.length?'<div class="tcr-as">'+acts.join("")+"</div>":"")+"</article>";
      }).join("")||'<p class="tcr-none">'+(notes.length?"None of the comments match.":w?"Play the video. When you want to say something, start typing and it pauses for you.":"No comments on this video.")+"</p>";
      frame();
    }
    const redraw=()=>{ marks(); list(); };

    /* ---- writing a comment ---- */
    function pin(){ /* the moment is kept from the first letter, line or handle */
      if(!d.set){ m.pause(); d.a=now(); d.set=true; win=null; sel=null; bars(); }
    }
    function when(){
      const t=now(), b=q(".tcr-when b"), mv=q('[data-do="move"]'), S=d.b!=null;
      b.textContent=d.id?"Editing, "+tcLabel(d.whole?{a:null}:d):d.whole?"About the whole video":S?"Section "+tcTime(d.a)+" to "+tcTime(d.b):"At "+tcTime(d.set?d.a:t);
      const away=d.set&&!d.whole&&!S&&m.paused&&Math.abs(t-d.a)>0.5; mv.hidden=!away; if(away) mv.textContent=d.shapes.length?"Go back to "+tcTime(d.a):"Move it to "+tcTime(t);
      qa(".tcr-h,.tcr-mid").forEach(e=>e.hidden=!S);
      if(S){ const h=qa(".tcr-h"), x=q(".tcr-mid"); [["a",0],["b",1]].forEach(k=>{ h[k[1]].style.left=pct(d[k[0]]); h[k[1]].setAttribute("aria-valuenow",Math.round(d[k[0]])); h[k[1]].setAttribute("aria-valuetext",tcTime(d[k[0]])); }); x.style.left=pct(d.a); x.style.width=pct(d.b-d.a); }
      q('[data-do="section"]').setAttribute("aria-pressed",S); q('[data-do="whole"]').setAttribute("aria-pressed",d.whole); q('[data-do="draw"]').setAttribute("aria-pressed",!!tool);
      q('[data-do="section"]').disabled=d.whole; q('[data-do="draw"]').disabled=d.whole;
      q('[data-do="cancel"]').hidden=!has(); const sv=q('[data-do="save"]'); sv.disabled=busy||!d.text.trim(); sv.firstChild.textContent=busy?"Saving...":d.id?"Save changes":"Save comment";
    }
    const kept=()=>{ if(o.onDraft) o.onDraft(has()&&!d.id?{a:d.a,b:d.b,whole:d.whole,text:d.text,shapes:d.shapes}:null); };
    function clear(){ d=blank(); redo=[]; if(ta) ta.value=""; setTool(""); kept(); frame(); }
    function setTool(t){
      if(t){ pin(); if(Math.abs(now()-d.a)>0.05) seek(d.a,true); m.pause(); }
      tool=t; const b=q(".tcr-draw"); if(!b) return;
      b.hidden=!t; ink.classList.toggle("pen",!!t); qa("[data-tool]").forEach(e=>e.setAttribute("aria-pressed",e.dataset.tool===t)); qa("[data-col]").forEach(e=>e.setAttribute("aria-pressed",e.dataset.col===color));
      q('[data-do="undo"]').disabled=!d.shapes.length; q('[data-do="redo"]').disabled=!redo.length; frame();
    }
    function edge(k){ /* I and O */
      if(d.whole) return; const t=now(); m.pause();
      if(!d.set){ d.set=true; d.a=t; d.b=null; }
      const s=k==="a"?tcSection(t,d.b!=null&&d.b>t?d.b:Math.min(dur(),t+TC_SECTION),dur()):tcSection(d.a<t?d.a:Math.max(0,t-TC_SECTION),t,dur());
      if(d.shapes.length&&Math.abs(s.a-d.a)>0.05) return say("This comment has a drawing, so its start stays put");
      d.a=s.a; d.b=s.b; win=null; sel=null; bars(); kept(); frame();
    }
    async function save(){
      const text=d.text.trim(); if(busy||!text) return;
      const n={id:d.id,a:d.whole?null:d.a==null?now():d.a,b:d.whole?null:d.b,text:text,shapes:d.whole?[]:d.shapes};
      busy=true; frame();
      try{
        const s=await o.save(n); if(gone) return;
        const old=d.id&&byId(d.id); notes=notes.filter(x=>x.id!==d.id).concat(Object.assign({replies:[],done:false,at:new Date().toISOString()},old||{},n,s||{}));
        busy=false; clear(); sel=null; redraw(); say("Comment saved");
      }catch(e){ busy=false; if(gone) return; frame(); say("That didn't save. Your words are still here; try again."); }
    }
    async function act(f,ok){ try{ await f(); if(!gone) ok(); }catch(e){ if(!gone) say("That didn't save. Check your connection and try again."); } }

    /* ---- clicks ---- */
    const DO={play:play,b5:()=>seek(now()-5),f5:()=>seek(now()+5),"f-1":()=>{ m.pause(); seek(now()-TC_FRAME); },"f+1":()=>{ m.pause(); seek(now()+TC_FRAME); },
      prev:()=>go(-1),next:()=>go(1),leave:()=>{ leave(); frame(); },keys:()=>{ helpOpen=!helpOpen; q(".tcr-keys").hidden=!helpOpen; q('[data-do="keys"]').setAttribute("aria-expanded",helpOpen); },
      undo:()=>{ if(d.shapes.length){ redo.push(d.shapes.pop()); setTool(tool); kept(); } },redo:()=>{ if(redo.length){ d.shapes.push(redo.pop()); setTool(tool); kept(); } },drawend:()=>{ setTool(""); if(ta) ta.focus(); },
      section:()=>{ if(d.b!=null) d.b=null; else { pin(); const s=tcSection(d.a,d.a+TC_SECTION,dur()); if(!d.shapes.length) d.a=s.a; d.b=s.b; } kept(); frame(); },
      draw:()=>setTool(tool?"":"pen"),whole:()=>{ if(!d.whole&&d.shapes.length) return say("Undo the drawing first. A drawing belongs to one moment."); if(!d.set) pin(); d.whole=!d.whole; if(d.whole) d.b=null; setTool(""); kept(); if(ta) ta.focus(); },
      move:()=>{ if(d.shapes.length) seek(d.a,true); else d.a=now(); kept(); frame(); },cancel:clear,save:save};
    function go(dir){ const n=tcStep(notes,sel&&byId(sel)&&byId(sel).a!=null?byId(sel).a:now(),dir); if(n) open(n.id); else say(dir>0?"No more comments after this":"No comments before this"); }
    root.onclick=e=>{
      const b=e.target.closest("button"); if(!b||!root.contains(b)) return; const s=b.dataset;
      if(s.do) return DO[s.do]();
      if(s.tool) return setTool(s.tool);
      if(s.col){ color=s.col; return setTool(tool||"pen"); }
      if(s.open||s.note) return open(s.open||s.note);
      if(s.ed){ const n=byId(s.ed); setTool(""); d={id:n.id,a:n.a==null?now():n.a,b:n.b==null?null:n.b,whole:n.a==null,text:n.text,shapes:n.shapes.slice(),set:true}; redo=[]; ta.value=n.text; m.pause(); win=null; sel=null; bars(); seek(d.a,true); ta.focus(); return; }
      if(s.rm){ if(sure!==s.rm){ sure=s.rm; return list(); } sure=null; return act(()=>o.remove(s.rm),()=>{ notes=notes.filter(n=>n.id!==s.rm); if(sel===s.rm){ sel=null; leave(); } if(d.id===s.rm) clear(); redraw(); }); }
      if(s.dn){ const n=byId(s.dn), on=!n.done; return act(()=>o.done(s.dn,on),()=>{ n.done=on; list(); }); }
      if(s.re){ replying=replying===s.re?null:s.re; list(); const x=q(".tcr-rf textarea"); if(x) x.focus(); return; }
      if(s.rs){ const x=q(".tcr-rf textarea").value.trim(); if(!x) return say("Write your reply first"); b.disabled=true; act(()=>o.reply(s.rs,x),()=>{ const n=byId(s.rs); n.replies=(n.replies||[]).concat({by:o.me,text:x}); replying=null; list(); }).then(()=>{ b.disabled=false; }); }
    };
    root.onchange=e=>{
      if(e.target.closest(".tcr-sp")){ m.playbackRate=Number(e.target.value)||1; }
      else if(e.target.closest(".tcr-sh")){ filter=e.target.value; list(); }
      else if(e.target.closest(".tcr-stops")) stops=e.target.checked;
    };
    if(ta){
      ta.oninput=()=>{ if(ta.value) pin(); d.text=ta.value; if(!has()) d=blank(); kept(); frame(); };
      ta.onkeydown=e=>{ if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&matchMedia("(hover:hover)").matches){ e.preventDefault(); save(); } };
    }

    /* ---- the timeline ---- */
    const at=e=>{ const r=tl.getBoundingClientRect(); return Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))*dur(); };
    const tip=(e,on)=>{ const x=q(".tcr-tip"), k=on&&e.target.closest(".tcr-m"), n=k&&byId(k.dataset.note); if(!on){ x.hidden=true; return; } const t=at(e); x.hidden=false; x.innerHTML="<b>"+(n?tcLabel(n):tcTime(t))+"</b>"+(n?" "+E(n.text.length>90?n.text.slice(0,88)+"...":n.text):""); const r=tl.getBoundingClientRect(), half=x.offsetWidth/2; x.style.left=Math.min(r.width-half,Math.max(half,e.clientX-r.left))+"px"; };
    tl.onpointerdown=e=>{
      if(e.button) return; const h=e.target.closest(".tcr-h"), mid=e.target.closest(".tcr-mid"), mk=e.target.closest(".tcr-m");
      if(mk) return; e.preventDefault(); tl.setPointerCapture(e.pointerId);
      if(h) drag={k:h.dataset.h}; else if(mid&&!d.shapes.length) drag={k:"m",off:at(e)-d.a,len:d.b-d.a}; else { drag={k:"t",was:!m.paused}; m.pause(); seek(at(e)); }
      if(h) h.focus(); else tl.focus({preventScroll:true});
    };
    tl.onpointermove=e=>{
      if(!drag){ if(e.pointerType==="mouse") tip(e,true); return; } const t=at(e);
      if(drag.k==="t") seek(t);
      else if(drag.k==="m"){ d.a=Math.min(dur()-drag.len,Math.max(0,t-drag.off)); d.b=d.a+drag.len; seek(d.a,true); }
      else edgeTo(drag.k,t);
    };
    function edgeTo(k,t){ if(k==="a"&&d.shapes.length) return say("This comment has a drawing, so its start stays put"); const g=Math.min(0.5,dur()); if(k==="a") d.a=Math.min(Math.max(0,t),d.b-g); else d.b=Math.max(Math.min(dur(),t),d.a+g); seek(d[k],true); }
    tl.onpointerup=tl.onpointercancel=()=>{ if(!drag) return; const g=drag; drag=null; if(g.k==="t"){ if(g.was){ const r=m.play(); if(r&&r.catch) r.catch(()=>{}); wake(); } } else { seek(d.a,true); kept(); } };
    tl.onpointerleave=()=>tip(null,false);
    tl.onkeydown=e=>{
      const h=e.target.closest(".tcr-h"), s={ArrowLeft:-1,ArrowRight:1,PageDown:-10,PageUp:10,Home:-1e6,End:1e6}[e.key]; if(!s) return;
      if(h){ e.preventDefault(); e.stopPropagation(); edgeTo(h.dataset.h,d[h.dataset.h]+s*(Math.abs(s)===1&&!e.shiftKey?0.1:1)); kept(); }
      else if(Math.abs(s)>1){ e.preventDefault(); e.stopPropagation(); seek(now()+s); }
    };

    /* ---- drawing ---- */
    if(w){
      const pt=e=>{ const r=ink.getBoundingClientRect(); return [Math.round(Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))*1e4)/1e4,Math.round(Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))*1e4)/1e4]; };
      ink.onpointerdown=e=>{ if(!tool||e.button) return; if(d.shapes.length>=TC_SHAPES_MAX) return say("That's as many lines as one comment can hold"); e.preventDefault(); ink.setPointerCapture(e.pointerId); const p=pt(e); drawing={k:tool,c:color,p:[p,p]}; redo=[]; d.shapes=d.shapes.concat(drawing); frame(); };
      ink.onpointermove=e=>{ if(!drawing) return; const p=pt(e); if(drawing.k==="pen"){ if(drawing.p.length<TC_POINTS_MAX) drawing.p.push(p); } else drawing.p[1]=p; frame(); };
      ink.onpointerup=ink.onpointercancel=()=>{ if(!drawing) return; const p=drawing.p, x=p.map(q=>q[0]), y=p.map(q=>q[1]); if(Math.max(...x)-Math.min(...x)<0.01&&Math.max(...y)-Math.min(...y)<0.01) d.shapes=d.shapes.slice(0,-1); drawing=null; setTool(tool); kept(); };
    }
    pic.onclick=()=>{ if(!tool) play(); };

    /* ---- the keyboard ---- */
    function key(e){
      if(gone||!root.isConnected||!root.offsetParent) return; const g=e.target, typing=g.matches&&g.matches("input,textarea,select,[contenteditable]"), k=e.key.toLowerCase();
      if(e.key==="Escape"){ if(tool) setTool(""); else if(win){ leave(); frame(); } else if(typing&&root.contains(g)) g.blur(); else return; e.preventDefault(); return; }
      if((e.metaKey||e.ctrlKey)&&k==="z"&&w&&tool){ e.preventDefault(); return e.shiftKey?DO.redo():DO.undo(); }
      if(typing||e.metaKey||e.ctrlKey||e.altKey) return;
      if(k===" "&&g.closest&&g.closest("button,a")) return;
      const f={" ":play,k:play,j:DO.b5,l:DO.f5,arrowleft:()=>{ m.pause(); seek(now()-(e.shiftKey?1:TC_FRAME)); },arrowright:()=>{ m.pause(); seek(now()+(e.shiftKey?1:TC_FRAME)); },
        "<":()=>speed(-1),">":()=>speed(1),n:DO.next,p:DO.prev,"?":DO.keys}[k]||(w?{c:()=>{ m.pause(); ta.focus(); },i:()=>edge("a"),o:()=>edge("b"),d:()=>{ if(!d.whole) DO.draw(); }}[k]:null);
      if(f){ e.preventDefault(); f(); }
    }
    function speed(x){ const i=TC_SPEEDS.indexOf(m.playbackRate), v=TC_SPEEDS[Math.min(TC_SPEEDS.length-1,Math.max(0,(i<0?3:i)+x))]; m.playbackRate=v; q(".tcr-sp select").value=String(v); say("Speed "+v+"x"); }
    document.addEventListener("keydown",key);
    const evs=["play","pause","seeked","loadedmetadata","durationchange","ended"], onEv=e=>{ if(e.type==="play") wake(); else { if(/meta|dur/.test(e.type)) redraw(); frame(); } };
    if(m.addEventListener) evs.forEach(x=>m.addEventListener(x,onEv));

    setTool(""); redraw(); bars();
    return {notes:()=>notes.slice(), draft:()=>has()?d:null, open:open, pause:()=>{ m.pause(); frame(); },
      destroy(){ gone=true; try{ m.pause(); }catch(_){} if(raf) cancelAnimationFrame(raf); document.removeEventListener("keydown",key); if(m.addEventListener) evs.forEach(x=>m.removeEventListener(x,onEv)); root.onclick=root.onchange=null; root.innerHTML=""; }};
  }
  return {mount:mount};
})();
if(typeof module!=="undefined") module.exports={tcTime,tcLabel,tcSort,tcStep,tcReached,tcSection,tcShapes,tcSvg,TC_COLORS,TC_SPEEDS};
