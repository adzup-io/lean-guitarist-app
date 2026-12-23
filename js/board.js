/* F15: the weekly practice board (docs/001-app-next-version-prd.md, section 5d, "Weekly board").
   Opt-in: "Join the weekly board" is off to start. A player who joins is ranked by practice
   minutes this week (Monday to Sunday in their own time zone, at most 2 hours a day counted),
   then by days practised, and shows under the name they pick: first name only (the default),
   first name and initial, or a nickname checked against a word list. The board shows the top 20
   and the player's own place. Leaving takes the player off at once.
   The board is worked out in the database (docs/sql/010-f15-weekly-board.sql): the app calls
   public.practice_board(), which returns only each joined player's chosen name, minutes and
   days. The settings are the board fields of public.player_settings (F14's table).
   tests/f15-rules.test.js checks the rules here; tests/sql/f15-board.test.mjs the database.
   Loaded after milestones.js, before home.js. */

/* ============ THE RULES (pure: no page, no storage) ============ */
const BD_TOP=20, BD_DAY_CAP_MIN=120;
/* The word list, kept in step with public.board_name_ok() in docs/sql/010-f15-weekly-board.sql
   (the test checks they match). any: refused wherever it appears, once spaces are taken out and
   look-alike digits read as letters; word: refused only as a whole word (it sits inside
   ordinary words); name: refused as a whole name, so nobody passes as staff; real: first names
   that hold an 'any' word (Harshit, Nazir), taken out before that check; alone: first names that
   are a 'word' entry, fine only when they are the whole name (Dick). */
