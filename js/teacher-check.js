/* F11, the video teacher check: the student's screens, tab t-tcheck (docs/005-f11-video-teacher-check.md).
   Film or choose a video of up to 5 minutes, check it, pay, send it, then read the feedback on the video.

   THE OFF SWITCH: TC_ON. While it is false this file adds nothing to the app and calls nothing: every
   "Coming soon" card stays as it is. The database has its own switch (tc_settings.on_sale), so both
   must be on before anyone can send a video. Turning either on needs Cliff's yes.

   The order that protects the student's video: it stays on this device until the n8n job has found the
   payment AND both boxes are ticked AND Send is tapped. It waits in this browser's storage, so paying in
   another tab, a lost signal or a closed app does not lose it.
   Uses js/tc-video.js, js/tc-review.js, and sb, sbUser, accessOk, esc, toast, switchTab, TABS. */
const TC_ON=false;
const TC_CFG={ checkout:"", /* the $47 checkout's address, set when Cliff opens the sale; empty shows "Not open yet" */
  price:"$47", keep:90, help:"info@leanguitarist.com" };

const LGTeacherCheck=(()=>{
  const V=typeof LGTCVideo!=="undefined"?LGTCVideo:null, $=id=>document.getElementById(id), box=()=>$("tcBox");
  const S={who:"",view:"",rows:null,cfg:{},err:"",pend:null,url:"",rec:null,share:0,sending:false,msg:"",paid:null,open:null,rev:null,stops:[],sure:"",timer:0,run:0};
  const on=()=>TC_ON, uid=()=>(typeof sbUser!=="undefined"&&sbUser&&accessOk&&sbUser.id)||"", shown=()=>{ const s=$("t-tcheck"); return !!(s&&s.classList.contains("active")); };
  const day=x=>new Date(x).toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"}), left=x=>Math.max(0,Math.ceil((new Date(x)-Date.now())/864e5));
  const card=h=>'<div class="card">'+h+"</div>", btn=(l,a,c,x)=>'<button type="button" class="btn tc-w'+(c?" "+c:"")+'" data-tc="'+a+'"'+(x||"")+">"+l+"</button>";
  const say=(h,cls)=>'<p class="tc-msg'+(cls?" "+cls:"")+'" role="status">'+esc(h)+"</p>";

  function clean(){ clearTimeout(S.timer); if(S.rec){ S.rec.close(); S.rec=null; } if(S.rev){ S.rev.destroy(); S.rev=null; } S.stops.forEach(f=>{ try{ f(); }catch(_){} }); S.stops=[]; if(S.url){ URL.revokeObjectURL(S.url); S.url=""; } }
  function go(v,o){ clean(); S.view=v; S.msg=""; S.sure=""; S.run++; Object.assign(S,o||{}); draw(); window.scrollTo({top:0,behavior:"instant"}); }

  async function load(quiet){
    const me=uid(); if(!me||!sb) return;
    if(S.who!==me){ clean(); Object.assign(S,{who:me,rows:null,pend:null,paid:null,open:null,view:"",err:"",sending:false}); }
    try{
      const [cfg,rows,pend]=await Promise.all([V.rpc(sb,"tc_me"),V.rpc(sb,"tc_mine"),S.pend||V.kept(me)]);
      if(uid()!==me) return; S.cfg=cfg||{}; S.rows=rows||[]; S.pend=pend; S.err="";
      /* the job has the whole video: the copy kept on this device has done its work */
      if(pend&&pend.check){ const c=S.rows.find(r=>r.id===pend.check); if(c&&c.status!=="uploading"){ await V.drop(me); S.pend=null; } }
    }catch(e){ if(!quiet||!S.rows) S.err=V.words(e); V.log("load",e); }
  }
  async function show(){
    if(!on()||!box()) return;
    if(!uid()){ S.view=""; box().innerHTML=card('<h3>Sign in first</h3><p>A teacher check needs your account, so your feedback has somewhere to go.</p>'); return; }
    if(S.sending||["film","check","send","feedback"].includes(S.view)&&S.who===uid()) return;
    if(!S.rows) box().innerHTML=card('<p role="status">Loading...</p>');
    await load(); if(!shown()) return;
    if(S.pend&&S.pend.blob&&S.pend.url) return go("send"); if(S.pend&&S.pend.blob) return go("check"); go("home");
  }

  /* ---------- screens ---------- */
  function rowHtml(c){
    const mine=c.gone&&!c.sent_at&&c.status!=="reported"; /* deleted by the student before the review */
    const t=mine?"You deleted this video":c.status==="uploading"?(c.error?"We couldn't use that video":"Your video didn't finish sending"):c.status==="reported"?"We couldn't review this video":c.status==="sent"?(c.opened?"Your feedback":"Your feedback is ready"):"Your teacher has your video";
    const p=mine?"Your teacher can't review it. Questions about your payment? "+esc(TC_CFG.help):c.status==="uploading"?(c.error==="too_long"?"It's longer than 5 minutes. Send a shorter one. You won't pay again.":c.error?"It didn't play. Record or choose another one. You won't pay again.":"Choose or record your video again to finish. You won't pay again.")
      :c.status==="reported"?"We'll email you about it and your refund. Questions? "+esc(TC_CFG.help):c.status==="sent"?"Sent "+day(c.sent_at)+(c.gone?". The videos have been deleted.":". Your videos are deleted in "+left(c.delete_after)+" days."):"Sent "+day(c.created_at)+". Your feedback is due by "+day(c.due_at)+". We'll email you.";
    return '<div class="card tc-row"><h3>'+t+"</h3><p>"+p+"</p>"+(c.status==="sent"?btn("See my feedback","open",c.opened?"ghost":"",' data-id="'+c.id+'"'):mine?"":c.status==="uploading"?(V.canFilm()?btn("Record a video","film"):"")+pick("ghost"):c.status==="waiting"||c.status==="reviewing"?delBtn(c):"")+"</div>";
  }
  const delBtn=c=>btn(S.sure===c.id?"Yes, delete it for good":"Delete my video","del","ghost",' data-id="'+c.id+'"')+(S.sure===c.id?'<p class="tc-small">'+(c.status==="sent"?"The videos and drawings go now. Your teacher's written comments stay.":"The teacher won't be able to review it, and your payment isn't returned automatically. Email "+esc(TC_CFG.help)+" about a refund.")+"</p>":"");
  function draw(){
    const b=box(); if(!b) return; const v=S.view;
    if(v==="home"){
      if(S.err&&!S.rows){ b.innerHTML=card(say(S.err,"bad")+btn("Try again","again")); return; }
      const rows=S.rows||[], open=S.cfg.on_sale&&TC_CFG.checkout&&!owed();
      b.innerHTML=rows.map(rowHtml).join("")+'<div class="card"><h3>'+(rows.length?"Send another video":"Send a video of up to 5 minutes")+'</h3><p>A Lean Guitarist teacher watches it and shows you what to work on next.</p><ul class="tc-ul"><li>Comments at the exact moments that matter</li><li>Drawings on the picture, to show you what to change</li><li>A message with what to practice, and sometimes a short video from the teacher</li></ul>'+
        (open?'<p class="tc-price"><b>'+TC_CFG.price+"</b> for one check. Charged in US dollars.</p>"+(V.canFilm()?btn("Record a video","film"):"")+pick(V.canFilm()?"ghost":"")+'<p class="tc-small">You pay after you\'ve checked your video.</p>':'<p class="tc-small">'+(owed()?"Finish sending the one above first.":"Not open yet.")+"</p>")+"</div>"+(S.msg?say(S.msg,"bad"):"");
      return;
    }
    if(v==="film"){
      b.innerHTML='<div class="tc-vid" id="tcCam"><span id="tcCount" class="tc-count" aria-live="assertive"></span></div><div class="card tc-mid"><div class="tc-clock" id="tcClock">0:00</div><p id="tcSay" role="status">Starting the camera...</p>'+btn("Start recording","rec",""," disabled")+btn("Switch camera","flip","ghost",' id="tcFlip" disabled')+btn("Cancel","home","ghost")+'</div><div class="card"><h3>Before you start</h3><ul class="tc-ul"><li>Turn your phone sideways and prop it up.</li><li>Keep both hands and the whole neck in the picture.</li><li>Face a window or a lamp.</li><li>Play one song or exercise.</li></ul></div>';
      return film();
    }
    if(v==="check"){
      const p=S.pend; if(!p||!p.blob) return go("home"); S.url=URL.createObjectURL(p.blob); const again=!!p.check;
      b.innerHTML='<video class="tc-vid" id="tcPrev" controls playsinline preload="metadata"></video>'+card('<label for="tcName"><b>Your first name</b></label><input id="tcName" maxlength="60" autocomplete="given-name" value="'+esc(p.name||"")+'"'+(again?" disabled":"")+'><label for="tcNote"><b>What do you want help with?</b></label><textarea id="tcNote" maxlength="500" rows="3" placeholder="For example: my G to C change slows me down"'+(again?" disabled":"")+">"+esc(p.note||"")+"</textarea>")+
        card('<label class="tc-ck"><input type="checkbox" id="tcAdult"'+(p.adult?" checked":"")+'><span>I\'m 18 or over, and nobody under 18 is in this video.</span></label><label class="tc-ck"><input type="checkbox" id="tcYes"'+(p.yes?" checked":"")+"><span>Send my video to a Lean Guitarist teacher. It's stored privately with our video service, Mux, in the United States, and deleted "+(S.cfg.keep_days||TC_CFG.keep)+" days after my feedback is sent. I can delete it sooner.</span></label>")+
        '<div id="tcPay"></div>'+btn("Choose a different video","home2","ghost")+'<p class="tc-small">Nothing leaves this device until you\'ve paid and tapped Send.</p>';
      $("tcPrev").src=S.url; pay(); if(S.paid===null&&!again) paid(true); return;
    }
    if(v==="send"){
      b.innerHTML='<div class="card"><h3>Sending your video</h3><div class="tc-bar" role="progressbar" aria-label="Sent" aria-valuemin="0" aria-valuemax="100"><i id="tcBar"></i></div><p id="tcSay" role="status"></p><div id="tcSendBtns"></div></div>';
      return send();
    }
    if(v==="feedback") return feedback();
  }
  const pick=c=>'<label class="btn tc-w '+c+'">Upload a video<input type="file" accept="video/*" id="tcFile" class="tc-hide"></label>';
  const note=t=>{ const e=$("tcSay"); if(e) e.textContent=t; };

  function film(){
    let face="user", going=false; const rb=box().querySelector('[data-tc="rec"]'), flip=$("tcFlip"), v=document.createElement("video"); v.muted=true; v.playsInline=true; v.autoplay=true; $("tcCam").prepend(v);
    const r=S.rec=V.recorder((k,x)=>{
      if(S.rec!==r) return;
      if(k==="ready"){ v.srcObject=x; v.classList.toggle("tc-mirror",face==="user"); v.play().catch(()=>{}); rb.disabled=flip.disabled=false; note("Up to 5:00"); }
      else if(k==="count"){ $("tcCount").textContent=x; note("Get ready..."); }
      else if(k==="rec"){ $("tcCount").textContent=""; rb.disabled=false; rb.textContent="Stop"; $("tcClock").textContent=tcTime(x); note("Recording. It stops by itself at 5:00."); }
      else if(k==="done") take(x.blob,x.secs);
      else if(k==="error"){ rb.disabled=flip.disabled=true; box().querySelector(".tc-mid").innerHTML=say(V.words(x),"bad")+btn("Try again","film")+pick("ghost"); }
    });
    r.open(face);
    rb.onclick=()=>{ if(going) return r.stop(); going=true; rb.disabled=true; flip.hidden=true; r.start(); };
    flip.onclick=()=>{ if(going) return; face=face==="user"?"environment":"user"; flip.disabled=rb.disabled=true; r.open(face); };
  }
  async function chosen(f){
    if(!f) return; const n=S.run; toast("Checking your video...");
    const secs=await V.length(f); if(S.run!==n) return;
    const no=tcvRefuse({size:f.size,type:f.type,secs}); if(no){ S.msg=no; if(S.view!=="home") go("home",{}); S.msg=no; draw(); const m=box().querySelector(".tc-msg.bad"); if(m) m.scrollIntoView({block:"center"}); return; }
    take(f,secs);
  }
  async function take(blob,secs){
    const old=S.pend||{}, me=uid(); S.pend={blob,secs,name:old.name||"",note:old.note||"",adult:false,yes:false,check:owed(),url:""};
    go("check"); if(!(await V.keep(me,S.pend))&&S.view==="check") toast("Keep this screen open: there's no room to save your video here");
  }
  /* a paid check still waiting for its video takes the next one, so nobody pays twice */
  const owed=()=>{ const c=(S.rows||[]).find(r=>r.status==="uploading"&&!r.gone); return c?c.id:""; };
  const fill=()=>{ const p=S.pend; if(!p||S.view!=="check") return; p.name=$("tcName").value.trim(); p.note=$("tcNote").value; p.adult=$("tcAdult").checked; p.yes=$("tcYes").checked; };
  function pay(){
    const e=$("tcPay"), p=S.pend; if(!e||!p) return; const ok=p.adult&&p.yes&&(p.name||p.check), off=ok?"":" disabled", mail=(sbUser&&sbUser.email)||"";
    const u=TC_CFG.checkout?TC_CFG.checkout+(TC_CFG.checkout.includes("?")?"&":"?")+"email="+encodeURIComponent(mail):"";
    e.innerHTML=(p.check||S.paid>0?btn("Send my video","send","",off):S.paid===null?say("Checking your account..."):
      (u?btn("Pay "+TC_CFG.price,"pay","",off+' data-url="'+esc(u)+'"')+'<p class="tc-small">Charged in US dollars. Keep <b>'+esc(mail)+"</b> as the email at the checkout, so we can match your payment.</p>"+btn("I've paid","paid","ghost"):'<p class="tc-small">Not open yet.</p>'))+
      (ok?"":'<p class="tc-small">'+(p.check?"Tick both boxes to carry on.":"Add your first name and tick both boxes to carry on.")+'</p>')+(S.msg?say(S.msg,"bad"):"");
  }
  async function paid(quiet){
    const n=S.run; if(!quiet){ S.msg="Checking for your payment..."; pay(); }
    try{ const j=await V.api(sb,{action:"status"}); if(S.run!==n) return; S.paid=j.paid; S.msg=S.paid>0?"":quiet?S.msg:"We haven't seen your payment yet. It can take a minute, then tap \"I've paid\" again. If it still isn't here, email "+TC_CFG.help+"."; if(S.paid>0) S.until=0; }
    catch(e){ if(S.run!==n) return; V.log("status",e); if(S.paid===null) S.paid=0; S.msg=quiet?"":V.words(e); }
    pay(); if(S.until>Date.now()&&!(S.paid>0)){ clearTimeout(S.timer); S.timer=setTimeout(()=>{ if(S.run===n) paid(true); },15000); }
  }

  /* ---------- sending ---------- */
  async function send(){
    const me=uid(), p=S.pend, n=S.run, ac=new AbortController(); if(!p||!p.blob||S.sending) return;
    const live=()=>S.run===n&&uid()===me; S.sending=true; S.stops.push(()=>ac.abort());
    const bar=x=>{ const b=$("tcBar"); if(b&&live()){ b.style.width=Math.round(x*100)+"%"; b.parentNode.setAttribute("aria-valuenow",Math.round(x*100)); note(Math.round(x*100)+"% sent. Keep the app open."); } };
    try{
      note("Getting ready...");
      if(!p.url){
        const j=p.check?await V.api(sb,{action:"again",check:p.check}):await V.api(sb,{action:"start",name:p.name,note:p.note,adult:p.adult===true,send:p.yes===true});
        p.check=j.id; p.url=j.upload; await V.keep(me,p);
      }
      if(!live()) return;
      try{ await V.send(p.blob,p.url,bar,ac.signal); }
      catch(e){ if(e.code!=="expired") throw e; const j=await V.api(sb,{action:"again",check:p.check}); p.url=j.upload; await V.keep(me,p); await V.send(p.blob,p.url,bar,ac.signal); }
      if(!live()) return; note("Sent. Getting it ready for your teacher...");
      for(let i=0;i<60;i++){ await V.wait(i<10?3000:6000); if(!live()) return; await load(true); const c=(S.rows||[]).find(r=>r.id===p.check);
        if(c&&(c.status!=="uploading"||c.error)){ S.sending=false; S.paid=null; if(c.error){ await V.drop(me); S.pend=null; } return go("home"); } }
      note("Your video is in. It's taking longer than usual to get ready, and you can close the app now.");
    }catch(e){
      if(!live()||e.code==="stopped") return; V.log("send",e);
      note(e.code==="not_paid"?"We couldn't find an unused payment on your account. Email "+TC_CFG.help+" and we'll sort it out.":e.code==="has_video"?"Your teacher already has a video for this check.":V.words(e)+" You won't be charged twice.");
      const b=$("tcSendBtns"); if(b) b.innerHTML=btn("Try again","send")+btn("Back","home","ghost");
    }finally{ if(S.run===n) S.sending=false; }
  }

  /* ---------- feedback ---------- */
  async function link(id,which){ return (await V.api(sb,{action:"play",check:id,which})).url; }
  async function feedback(){
    const c=(S.rows||[]).find(r=>r.id===S.open), b=box(), n=S.run; if(!c||!c.sent_at) return go("home");
    b.innerHTML='<button type="button" class="tc-back" data-tc="home">Back</button><h2 class="tc-h">Your feedback</h2>'+(c.message?card("<h3>From "+esc(c.teacher||"your teacher")+'</h3><p class="tc-pre">'+esc(c.message)+"</p>"):"")+
      (c.reply&&!c.gone?'<div class="card"><h3>A video from '+esc(c.teacher||"your teacher")+'</h3><div id="tcReply">'+btn("Play the video","reply")+"</div></div>":"")+'<div id="tcRev">'+(c.gone?"":'<p role="status">Loading your video...</p>')+"</div>"+(c.gone?'<p class="tc-small">The videos have been deleted. Your teacher\'s written comments stay here.</p>':'<div class="card"><p class="tc-small">Your videos are deleted in '+left(c.delete_after)+" days.</p>"+delBtn(c)+"</div>");
    if(!c.opened){ c.opened=true; V.rpc(sb,"tc_opened",{p_check:c.id}).catch(e=>V.log("opened",e)); }
    if(c.gone){ $("tcRev").innerHTML='<h3 class="tc-h3">Comments</h3>'+(c.notes||[]).map(x=>card("<b>"+esc(tcLabel(x))+'</b><p class="tc-pre">'+esc(x.text)+"</p>")).join(""); return; }
    const v=document.createElement("video");
    try{ const stop=await V.play(v,await link(c.id,"video")); if(S.run!==n) return stop(); S.stops.push(stop); }
    catch(e){ if(S.run!==n) return; V.log("play",e); $("tcRev").innerHTML=card(say(V.words(e),"bad")+btn("Try again","open","",' data-id="'+c.id+'"')); return; }
    S.rev=LGTCReview.mount($("tcRev"),{media:v,pic:v,ratio:Number(c.ratio)||16/9,duration:Number(c.secs)||v.duration,notes:c.notes||[],me:"student",canReply:!!S.cfg.replies,names:{teacher:c.teacher||"Teacher"},say:toast,
      done:(id,x)=>V.rpc(sb,"tc_note_done",{p_note:id,p_on:x}).then(()=>{ const k=c.notes.find(y=>y.id===id); if(k) k.done=x; }), reply:(id,t)=>V.rpc(sb,"tc_reply",{p_note:id,p_text:t})});
  }
  async function reply(){
    const c=(S.rows||[]).find(r=>r.id===S.open), h=$("tcReply"), n=S.run; if(!c||!h) return; if(S.rev) S.rev.pause();
    const v=document.createElement("video"); v.controls=true; v.className="tc-vid"; h.innerHTML=""; h.appendChild(v);
    try{ const stop=await V.play(v,await link(c.id,"reply")); if(S.run!==n) return stop(); S.stops.push(stop); v.play().catch(()=>{}); }
    catch(e){ if(S.run!==n) return; V.log("play reply",e); h.innerHTML=say(V.words(e),"bad")+btn("Try again","reply"); }
  }
  async function del(id){
    if(S.sure!==id){ S.sure=id; const y=window.scrollY; if(S.view==="feedback"){ const b=box().querySelector('[data-tc="del"]'); if(b) b.parentNode.innerHTML=delBtn((S.rows||[]).find(r=>r.id===id)); } else draw(); window.scrollTo(0,y); return; }
    try{ await V.rpc(sb,"tc_delete_video",{p_check:id}); toast("Your video is deleted"); await load(true); go(S.view); }catch(e){ V.log("delete",e); toast("That didn't work. Try again."); }
  }

  function click(e){
    const t=e.target.closest("[data-tc]"); if(!t||t.disabled) return; const a=t.dataset.tc, id=t.dataset.id;
    if(a==="film"||a==="send"){ if(a==="send"){ fill(); if(S.pend&&!S.pend.check&&!(S.pend.adult&&S.pend.yes&&S.pend.name)) return pay(); V.keep(uid(),S.pend); } go(a); }
    else if(a==="home") go("home",{sending:false}); else if(a==="again") show();
    else if(a==="home2"){ fill(); const p=S.pend; V.drop(uid()); S.pend=p&&{name:p.name,note:p.note}; go("home"); }
    else if(a==="open") go("feedback",{open:id}); else if(a==="reply") reply(); else if(a==="del") del(id);
    else if(a==="paid") paid(false);
    else if(a==="pay"){ fill(); V.keep(uid(),S.pend); window.open(t.dataset.url,"_blank","noopener"); S.until=Date.now()+600000; S.msg="Finish paying in the new tab, then come back here."; pay(); clearTimeout(S.timer); const n=S.run; S.timer=setTimeout(()=>{ if(S.run===n) paid(true); },15000); }
  }

  /* the Home card: only while there is something to say */
  function homeHtml(){
    if(!on()||!uid()||S.who!==uid()) return ""; const c=(S.rows||[]).find(r=>r.status==="sent"&&!r.opened)||(S.rows||[]).find(r=>!r.gone&&(r.status==="waiting"||r.status==="reviewing"||r.status==="uploading")); if(!c) return "";
    return '<button type="button" class="card tc-home" onclick="switchTab(\'tcheck\')"><b>'+(c.status==="sent"?"Your teacher check is ready":c.status==="uploading"?"Finish sending your video":"Your teacher has your video")+"</b><small>"+(c.status==="sent"?"See your feedback":c.status==="uploading"?"Your teacher is waiting for it":"Due by "+day(c.due_at))+"</small></button>";
  }
  /* what every "Coming soon" card shows once this is on; "" leaves the card as it is */
  const button=()=>on()?'<button type="button" class="btn tc-w" onclick="switchTab(\'tcheck\')">Send a video</button>':"";

  if(on()&&typeof document!=="undefined"&&V){
    TABS.push({id:"tcheck",label:"Teacher check",parent:"tools",desc:"Send a video, get a teacher's feedback",icon:'<path d="M4 6h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm14.5 4.2L22 8v8l-3.5-2.2z"/>'});
    const sec=$("t-tcheck"), b=box();
    b.addEventListener("click",click); b.addEventListener("change",e=>{ if(e.target.id==="tcFile"){ chosen(e.target.files[0]); e.target.value=""; } else if(S.view==="check"){ fill(); pay(); } });
    b.addEventListener("input",e=>{ if(e.target.id==="tcName"){ const had=!!(S.pend&&S.pend.name); fill(); if(had!==!!S.pend.name) pay(); } });
    new MutationObserver(()=>{ if(shown()) show(); else if(!S.sending){ if(S.view==="check") fill(); clean(); S.view=""; } }).observe(sec,{attributes:true,attributeFilter:["class"]});
    document.addEventListener("visibilitychange",()=>{ if(!document.hidden&&shown()&&S.view==="check"&&S.until>Date.now()) paid(true); });
    /* once signed in: is there feedback to open? And the emails' address, #teacher-check, opens this tab */
    let tries=0, want=location.hash==="#teacher-check"; const jump=()=>{ want=false; history.replaceState(null,"",location.pathname+location.search); switchTab("tcheck"); };
    window.addEventListener("hashchange",()=>{ if(location.hash!=="#teacher-check") return; if(uid()) jump(); else want=true; });
    const first=()=>{ if(uid()){ if(want) return jump(); load(true).then(()=>{ const h=$("t-home"); if(h&&h.classList.contains("active")&&homeHtml()&&typeof renderHome==="function") renderHome(); }); } else if(++tries<900) setTimeout(first,2000); }; setTimeout(first,1500);
  }
  return {on,show,button,homeHtml};
})();
