/* ============ RENDER: FINGERS ============ */
function renderFinger(){
  document.getElementById("fingerAcc").innerHTML=FINGER.map((f,i)=>`<div class="acc ${f.open?'open':''}" id="acc-${i}">
    <button onclick="document.getElementById('acc-${i}').classList.toggle('open')">${f.q}<span class="chev">&#9662;</span></button>
    <div class="body">${f.html}</div></div>`).join("");
}
let timerTotal=15*60, timerLeft=15*60, timerOn=false, timerH=null;
function fmt(s){const m=Math.floor(s/60),x=s%60;return m+":"+String(x).padStart(2,"0");}
function setTimer(min){stopTimer();timerTotal=min*60;timerLeft=timerTotal;document.getElementById("clock").textContent=fmt(timerLeft);}
function toggleTimer(){timerOn?stopTimer():startTimer();}
/* Counts from the clock (F3), so a locked phone or a background tab still counts. */
let timerStartAt=0, timerStartLeft=0;
function timerCounted(){return timerOn?Math.min(timerStartLeft,Math.floor((Date.now()-timerStartAt)/1000)):0;}
function startTimer(){ensureAudio();timerOn=true;timerStartAt=Date.now();timerStartLeft=timerLeft;if(typeof plTimerStart==="function")plTimerStart();if(typeof notePractised==="function")notePractised();document.getElementById("timerBtn").textContent="Pause";
  timerH=setInterval(()=>{const left=timerStartLeft-Math.floor((Date.now()-timerStartAt)/1000);if(left===timerLeft)return;timerLeft=left;if(typeof plTick==="function")plTick(timerStartLeft-Math.max(0,timerLeft));document.getElementById("clock").textContent=fmt(Math.max(0,timerLeft));
    if(timerLeft<=0){stopTimer();timerLeft=timerTotal;document.getElementById("clock").textContent=fmt(timerLeft);beep();toast("Time. Put the guitar down. ✓");if(typeof LGOnboard!=="undefined")LGOnboard.timerDone();}},250);}
function stopTimer(){const was=timerOn;timerOn=false;if(timerH)clearInterval(timerH);if(was){timerLeft=Math.max(0,timerStartLeft-Math.floor((Date.now()-timerStartAt)/1000));if(typeof plTick==="function")plTick(timerStartLeft-timerLeft);document.getElementById("clock").textContent=fmt(timerLeft);}document.getElementById("timerBtn").textContent="Start";if(was&&typeof plTimerStop==="function")plTimerStop();}
function beep(){ensureAudio();const t=ctx.currentTime;[660,880].forEach((f,i)=>{const o=ctx.createOscillator();o.type="sine";o.frequency.value=f;const g=ctx.createGain();g.gain.setValueAtTime(0,t+i*0.18);g.gain.linearRampToValueAtTime(0.2,t+i*0.18+0.02);g.gain.exponentialRampToValueAtTime(0.001,t+i*0.18+0.16);o.connect(g).connect(master);o.start(t+i*0.18);o.stop(t+i*0.18+0.18);});}