const BD_BLOCK={
  any:['fuck','fuk','fck','shit','cunt','nigg','nigga','faggot','fagot','wank','twat','bitch',
    'whore','slut','bastard','bollock','arsehole','asshole','motherf','cocksuck','dickhead','pussy','penis',
    'vagina','dildo','porn','nazi','hitler','retard','spastic','kkk','jizz','boob','blowjob','handjob',
    'horny','sexy','paedo','incest','killyourself'],
  word:['ass','anal','cum','tits','pedo','kys','rapist','arse','dick','cock','fag','sex','rape','nob','knob','hoe','ho','poo','piss',
    'crap','damn','hell','tit','prick','slag','skank','spaz','coon','gook','chink','kike','wog','dyke','tranny',
    'homo','queer','negro','jap','paki','asses','arses','dicks','cocks','pricks','fags','turd','wogs'],
  name:['admin','administrator','moderator','mod','staff','support','official','leanguitarist',
    'lean guitarist','joakim','joakim groesvik','groesvik','teacher','coach','owner','system','anonymous'],
  real:['akshit','akshita','akshith','akshitha','amporn','arshit','dikshit','dikshita','dikshith',
    'fuki','fukiko','fukue','fukuko','fukumi','harshit','harshita','harshith','harshitha',
    'ignazia','ignazio','inazio','ishit','ishita','ishitha','jiraporn','kanyaporn','kshitij',
    'kshitiz','lakshit','lakshita','lakshith','lakshitha','mahboob','mahbooba','mehboob',
    'mehbooba','nattaporn','nazia','nazif','nazih','naziha','nazik','nazim','nazima',
    'nazimuddin','nazir','nazira','nazirah','naziruddin','nazish','nishit','nishita','nishith',
    'nishitha','parikshit','patcharaporn','piyaporn','pornchai','pornpan','pornsak','pornsiri',
    'pornthip','porntida','porntip','rakshit','rakshita','rakshith','rakshitha','ratchaporn',
    'sasiporn','siriporn','somporn','supaporn','suporn','suwaporn','thanaporn','toshitaka',
    'toshito','umaporn','wannaporn','wanporn','wilaiporn','yoshitada','yoshitaka','yoshiteru',
    'yoshito','yoshitomo','yoshitsugu'],
  alone:['dick','ho']
};
const BD_REAL_RE=new RegExp("(^|[ '-])("+BD_BLOCK.real.join("|")+")(?=$|[ '-])","g");
const BD_NICK_RE=/^[A-Za-z0-9À-ÖØ-öø-ÿĀ-ž ]{2,20}$/;
const BD_FIRST_RE=/^[A-Za-zÀ-ÖØ-öø-ÿĀ-ž' -]{2,20}$/;
const BD_LEET={"0":"o","1":"i","3":"e","4":"a","5":"s","7":"t","8":"b","@":"a","$":"s","!":"i"};

/* accented letters, read as plain ones for the word list (the database has the same two lines) */
const BD_FOLD_FROM="ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİıĲĳĴĵĶķĸĹĺĻļĽľĿŀŁłŃńŅņŇňŉŊŋŌōŎŏŐőŒœŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽž";
const BD_FOLD_TO="aaaaaaaceeeeiiiidnoooooouuuuytsaaaaaaaceeeeiiiidnoooooouuuuytyaaaaaaccccccccddddeeeeeeeeeegggggggghhhhiiiiiiiiiiiijjkkkllllllllllnnnnnnnnnoooooooorrrrrrssssssssttttttuuuuuuuuuuuuwwyyyzzzzzz";

function bdTidy(s){ return String(s==null?"":s).trim().replace(/\s+/g," "); }
/* true when the name is not on the word list (the same test as public.board_name_ok) */
function bdNameOk(s){
  const t=bdTidy(s).replace(/[À-ž]/g,c=>{ const i=BD_FOLD_FROM.indexOf(c); return i<0?c:BD_FOLD_TO[i]; }).toLowerCase().replace(/[0134578@$!]/g,c=>BD_LEET[c]);
  if(!t) return true;
  if(BD_BLOCK.alone.indexOf(t)>=0) return true;
  const sq=t.replace(/[ '-]/g,""), words=t.split(" "), parts=t.split(/[ '-]/);
  const rest=t.replace(BD_REAL_RE,"$1").replace(/[ '-]/g,""), once=rest.replace(/(.)\1+/g,"$1");
  const bare=rest.replace(/[aeiouy]/g,"");
  if(BD_BLOCK.any.some(w=>rest.indexOf(w)>=0 || (!/(.)\1/.test(w) && once.indexOf(w)>=0) || (w==="fck" && bare.indexOf(w)>=0))) return false;
  if(BD_BLOCK.word.some(w=>(w==="ho"?words:parts).indexOf(w)>=0 || w===sq)) return false;   /* Ho-Jin is a name */
  if(BD_BLOCK.name.some(w=>w===t || w.replace(/ /g,"")===sq)) return false;
  return true;
}
/* "" when fine, otherwise what is wrong, in words for the player */
function bdNickProblem(s){
  const t=bdTidy(s);
  if(!t) return "Type a nickname.";
  if(t.length<2||t.length>20) return "A nickname is 2 to 20 characters.";
  if(!BD_NICK_RE.test(t)) return "Use only letters, numbers and spaces.";
  if(!bdNameOk(t)) return "That nickname can't be used. Please choose another.";
  return "";
}
function bdFirstProblem(s){
  const t=bdTidy(s);
  if(!t) return "Type your first name.";
  if(t.length<2||t.length>20) return "A first name is 2 to 20 letters.";
  if(!BD_FIRST_RE.test(t)) return "Use only letters, spaces, hyphens or apostrophes.";
  if(!bdNameOk(t)) return "That name can't be used. Please choose a nickname instead.";
  return "";
}
function bdInitial(s){ const t=bdTidy(s).toUpperCase(); return /^[A-Z]$/.test(t)?t:""; }
/* The first name on record (public.access.first_name), as the board shows it: the first word,
   capital first letter, at most 20 characters (the database does the same with initcap). */
function bdRecordFirst(s){
  const w=bdTidy(s).split(" ")[0]||"";
  /* only a word that reads as a name, as the database checks: never an email or anything else */
  if(!/^[A-Za-zÀ-ÖØ-öø-ÿĀ-ž'-]{2,20}$/.test(w) || !bdNameOk(w)) return "";
  return w.toLowerCase().replace(/(^|[^A-Za-zÀ-ÖØ-öø-ÿĀ-ž])([a-zà-öø-ÿā-ž])/g,(m,a,b)=>a+b.toUpperCase()).slice(0,20);
}
/* The name the board will show. p: {style:"first"|"initial"|"nickname", record (first name on
   record), first (typed first name), initial, nick}. "" when there is no name to show. */
function bdShownName(p){
  p=p||{};
  if(p.style==="nickname") return bdTidy(p.nick);
  const first=bdRecordFirst(p.record)||bdTidy(p.first);
  if(!first) return "";
  const i=bdInitial(p.initial);
  return p.style==="initial"&&i?first+" "+i+".":first;
}
/* What must be fixed before joining, or "" when the choice can be saved. */
function bdJoinProblem(p){
  p=p||{};
  if(p.style==="nickname") return bdNickProblem(p.nick);
  if(!bdRecordFirst(p.record)){ const f=bdFirstProblem(p.first); if(f) return f; }
  if(p.style==="initial" && !bdInitial(p.initial)) return "Type the one letter to show after your first name.";
  return "";
}
/* The rows to draw: the top 20, then the player's own row (with a gap) when lower down. */
function bdRowsToShow(rows){
  rows=(rows||[]).slice();
  const top=rows.slice(0,BD_TOP), mine=rows.slice(BD_TOP).find(r=>r&&r.me);
  return {top, mine:mine||null};
}

if(typeof module!=="undefined" && module.exports){
  module.exports={BD_BLOCK,BD_FOLD_FROM,BD_FOLD_TO,BD_TOP,BD_DAY_CAP_MIN,bdTidy,bdNameOk,bdNickProblem,bdFirstProblem,bdInitial,bdRecordFirst,bdShownName,bdJoinProblem,bdRowsToShow};
}

/* ============ ON THIS DEVICE ============ */
/* "lg_bd:<account id>" keeps this player's board choice, so the card shows straight away:
   {on, style, nick, first, initial}. The account's row (public.player_settings) is the master. */
const BD_KEY="lg_bd:";
function bdStore(){ return (typeof LS!=="undefined") ? LS : {get:(k,d)=>d,set:()=>{}}; }
function bdSignedIn(){ return !!(typeof sb!=="undefined" && sb && typeof sbUser!=="undefined" && sbUser && typeof accessOk!=="undefined" && accessOk); }
function bdErr(task,e){ try{ if(window.LGOps) LGOps.logError(task,e); }catch(_){} }
function bdCost(task,n){ try{ if(window.LGOps) LGOps.logCost(task,"supabase:call",n||1); }catch(_){} }
function bdMissing(e){ const c=String((e&&e.code)||""); return c==="42P01"||c==="42703"||c==="PGRST202"||c==="PGRST204"||c==="PGRST205"||c==="42883"||/does not exist|schema cache|Could not find/i.test(String((e&&e.message)||"")); }
function bdZone(){ try{ return Intl.DateTimeFormat().resolvedOptions().timeZone||null; }catch(_){ return null; } }
function bdMine(uid){
  const o=bdStore().get(BD_KEY+uid,null)||{};
  return {on:!!o.on, style:["first","initial","nickname"].indexOf(o.style)>=0?o.style:"first", nick:o.nick||"", first:o.first||"", initial:o.initial||""};
}
function bdKeep(uid,o){ bdStore().set(BD_KEY+uid,{on:!!o.on, style:o.style, nick:o.nick||"", first:o.first||"", initial:o.initial||""}); }

/* ============ READING ============ */
/* bd.who: the account the rest belongs to. board: the rows from practice_board(); at: when read. */
/* seq: every read takes the next number, and only the newest read's answer is used, so a read
   that set off before a save can never put back what the save changed. p: the newest read. */
/* settingsAt: when the account's board choice was last read. Every forced read (opening the
   settings, coming back to the app, after a save) reads it again, so this device never works from
   an old copy of a choice made on another device. */
let bd={who:"", record:null, settingsRead:false, settingsAt:0, board:null, at:0, loading:false, failed:false, off:false, seq:0, p:null};
function bdReset(uid){ bd={who:uid, record:null, settingsRead:false, settingsAt:0, board:null, at:0, loading:false, failed:false, off:false, seq:bd.seq+1, p:null}; }
function bdLoad(force){
  if(!bdSignedIn()) return Promise.resolve();
  const uid=sbUser.id;
  if(bd.who!==uid) bdReset(uid);
  if(bd.loading && !force) return bd.p;
  if(!force && bd.board && Date.now()-bd.at<60000) return Promise.resolve();
  const my=++bd.seq;
  bd.p=bdRead(uid,my,!!force||!bd.settingsRead);
  return bd.p;
}
async function bdRead(uid,my,withSettings){
  bd.loading=true; bd.failed=false; bdRender();
  try{
    const jobs=[sb.rpc("practice_board")];
    if(withSettings){
      jobs.push(sb.from("player_settings").select("on_board,board_name_style,nickname,board_first,board_initial").eq("user_id",uid).maybeSingle());
      jobs.push(sb.from("access").select("first_name").eq("email",String(sbUser.email||"").trim().toLowerCase()).maybeSingle());
    }
    bdCost("board: read",jobs.length);
    const [b,s,a]=await Promise.all(jobs);
    if(my!==bd.seq||!bdSignedIn()||sbUser.id!==uid) return;
    if(b.error) throw b.error;
    bd.board=Array.isArray(b.data)?b.data:[]; bd.at=Date.now(); bd.off=false;
    if(s){
      if(s.error) throw s.error;
      if(a && a.error) throw a.error;
      /* the account's row is the master: this device's copy becomes exactly what it says, and no
         row at all means off the board */
      const d=s.data||{};
      bdKeep(uid,{on:!!d.on_board, style:d.board_name_style||"first", nick:d.nickname||"", first:d.board_first||"", initial:d.board_initial||""});
      bd.record=(a&&a.data&&a.data.first_name)?String(a.data.first_name):"";
      bd.settingsRead=true; bd.settingsAt=Date.now();
    }
  }catch(e){
    if(my!==bd.seq) return;
    if(bdMissing(e)) bd.off=true; /* the SQL has not been run yet: the board is not switched on */
    else{ bd.failed=true; bdErr("board: read",e); }
  }finally{
    if(my===bd.seq){ bd.loading=false; bdRender(); if(bdSettingsOpen() && !bdDraft.ready) bdSettingsArrived(uid); }
  }
}

/* ============ PROGRESS: THE BOARD ============ */
function bdIsReady(){ const t=document.getElementById("t-ready"); return !!(t && t.classList.contains("active")); }
/* Called after Home and Progress are drawn (js/home.js). Reads the board when Progress is open. */
function bdAfterRender(){
  try{
    bdRender();
    if(bdSignedIn() && bdIsReady()) bdLoad(false);
  }catch(e){ bdErr("board: draw",e); }
}
function bdMinutes(n){ return n+" min"; }
function bdRowHtml(r){
  return '<li class="bd-row'+(r.me?' me':'')+'"><span class="bd-pl">'+esc(String(r.place))+'</span>'+
    '<span class="bd-nm">'+esc(String(r.name||""))+(r.me?' <i>you</i>':'')+'</span>'+
    '<span class="bd-mn">'+esc(bdMinutes(Number(r.minutes)||0))+'</span>'+
    '<span class="bd-dy">'+esc(String(Number(r.days)||0))+' day'+(Number(r.days)===1?'':'s')+'</span></li>';
}
function bdRender(){
  const ready=document.getElementById("t-ready"); if(!ready) return;
  let box=document.getElementById("bdBox");
  if(!box){
    box=document.createElement("div"); box.id="bdBox";
    const ms=document.getElementById("msBox"), f3=document.getElementById("f3Progress"), v=document.getElementById("verdict");
    const after=ms||f3; ready.insertBefore(box, after&&after.nextSibling?after.nextSibling:v);
  }
  let h='<div class="card bd-card" id="bdCard"><div class="bd-head"><b>Weekly practice board</b><span>Monday to Sunday</span></div>';
  if(!bdSignedIn()){
    h+='<p class="hm-note">Sign in to see the weekly board.</p></div>';
    box.innerHTML=h; return;
  }
  const uid=sbUser.id, mine=bdMine(uid), joined=mine.on && bd.who===uid;
  if(bd.who===uid && bd.off){
    h+='<p class="hm-note">The weekly board is not open yet. Check back soon.</p></div>';
    box.innerHTML=h; return;
  }
  if(bd.who!==uid || (!bd.board && !bd.failed)){
    h+='<p class="hm-note">Loading the board...</p>';
  }else if(bd.failed && !bd.board){
    h+='<p class="hm-note">The board didn\'t load. Check your connection.</p>'+
       '<button type="button" class="btn ghost bd-btn" onclick="bdLoad(true)">Try again</button>';
  }else{
    const v=bdRowsToShow(bd.board), n=(bd.board[0]&&Number(bd.board[0].players))||0;
    if(!v.top.length) h+='<p class="hm-note">No one is on the board yet this week.'+(joined?'':' Join and be the first.')+'</p>';
    else{
      h+='<p class="bd-count">'+n+' player'+(n===1?'':'s')+' on the board this week</p>'+
         '<ol class="bd-list" aria-label="Weekly practice board">'+v.top.map(bdRowHtml).join("")+
         (v.mine?'<li class="bd-gap" aria-hidden="true">&hellip;</li>'+bdRowHtml(v.mine):'')+'</ol>';
    }
    if(joined && !bd.board.some(r=>r&&r.me)) h+='<p class="hm-note">You\'re on the board. Your name shows here after your settings reach your account.</p>';
  }
  h+='<p class="hm-note bd-rule">Ranked by practice minutes logged in the app this week, then days practised. Up to 2 hours a day count. Only players who join are shown, under the name they pick. Points never show here.</p>'+
     '<button type="button" class="btn '+(joined?'ghost ':'')+'bd-btn" id="bdOpenBtn" onclick="bdOpenSettings()">'+(joined?'Board settings':'Join the weekly board')+'</button></div>';
  box.innerHTML=h;
}

/* ============ SETTINGS: JOIN, NAME, LEAVE ============ */
let bdDraft=null, bdSaving=false, bdProblem="";
/* True while the board settings are the sheet on screen. When another screen has taken their place (signed out in
   another tab, say), the choice being edited is dropped: it must not open the sheet again or stop the minute refresh.
   A save on its way clears its own draft. */
function bdSettingsOpen(){
  if(!bdDraft) return false;
  const g=document.getElementById("loginGate");
  if(bdSaving || (g && g.style.display==="flex" && g.dataset.screen==="board")) return true;
  bdDraft=null; bdProblem=""; return false;
}
function bdOpenSettings(){
  if(!bdSignedIn()){ toast("Sign in to join the weekly board"); if(typeof showSignin==="function") showSignin("signin"); return; }
  const uid=sbUser.id; if(bd.who!==uid) bdReset(uid);
  if(bdSaving && bdDraft && bdDraft.uid===uid){ bdRenderSettings(); return; }   /* a save is still on its way: show it */
  bdDraft=bdDraftFrom(uid); bdDraft.uid=uid; bdDraft.ready=false; bdDraft.since=Date.now();
  bdProblem=""; bdSaving=false;
  bdRenderSettings();
  /* the form stays locked until the account's saved choice has been read again, so this device
     never saves an old or empty copy over a choice made on another device */
  bdLoad(true);
}
function bdDraftFrom(uid){
  const o=bdMine(uid), d={on:o.on, style:o.style, nick:o.nick, first:o.first, initial:o.initial, was:o.on};
  if(!o.initial && bd.record){ const w=bdTidy(bd.record).split(" "); if(w.length>1) d.initial=bdInitial(w[w.length-1].charAt(0)); }
  return d;
}
function bdSettingsArrived(uid){
  if(!bdDraft||!bdSignedIn()||sbUser.id!==uid) return;
  if(bd.settingsAt>=bdDraft.since){ const since=bdDraft.since; bdDraft=bdDraftFrom(uid); bdDraft.uid=uid; bdDraft.since=since; bdDraft.ready=true; bdProblem=""; }
  else bdProblem=bd.off?"The weekly board is not open yet. Please try again later.":"We couldn't load your board settings. Check your connection, then open this again.";
  bdRenderSettings();
}
function bdRadio(val,label,sub){
  const on=bdDraft.style===val;
  return '<label class="bd-opt'+(on?' on':'')+'"><input type="radio" name="bdStyle" id="bdStyle-'+val+'" value="'+val+'"'+(on?' checked':'')+' onchange="bdSetStyle(\''+val+'\')">'+
    '<span><b>'+label+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span></label>';
}
function d0ready(){ return !!(bdDraft && bdDraft.ready); }
function bdRenderSettings(){
  const g=document.getElementById("loginGate"), b=document.getElementById("siBody"); if(!g||!b||!bdDraft) return;
  g.dataset.screen="board";
  const ae=document.activeElement, keep=(ae && b.contains(ae) && ae.id)?ae.id:"";
  const lock=!d0ready();
  const d=bdDraft, rec=bdRecordFirst(bd.record), shown=bdShownName({style:d.style, record:bd.record, first:d.first, initial:d.initial, nick:d.nick});
  let h='<div class="k">Practice settings</div><h2 class="gateh" id="siTitle">Weekly practice board</h2>'+
    '<div class="rmrow"><span id="bdJoinLbl">Join the weekly board</span>'+
    '<button type="button" class="rmsw" role="switch" id="bdJoinSw" aria-checked="'+d.on+'" aria-labelledby="bdJoinLbl"'+(lock?' disabled':'')+' onclick="bdToggle()"></button></div>'+
    (lock && !bdProblem?'<p class="sismall bd-left" role="status">Loading your board settings...</p>':'')+
    '<p class="sismall bd-left">The board ranks players who join by practice minutes logged in the app this week, Monday to Sunday where you are, then by days practised. Up to 2 hours a day count. '+
    'Other signed-in Lean Guitarist app players see the name you pick below, your place, your minutes and your days. Nothing else: no photo, email, country, plan or points. '+
    'We keep your choice and your device\'s time zone with your account to run the board. Leave at any time: you come off the board as soon as you save.</p>';
  if(d.on && !lock){
    h+='<div class="rmlbl">Show me on the board as</div><div class="bd-opts" role="radiogroup" aria-label="Show me on the board as">'+
      bdRadio("first","First name only",rec||"")+
      bdRadio("initial","First name and initial",rec?(rec+(bdInitial(d.initial)?" "+bdInitial(d.initial)+".":" and one letter")):"")+
      bdRadio("nickname","A nickname","")+'</div>';
    if(d.style!=="nickname" && !rec)
      h+='<label class="rmlbl" for="bdFirst">Your first name</label><input id="bdFirst" class="search" maxlength="20" autocomplete="given-name" value="'+esc(d.first||"")+'" oninput="bdType(\'first\',this.value)">';
    if(d.style==="initial")
      h+='<label class="rmlbl" for="bdInit">The letter after your first name</label><input id="bdInit" class="search bd-init" maxlength="1" autocomplete="off" autocapitalize="characters" value="'+esc(d.initial||"")+'" oninput="bdType(\'initial\',this.value)">';
    if(d.style==="nickname")
      h+='<label class="rmlbl" for="bdNick">Nickname</label><input id="bdNick" class="search" maxlength="20" autocomplete="off" value="'+esc(d.nick||"")+'" oninput="bdType(\'nick\',this.value)">'+
         '<p class="sismall bd-left">2 to 20 letters, numbers or spaces. Rude words and staff names are refused.</p>';
    h+='<p class="sismall bd-left" id="bdShown">'+(shown?'You\'ll show as <b>'+esc(shown)+'</b>.':'')+'</p>';
  }
  h+='<p class="sismall bd-left bd-err" id="bdErr" role="alert">'+esc(bdProblem)+'</p>'+
    (lock?'':siBtn(bdSaving?"Saving...":"Save","bdSave()","","bdSaveBtn"))+(bdSaving?'':siBtn("Back to the app","bdClose()","ghost"))+
    '<p class="sismall">How we use this: <a href="https://leanguitarist.com/privacy-policy" target="_blank" rel="noopener">Privacy policy</a>.</p>';
  b.innerHTML=h;
  g.style.display="flex";
  if(typeof syncGate==="function") syncGate();
  /* drawing the sheet again keeps the keyboard where it was (the switch, a choice, a field) */
  if(keep){ const k=document.getElementById(keep); if(k){ try{ k.focus({preventScroll:true}); }catch(_){} } }
}
function bdToggle(){ if(!d0ready()||bdSaving) return; bdDraft.on=!bdDraft.on; bdDraft.touched=true; bdProblem=""; bdRenderSettings(); }
function bdSetStyle(v){ if(!d0ready()||bdSaving) return; bdDraft.style=v; bdDraft.touched=true; bdProblem=""; bdRenderSettings(); }
/* Typing changes the draft without drawing the sheet again, so the cursor stays put. */
function bdType(k,v){
  if(!d0ready()) return; bdDraft[k]=v; bdDraft.touched=true; bdProblem="";
  const e=document.getElementById("bdErr"); if(e) e.textContent="";
  const s=document.getElementById("bdShown"), n=bdShownName({style:bdDraft.style, record:bd.record, first:bdDraft.first, initial:bdDraft.initial, nick:bdDraft.nick});
  if(s) s.innerHTML=n?'You\'ll show as <b>'+esc(n)+'</b>.':'';
}
function bdClose(){ if(bdSaving) return; bdDraft=null; bdProblem=""; closeSignin(); }
async function bdSave(){
  if(!d0ready()||bdSaving) return;
  if(!bdSignedIn()){ bdProblem="Sign in to join the weekly board."; bdRenderSettings(); return; }
  const d=bdDraft, uid=sbUser.id;
  if(d.on){ const p=bdJoinProblem({style:d.style, record:bd.record, first:d.first, initial:d.initial, nick:d.nick}); if(p){ bdProblem=p; bdRenderSettings(); return; } }
  const nick=bdTidy(d.nick), first=bdTidy(d.first);
  const row={user_id:uid, on_board:!!d.on, board_name_style:d.style,
    nickname:nick&&!bdNickProblem(nick)?nick:null,
    board_first:first&&!bdFirstProblem(first)?first:null,
    board_initial:bdInitial(d.initial)||null,
    time_zone:bdZone()};
  bdSaving=true; bdProblem=""; bdRenderSettings();
  bd.seq++; bd.loading=false;   /* a read that set off before this save is no longer used */
  try{
    bdCost("board: save");
    const {error}=await sb.from("player_settings").upsert(row,{onConflict:"user_id"});
    if(error) throw error;
    if(!bdSignedIn()||sbUser.id!==uid){ bdSaving=false; if(bdDraft===d) bdDraft=null; return; }   /* signed out or another account meanwhile */
    bdKeep(uid,{on:row.on_board, style:row.board_name_style, nick:nick, first:first, initial:row.board_initial||""});
    if(row.on_board && !d.was){ try{ if(window.LGActivity) LGActivity.track("board_joined",{name_style:row.board_name_style}); }catch(_){} }
    const msg=row.on_board?(d.was?"Saved":"You're on the weekly board"):(d.was?"You've left the weekly board":"Saved");
    bdSaving=false; bdDraft=null;
    closeSignin(); toast(msg);
    bd.board=null; bdRender(); bdLoad(true);
  }catch(e){
    bdSaving=false;
    if(bdDraft!==d||!bdSignedIn()||sbUser.id!==uid){ if(bdDraft===d) bdDraft=null; return; }
    if(String((e&&e.code)||"")==="23514"||/cannot be used|nickname|first name/i.test(String((e&&e.message)||""))) bdProblem="That name can't be used on the board. Please choose another.";
    else if(bdMissing(e)) bdProblem="The weekly board is not open yet. Please try again later.";
    else{ bdProblem=d.on?"We couldn't save that. Check your connection and try again.":"We couldn't take you off the board. Check your connection and try again."; bdErr("board: save",e); }
    /* another screen has taken the settings' place: say so in a toast, and leave that screen alone */
    const msg=bdProblem; if(bdSettingsOpen()) bdRenderSettings(); else toast(msg);
  }
}
if(typeof window!=="undefined" && window.addEventListener && typeof document!=="undefined" && document.getElementById){
  document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible" && bdSignedIn() && bdIsReady()) bdLoad(true); });
  /* while the board is on screen it is read again every minute (one call), so a player who left
     on another phone drops off here too */
  setInterval(()=>{ if(document.visibilityState==="visible" && bdSignedIn() && bdIsReady() && !bdSettingsOpen() && !bd.loading && Date.now()-bd.at>=50000){ bd.at=0; bdLoad(false); } },60000);
}
