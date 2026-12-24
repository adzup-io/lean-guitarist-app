/* The strum picture: a pick that keeps swinging like a strumming hand, seen two ways at once.
   From above (six strings, low E on top): the strings light red one by one as the pick strums
   through them and shake; when the pick passes without touching (a miss, or the hand coming back
   between two strums the same way) it turns white, grows and casts a shadow, lifted off them.
   From the side (the guitar's top an edge, the strings a column of dots): a strum goes through
   the dots, a stroke in the air loops out away from them, with a trail. A muted strum ("x") gives
   a short "chk". A row of the 8 steps with "1 & 2 & 3 & 4 &" lights the current one. Cliff chose
   the swinging pick on 30 Nov 2026 (idea 3 with Slow and Step,
   https://claude.ai/artifact/51iP2P71rjzAiuE65vjNLY) and the two views the same day (option C,
   https://claude.ai/artifact/CS3zWA1ohaurEB86ApzLys).

   It draws only; the caller makes the sound. The picture follows the same clock as the
   sound: for every step the caller books, it calls view.mark(time, step, secondsPerStep)
   with the step's AudioContext time, so the pick crosses the strings when the strum is heard.

   const v = LGStrumVis.create(canvas, { steps: PATTERNS[i].steps, compact: false });
   v.mark(time, step, spt[, what])  a step booked at `time` (step counts eighths from the start;
                             the pattern step is step % its length, 8, or 6 for 3 beats a bar);
                             `what` ("D", "U", "x" or "-") when the step plays something other
                             than the pattern (a song's last bar, say)
   v.start() / v.stop()      start drawing in time / stop and draw the resting picture
   v.once(time, step, spt[, lead])  Step: swing in during `lead` seconds (0.15), cross the strings
                             at `time`, follow through and rest past them
   v.setSteps(steps), v.redraw(), v.destroy()
   LGStrumVis.settings()     {view:"me"|"mirror", hand:"R"|"L"} (this device only, lg_strumvis)
   LGStrumVis.set(key, val)  changes a setting and redraws every picture */
