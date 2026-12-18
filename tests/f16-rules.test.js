/* F16 rule examples: the encouragement email switch and who gets which email.
   Run: node tests/f16-rules.test.js   (the rules are in the PRD, section 5d, "Encouragement emails")
   The app file needs a page, so the browser parts are left out here (no window). */
const E=require("../js/encourage.js");
const J=require("../tools/n8n/f16-encouragement.js");
let fails=0;
function eq(name,got,want){
  const ok=JSON.stringify(got)===JSON.stringify(want);
  if(!ok) fails++;
  console.log((ok?"pass ":"FAIL ")+name+(ok?"":"  got "+JSON.stringify(got)+" want "+JSON.stringify(want)));
}

/* ---------- the app switch ---------- */
eq("switch: on to start when the player has no settings row", E.enIsOn(null), true);
eq("switch: on when the row has no such column yet", E.enIsOn({show_points:true}), true);
eq("switch: off only when the row says false", [E.enIsOn({encouragement_emails:false}),E.enIsOn({encouragement_emails:true})], [false,true]);
eq("switch: the app saves only its own column, so the goal, points and board stay as they are", E.enRow("u1",false), {user_id:"u1",encouragement_emails:false});
eq("time zone: saved once per player and zone, again when either changes, never when the device gives none",
  [E.enZoneRow("u1","Australia/Brisbane",""), E.enZoneRow("u1","Australia/Brisbane","u1|Australia/Brisbane"), E.enZoneRow("u1","Europe/Oslo","u1|Australia/Brisbane"), E.enZoneRow("u2","Australia/Brisbane","u1|Australia/Brisbane"), E.enZoneRow("u1","","")],
  [{user_id:"u1",time_zone:"Australia/Brisbane"}, null, {user_id:"u1",time_zone:"Europe/Oslo"}, {user_id:"u2",time_zone:"Australia/Brisbane"}, null]);
eq("switch: hidden until switch-on (EN_CFG.live is false as shipped)", E.EN_CFG.live, false);
eq("switch: the default is on (PRD 5d)", E.EN_DEFAULT_ON, true);

/* ---------- the sample players ---------- */
/* Monday 23 November 2026 starts a week. T is the player's own "today". */
const MON="2026-11-23", TUE="2026-11-24", THU="2026-11-26";
const NOW="2026-11-24T08:00:00Z";   /* 6pm Tuesday in Brisbane */
let n=0;
function player(o){ n++; return Object.assign({user_id:"u"+n, email:"p"+n+"@example.com", first_name:"Sam", time_zone:"Australia/Brisbane", time_zone_known:true,
  today:TUE, local_hour:18, encouragement_emails:true, weekly_goal_min:70, last_practised:"2026-11-23", prev_practised:"2026-11-22",
  minutes_total:200, last_week_start:"2026-11-16", last_week_minutes:0, last_week_days:0, last_week_best_day:null, last_week_best_day_minutes:0,
  best_earlier_week_minutes:0, milestones:["first","h1"], milestones_recent:[], reminder_enabled:false, reminder_days:[], reminder_skip_if_practised:true,
  reminder_last_handled_on:null, reminder_last_outcome:null, off_token:"tok"},o||{}); }
const O={now:NOW, teacherCheckLive:true};
const one=(f,stat,sent,stop)=>J.f16PickOne(f,stat||null,sent||[],new Set(stop||[]),O);
const kind=r=>r.kind||("skip: "+r.skip);
const sentRow=(f,k,at,note,extra)=>Object.assign({email:f.email,kind:k,sent_at:at,status:"sent",note:note||"",test:false},extra||{});

