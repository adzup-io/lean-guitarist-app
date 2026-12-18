/* F16: the encouragement email switch (docs/001-app-next-version-prd.md, sections 4 and 5d).
   Encouragement emails are on to start for every signed-in player. This file adds the off
   switch: a button on the account screen opens one screen with one switch, saved to the
   player's own row in public.player_settings (column encouragement_emails, made by F14's
   SQL; docs/sql/009-f16-encouragement-emails.sql lets the app write it). The n8n job
   "LEA112 | App - encouragement emails" (tools/n8n/f16-encouragement-emails.workflow.json)
   reads the column before every send, and the email's unsubscribe link sets it to false.

   EN_CFG.live stays false until SQL 009 has been run on the live database and the job is
   switched on: while it is false the button does not show, so nothing here can fail for a
   player. Switch-on is one edit (live:true), made in its own pull request.

   This file changes no other file's code. It adds its button to the account screen by
   wrapping showSignin (js/account.js), so account.js itself is not edited.
   tests/f16-rules.test.js checks the rules here. Loaded after account.js and reminders.js
   (uses sb, sbUser, accessOk, showSignin, closeSignin, siBtn, toast, opsErr, opsCost). */

const EN_CFG={live:false};
const EN_DEFAULT_ON=true;      /* PRD 5d: on for every signed-in player, with an off switch */

/* ============ THE RULES (pure: no page, no storage) ============ */
/* What the switch shows for a settings row: on unless the row says false. A missing row,
   a missing column or anything that is not exactly false reads as on. */
function enIsOn(row){ return !(row && row.encouragement_emails===false); }
/* The row the app saves: only its own column, so the weekly goal and points (F14) and the
   board settings (F15) in the same row are never overwritten. */
function enRow(uid,on){ return {user_id:uid, encouragement_emails:!!on}; }
/* The device's time zone, so the emails go at 6pm where the player is. "" when the device gives none. */
function enZone(){
  try{ const z=Intl.DateTimeFormat().resolvedOptions().timeZone; if(z && String(z).length<=64) return String(z); }catch(_){}
  return "";
}
/* Save the zone only when there is one and it is not the one already saved for this player. */
function enZoneRow(uid,zone,saved){ return uid && zone && saved!==uid+"|"+zone ? {user_id:uid, time_zone:zone} : null; }
/* The words on the screen, in one place so the test and the legal check read the same text. */
const EN_TEXT={
  button:"Encouragement emails",
  kicker:"Emails from your teacher",
  title:"Encouragement emails",
  label:"Send me encouragement emails",
  about:"A short email when you earn a milestone, meet your weekly goal, have your best week or come back after a break, plus a Monday summary of the week before. At most 1 of these a day and 2 a week.",
  off:"Switch this off and they stop. Practice reminders have their own switch, under \"Practice reminder by email\".",
  savedOn:"Saved. Encouragement emails are on",
  savedOff:"Saved. Encouragement emails are off",
  failed:"Couldn't save. Please try again",
  changed:"This was changed since you opened it. Check it and save again",
  loadFailed:"We couldn't load this setting just now. Please check your connection and try again."
};

if(typeof module!=="undefined" && module.exports){
  module.exports={EN_CFG,EN_DEFAULT_ON,EN_TEXT,enIsOn,enRow,enZone,enZoneRow};
}