(function(){
  const KEY = "lg_strumvis";
  const COUNT = ["1","&","2","&","3","&","4","&"];
  const C = { red:"#d30e0f", blue:"#003c98", ink:"#141414", muted:"#6b6258", line:"#e3ddd6", soft:"#fbf9f6",
              ghost:"#b9ada0", air:"#5b7088", wood:"#e9d3ad", wood2:"#c9a777", hole:"#3a2a1c", neck:"#8a5a35", fret:"#cdb38a", string:"#9b8f80", mute:"#7d746a" };
  const views = new Set();
  let cfg = read();
  function read(){
    let s = {};
    try { s = (typeof LS !== "undefined" ? LS.get(KEY, {}) : JSON.parse(localStorage.getItem(KEY) || "{}")) || {}; } catch (e) { s = {}; }
    return { view: s.view === "mirror" ? "mirror" : "me", hand: s.hand === "L" ? "L" : "R" };
  }
  function save(){ try { if (typeof LS !== "undefined") LS.set(KEY, cfg); else localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} }
  const still = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };

  /* the time the listener hears now, on the app's audio clock */
  function heardNow(){
    const c = (typeof ctx !== "undefined" && ctx) ? ctx : null;
    if (!c) return null;
    return c.currentTime - (c.outputLatency || c.baseLatency || 0);
  }

  function rr(g,x,y,w,h,r){ g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r); g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath(); }
  function arrow(g,x,y,s,dir,col,alpha,outline){
    g.save(); g.globalAlpha = alpha; g.translate(x,y); if (dir === "U") g.rotate(Math.PI);
    g.beginPath(); g.moveTo(-s*0.22,-s*0.5); g.lineTo(s*0.22,-s*0.5); g.lineTo(s*0.22,s*0.05); g.lineTo(s*0.45,s*0.05);
    g.lineTo(0,s*0.5); g.lineTo(-s*0.45,s*0.05); g.lineTo(-s*0.22,s*0.05); g.closePath();
    if (outline) { g.setLineDash([4,3]); g.lineWidth = 2; g.strokeStyle = col; g.stroke(); } else { g.fillStyle = col; g.fill(); }
    g.restore();
  }
  function cross(g,x,y,s,col,alpha){
    g.save(); g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = Math.max(3, s*0.14); g.lineCap = "round";
    g.beginPath(); g.moveTo(x-s*.32,y-s*.32); g.lineTo(x+s*.32,y+s*.32); g.moveTo(x+s*.32,y-s*.32); g.lineTo(x-s*.32,y+s*.32); g.stroke(); g.restore();
  }
  const handDir = i => i % 2 === 0 ? "D" : "U";   // down on the beat, up on the "and"
  /* the way the pick crosses the strings on step n: the strum's own direction (some patterns
     strum down on an "and" or up on a beat), else the hand's natural one (a miss, a muted chk) */
  const dirOf = (src, n) => { const d = at(src, n); return d === "D" || d === "U" ? d : handDir(Math.floor(n)); };
  const hits = d => d === "D" || d === "U" || d === "x";
  const label = d => d === "D" ? "Down" : d === "U" ? "Up" : d === "x" ? "Chk (muted)" : "Miss: in the air";
  const modL = (n, L) => ((Math.floor(n) % L) + L) % L;
  /* what step n (counted from the start) plays: src is the pattern (8 steps, or 6 for 3 beats
     a bar), or a function of n when the caller said what a booked step really plays */
  const at = (src, n) => typeof src === "function" ? src(Math.floor(n)) : src[modL(n, src.length)];

  function glyph(g,d,i,x,y,s,lit){
    if (d === "x") { cross(g,x,y,s,lit ? "#fff" : C.red, 1); return; }
    if (d !== "D" && d !== "U") { arrow(g,x,y,s,handDir(i),lit ? "#fff" : C.ghost,lit ? 0.95 : 0.8,true); return; }
    arrow(g,x,y,s,d,lit ? "#fff" : (d === "U" ? C.blue : C.ink),1,false);
  }

  /* where the pick is at step position pp: y from -1 (above the low E) to 1 (below the high e),
     0 on the middle string; down: moving down; touch: brushing the strings; i: nearest step */
  function motion(steps, pp){
    const k0 = Math.floor(pp), f = pp - k0, d0 = dirOf(steps, k0), d1 = dirOf(steps, k0 + 1), s0 = d0 === "D" ? 1 : -1;
    const same = d0 === d1, w = (same ? 2 : 1) * Math.PI;
    const i = Math.round(pp);
    return { y: s0 * Math.sin(w * f), down: s0 * Math.cos(w * f) >= 0, i, touch: hits(at(steps, i)) && !(same && f > 0.3 && f < 0.7) };
  }
  /* one Step stroke on its own: half a swing in step n's direction, from the incoming side of the
     strings (pp = n - 0.5) through them (n) to the far side (n + 0.5) */
  function soloMotion(src, pp, n){
    const s0 = dirOf(src, n) === "D" ? 1 : -1, a = Math.PI * Math.max(-0.5, Math.min(0.5, pp - n));
    return { y: s0 * Math.sin(a), down: s0 > 0, i: n, touch: hits(at(src, n)) && Math.abs(pp - n) < 0.3 };
  }
  /* every place near pp where the pick crosses the strings, and whether it touches them there: each
     step (a strum touches, a miss passes in the air), and the half-way crossing between two strokes
     the same way, which is always in the air (the hand coming back without strumming) */
  function crossings(src, pp){
    const out = [], k0 = Math.floor(pp);
    for (let k = k0 - 1; k <= k0 + 2; k++) { out.push({ at: k, touch: hits(at(src, k)) }); if (dirOf(src, k) === dirOf(src, k + 1)) out.push({ at: k + 0.5, touch: false }); }
    return out;
  }
  /* how far out from the guitar the pick is: 0 against the strings, 1 out in the air. It is against
     them only while it is actually across them on a strum or chk: from the first string to the last
     (`band` is how far the outer strings are from the middle one, as a share of the swing, 0.85 if
     not given). Everywhere else it is in the air: beyond the strings between two strums, on a miss,
     on the half-way return between two strokes the same way, and resting after a Step. Near each
     touching crossing c the swing is half a sine over the segment to the next (or previous)
     crossing, so the pick is across the strings for e = segment * asin(band) / pi on each side of
     c; it then lifts smoothly over the next r steps (at most 0.12, and done before half way). */
  const lift = (x, e, r) => x <= e ? 0 : x >= e + r ? 1 : ((x - e) / r) * ((x - e) / r) * (3 - 2 * (x - e) / r);
  function depth(src, pp, band){
    band = band > 0 && band < 1 ? band : 0.85;
    const cs = crossings(src, pp), as = Math.asin(band) / Math.PI; let d = 1;
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i]; if (!c.touch) continue;
      const rel = pp - c.at, nb = rel >= 0 ? cs[i + 1] : cs[i - 1]; if (!nb) continue;
      const segL = Math.abs(nb.at - c.at), e = segL * as, r = Math.max(0.02, Math.min(0.12, segL / 2 - e));
      d = Math.min(d, lift(Math.abs(rel), e, r));
    }
    return d;
  }
  /* Step: one half swing through step n (a segment of 1 step), against the strings only while across them */
  function soloDepth(src, pp, n, band){
    band = band > 0 && band < 1 ? band : 0.85;
    if (!hits(at(src, n))) return 1;
    const e = Math.asin(band) / Math.PI; return lift(Math.abs(pp - n), e, Math.min(0.12, 0.5 - e));
  }
  function pickShape(g, x, y, k, rot, fill, outline){
    g.save(); g.translate(x, y); if (rot) g.rotate(rot);
    g.beginPath(); g.moveTo(-11*k,-9*k); g.quadraticCurveTo(0,-16*k,11*k,-9*k); g.quadraticCurveTo(9*k,6*k,0,13*k); g.quadraticCurveTo(-9*k,6*k,-11*k,-9*k);
    g.fillStyle = fill; g.fill(); if (outline) { g.lineWidth = 2; g.strokeStyle = outline; g.stroke(); }
    g.restore();
  }

  /* Two pictures side by side, sharing the pick's height (Cliff's pick on 30 Nov 2026, option C of
     https://claude.ai/artifact/CS3zWA1ohaurEB86ApzLys, after "it's hard to differentiate between
     which pick movements up or down are touching the string and which ones are not"):
     - from above: the strings light red one after another as the pick strums through them; when
       the pick passes in the air it turns white, grows (nearer to you) and casts a shadow;
     - from the side: the guitar's top is an edge and the six strings a column of dots, so a strum
       visibly goes through the dots and a stroke in the air visibly loops out away from them. */
  function draw(v){
    const cv = v.canvas, r = window.devicePixelRatio || 1, w = cv.clientWidth;
    if (!w) return;
    const compact = v.compact, hS = compact ? 104 : 176;
    const cw = (w - 16) / 8, h = hS + 10 + (cw - 4) + 16;
    if (cv._w !== w || cv._r !== r || cv._h !== h) { cv.width = Math.round(w*r); cv.height = Math.round(h*r); cv.style.height = h + "px"; cv._w = w; cv._r = r; cv._h = h; }
    const g = cv.getContext("2d"); g.setTransform(r,0,0,r,0,0); g.clearRect(0,0,w,h);
    const steps = v.steps, L = steps.length, kind = n => v.kindAt(n), p = v.pos(), live = p !== null, pp = live ? p : (v.rest != null ? v.rest : 0.22);
    // my view, right-handed: the neck points to my left; the mirror (a teacher facing me) and left-handed each flip it
    const neckLeft = (cfg.view === "me") === (cfg.hand === "R");

    /* the pick crosses the middle string exactly on each step's time, in that step's direction
       (dirOf). From one step to the next it swings half a cycle when the direction changes, and a
       whole cycle when it does not: then it crosses once more half way, out in the air. */
    const solo = v.solo !== null && (live || v.rest !== null);   // a Step stroke, or resting after one
    const cy = hS/2, sp = compact ? hS/11 : Math.min(20, hS/8.5), A = Math.min(sp * 4.1, cy - 18);
    const band = Math.min(0.95, (2.5 * sp + 4) / A);   // the outer strings (and a little of the pick), as a share of the swing
    const mo = solo ? soloMotion(kind, pp, v.solo) : motion(kind, pp);
    const dp = solo ? soloDepth(kind, pp, v.solo, band) : depth(kind, pp, band), air = dp > 0, py = cy + A * mo.y;

    /* the last stroke that touched the strings, and how long ago (in steps) */
    let lh = 9, lk = 0, ld = "-";
    if (live) {
      if (solo) { if (pp >= v.solo && hits(kind(v.solo))) { lh = pp - v.solo; lk = v.solo; ld = kind(v.solo); } }
      else for (let b = Math.floor(pp); b >= Math.floor(pp) - 6; b--) { const d = kind(b); if (hits(d)) { lh = pp - b; lk = b; ld = d; break; } }
    }
    let amp = 0; const mute = ld === "x";
    if (lh < 9 && !still()) amp = mute ? (lh < 0.6 ? Math.max(0, 1.2 - lh * 2) : 0) : Math.exp(-lh * 1.6) * (compact ? 3 : 4.5);
    /* a string lights red at the moment the pick reaches it on a strum (down lights the low E
       first) and stays lit until the stroke is over: the stroke is the touching crossing c nearest
       the pick, and the pick reaches string j at rel = segment * asin(its place) / pi */
    let c = null;
    if (live && !air) {
      if (solo) c = hits(kind(v.solo)) ? v.solo : null;
      else { const n = Math.round(pp); if (hits(kind(n)) && Math.abs(pp - n) < 0.45) c = n; }
    }
    const cMute = c !== null && kind(c) === "x", cS = c !== null && dirOf(kind, c) === "D" ? 1 : -1;
    const seg = out => solo ? 1 : out ? (dirOf(kind, c) === dirOf(kind, c + 1) ? 0.5 : 1) : (dirOf(kind, c - 1) === dirOf(kind, c) ? 0.5 : 1);
    const lit = j => {
      if (c === null || cMute) return false;
      const yn = cS * (j - 2.5) * sp / A, rel = pp - c;
      return rel >= seg(yn > 0) * Math.asin(Math.max(-1, Math.min(1, yn))) / Math.PI && rel < 0.45;
    };

    const sideW = Math.round(w * 0.4), topW = w - sideW - 6;
    const tx = neckLeft ? 0 : sideW + 6, sx0 = neckLeft ? topW + 6 : 0;
    const names = ["E","A","D","G","B","e"];

    /* from above: body, soundhole, the end of the neck, six strings (low E on top), the pick */
    g.save(); rr(g, tx, 0, topW, hS, 10); g.clip();
    g.fillStyle = C.wood; g.fillRect(tx, 0, topW, hS);
    const hx = tx + (neckLeft ? topW*0.40 : topW*0.60);
    g.fillStyle = C.hole; g.beginPath(); g.arc(hx, cy, hS*0.27, 0, Math.PI*2); g.fill();
    g.fillStyle = C.neck; g.fillRect(neckLeft ? tx : tx + topW*0.86, cy - sp*3.3, topW*0.14, sp*6.6);
    g.fillStyle = C.fret; g.fillRect(neckLeft ? tx + topW*0.14 : tx + topW*0.86 - 3, cy - sp*3.3, 3, sp*6.6);
    for (let j = 0; j < 6; j++) {
      const y = cy + (j - 2.5) * sp, on = lit(j);
      g.strokeStyle = on ? C.red : (mute && amp > 0 ? C.mute : C.string); g.lineWidth = (on ? 3.2 : 2.4) - j*0.28; g.beginPath();
      for (let x = tx; x <= tx + topW; x += 4) { const a = amp * Math.sin(((x - tx)/topW)*Math.PI) * Math.sin(x*0.22 + pp*9 + j); if (x === tx) g.moveTo(x, y + a); else g.lineTo(x, y + a); }
      g.stroke();
      if (!compact) { g.fillStyle = C.muted; g.font = "700 9px 'Open Sans', sans-serif"; g.textAlign = neckLeft ? "right" : "left"; g.fillText(names[j], neckLeft ? tx + topW - 4 : tx + 4, y + 3); }
    }
    const px = neckLeft ? hx + topW*0.22 : hx - topW*0.22, k = (compact ? 0.8 : 1) * (1 + 0.45 * dp);
    if (dp > 0.05) { g.save(); g.globalAlpha = 0.25 * dp; g.fillStyle = "#000"; g.beginPath(); g.ellipse(px + 10*dp, py + 14*dp, 12*k, 7*k, 0, 0, Math.PI*2); g.fill(); g.restore(); }
    arrow(g, px + (neckLeft ? 1 : -1) * (compact ? 24 : 30), py, compact ? 14 : 20, mo.down ? "D" : "U", air ? C.air : (mo.down ? C.ink : C.blue), 0.85, air);
    if (air) pickShape(g, px, py, k, 0, "rgba(255,255,255,.75)", C.air); else pickShape(g, px, py, k, 0, C.red, null);

    /* the caption says what the pick is doing now, the same as the pick: red against the strings
       (the strum's step and its name, a chk too), grey-blue in the air (the step just played and
       "Miss: in the air", or "In the air" on the way back after a strum), with the way the hand moves */
    /* the count follows the heard step, like the count row: before the pick reaches the middle
       string (a stroke coming in, or a Step's lead-in) the caption names the stroke with no count */
    const pre = live && ((c !== null && pp < c) || (solo && pp < v.solo));
    const hn = c !== null ? c : solo ? v.solo : !live ? mo.i : Math.floor(pp), hd = kind(hn);
    const word = air && hits(hd) ? "In the air" : label(hd);
    const txt = (pre ? "" : COUNT[modL(hn, L)] + "  ") + (mo.down ? "↓ " : "↑ ") + word;
    g.font = (compact ? "700 11px" : "700 13px") + " 'Open Sans', sans-serif";
    const tw = g.measureText(txt).width + 16, th = compact ? 19 : 22;
    let bx = Math.max(tx + 4, Math.min(tx + topW - tw - 4, neckLeft ? tx + topW*0.17 : tx + topW*0.83 - tw));
    bx = neckLeft ? Math.max(tx + 4, Math.min(bx, px - 16*k - 6 - tw)) : Math.min(tx + topW - tw - 4, Math.max(bx, px + 16*k + 6));   // clear of the pick where there is room
    g.fillStyle = air ? C.air : C.red; rr(g, bx, 6, tw, th, th/2); g.fill();
    g.fillStyle = "#fff"; g.textAlign = "left"; g.fillText(txt, bx + 8, compact ? 20 : 22);
    g.restore();

    /* from the side: the guitar's top as an edge facing the other picture, the strings as dots,
       the pick moving along them and out into the air, with a fading trail of where it has been */
    const od = neckLeft ? 1 : -1, strip = Math.max(12, sideW * 0.14);
    const face = neckLeft ? sx0 + strip : sx0 + sideW - strip, dx = face + od * (compact ? 12 : 16);
    const out = Math.max(20, Math.min(sideW - strip - (compact ? 12 : 16) - 34, 70));   // room for the arrow beside the pick
    const P = (d, y) => [dx + od * out * d, cy + A * y];
    g.save(); rr(g, sx0, 0, sideW, hS, 10); g.clip();
    g.fillStyle = "#f6efe4"; g.fillRect(sx0, 0, sideW, hS);
    g.fillStyle = C.wood2; g.fillRect(neckLeft ? sx0 : face, 0, strip, hS);
    g.fillStyle = C.wood; g.fillRect(neckLeft ? face - 5 : face, 0, 5, hS);
    if (!compact) { g.fillStyle = C.muted; g.font = "600 9px 'Open Sans', sans-serif"; g.textAlign = "center"; g.save(); g.translate(neckLeft ? sx0 + strip/2 - 2 : face + strip/2 + 2, cy); g.rotate(-Math.PI/2); g.fillText("GUITAR", 0, 3); g.restore(); }
    for (let j = 0; j < 6; j++) {
      const y = cy + (j - 2.5) * sp, on = lit(j);
      g.fillStyle = on ? C.red : (mute && amp > 0 ? C.mute : C.string); g.beginPath(); g.arc(dx, y, on ? (compact ? 4.5 : 5.5) : (compact ? 3 : 4), 0, Math.PI*2); g.fill();
    }
    if (live) {
      v.trail.push([dp, mo.y]); if (v.trail.length > 26) v.trail.shift();
      for (let t = 1; t < v.trail.length; t++) { const a0 = v.trail[t-1], b0 = v.trail[t]; if (Math.abs(b0[1] - a0[1]) > 0.6) continue;   // never join across a jump
        const a = P(...a0), b = P(...b0), al = (t / v.trail.length * 0.5).toFixed(3);
        g.strokeStyle = b0[0] > 0 ? "rgba(91,112,136," + al + ")" : "rgba(211,14,15," + al + ")"; g.lineWidth = 3; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    } else if (!solo) {   // resting: the whole bar's path, dashed
      g.save(); g.strokeStyle = "rgba(20,20,20,.18)"; g.setLineDash([3,4]); g.lineWidth = 1.5; g.beginPath();
      let y0 = null;
      for (let q = 0; q <= L + 1e-6; q += 0.02) { const y1 = motion(kind, q).y, pt = P(depth(kind, q, band), y1); if (y0 === null || Math.abs(y1 - y0) > 0.6) g.moveTo(pt[0], pt[1]); else g.lineTo(pt[0], pt[1]); y0 = y1; }   // never join across a jump
      g.stroke(); g.restore();
    }
    const sp0 = P(dp, mo.y);
    arrow(g, sp0[0] + od * (compact ? 15 : 19), sp0[1], compact ? 12 : 15, mo.down ? "D" : "U", air ? C.air : (mo.down ? C.ink : C.blue), 0.9, air);
    pickShape(g, sp0[0], sp0[1], compact ? 0.7 : 0.9, od * Math.PI/2, air ? "#fff" : C.red, air ? C.air : null);
    g.fillStyle = C.muted; g.font = (compact ? "600 8px" : "600 9px") + " 'Open Sans', sans-serif";
    if (air) { g.textAlign = neckLeft ? "right" : "left"; g.fillText(neckLeft ? "in the air →" : "← in the air", neckLeft ? sx0 + sideW - 6 : sx0 + 6, compact ? 11 : 13); }   // only while it is
    /* tests: what each drawn frame showed, and when: heard time, step position, swing, depth, the
       two picks' heights, whether the caption says "in the air", which strings are lit */
    g.restore();

    /* the count row */
    const top = hS + 10, cur = solo ? (live && pp >= v.solo ? modL(v.solo, L) : -1) : live ? modL(pp, L) : -1, x0 = 8 + ((w - 16) - cw * L) / 2;
    for (let n = 0; n < L; n++) {
      const cx = x0 + cw*n + cw/2, lt = n === cur, s = steps[n];
      g.fillStyle = lt ? C.red : C.soft; g.strokeStyle = lt ? C.red : C.line; g.lineWidth = 1;
      rr(g, cx - cw/2 + 2, top, cw - 4, cw - 4, 7); g.fill(); g.stroke();
      glyph(g, s, n, cx, top + (cw - 4)/2, cw*0.55, lt);
      g.fillStyle = lt ? C.red : C.muted; g.font = "600 11px 'Open Sans', sans-serif"; g.textAlign = "center";
      g.fillText(COUNT[n], cx, top + cw + 9);
    }
    /* tests: what each drawn frame showed, and when: heard time, step position, swing, depth, the
       two picks' heights, whether it is in the air, which strings are lit, the caption, the lit step */
    if (v.trace) v.trace.push([heardNow(), live ? pp : null, mo.y, dp, py, sp0[1], air, [0,1,2,3,4,5].map(lit), txt, cur]);
  }

  const fit = st => { const a = Array.isArray(st) && st.length ? st.slice(0, 8) : ["D","-","D","U","-","U","D","U"]; return a; };
  function create(canvas, o){
    o = o || {};
    const v = {
      canvas, compact: !!o.compact, steps: fit(o.steps),
      marks: [], shots: [], trail: [], solo: null, playing: false, oneShot: false, rest: null, raf: 0,
      /* where the pick is now, in eighth steps; null when nothing is playing */
      pos(){
        if (v.oneShot) return v.shotPos();
        if (!v.playing || !v.marks.length) return null;
        const t = heardNow(); if (t === null) return null;
        let m = null;
        for (let k = v.marks.length - 1; k >= 0; k--) if (v.marks[k].time <= t) { m = v.marks[k]; break; }
        if (!m) return null;   // the first booked step has not been heard yet (count-in, start delay)
        const p = m.step + (t - m.time) / m.spt;
        return Math.min(p, m.step + 1.5);   // after a stall the pick waits for the next booked step
      },
      mark(time, step, spt, what){
        if (!(spt > 0)) return;
        v.marks.push({ time, step, spt, what: (what === "D" || what === "U" || what === "x" || what === "-") ? what : undefined }); if (v.marks.length > 48) v.marks.shift();
      },
      start(){ v.marks = []; v.shots = []; v.trail = []; v.solo = null; v.playing = true; v.oneShot = false; v.rest = null; loop(); },
      stop(){ v.playing = false; v.oneShot = false; v.marks = []; v.trail = []; v.rest = null; if (v.raf) cancelAnimationFrame(v.raf); v.raf = 0; draw(v); },
      /* Step: the pick swings in from where it rests (half a step before) in the `lead` seconds
         before the sound at `time`, crosses the strings at `time`, follows through at the
         pattern's speed and comes to rest past the strings, half a step after */
      /* Taps queue (v.shots), so a quick second tap waits for the first stroke. Each stroke is its
         own half swing in its strum's direction (draw() uses v.solo): from the incoming side of
         the strings, through them at `time`, to rest on the far side. */
      once(time, step, spt, lead){
        lead = lead > 0 ? lead : 0.15;
        if (!v.oneShot) { v.marks = []; v.shots = []; } v.trail = [];
        v.shots.push({ time, step, spt, lead }); v.playing = true; v.oneShot = true; loop();
      },
      shotPos(){
        const t = heardNow(); if (t === null) return null;
        let k = -1; for (let j = v.shots.length - 1; j >= 0; j--) if (v.shots[j].time - v.shots[j].lead <= t) { k = j; break; }
        if (k < 0) return null;   // the first stroke has not begun: the pick stays where it rests
        const sh = v.shots[k]; v.solo = sh.step; v.rest = null;
        if (k === v.shots.length - 1 && t - sh.time >= sh.spt * 0.5) { v.rest = sh.step + 0.5; v.playing = false; v.oneShot = false; v.shots = []; return null; }
        return t < sh.time ? sh.step - 0.5 * (sh.time - t) / sh.lead : sh.step + Math.min(0.5, (t - sh.time) / sh.spt);
      },
      setSteps(steps){ v.steps = fit(steps || v.steps); draw(v); },
      /* what step n plays: what the caller said when it booked it, else the pattern */
      kindAt(n){ for (let k = v.marks.length - 1; k >= 0; k--) { const m = v.marks[k]; if (m.step === n && m.what !== undefined) return m.what; } return v.steps[modL(n, v.steps.length)]; },
      redraw(){ draw(v); },
      destroy(){ v.stop(); views.delete(v); }
    };
    function loop(){
      if (v.raf) return;
      const f = () => {
        v.raf = 0;
        if (!v.canvas.isConnected) { views.delete(v); return; }
        try { draw(v); } catch (e) { if (!v.failed && window.LGOps && LGOps.logError) LGOps.logError("strum picture", e); v.failed = true; }
        if (v.playing) v.raf = requestAnimationFrame(f);
      };
      v.raf = requestAnimationFrame(f);
    }
    views.add(v);
    draw(v);
    return v;
  }

  function redrawAll(){ views.forEach(v => { if (!v.canvas.isConnected) views.delete(v); else { v.canvas._w = 0; draw(v); } }); }
  window.addEventListener("resize", redrawAll);
  window.LGStrumVis = {
    create, COUNT, motion, depth,
    settings(){ return Object.assign({}, cfg); },
    set(key, val){ if (key === "view") cfg.view = val === "mirror" ? "mirror" : "me"; if (key === "hand") cfg.hand = val === "L" ? "L" : "R"; save(); redrawAll(); }
  };
})();