/* ---------- each trigger in section 5d ---------- */
const ms=player({milestones:["first","h1","h5","h10"], minutes_total:605, milestones_recent:[{code:"h10",earned_on:"2026-11-23"}]});
const rMs=one(ms);
eq("milestone: one earned yesterday gets the milestone email", [rMs.kind,rMs.key,rMs.data.title], ["milestone","ms:h10","10 hours played"]);
eq("...its subject is the PRD's example", J.f16Email("milestone",rMs.data,"Sam").subject, "You just hit 10 hours");
eq("...and it names the next one with what is left (25 hours is 895 minutes away)", rMs.data.next, "25 hours played: 14 hours 55 minutes to go");
eq("milestone: one earned today waits for tomorrow", kind(one(player({milestones_recent:[{code:"h1",earned_on:TUE}]}))), "skip: nothing to say today");
eq("milestone: already emailed is not sent again", kind(one(ms,null,[sentRow(ms,"enc_milestone","2026-11-10T08:00:00Z","ms:h10 | resend")])), "skip: nothing to say today");
const two=player({milestones_recent:[{code:"streak3",earned_on:"2026-11-23"},{code:"h5",earned_on:"2026-11-23"}]});
const rTwo=one(two);
eq("milestone: two earned together make one email, about the bigger, and the other is marked covered", [rTwo.data.code,rTwo.also], ["h5",["ms:streak3"]]);
eq("...so the covered one is not emailed the next day", kind(one(Object.assign({},two,{today:"2026-11-25"}),null,[sentRow(two,"enc_milestone","2026-11-10T08:00:00Z",J.f16Note(rTwo,"resend"))])), "skip: nothing to say today");
eq("milestone: held back 3 days it still goes, after 4 it does not",
  [kind(one(player({today:THU,last_practised:"2026-11-25",milestones_recent:[{code:"h1",earned_on:"2026-11-23"}]}))), kind(one(player({today:"2026-11-27",last_practised:"2026-11-26",milestones_recent:[{code:"h1",earned_on:"2026-11-23"}]})))],
  ["milestone","skip: nothing to say today"]);

const goal=player({today:MON, last_week_minutes:72, last_week_days:6, last_week_best_day:"2026-11-18", last_week_best_day_minutes:20});
eq("weekly goal: 72 minutes against a goal of 70, sent Monday for the week before", [one(goal).kind,one(goal).key], ["goal","week:2026-11-16"]);
eq("weekly goal: 69 minutes misses it, so the player gets the Monday summary", one(player({today:MON,last_week_minutes:69,last_week_days:5,last_week_best_day:"2026-11-18",last_week_best_day_minutes:20})).kind, "summary");
eq("weekly goal: the player's own goal counts (goal 120, 72 minutes: summary)", one(Object.assign({},goal,{weekly_goal_min:120})).kind, "summary");
const best=player({today:MON, last_week_minutes:95, last_week_days:5, best_earlier_week_minutes:80});
eq("best week: 95 minutes beats the best earlier week of 80", [one(best).kind,one(best).data.before], ["bestweek",80]);
eq("best week: under 60 minutes is not a best week (55 beats 40: summary)", one(player({today:MON,last_week_minutes:55,last_week_days:4,best_earlier_week_minutes:40})).kind, "summary");
eq("best week: equal to the best earlier week is not a best week (goal met instead)", one(player({today:MON,last_week_minutes:80,last_week_days:5,best_earlier_week_minutes:80})).kind, "goal");
eq("best week: a first week has nothing to beat, so it is the goal email", one(player({today:MON,last_week_minutes:95,last_week_days:5,best_earlier_week_minutes:0})).kind, "goal");
const sum=player({today:MON, last_week_minutes:45, last_week_days:3, last_week_best_day:"2026-11-19", last_week_best_day_minutes:25, minutes_total:245, milestones:["first","h1"]});
const rSum=one(sum);
eq("Monday summary: minutes, days, best day and next milestone", rSum.data, {minutes:45,days:3,goal:70,bestDay:"Thursday",bestMinutes:25,next:"5 hours played: 55 minutes to go"});
eq("Monday summary: not for a player who did not practise last week", kind(one(player({today:MON}))), "skip: nothing to say today");
eq("Monday emails: one a week (goal sent Monday, no summary on Tuesday)", kind(one(Object.assign({},goal,{today:TUE}),null,[sentRow(goal,"enc_goal","2026-11-16T08:00:00Z","week:2026-11-16 | resend")])), "skip: nothing to say today");
eq("Monday emails: held back on Monday they may go Tuesday or Wednesday, not Thursday",
  [one(Object.assign({},goal,{today:TUE})).kind, one(Object.assign({},goal,{today:"2026-11-25"})).kind, kind(one(Object.assign({},goal,{today:THU,last_practised:"2026-11-25"})))], ["goal","goal","skip: nothing to say today"]);

const back=player({last_practised:"2026-11-23", prev_practised:"2026-11-12"});
eq("welcome back: practised yesterday after 10 days away", [one(back).kind,one(back).data.away,one(back).key], ["comeback",10,"back:2026-11-12"]);
eq("welcome back: 5 and 20 days away count, 4 and 21 do not",
  ["2026-11-17","2026-11-02","2026-11-18","2026-11-01"].map(p=>kind(one(player({last_practised:"2026-11-23",prev_practised:p})))), ["comeback","comeback","skip: nothing to say today","skip: nothing to say today"]);
