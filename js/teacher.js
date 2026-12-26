/* F11, the video teacher check: the teacher's page, teacher.html (docs/005-f11-video-teacher-check.md).
   Sign in with an emailed 6-digit code (the app's own sign-in), see the videos to review, comment on
   one, record a reply, write a message and send it. It is a page of its own, so a teacher never meets the
   player's app and players never load this code.
   Who is a teacher is decided by the database (public.tc_teachers): anyone else who signs in here sees
   nothing. The teacher sees a first name, the note and the video, never an email address or a payment. */
const SUPABASE_URL="https://xoyatbnihfnbovnstewu.supabase.co"; /* the names js/ops.js reads */
const SUPABASE_ANON_KEY="sb_publishable_GYbkCWBZGaTBjsRzyVhwgA_xPHX-jPD";
(()=>{
  const V=LGTCVideo, $=id=>document.getElementById(id), box=$("ttBox"), esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";");
  const S={view:"",me:"",email:"",rows:null,c:null,rev:null,stops:[],run:0,rec:null,blob:null,secs:0,url:"",sending:false,saveT:0,saved:true,sure:""};
  let sb=null;
  const toast=t=>{ const e=$("toast"); e.textContent=t; e.classList.add("show"); clearTimeout(e._h); e._h=setTimeout(()=>e.classList.remove("show"),2200); };
  const btn=(l,a,c,x)=>'<button type="button" class="btn'+(c?" "+c:"")+'" data-tt="'+a+'"'+(x||"")+">"+l+"</button>";
  const bad=t=>'<p class="tc-msg bad" role="alert">'+esc(t)+"</p>", day=x=>new Date(x).toLocaleDateString("en-US",{weekday:"short",month:"short",day:"numeric"});
  const words=e=>/another teacher/.test(e.code)?"Another teacher has started this one.":/deleted/.test(e.code)?"The student has deleted this video.":/^(write|add|the reply)/.test(e.code)?e.code.charAt(0).toUpperCase()+e.code.slice(1)+".":V.words(e);
  const draftKey=id=>"lg_tt_draft:"+id, getDraft=id=>{ try{ return JSON.parse(localStorage.getItem(draftKey(id))); }catch(_){ return null; } }, setDraft=(id,d)=>{ try{ d?localStorage.setItem(draftKey(id),JSON.stringify(d)):localStorage.removeItem(draftKey(id)); }catch(_){} };

  function clean(){ if(S.rec){ S.rec.close(); S.rec=null; } if(S.rev){ S.rev.destroy(); S.rev=null; } S.stops.forEach(f=>{ try{ f(); }catch(_){} }); S.stops=[]; if(S.url){ URL.revokeObjectURL(S.url); S.url=""; } }
  function go(v){ clean(); S.view=v; S.run++; S.sure=""; ({signin,code,queue,review,finish,no,sent})[v](); window.scrollTo(0,0); }

  /* ---------- sign in ---------- */
  function signin(){ $("ttOut").hidden=true; box.innerHTML='<form class="card tt-narrow" data-f="mail"><h2>Teacher sign-in</h2><p>Enter your email and we\'ll send you a 6-digit code.</p><label for="ttMail"><b>Email</b></label><input id="ttMail" type="email" autocomplete="email" required value="'+esc(S.email)+'"><button class="btn tc-w">Send my code</button></form>'; }
  function code(){ box.innerHTML='<form class="card tt-narrow" data-f="code"><h2>Enter your code</h2><p>We sent a 6-digit code to <b>'+esc(S.email)+'</b>. It can take a minute, and it may be in your spam folder.</p><label for="ttCode"><b>Code</b></label><input id="ttCode" inputmode="numeric" autocomplete="one-time-code" maxlength="8" required><button class="btn tc-w">Sign in</button>'+btn("Use a different email","signin","ghost tc-w")+"</form>"; $("ttCode").focus(); }
  function no(){ $("ttOut").hidden=true; box.innerHTML='<div class="card tt-narrow"><h2>This page is for teachers</h2><p><b>'+esc(S.me)+"</b> isn't on the teacher list. If you teach for Lean Guitarist, email info@leanguitarist.com.</p>"+btn("Use a different email","out","tc-w")+'<p><a href="./">Go to the app</a></p></div>'; }
  async function submit(e){
    e.preventDefault(); const f=e.target, b=f.querySelector(".btn"), was=b.textContent; if(b.disabled) return; b.disabled=true; b.textContent="One moment..."; const n=S.run;
    try{
      if(f.dataset.f==="mail"){ S.email=$("ttMail").value.trim(); const {error}=await sb.auth.signInWithOtp({email:S.email}); if(error) throw error; if(S.run===n) go("code"); }
      else{ const t=$("ttCode").value.replace(/\s+/g,""); let ok=false, last=null; for(const type of ["email","magiclink"]){ const {data,error}=await sb.auth.verifyOtp({email:S.email,token:t,type}); if(!error&&data&&data.session){ ok=true; break; } last=error; } if(!ok) throw last||new Error("no session"); await start(); }
    }catch(x){ V.log("teacher sign-in",x); if(S.run!==n) return; b.disabled=false; b.textContent=was; toast(f.dataset.f==="mail"?"That didn't send. Wait a minute, then try again.":"That code is wrong or too old. Try again."); }
  }
  async function start(){
    const {data}=await sb.auth.getSession(), u=data&&data.session&&data.session.user; if(!u) return go("signin");
    S.me=u.email||""; let m; try{ m=await V.rpc(sb,"tc_me"); }catch(e){ V.log("teacher start",e); box.innerHTML='<div class="card tt-narrow">'+bad(V.words(e))+btn("Try again","start","tc-w")+"</div>"; return; }
    if(!m||!m.teacher) return go("no"); $("ttOut").hidden=false; go("queue");
  }

  /* ---------- the queue ---------- */
  async function queue(){
    const n=S.run; box.innerHTML='<div class="card"><p role="status">Loading...</p></div>';
    try{ S.rows=await V.rpc(sb,"tc_queue"); }catch(e){ if(S.run!==n) return; V.log("queue",e); box.innerHTML='<div class="card">'+bad(V.words(e))+btn("Try again","queue")+"</div>"; return; }
    if(S.run!==n) return; const todo=S.rows.filter(r=>!r.sent_at), done=S.rows.filter(r=>r.sent_at).reverse();
    const row=r=>'<div class="tt-q"><div><b class="tt-n">'+esc(r.name||"Student")+"</b><small>"+tcTime(r.secs||0)+" long. "+(r.sent_at?"Sent "+day(r.sent_at):(new Date(r.due_at)<new Date()?'<b class="tt-late">Late. Was due ':"<b>Due ")+day(r.due_at)+"</b>")+"</small></div><p>"+esc(r.note||"No note")+"</p>"+btn(r.sent_at?(r.new_replies?r.new_replies+(r.new_replies===1?" reply":" replies"):"Open"):r.status==="reviewing"?"Carry on":"Start review","open",r.sent_at?"ghost":"",' data-id="'+r.id+'"')+"</div>";
    box.innerHTML="<h2>"+(todo.length?todo.length+(todo.length===1?" video":" videos")+" to review":"Nothing to review")+"</h2>"+(todo.length?'<p class="tc-small">The one due first is at the top.</p>'+todo.map(row).join(""):'<p class="tc-small">New videos show up here.</p>')+(done.length?'<h3 class="tt-h3">Sent</h3>'+done.map(row).join(""):"");
  }

  /* ---------- comment on the video ---------- */
  async function open(id){ const n=S.run; try{ const c=await V.rpc(sb,"tc_open",{p_check:id}); if(S.run!==n) return; S.c=c; S.blob=null; S.saved=true; go("review"); }catch(e){ V.log("open",e); if(S.run===n) toast(words(e)); } }
  const back=(a,l)=>'<button type="button" class="tc-back" data-tt="'+a+'">'+l+"</button>";
  async function review(){
    const c=S.c, n=S.run;
    box.innerHTML=back("queue","All videos")+"<h2>"+esc(c.name||"Student")+"'s video</h2><p><b>Wants help with:</b> "+esc(c.note||"No note")+'</p><div id="ttRev"><div class="card"><p role="status">Loading the video...</p></div></div><div class="tt-foot">'+btn("Next: reply and send","finish")+btn("Report a problem","report","ghost")+'<span class="tc-small">Comments save as you go.</span></div><div id="ttRep"></div>';
    const v=document.createElement("video");
    try{ const j=await V.api(sb,{action:"play",check:c.id,which:"video"}), stop=await V.play(v,j.url); if(S.run!==n) return stop(); S.stops.push(stop); }
    catch(e){ if(S.run!==n) return; V.log("play",e); $("ttRev").innerHTML='<div class="card">'+bad(words(e))+btn("Try again","review")+"</div>"; return; }
    S.rev=LGTCReview.mount($("ttRev"),{media:v,pic:v,ratio:Number(c.ratio)||16/9,duration:Number(c.secs)||v.duration,notes:c.notes,me:"teacher",canReply:!!c.sent_at,names:{student:c.name||"Student"},draft:getDraft(c.id),say:toast,onDraft:d=>setDraft(c.id,d),
      save:async x=>{ const id=await V.rpc(sb,"tc_note_save",{p_check:c.id,p_note:x.id||null,p_a:x.a,p_b:x.b,p_text:x.text,p_shapes:x.shapes||[]}); return {id}; },
      remove:id=>V.rpc(sb,"tc_note_remove",{p_note:id}), reply:(id,t)=>V.rpc(sb,"tc_reply",{p_note:id,p_text:t})});
  }
  function report(){ $("ttRep").innerHTML='<form class="card tt-narrow" data-f="report"><h3>Report a problem</h3><p>Use this if someone who looks under 18 is in the video, or it isn\'t a guitar video. The video is hidden at once and deleted a day later. We refund the student.</p><label for="ttWhy"><b>What\'s wrong?</b></label><textarea id="ttWhy" rows="3" maxlength="500" required></textarea><button class="btn">Report and hide it</button></form>'; $("ttWhy").focus(); }

  /* ---------- reply and send ---------- */
  async function finish(){
    const c=S.c, n=S.run; box.innerHTML=back("review","Back to the video")+'<div class="tt-two"><section><h2>Your video reply</h2><p>Optional. Up to 5 minutes. Show the change on your own guitar.</p><div id="ttVid"></div></section><section><h2>Your message to '+esc(c.name||"the student")+'</h2><p>This goes in the email, and stays in the app.</p><textarea id="ttMsg" rows="10" maxlength="4000" aria-label="Your message" placeholder="What went well, and what to practice next">'+esc(c.message)+'</textarea><small id="ttSaved" role="status"></small></section></div><div class="tt-foot">'+btn(c.sent_at?"Send the update":"Send to "+esc(c.name||"the student"),"send")+'<span class="tc-small" id="ttSay" role="status"></span></div>';
    $("ttMsg").oninput=()=>{ c.message=$("ttMsg").value; S.saved=false; $("ttSaved").textContent=""; clearTimeout(S.saveT); S.saveT=setTimeout(()=>saveMsg().catch(()=>{}),900); };
    drawVid(); try{ const x=await V.rpc(sb,"tc_open",{p_check:c.id}); if(S.run!==n) return; c.notes=x.notes; Object.assign(c,{reply:x.reply,reply_secs:x.reply_secs,reply_uploading:x.reply_uploading}); drawVid(); if(x.reply_uploading&&!S.sending&&!S.blob) waitReply(n); }catch(e){ V.log("reload",e); }
  }
  async function saveMsg(){ const c=S.c, t=c.message; clearTimeout(S.saveT); if(S.saved) return; try{ await V.rpc(sb,"tc_message_save",{p_check:c.id,p_text:t}); if(c.message===t){ S.saved=true; const e=$("ttSaved"); if(e) e.textContent="Saved"; } }catch(e){ const x=$("ttSaved"); if(x) x.textContent="Not saved yet. Check your connection."; throw e; } }
  const pick=()=>'<label class="btn ghost">Upload a video<input type="file" accept="video/*" id="ttFile" class="tc-hide"></label>';
  function drawVid(m){
    const e=$("ttVid"), c=S.c; if(!e) return; if($("ttSay")) $("ttSay").textContent=""; if(S.url){ URL.revokeObjectURL(S.url); S.url=""; }
    if(S.sending){ e.innerHTML='<div class="tc-bar"><i id="ttBar"></i></div><p id="ttUp" role="status">Sending your video...</p>'; return; }
    if(S.blob){ S.url=URL.createObjectURL(S.blob); e.innerHTML='<video class="tc-vid" controls playsinline></video>'+(m?bad(m):"")+'<div class="tt-row">'+btn("Use this video","use")+btn("Record again","rec","ghost")+btn("Remove","unpick","ghost")+"</div>"; e.querySelector("video").src=S.url; return; }
    if(c.reply){ e.innerHTML='<div id="ttPlay"><p><b>Ready, '+tcTime(c.reply_secs||0)+'</b></p></div><div class="tt-row">'+btn("Play it","playreply","ghost")+btn("Record again","rec","ghost")+btn(S.sure==="rm"?"Yes, remove it":"Remove","rmreply","ghost")+"</div>"; return; }
    if(c.reply_uploading){ e.innerHTML='<p role="status">Your video is being prepared. This can take a few minutes.</p><div class="tt-row">'+btn("Remove","rmreply","ghost")+"</div>"; return; }
    e.innerHTML=(m?bad(m):"")+'<div class="tt-row">'+(V.canFilm()?btn("Record","rec"):"")+pick()+"</div>";
  }
  function film(){
    if(S.rec) S.rec.close(); S.blob=null; const e=$("ttVid"); let going=false; e.innerHTML='<div class="tc-vid" id="ttCam"><span class="tc-count" id="ttCount" aria-live="assertive"></span></div><p id="ttUp" role="status">Starting the camera...</p><div class="tt-row">'+btn("Start recording","shoot",""," disabled")+btn("Cancel","unpick","ghost")+"</div>";
    const v=document.createElement("video"), b=e.querySelector('[data-tt="shoot"]'), t=x=>{ const u=$("ttUp"); if(u) u.textContent=x; }; v.muted=v.playsInline=v.autoplay=true; v.className="tc-mirror"; $("ttCam").prepend(v);
    const r=S.rec=V.recorder((k,x)=>{ if(S.rec!==r) return;
      if(k==="ready"){ v.srcObject=x; v.play().catch(()=>{}); b.disabled=false; t("Up to 5:00"); } else if(k==="count") $("ttCount").textContent=x;
      else if(k==="rec"){ $("ttCount").textContent=""; b.disabled=false; b.textContent="Stop"; t("Recording "+tcTime(x)); }
      else if(k==="done"){ S.rec=null; S.blob=x.blob; S.secs=x.secs; drawVid(); } else if(k==="error"){ S.rec.close(); S.rec=null; drawVid(V.words(x)); } });
    r.open("user"); b.onclick=ev=>{ ev.stopPropagation(); if(going) return r.stop(); going=true; b.disabled=true; r.start(); };
  }
  async function use(){
    const c=S.c, blob=S.blob; if(!blob||S.sending) return; S.sending=true; drawVid(); const here=()=>S.c===c;
    const share=x=>{ const b=$("ttBar"), t=$("ttUp"); if(b&&here()){ b.style.width=Math.round(x*100)+"%"; t.textContent=Math.round(x*100)+"% sent. Keep this page open."; } };
    try{ const j=await V.api(sb,{action:"reply",check:c.id}); await V.send(blob,j.upload,share); if(here()){ S.blob=null; c.reply=false; c.reply_uploading=true; } S.sending=false; if(here()&&S.view==="finish"){ drawVid(); waitReply(S.run); } }
    catch(e){ S.sending=false; V.log("reply upload",e); if(here()) drawVid(words(e)); }
  }
  async function waitReply(n){ const c=S.c; for(let i=0;i<80;i++){ await V.wait(i<10?3000:8000); if(S.run!==n||S.c!==c) return; let x; try{ x=await V.rpc(sb,"tc_open",{p_check:c.id}); }catch(_){ continue; } if(S.run!==n||S.blob||S.rec) return; if(!x.reply_uploading){ Object.assign(c,{reply:x.reply,reply_secs:x.reply_secs,reply_uploading:false}); return drawVid(x.reply?"":"That video couldn't be used. It may be longer than 5 minutes. Try another one."); } } }
  async function playReply(){ const h=$("ttPlay"), n=S.run, v=document.createElement("video"); v.controls=true; v.className="tc-vid"; h.innerHTML=""; h.appendChild(v); try{ const j=await V.api(sb,{action:"play",check:S.c.id,which:"reply"}), stop=await V.play(v,j.url); if(S.run!==n) return stop(); S.stops.push(stop); v.play().catch(()=>{}); }catch(e){ if(S.run!==n) return; V.log("play reply",e); h.innerHTML=bad(words(e)); } }
  async function send(b){
    const c=S.c, t=$("ttSay"); if(S.sending||S.rec) return void(t.textContent="Finish your video first."); if(S.blob) return void(t.textContent='Tap "Use this video", or remove it, then send.');
    if(!c.message.trim()) return void(t.textContent="Write a message first."); if(c.reply_uploading) return void(t.textContent="Your video is still being prepared."); if(!c.reply&&!(c.notes||[]).length) return void(t.textContent="Add a comment or a video first.");
    b.disabled=true; t.textContent="Sending..."; try{ await saveMsg(); await V.rpc(sb,"tc_send",{p_check:c.id}); setDraft(c.id,null); go("sent"); }catch(e){ V.log("send",e); b.disabled=false; t.textContent=words(e); }
  }
  function sent(){ box.innerHTML='<div class="card tt-narrow"><h2>Sent to '+esc(S.c.name||"the student")+"</h2><p>They can see it in the app now.</p>"+btn("Back to all videos","queue","tc-w")+"</div>"; }

  box.addEventListener("submit",async e=>{
    if(e.target.dataset.f!=="report") return submit(e); e.preventDefault(); const b=e.target.querySelector(".btn"); b.disabled=true;
    try{ await V.rpc(sb,"tc_report",{p_check:S.c.id,p_reason:$("ttWhy").value}); setDraft(S.c.id,null); toast("Reported. The video is hidden."); go("queue"); }catch(x){ V.log("report",x); b.disabled=false; toast(words(x)); }
  });
  box.addEventListener("change",async e=>{ if(e.target.id!=="ttFile") return; const f=e.target.files[0]; if(!f) return; const n=S.run, secs=await V.length(f); if(S.run!==n) return; const no=tcvRefuse({size:f.size,type:f.type,secs}); if(no) return drawVid(no); S.blob=f; drawVid(); });
  box.addEventListener("click",async e=>{
    const t=e.target.closest("[data-tt]"); if(!t||t.disabled) return; const a=t.dataset.tt;
    if(a==="open") return open(t.dataset.id); if(a==="start") return start(); if(a==="out") return out(); if(a==="report") return report();
    if(a==="rec") return film(); if(a==="unpick"){ if(S.rec){ S.rec.close(); S.rec=null; } S.blob=null; return drawVid(); } if(a==="use") return use(); if(a==="playreply") return playReply(); if(a==="send") return send(t);
    if(a==="rmreply"){ if(S.sure!=="rm"){ S.sure="rm"; if(S.c.reply) return drawVid(); } S.sure=""; try{ await V.rpc(sb,"tc_reply_video_remove",{p_check:S.c.id}); S.c.reply=S.c.reply_uploading=false; S.run++; drawVid(); }catch(x){ toast(words(x)); } return; }
    if(["queue","signin","review","finish"].includes(a)){ if(S.sending) return toast("Your video is still sending. Keep this page open."); if(S.view==="finish") try{ await saveMsg(); }catch(_){ return toast("Your message isn't saved yet. Check your connection."); }
      if(a==="review"&&S.view==="finish"){ try{ S.c=await V.rpc(sb,"tc_open",{p_check:S.c.id}); }catch(x){ return toast(words(x)); } } go(a); }
  });
  async function out(){ if(S.sending) return toast("Your video is still sending."); try{ await sb.auth.signOut({scope:"local"}); }catch(_){} S.c=null; S.rows=null; S.email=""; go("signin"); }
  $("ttOut").onclick=out;
  window.addEventListener("beforeunload",e=>{ if(S.sending||S.blob||!S.saved||S.rec) e.preventDefault(); });
  if(!window.supabase||!window.supabase.createClient){ box.innerHTML='<div class="card tt-narrow">'+bad("The page didn't load. Check your connection, then reload it.")+"</div>"; return; }
  sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"implicit"}});
  sb.auth.onAuthStateChange(ev=>{ if(ev==="SIGNED_OUT"&&S.view&&S.view!=="signin"&&S.view!=="code") setTimeout(()=>go("signin"),0); });
  start();
})();