/* ============ THE SCREEN ============ */
let enState=null, enSaving=false, enLoadedFor="", enScreen=0;
function enSignedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
/* Still the same signed-in buyer as when a request started? (a sign-out in another tab, or access lost, while it was on its way) */
function enSame(uid){ return enSignedIn() && sbUser.id===uid; }
function enEsc(t){ return String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"); }

async function enOpen(){
  if(!enSignedIn()){ toast("Sign in to change your emails"); showSignin("signin"); return; }
  enState=null; enSaving=false; const screen=++enScreen; enRender(true);
  const uid=sbUser.id;
  try{
    if(typeof opsCost==="function") opsCost("encouragement emails: load");
    const r=await sb.from("player_settings").select("encouragement_emails").eq("user_id",uid).maybeSingle();
    if(r.error) throw r.error;
    if(screen!==enScreen) return;
    if(!enSame(uid)){ closeSignin(); return; }
    enLoadedFor=uid;
    const on=enIsOn(r.data);
    enState={on:on, saved:on};
  }catch(e){
    if(typeof opsErr==="function") opsErr("encouragement emails: load",e);
    if(screen!==enScreen) return;
    if(!enSame(uid)){ closeSignin(); return; }   /* signed out or changed while loading: the sign-in gate decides what shows */
    enState={error:true};
  }
  enRender();
}
function enRender(loading){
  const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b) return;
  g.dataset.screen="encourage";
  let h='<div class="k">'+enEsc(EN_TEXT.kicker)+'</div><h2 class="gateh" id="siTitle">'+enEsc(EN_TEXT.title)+'</h2>';
  if(loading){
    h+='<p class="gatep">Loading your setting...</p>'+siBtn("Back to the app","enBack()","ghost");
  } else if(!enState||enState.error){
    h+='<p class="gatep">'+enEsc(EN_TEXT.loadFailed)+'</p>'+
       siBtn("Try again","enOpen()")+siBtn("Back to the app","enBack()","ghost");
  } else {
    const dis=enSaving?" disabled":"";
    h+='<div class="rmrow"><span id="enLbl">'+enEsc(EN_TEXT.label)+'</span>'+
       '<button type="button" class="rmsw" role="switch" id="enSw" aria-checked="'+enState.on+'" aria-labelledby="enLbl" onclick="enToggle()"'+dis+'></button></div>'+
       '<p class="sismall">'+enEsc(EN_TEXT.about)+'</p>'+
       '<p class="sismall">'+enEsc(EN_TEXT.off)+'</p>'+
       '<p class="sismall">Sent to <b>'+enEsc(String((typeof sbUser!=="undefined"&&sbUser&&sbUser.email)||""))+'</b>.</p>'+
       siBtn(enSaving?"Saving...":"Save","enSave()","","enSaveBtn")+
       siBtn("Back to the app","enBack()","ghost");
  }
  b.innerHTML=h;
  g.style.display="flex";
  const sv=document.getElementById("enSaveBtn"); if(sv&&enSaving) sv.disabled=true;
}
/* Leaving the screen: a load or save still on its way is ignored when it lands. */
function enBack(){ enScreen++; enSaving=false; closeSignin(); }
/* The switch is changed in place, not redrawn, so a keyboard or screen-reader user keeps their place on it. */
function enToggle(){
  if(!enState||enState.error||enSaving) return;
  enState.on=!enState.on;
  const sw=document.getElementById("enSw");
  if(sw) sw.setAttribute("aria-checked",String(enState.on)); else enRender();
}
async function enSave(){
  if(!enState||enState.error||enSaving) return;
  if(!enSignedIn()||sbUser.id!==enLoadedFor){ toast("Please sign in again"); showSignin("signin"); return; }
  const screen=enScreen, row=enRow(sbUser.id,enState.on);
  enSaving=true; enRender();
  try{
    /* Read what the account holds now. If it changed somewhere else since this screen opened
       (the unsubscribe link in an email, another device), show that and write nothing: a stale
       screen must never switch the emails back on. An untouched switch is never written. */
    const cur=await sb.from("player_settings").select("encouragement_emails").eq("user_id",row.user_id).maybeSingle();
    if(cur.error) throw cur.error;
    const now=enIsOn(cur.data);
    if(now!==enState.saved){
      enSaving=false;
      if(screen!==enScreen) return;
      if(!enSame(row.user_id)){ closeSignin(); return; }
      enState={on:now, saved:now}; enRender(); toast(EN_TEXT.changed); return;
    }
    if(row.encouragement_emails!==now){
      if(typeof opsCost==="function") opsCost("encouragement emails: save");
      const {error}=await sb.from("player_settings").upsert(row,{onConflict:"user_id"});
      if(error) throw error;
    }
    enSaving=false;
    if(screen!==enScreen) return;
    if(!enSame(row.user_id)){ closeSignin(); return; }
    enState.saved=row.encouragement_emails;
    closeSignin();
    toast(row.encouragement_emails?EN_TEXT.savedOn:EN_TEXT.savedOff);
  }catch(e){
    enSaving=false;
    if(typeof opsErr==="function") opsErr("encouragement emails: save",e);
    if(screen!==enScreen) return;
    if(!enSame(row.user_id)){ closeSignin(); return; }
    enRender();
    toast(EN_TEXT.failed);
  }
}

/* ============ THE PLAYER'S TIME ZONE ============ */
/* Saved once per player and zone (and again if the device moves to another zone), in the
   player's own settings row, only while EN_CFG.live is true. A failure is logged and tried
   again the next time the app opens; it never shows the player anything. */
const EN_ZONE_KEY="lg_en_zone";
let enZoneSeen="";   /* this page load: the player and zone the account is known to hold */
async function enSaveZone(){
  if(!EN_CFG.live||!enSignedIn()) return;
  const uid=sbUser.id, zone=enZone(); if(!zone||enZoneSeen===uid+"|"+zone) return;
  try{
    /* Compared with what the account holds now, never with what this device last wrote:
       another device may have saved a different zone since (a player back from a trip). */
    const got=await sb.from("player_settings").select("time_zone").eq("user_id",uid).maybeSingle();
    if(got.error) throw got.error;
    const row=enZoneRow(uid,zone,uid+"|"+((got.data&&got.data.time_zone)||""));
    if(row){
      if(typeof opsCost==="function") opsCost("encouragement emails: time zone");
      const {error}=await sb.from("player_settings").upsert(row,{onConflict:"user_id"});
      if(error) throw error;
    }
    enZoneSeen=uid+"|"+zone;
    try{ localStorage.setItem(EN_ZONE_KEY,enZoneSeen); }catch(_){}
  }catch(e){ if(typeof opsErr==="function") opsErr("encouragement emails: time zone",e); }
}

/* ============ THE BUTTON ON THE ACCOUNT SCREEN ============ */
/* Added after account.js has drawn its screen, just above "Sign out". Only while
   EN_CFG.live is true and the player is signed in. */
function enAddButton(){
  if(!EN_CFG.live||!enSignedIn()) return;
  const g=document.getElementById("loginGate"), b=document.getElementById("siBody");
  if(!g||!b||g.dataset.screen!=="account"||document.getElementById("enOpenBtn")) return;
  const t=document.createElement("template");
  t.innerHTML=siBtn(EN_TEXT.button,"enOpen()","ghost","enOpenBtn");
  const btn=t.content.firstChild; if(!btn) return;
  const out=Array.prototype.filter.call(b.querySelectorAll("button"),x=>(x.getAttribute("onclick")||"")==="signOut()")[0];
  if(out) b.insertBefore(btn,out); else b.appendChild(btn);
}
if(typeof window!=="undefined" && typeof showSignin==="function"){
  const enShow=showSignin;
  showSignin=function(screen,info){ const r=enShow(screen,info); try{ if(screen==="account") enAddButton(); }catch(_){} return r; };
  /* the zone is saved once the sign-in and buyer check have settled; tried a few times, then left for the next visit */
  let enTries=0; const enTick=setInterval(()=>{ if(!EN_CFG.live||++enTries>20){ clearInterval(enTick); return; } if(enSignedIn()){ clearInterval(enTick); enSaveZone(); } },1500);
}