eq("welcome back: once per break", kind(one(back,null,[sentRow(back,"enc_comeback","2026-11-10T08:00:00Z","back:2026-11-12 | resend")])), "skip: nothing to say today");
eq("welcome back comes before a milestone earned the same day", one(Object.assign({},back,{milestones_recent:[{code:"h1",earned_on:"2026-11-23"}]})).kind, "comeback");

const ready={user_id:"x", ready_for_coaching:true, ready_reason:"12 practice days in the last 28 days"};
const co=player();
eq("ready for coaching: gets the coaching email, with the reason from the record", [one(co,ready).kind,one(co,ready).data.reason], ["coaching","12 practice days in the last 28 days"]);
eq("ready for coaching: one a month at most (sent 29 days ago: none; 30 days ago: sent)",
  [kind(one(co,ready,[sentRow(co,"enc_coaching","2026-10-26T08:00:01Z","coach | resend")])), one(co,ready,[sentRow(co,"enc_coaching","2026-10-25T08:00:00Z","coach | resend")]).kind], ["skip: nothing to say today","coaching"]);
eq("ready for coaching: held while the teacher check is not live", kind(J.f16PickOne(co,ready,[],new Set(),{now:NOW,teacherCheckLive:false})), "skip: nothing to say today");
eq("order on a Monday: best week, then goal, then coaching, then summary",
  [one(best,ready).kind, one(goal,ready).kind, one(sum,ready).kind], ["bestweek","goal","coaching"]);

/* ---------- 6pm in the player's time zone ---------- */
eq("6pm: a player whose local hour is 17 or 19 is left for their own hour", [17,19].map(h=>kind(one(Object.assign({},ms,{local_hour:h})))), ["skip: not 6pm for this player","skip: not 6pm for this player"]);
eq("6pm: a player whose time zone is not on record yet gets nothing, at any hour, and is never guessed to be on UTC",
  [kind(one(Object.assign({},ms,{time_zone:"UTC",time_zone_known:false}))), kind(J.f16PickOne(Object.assign({},ms,{time_zone_known:false}),null,[],new Set(),{now:NOW,anyHour:true}))], ["skip: no time zone known yet","skip: no time zone known yet"]);
eq("6pm: a report by hand may look at every hour", J.f16PickOne(Object.assign({},ms,{local_hour:3}),null,[],new Set(),{now:NOW,anyHour:true}).kind, "milestone");

/* ---------- the caps: 1 a day and 2 a week across both jobs ---------- */
eq("cap: an engagement email from the live job earlier today blocks it", kind(one(ms,null,[sentRow(ms,"winback","2026-11-24T00:30:00Z")])), "skip: already had an email today");
eq("cap: 'today' is the player's own day (sent 11pm Monday Brisbane, 6pm Tuesday is a new day)", one(ms,null,[sentRow(ms,"winback","2026-11-23T13:00:00Z")]).kind, "milestone");
eq("cap: 2 in the last 7 days across both jobs blocks a third", kind(one(ms,null,[sentRow(ms,"day2","2026-11-19T08:00:00Z"),sentRow(ms,"enc_goal","2026-11-21T08:00:00Z","week:2026-11-09 | resend")])), "skip: already had 2 emails in the last 7 days");
eq("cap: one of them 8 days ago leaves room", one(ms,null,[sentRow(ms,"day2","2026-11-16T07:00:00Z"),sentRow(ms,"enc_goal","2026-11-21T08:00:00Z","week:2026-11-09 | resend")]).kind, "milestone");
eq("cap: test sends, failed sends, skips, the founding tag and other players' emails do not count",
  one(ms,null,[sentRow(ms,"day2","2026-11-24T01:00:00Z","",{test:true}),sentRow(ms,"day2","2026-11-24T01:00:00Z","",{status:"failed"}),sentRow(ms,"warm","2026-11-24T01:00:00Z","",{status:"skipped"}),
    sentRow(ms,"lastcall_founder","2026-11-24T01:00:00Z"),sentRow({email:"other@example.com"},"day2","2026-11-24T01:00:00Z")]).kind, "milestone");

/* ---------- no reminder day ---------- */
eq("reminder day: a reminder already sent today blocks it", kind(one(Object.assign({},ms,{reminder_last_handled_on:TUE,reminder_last_outcome:"sent"}))), "skip: a practice reminder went today");
eq("reminder day: a reminder due later today blocks it (on, Tuesday is one of its days)", kind(one(Object.assign({},ms,{reminder_enabled:true,reminder_days:[1,2,3,4,5,7]}))), "skip: a practice reminder is due today");
eq("reminder day: not one of the reminder's days", one(Object.assign({},ms,{reminder_enabled:true,reminder_days:[1,3,5]})).kind, "milestone");
eq("reminder day: the reminder will be skipped because they practised today, so the email may go", one(Object.assign({},ms,{reminder_enabled:true,reminder_days:[2],last_practised:TUE})).kind, "milestone");
eq("reminder day: skip-if-practised off means the reminder still goes", kind(one(Object.assign({},ms,{reminder_enabled:true,reminder_days:[2],last_practised:TUE,reminder_skip_if_practised:false}))), "skip: a practice reminder is due today");
eq("reminder day: yesterday's reminder, or one skipped today, does not block",
  [one(Object.assign({},ms,{reminder_last_handled_on:"2026-11-23",reminder_last_outcome:"sent"})).kind, one(Object.assign({},ms,{reminder_last_handled_on:TUE,reminder_last_outcome:"skipped"})).kind], ["milestone","milestone"]);

eq("reminder day: judged on the reminder's own calendar when its zone differs from the app's (it is already Wednesday there, a reminder day)",
  [kind(one(Object.assign({},ms,{reminder_enabled:true,reminder_days:[3],reminder_today:"2026-11-25"}))), kind(one(Object.assign({},ms,{reminder_last_handled_on:"2026-11-25",reminder_last_outcome:"sent",reminder_today:"2026-11-25"}))), one(Object.assign({},ms,{reminder_enabled:true,reminder_days:[2],reminder_today:"2026-11-25"})).kind],
  ["skip: a practice reminder is due today","skip: a practice reminder went today","milestone"]);

/* ---------- the off switch, unsubscribe and the exclusions ---------- */
eq("off switch or unsubscribe (both set the same column): nothing is sent", kind(one(Object.assign({},ms,{encouragement_emails:false}))), "skip: encouragement emails switched off");
eq("left out: staff and test addresses", ["a@leanguitarist.com","cliff+x@example.com","delivered@resend.dev","b@adzup.io"].map(e=>kind(one(Object.assign({},ms,{email:e})))), Array(4).fill("skip: staff or test address"));
eq("left out: the do-not-email list (any letter case)", kind(one(Object.assign({},ms,{email:"Stop@Example.com"}),null,[],["stop@example.com"])), "skip: on the do-not-email list");
eq("left out: a typo domain", kind(one(Object.assign({},ms,{email:"x@example.con"}))), "skip: typo domain");
eq("21 days: none after more than 21 days without practice, 21 days is still in",
  [kind(one(player({last_practised:"2026-11-02",milestones_recent:[{code:"h1",earned_on:"2026-11-23"}]}))), one(player({last_practised:"2026-11-03",milestones_recent:[{code:"h1",earned_on:"2026-11-23"}]})).kind], ["skip: more than 21 days without practice","milestone"]);
eq("never practised: nothing", kind(one(player({last_practised:null,prev_practised:null}))), "skip: has not practised yet");

/* ---------- the whole list ---------- */
const all=J.f16Pick([ms,goal,Object.assign({},back,{encouragement_emails:false}),Object.assign({},sum,{local_hour:9})],[],[],[],O);
eq("the list: who is sent what, who is skipped and why, and the quiet ones counted", [all.send.map(s=>s.kind),all.skipped.map(s=>s.why),all.quiet], [["milestone","goal"],["encouragement emails switched off"],1]);
eq("the list: each send carries what the job needs", Object.keys(all.send[0]).sort(), ["also","data","email","first_name","key","kind","off_token","time_zone","today","user_id"]);

/* ---------- the words ---------- */
eq("minutes read as a person says them", [0,1,45,60,61,135,600].map(J.f16Mins), ["0 minutes","1 minute","45 minutes","1 hour","1 hour 1 minute","2 hours 15 minutes","10 hours"]);
eq("next milestone: none once 50 hours is earned", J.f16Next({milestones:["h1","h5","h10","h25","h50"],minutes_total:4000}), null);
const KINDS={milestone:rMs.data, goal:one(goal).data, bestweek:one(best).data, comeback:one(back).data, summary:rSum.data, coaching:one(co,ready).data};
const words=s=>s.split(/\s+/).filter(w=>!/^(a|an|the)$/i.test(w)).length;
Object.keys(KINDS).forEach(k=>{ const m=J.f16Email(k,KINDS[k],"Sam");
  const text=[m.subject,m.pre].concat(m.paras,m.list||[],m.after||[],[m.button,m.ask.join("")]).join(" ");
  eq(k+" email: subject of 6 words or fewer, preview of 90 characters or fewer, one ask, no price, no dash, no leftover blank",
    [words(m.subject)<=6, m.pre.length<=90, m.ask.length===2, /\$|\bUSD\b/.test(text), /[\u2013\u2014]/.test(text), /undefined|NaN|null|\{|\}/.test(text)], [true,true,true,false,false,false]); });
Object.keys(J.F16_MS).forEach(c=>{ if(words(J.F16_MS[c].subject)>6){ fails++; console.log("FAIL subject over 6 words: "+c); } });
eq("every one of the app's 17 milestones has its email words, and the order list covers them all", [Object.keys(J.F16_MS).length, J.F16.RANK.slice().sort().join()], [17, Object.keys(J.F16_MS).sort().join()]);
const M=(()=>{ global.window={addEventListener(){}}; global.document={addEventListener(){}}; global.localStorage={removeItem(){}}; return require("../js/milestones.js"); })();
eq("the milestone names and lines are the app's own, word for word", Object.keys(J.F16_MS).map(c=>[J.F16_MS[c].t,J.F16_MS[c].say]), M.MS_LIST.map(m=>[m.t,m.say]));
eq("summary subject carries the minutes as a number", J.f16Email("summary",rSum.data,"Sam").subject, "Your practice week: 45 minutes");
eq("coaching reason reads as a sentence", [J.f16Reason("12 practice days in the last 28 days"), J.f16Reason("12 practice days in the last 28 days; 6.5 hours of practice in the last 28 days; campfire-ready score 82; 21-day plan finished")],
  ["12 practice days in the last 28 days", "12 practice days in the last 28 days, 6.5 hours of practice in the last 28 days, a campfire-ready score of 82 and the 21-day plan finished"]);
const AS=require("fs").readFileSync(require("path").join(__dirname,"..","js","assess.js"),"utf8");
eq("coaching email: the teacher check length and booking link are the app's own (js/assess.js), and it names no price",
  [/minutes:45,/.test(AS) && J.f16Email("coaching",{reason:"x"}).paras[2].includes("45 minutes on Zoom"), AS.includes('single:{price:"$47", url:"'+J.F16_TEACHER_CHECK_URL+'"}'), J.f16Email("coaching",{reason:"x"}).url===J.F16_TEACHER_CHECK_URL, /\$/.test(JSON.stringify(J.f16Email("coaching",{reason:"x"})))], [true,true,true,false]);
eq("goal email says the minutes and the goal", J.f16Email("goal",one(goal).data,"Sam").paras.slice(0,2), ["Last week you practised for 1 hour 12 minutes over 6 days.","Your goal was 1 hour 10 minutes, so you met it."]);


/* ---------- the n8n job file: the draft JSON, run here with stand-ins for n8n ---------- */
const fs=require("fs"), B=require("../tools/n8n/f16-build-workflow.js");
eq("job file: the JSON on the branch is what the builder writes from the tested rules (run node tools/n8n/f16-build-workflow.js)", fs.readFileSync(B.outFile,"utf8")===B.text, true);
const W=JSON.parse(B.text), node=nm=>W.nodes.find(x=>x.name===nm);
eq("job file: off as written, and paused in its Settings", [W.active, /PAUSED: true/.test(node("Settings").parameters.jsCode)], [false,true]);
eq("job file: holds no key (logins are named by id only)", /Bearer |apikey|eyJ[A-Za-z0-9_-]{10,}|re_[A-Za-z0-9]{8,}|pit-[a-z0-9-]{8,}|SALT/.test(B.text), false);
eq("job file: runs every hour, 10 minutes past, so each time zone gets its own 6pm", node("Every hour").parameters.rule.interval[0].expression, "0 10 * * * *");
/* runs a Code node's code the way n8n does: $('Node').all()/.first(), $input */
function runNode(nm,data,input){
  const wrap=a=>(a||[]).map(j=>({json:j}));
  const $=n=>({isExecuted:(n in data), all:()=>{ if(!(n in data)) throw new Error("no node "+n); return wrap(data[n]); }, first:()=>{ if(!(n in data)) throw new Error("no node "+n); return wrap(data[n])[0]; }});
  const $input={all:()=>wrap(input||[]), first:()=>wrap(input||[])[0]};
  return new Function("$","$input",node(nm).parameters.jsCode)($,$input).map(i=>i.json);
}
const FACTS=[ms,goal,Object.assign({},back,{encouragement_emails:false}),Object.assign({},sum,{local_hour:9})];
const base=(S,body)=>({Settings:[S],Run:[{body:body||{}}],Facts:FACTS,"Player stats":[],"Sent log":[],"Do-not-email list":[]});
const TB=Object.assign({},ms,{user_id:"tb",email:"delivered+lg-test-link@resend.dev",off_token:"real-token"});
const baseT=(S,body)=>{ const d=base(S,body); d.Facts=d.Facts.concat([TB]); return d; };
/* a real run by hand is refused near the top of the hour, so these tests run it at half past */
const halfPast=fn=>{ const RD=Date, t=RD.now()-(RD.now()%36e5)+18e5; global.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(t); } static now(){ return t; } }; try{ return fn(); } finally{ global.Date=RD; } };
const RealDate=Date; global.Date=class extends RealDate{ constructor(...a){ if(a.length) super(...a); else super(NOW); } static now(){ return RealDate.parse(NOW); } };
let out=runNode("Who gets what",(()=>{ const d=base({PAUSED:true,TEACHER_CHECK_LIVE:true}); delete d.Run; return d; })());
eq("job: paused, an hourly run picks nobody", [out.length,out[0].note], [1,"paused: nothing picked, nothing sent"]);
out=runNode("Who gets what",(()=>{ const d=base({PAUSED:false,TEACHER_CHECK_LIVE:true}); delete d.Run; return d; })());
eq("job: switched on, the hourly run picks the 2 players it is 6pm for", [out[0].this_run,out.slice(1).map(o=>[o.email,o.kind,o.mode])], [{milestone:1,goal:1},[[ms.email,"milestone","run"],[goal.email,"goal","run"]]]);
eq("...and lists who it skipped and why", out[0].skipped, [{email:back.email,why:"encouragement emails switched off"}]);
out=runNode("Who gets what",base({PAUSED:true,TEACHER_CHECK_LIVE:true},{mode:"report"}));
eq("job: the Run webhook with no mode, or a mistyped one, is a report and never a real run", [{}, {mode:"Report"}, {mode:"runn"}].map(b=>{ const o=runNode("Who gets what",base({PAUSED:false,TEACHER_CHECK_LIVE:true},b)); return [o.length,o[0].mode]; }), [[1,"report"],[1,"report"],[1,"report"]]);
out=halfPast(()=>runNode("Who gets what",base({PAUSED:false,TEACHER_CHECK_LIVE:true},{mode:"run"})));
eq("job: the Run webhook told to run does what the hourly run does", out.slice(1).map(o=>o.kind), ["milestone","goal"]);
out=runNode("Who gets what",base({PAUSED:true,TEACHER_CHECK_LIVE:true},{mode:"report"}));
eq("job: a report run works while paused, sends nothing, and looks at every hour", [out.length,out[0].would_send.map(s=>s.kind)], [1,["milestone","goal","summary"]]);
let threw=""; try{ runNode("Who gets what",base({PAUSED:true},{mode:"test",to:"someone@example.org"})); }catch(e){ threw=e.message; }
eq("job: a test run refuses any address that is not a staff test address", /staff test address/.test(threw), true);
out=runNode("Who gets what",baseT({PAUSED:true},{mode:"test",to:"cliff+f16@storydriven.video"}));
eq("job: a test run makes one of each of the 6 emails, to the staff address, marked as a test", [out.slice(1).map(o=>o.kind),out.slice(1).every(o=>o.test&&o.send_to==="cliff+f16@storydriven.video")], [["milestone","goal","bestweek","comeback","summary","coaching"],true]);
/* build the emails */
const people=runNode("Who gets what",(()=>{ const d=base({PAUSED:false,TEACHER_CHECK_LIVE:true}); delete d.Run; return d; })());
const ghl=[{body:{contact:{id:"c1",firstName:"sam"}}},{body:{contact:{id:"c2",firstName:"x9",dnd:true}}}];
const built=runNode("Build the emails",{"Only people":people.slice(1),"Who gets what":[people[0]]},ghl);
const e1=built[0];
eq("job: builds the milestone email for the first player and skips the one with email do-not-disturb in GHL", [built.length,e1.kind,e1.send.to,built[1].skip,built[1].why], [2,"enc_milestone",[ms.email],true,"email do-not-disturb in GHL"]);
eq("job: from Joakim, with the subject, the first name fixed up, and the reply address", [e1.send.from,e1.send.subject,/Hi Sam,/.test(e1.send.html),e1.send.reply_to], ["Joakim from Lean Guitarist <info@leanguitarist.com>","You just hit 10 hours",true,"info@leanguitarist.com"]);
const unsub="https://n8n.srv895579.hstgr.cloud/webhook/lea112-encouragement-off?t=tok";
eq("job: the unsubscribe link is in the page, the plain text and the one-click header", [e1.send.html.includes('href="'+unsub+'"'),e1.send.text.includes("Unsubscribe: "+unsub),e1.send.headers["List-Unsubscribe"],e1.send.headers["List-Unsubscribe-Post"]], [true,true,"<"+unsub+">","List-Unsubscribe=One-Click"]);
eq("job: the footer has the sender, the questions address and the postal address, and no ABN or price", [/sent by Adzup Pty Ltd\. Questions:/.test(e1.send.html),/1 Ocean Street, Burleigh Heads, Queensland 4220, Australia/.test(e1.send.html),/ABN|\$\d/.test(e1.send.html+e1.send.text)], [true,true,false]);
eq("job: the sent-log note starts with the key that stops a second send, and the send key is one per player and milestone, whatever the day", [e1.note_key,e1.idem], ["ms:h10 | resend to "+ms.email,"lea112-enc-"+ms.user_id+"-ms:h10"]);
eq("job: a one-tap sign-in link of 40 hex characters, good for 30 days", [/^[0-9a-f]{40}$/.test(e1.token),e1.send.html.includes("/webhook/lea112-app-in?t="+e1.token),e1.expires_at.slice(0,10)], [true,true,"2026-12-24"]);
const noTok=runNode("Build the emails",{"Only people":[Object.assign({},people[1],{off_token:""})],"Who gets what":[people[0]]},[ghl[0]]);
eq("job: no unsubscribe token, no email", [noTok[0].skip,noTok[0].why], [true,"no unsubscribe token"]);
const tests=runNode("Who gets what",baseT({PAUSED:true},{mode:"test",to:"cliff+f16@storydriven.video"}));
const tb=runNode("Build the emails",{"Only people":tests.slice(1),"Who gets what":[tests[0]]},tests.slice(1).map(()=>({body:{contact:{id:"c9",firstName:"Cliff"}}})));
eq("job: a test run sends each of the 6 emails once at most, whatever the request lists, and carries the test buyer's real unsubscribe token",
  (()=>{ const d=base({PAUSED:true},{mode:"test",to:"cliff+f16@storydriven.video",kinds:["goal","goal","goal","nonsense","milestone","goal"]}); d.Facts=d.Facts.concat([Object.assign({},ms,{user_id:"tb",email:"delivered+lg-test-link@resend.dev",off_token:"real-token"})]); const o=runNode("Who gets what",d).slice(1); return [o.map(x=>x.kind),o.every(x=>x.off_token==="real-token"&&x.user_id==="tb")]; })(), [["milestone","goal"],true]);
eq("job: a test run with no test buyer row builds no email and says why", (()=>{ const o=runNode("Who gets what",base({PAUSED:true},{mode:"test",to:"cliff+f16@storydriven.video"})); return [o.length,/no row or no unsubscribe token/.test(o[0].refused||"")]; })(), [1,true]);
eq("job: test emails have a budget across runs (30 in 24 hours, from the sent log)", (()=>{ const mk=n=>{ const d=base({PAUSED:true},{mode:"test",to:"cliff+f16@storydriven.video"}); d.Facts=d.Facts.concat([Object.assign({},ms,{user_id:"tb",email:"delivered+lg-test-link@resend.dev",off_token:"real-token"})]); d["Sent log"]=Array.from({length:n},()=>({email:"delivered+lg-test-link@resend.dev",kind:"enc_goal",test:true,sent_at:new Date(Date.now()-36e5).toISOString()})).concat([{email:"x@example.com",kind:"enc_goal",test:true,sent_at:new Date(Date.now()-3*864e5).toISOString()}]); return runNode("Who gets what",d); }; const a=mk(24), b=mk(25); return [a.length,a[0].test_emails_last_24h,b.length,/test budget/.test(b[0].refused||"")]; })(), [7,24,1,true]);
eq("job: a staff test email still goes when the test buyer has switched the emails off", runNode("Still wanted",{"Ready to send":[{user_id:"tb",email:"delivered+lg-test-link@resend.dev",test:true},{user_id:"b",email:"b@example.com"}]},[{user_id:"tb"},{user_id:"b"}]).map(x=>x.email), ["delivered+lg-test-link@resend.dev"]);
eq("job: a real run by hand is refused near the top of the hour (the engagement job's time), allowed from 10 to 50 past", (()=>{ const RD=Date; const at=m=>{ global.Date=class extends RD{ constructor(...a){ if(a.length) super(...a); else super(RD.UTC(2026,10,24,8,m,0)); } static now(){ return RD.UTC(2026,10,24,8,m,0); } }; try{ const o=runNode("Who gets what",base({PAUSED:true},{mode:"run"})); return o[0].refused?"refused":"ok"; } finally{ global.Date=RD; } }; return [at(3),at(30),at(55)]; })(), ["refused","ok","refused"]);
eq("job: a read that comes back full (1,000 rows) stops the run with an alert and sends nothing", (()=>{ const d=base({PAUSED:false,TEACHER_CHECK_LIVE:true}); delete d.Run; d.Facts=Array.from({length:1000},(_,i)=>Object.assign({},ms,{user_id:"x"+i,email:"x"+i+"@example.com"})); try{ runNode("Who gets what",d); return "ran"; }catch(e){ return /1,000 rows/.test(e.message); } })(), true);
eq("job: just before sending, anyone who switched the emails off since the run began is dropped",
  runNode("Still wanted",{"Ready to send":[{user_id:"a",email:"a@example.com"},{user_id:"b",email:"b@example.com"},{user_id:"",email:"t@example.com",test:true}]},[{user_id:"b"}]).map(x=>x.email), ["a@example.com","t@example.com"]);
eq("job: nobody switched off (the read gives one empty item): everyone stays", runNode("Still wanted",{"Ready to send":[{user_id:"a",email:"a@example.com"}]},[{}]).length, 1);
eq("job: a note that did not reach the GHL contact raises an alert; a note that did is quiet", [(()=>{ try{ runNode("Alert if a note failed",{},[{statusCode:201},{statusCode:422}]); return "quiet"; }catch(e){ return /1 sent email\(s\) have no note/.test(e.message); } })(), runNode("Alert if a note failed",{},[{statusCode:201}]).length], [true,0]);
eq("job file: the send, the log and the note all read from the list re-checked just before sending", [W.connections["Ready to send"].main[0].map(t=>t.node), W.connections["Still wanted"].main[0].map(t=>t.node).sort(), /Build the emails'\)\.item/.test(B.text)], [["Switched off since"],["Save the one-tap links","Send with Resend"],false]);
eq("job: all 6 test emails build, marked [TEST], with no blank left in them", [tb.length,tb.every(t=>/^\[TEST\] /.test(t.send.subject)),tb.some(t=>/undefined|NaN|\[object/.test(t.send.html+t.send.text))], [6,true,false]);
eq("job: the coaching test email's button goes to the teacher check, every other one to the one-tap sign-in link", tb.map(t=>/widget\/bookings\/teacher-check/.test(t.send.html)), [false,false,false,false,false,true]);
global.Date=RealDate;
/* the unsubscribe page */
const pg=(input)=>runNode("Build the page",{},[input])[0];
const conf=pg({__mode:"confirm",query:{t:'abc"><script>x</script>'}});
eq("unsubscribe page: a click shows a page with one button and no script, so opening the link (a mail scanner, a preview) switches nothing off", [conf.status,/method="post"/.test(conf.html),/<script/i.test(conf.html),/t=abc%22%3E%3Cscript%3E/.test(conf.html),/<button type="submit"/.test(conf.html)], [200,true,false,true,true]);
eq("unsubscribe page: done", [pg({statusCode:200,body:'"off"'}).status,/You&#39;re unsubscribed|You're unsubscribed/.test(pg({statusCode:200,body:'"off"'}).html)], [200,true]);
eq("unsubscribe page: a bad link says how to switch them off in the app; a database failure says they are still on and raises an alert", [pg({statusCode:200,body:'"invalid"'}).status,pg({statusCode:503,body:"down"}).status,/still on/.test(pg({statusCode:503,body:"down"}).html)], [400,500,true]);
eq("job file: the hourly run asks only for players it is 6pm for with a known time zone; a hand run is answered by its own node", [/time_zone_known=is\.true&local_hour=eq\.18/.test(node("Facts").parameters.url), node("Run").parameters.responseMode, W.connections["Who gets what"].main[0].map(t=>t.node)], [true,"responseNode",["Run summary","Only people"]]);
eq("job file: no run mode writes to GHL without sending (the dry mode is gone)", /'dry'|=== 'dry'/.test(B.text), false);
eq("job file: every node is wired and every wire ends at a node", (()=>{ const names=W.nodes.map(x=>x.name); const tos=[].concat(...Object.values(W.connections).map(c=>[].concat(...c.main).map(t=>t.node))); return [new Set(names).size===names.length, Object.keys(W.connections).concat(tos).every(x=>names.includes(x)), names.filter(x=>!tos.includes(x)).sort()]; })(), [true,true,["Every hour","Run","Unsubscribe link"]]);

console.log(fails?fails+" FAILED":"all pass");
process.exit(fails?1:0);
