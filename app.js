/* fingertip golf — physics carried over from the TouchBack Touch Bar prototype.
   Logical units: the lane is T = 60 thick (short axis); the long axis is 60 * aspect.
   radius R = T / 12 = 5 (half the prototype's T/6), so the ball is small in the lane. */
(function (global) {
'use strict';

const T = 60, R = T / 12;
const BUMPER_R = 8;
const START_ALONG = R + 2 + R * 1.4; // ball start, along the lane from the left/top end
const FLAG_ABOVE = 25; // how far the ⛳️ flag reaches above its cup, logical units (HOLE_SCALE 1.2)
// ⛳️ size. The dark cup in Noto's ⛳️ is only ~0.1 of the glyph height, so a cup wider than
// the ball would need a glyph taller than the lane. 1.2 is about the largest that keeps the
// flag inside a horizontal lane when the cup is centered across it.
const HOLE_SCALE = 1.2;
// dark cup of the ⛳️, in logical units, measured on Noto Color Emoji at HOLE_SCALE 1.2
const CUP_RX = 3.45, CUP_RY = 1.75;
const SINK_SPEED = 4.5;  // was 9
const PULL_SPEED = 7;    // was 14
const FLAG = '\u26F3\uFE0F';
// Where the cup sits inside the ⛳️ glyph, as fractions of its measureText bounding box
// (measured on Noto Color Emoji; Apple's glyph may differ slightly).
const CUP_FX = 0.516, CUP_FY = 0.678;
const FR = 0.986, E = 0.9;
const BALL_COLOR = '#F4F1EB';
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
// the single ball starts near the left/top end of the lane, centered across it
const HOLE_START = [1300 / 2170, 30 / 60];

const LAYOUTS = {
  plain:  { wide: false, bumper: false },
  wide:   { wide: true,  bumper: false },
  bumper: { wide: false, bumper: true  },
};
const LAYOUT_NAMES = Object.keys(LAYOUTS);

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

function createGame(opts) {
  opts = opts || {};
  const rnd = opts.random || Math.random;
  const S = {
    layout: 'plain',
    vertical: false,      // long axis is y
    L: 2170,              // logical length of the long axis
    balls: [],
    hole: { a: HOLE_START[0], c: HOLE_START[1], r: CUP_RX },
    bumper: null,         // {a, c, r}
    reduced: false,
  };

  function worldW() { return S.vertical ? T : S.L; }
  function worldH() { return S.vertical ? S.L : T; }
  // (along long axis, across short axis) -> (x, y)
  function xy(a, c) { return S.vertical ? [c, a] : [a, c]; }
  function ac(x, y) { return S.vertical ? [y, x] : [x, y]; }

  function startSpot() {
    return xy(START_ALONG, T / 2);
  }
  function makeBalls() {
    const [x, y] = startSpot();
    S.balls = [{ x, y, vx: 0, vy: 0, c: BALL_COLOR, sq: 0, a: 0, sink: 0, gone: false, t: 0 }];
  }
  function placeHole(a, c) {
    const [x, y] = xy(a, c);
    S.hole.x = x; S.hole.y = y;
  }
  function placeBumper() {
    if (!LAYOUTS[S.layout].bumper) { S.bumper = null; return; }
    const [x, y] = xy(0.5 * S.L, 0.5 * T);
    S.bumper = { x, y, r: BUMPER_R };
  }
  function overlapsBumper(x, y, pad) {
    if (!S.bumper) return false;
    return Math.hypot(x - S.bumper.x, y - S.bumper.y) < S.bumper.r + R + pad;
  }
  function moveHole() {
    for (let tries = 0; tries < 40; tries++) {
      const sa = START_ALONG;
      const lo = sa + 0.35 * S.L;                 // >= 35% of the lane from the start spot
      const hi = S.L - 3 * R;                     // >= 1.5 ball diameters from the far end wall
      const a = lo + rnd() * Math.max(0, hi - lo);
      const cLo = Math.max(3 * R, FLAG_ABOVE), cHi = T - 3 * R;
      const c = cLo + rnd() * Math.max(0, cHi - cLo);
      const [x, y] = xy(a, c);
      if (overlapsBumper(x, y, 8)) continue;
      if (Math.hypot(x - S.hole.x, y - S.hole.y) < S.L * 0.15) continue;  // actually somewhere new
      S.hole.x = x; S.hole.y = y; return;
    }
  }

  function holeRange() {
    const lo = START_ALONG + 0.35 * S.L;
    const hi = S.L - 3 * R;
    return [lo, Math.max(lo, hi)];
  }
  function placeInitialHole() {
    const [lo, hi] = holeRange();
    const a = Math.min(hi, Math.max(lo, HOLE_START[0] * S.L));
    const cLo = Math.max(3 * R, S.vertical ? 3 * R : FLAG_ABOVE + 1);
    const c = Math.min(T - 3 * R, Math.max(cLo, HOLE_START[1] * T));
    placeHole(a, c);
  }
  // keepHole: lane switch keeps the hole where it is (proportional position).
  function setLayout(name, keepHole) {
    if (!LAYOUTS[name]) name = 'plain';
    S.layout = name;
    placeBumper();
    makeBalls();
    if (!keepHole) placeInitialHole();
    if (S.bumper && overlapsBumper(S.hole.x, S.hole.y, 4)) {
      // hole stays; slide the bumper along the lane to the nearest free spot
      const [ha] = ac(S.hole.x, S.hole.y);
      const need = S.bumper.r + S.hole.r + 10;
      for (const dir of [-1, 1]) {
        const a = ha + dir * need;
        if (a > S.bumper.r + R && a < S.L - S.bumper.r - R) { const [x, y] = xy(a, 0.5 * T); S.bumper.x = x; S.bumper.y = y; break; }
      }
      // balls may now sit on the moved bumper: nudge them off along the lane
      for (const b of S.balls) {
        const [ba, bc] = ac(b.x, b.y); const [oa, oc] = ac(S.bumper.x, S.bumper.y);
        if (Math.hypot(ba - oa, bc - oc) < R + S.bumper.r + 2) {
          const na = oa + (ba <= oa ? -1 : 1) * (R + S.bumper.r + 4);
          const [x, y] = xy(clamp(na, R, S.L - R), bc); b.x = x; b.y = y;
        }
      }
    }
  }

  // Resize / rotate: keep every position as fractions of (long, short).
  function setGeometry(vertical, L) {
    const ov = S.vertical, oL = S.L;
    const conv = (o) => {
      const [a, c] = ov ? [o.y, o.x] : [o.x, o.y];
      return [a / oL, c / T];
    };
    const convV = (o) => {
      const [va, vc] = ov ? [o.vy, o.vx] : [o.vx, o.vy];
      return [va / oL, vc];
    };
    const put = (o, fa, fc) => { const [x, y] = xy(fa * L, fc * T); o.x = x; o.y = y; };
    const putV = (o, va, vc) => {
      const na = va * L;
      if (vertical) { o.vx = vc; o.vy = na; } else { o.vx = na; o.vy = vc; }
    };
    S.vertical = vertical;
    const fr = S.balls.map(b => [conv(b), convV(b)]);
    const hf = conv(S.hole);
    const bf = S.bumper ? conv(S.bumper) : null;
    S.L = L;
    S.balls.forEach((b, i) => { put(b, fr[i][0][0], fr[i][0][1]); putV(b, fr[i][1][0], fr[i][1][1]); });
    put(S.hole, hf[0], hf[1]);
    if (bf) put(S.bumper, bf[0], bf[1]);
  }

  function hit(b, nx, ny, speed) {
    const k = S.reduced ? 0.35 : 1;
    b.sq = Math.max(b.sq, Math.min(1, speed / 15) * k);
    b.a = Math.atan2(ny, nx);
  }

  function step(k) {
    const W = worldW(), H = worldH();
    for (const b of S.balls) {
      if (b.gone) {
        b.t -= k;
        if (b.t <= 0) {
          b.gone = false; b.sink = 0; b.fade = 0; b.vx = b.vy = 0;
          const [x, y] = startSpot();
          b.x = x; b.y = y;
        }
        continue;
      }
      if (b.sink > 0) {
        b.sink += k / 14;
        b.x += (S.hole.x - b.x) * 0.25 * k; b.y += (S.hole.y - b.y) * 0.25 * k;
        if (b.sink >= 1) { b.gone = true; b.t = 90; moveHole(); }
        continue;
      }
      if (b.fade !== undefined && b.fade < 1) b.fade = Math.min(1, b.fade + k / 30);
      {
        const dx = b.x - S.hole.x, dy = b.y - S.hole.y, d = Math.hypot(dx, dy), sp = Math.hypot(b.vx, b.vy);
        // cup radius = half the cup's width (the cup is drawn as a perspective ellipse, wider than tall)
        const sinkD = Math.max(0.5, CUP_RX - R * 0.3);
        if (d < sinkD && sp < SINK_SPEED) { b.sink = 0.001; b.vx = b.vy = 0; continue; }
        else if (d < CUP_RX && sp < PULL_SPEED) { b.vx -= dx * 0.02 * k; b.vy -= dy * 0.02 * k; }
      }
      b.x += b.vx * k; b.y += b.vy * k;
      const f = Math.pow(FR, k); b.vx *= f; b.vy *= f;
      if (Math.hypot(b.vx, b.vy) < 0.03) b.vx = b.vy = 0;
      if (b.x < R) { b.x = R; b.vx = -b.vx * E; hit(b, 1, 0, Math.abs(b.vx)); }
      if (b.x > W - R) { b.x = W - R; b.vx = -b.vx * E; hit(b, 1, 0, Math.abs(b.vx)); }
      if (b.y < R) { b.y = R; b.vy = -b.vy * E; hit(b, 0, 1, Math.abs(b.vy)); }
      if (b.y > H - R) { b.y = H - R; b.vy = -b.vy * E; hit(b, 0, 1, Math.abs(b.vy)); }
      if (S.bumper) {
        const o = S.bumper, dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy), min = R + o.r;
        if (d < min) {
          const nx = d > 0 ? dx / d : 1, ny = d > 0 ? dy / d : 0;
          b.x = o.x + nx * min; b.y = o.y + ny * min;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) { b.vx -= (1 + E) * vn * nx; b.vy -= (1 + E) * vn * ny; hit(b, nx, ny, -vn); }
        }
      }
      b.sq *= Math.pow(S.reduced ? 0.6 : 0.8, k);
    }
    for (let i = 0; i < S.balls.length; i++) for (let j = i + 1; j < S.balls.length; j++) {
      const a = S.balls[i], b = S.balls[j];
      if (a.gone || b.gone || a.sink > 0 || b.sink > 0) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > 0 && d < 2 * R) {
        const nx = dx / d, ny = dy / d, o = (2 * R - d) / 2;
        a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
        const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rv > 0) {
          const J = rv * (1 + E) / 2;
          a.vx -= J * nx; a.vy -= J * ny; b.vx += J * nx; b.vy += J * ny;
          const s = Math.min(1, rv / 15) * (S.reduced ? 0.35 : 1), an = Math.atan2(ny, nx);
          a.sq = Math.max(a.sq, s); b.sq = Math.max(b.sq, s); a.a = b.a = an;
        }
      }
    }
    // a pair pushed apart can end up past a wall; keep everyone inside
    for (const b of S.balls) {
      if (b.gone || b.sink > 0) continue;
      if (b.x < R) b.x = R; if (b.x > W - R) b.x = W - R;
      if (b.y < R) b.y = R; if (b.y > H - R) b.y = H - R;
    }
  }

  function draw(g) {
    const W = worldW(), H = worldH();
    g.fillStyle = '#0b0b0b'; g.fillRect(0, 0, W, H);
    if (S.bumper) {
      g.fillStyle = '#2a2825'; g.beginPath(); g.arc(S.bumper.x, S.bumper.y, S.bumper.r, 0, Math.PI * 2); g.fill();
    }
    const ball = S.balls[0];
    if (ball && !ball.gone && ball.sink > 0) drawBall(g, ball);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = (34 * HOLE_SCALE) + 'px ' + EMOJI;
    // place the glyph so the cup at the base of the flag sits on the hole center
    let ox = 0, oy = 0;
    const m = g.measureText ? g.measureText(FLAG) : null;
    if (m && m.actualBoundingBoxAscent !== undefined) {
      const bw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
      const bh = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      ox = -m.actualBoundingBoxLeft + CUP_FX * bw;
      oy = -m.actualBoundingBoxAscent + CUP_FY * bh;
    } else {
      ox = 0.02 * 34 * HOLE_SCALE; oy = 0.16 * 34 * HOLE_SCALE;
    }
    g.fillText(FLAG, S.hole.x - ox, S.hole.y - oy);
    if (ball && !ball.gone && !(ball.sink > 0)) drawBall(g, ball);
    g.globalAlpha = 1;
  }

  function drawBall(g, b) {
    {
      const k = b.sink > 0 ? 1 - b.sink : 1;
      g.globalAlpha = (b.fade === undefined ? 1 : b.fade) * (b.sink > 0 ? 1 - b.sink * 0.6 : 1);
      g.fillStyle = b.c; g.beginPath();
      g.ellipse(b.x, b.y, R * k * (1 - 0.1 * b.sq), R * k * (1 + 0.06 * b.sq), b.a, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  // Flick: velocity in logical units per 1/60s, from pointer history (last ~80ms).
  // The short-axis component is boosted x3 (the prototype did this for the thin bar),
  // and a nearly straight flick gets a small random sideways angle.
  function flickFromHistory(b, hist) {
    const p0 = hist[0], p1 = hist[hist.length - 1], dt = (p1[2] - p0[2]) || 16;
    let [la, lc] = ac((p1[0] - p0[0]) / dt * 16.7, (p1[1] - p0[1]) / dt * 16.7);
    la = clamp(la, -80, 80);
    lc = lc * 3;
    if (Math.abs(lc) < Math.abs(la) * 0.15) lc = (rnd() < .5 ? -1 : 1) * Math.abs(la) * (0.2 + rnd() * 0.3);
    lc = clamp(lc, -40, 40);
    const [vx, vy] = xy(la, lc);
    b.vx = vx; b.vy = vy;
  }
  function flick(i, vLong, vShort) {
    const b = S.balls[i];
    const [vx, vy] = xy(vLong, vShort || 0);
    b.vx = vx; b.vy = vy;
  }
  // press must start near the ball: within 3 ball-radii, 2D distance
  function pickBall(x, y) {
    const b = S.balls[0];
    if (!b || b.gone || b.sink > 0) return null;
    return Math.hypot(b.x - x, b.y - y) <= R * 3 ? b : null;
  }

  return { S, step, draw, setLayout, setGeometry, moveHole, flick, flickFromHistory, pickBall,
           worldW, worldH, xy, ac, LAYOUTS, LAYOUT_NAMES };
}

/* ---------------- browser wiring ---------------- */
function boot() {
  const doc = global.document;
  const canvas = doc.getElementById('c');
  const lane = doc.getElementById('lane');
  const another = doc.getElementById('another');
  const g = canvas.getContext('2d');
  const game = createGame();
  const S = game.S;
  const mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (mq) { S.reduced = mq.matches; mq.addEventListener && mq.addEventListener('change', e => { S.reduced = e.matches; }); }

  const params = new URLSearchParams(global.location.search);
  let layout = params.get('lane');
  if (!LAYOUT_NAMES.includes(layout)) layout = LAYOUT_NAMES[Math.floor(Math.random() * LAYOUT_NAMES.length)];
  let scale = 1; // css px per logical unit

  function computeLaneSize(vertical, wide) {
    const vw = global.innerWidth, vh = global.innerHeight;
    const cs = global.getComputedStyle(doc.querySelector('main'));
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const head = doc.querySelector('header').getBoundingClientRect().height;
    const foot = doc.querySelector('footer').getBoundingClientRect().height;
    const note = doc.querySelector('.note');
    const noteH = note.getBoundingClientRect().height + parseFloat(global.getComputedStyle(note).marginTop);
    const mainPadY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const availW = vw - padX;
    const availH = vh - head - foot - noteH - mainPadY;
    if (!vertical) {
      const w = Math.min(availW, 1600);
      let t = wide ? clamp(vh * 0.27, 220, 244) : clamp(vh * 0.25, 200, 224);
      t = Math.min(t, availH);        // lane + text must fit
      return [w, t];
    }
    const h = Math.min(availH, 1100);
    let t = wide ? clamp(vw * 0.63, 226, 250) : clamp(vw * 0.55, 200, 220);
    t = Math.min(t, availW);
    return [t, h];
  }

  let first = true;
  function relayout() {
    const vertical = global.innerHeight > global.innerWidth;
    const [w, h] = computeLaneSize(vertical, LAYOUTS[layout].wide);
    lane.style.width = w + 'px';
    lane.style.height = h + 'px';
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const dpr = Math.min(global.devicePixelRatio || 1, 3);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    const short = vertical ? cw : ch;
    scale = short / T;
    const L = (vertical ? ch : cw) / scale;
    if (first) { game.S.vertical = vertical; game.S.L = L; setLayoutReset(); first = false; }
    else game.setGeometry(vertical, L);
  }
  function setLayoutReset() { game.setLayout(layout); }

  function nextLane() {
    const others = LAYOUT_NAMES.filter(n => n !== layout);
    layout = others[Math.floor(Math.random() * others.length)];
    // keep the hole where it is (proportionally); only the balls reset for the new lane
    relayout();
    game.setLayout(layout, true);
  }
  another.addEventListener('click', e => { e.preventDefault(); nextLane(); another.blur(); });

  // pointer
  let drag = null;
  function pos(e) {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const [x, y] = pos(e);
    const b = game.pickBall(x, y);
    if (!b) return;
    drag = { b, h: [[x, y, performance.now()]] };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const [x, y] = pos(e), t = performance.now();
    drag.h.push([x, y, t]);
    const recent = drag.h.filter(p => t - p[2] < 80);
    drag.h = recent.length >= 2 ? recent : drag.h.slice(-2);
  });
  function release() {
    if (!drag) return;
    game.flickFromHistory(drag.b, drag.h);
    drag = null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => { drag = null; });

  let last = performance.now();
  function loop(t) {
    const k = Math.min(3, (t - last) / 16.7); last = t;
    for (let i = 0; i < 6; i++) game.step(k / 6);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const dpr = canvas.width / canvas.clientWidth;
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
    game.draw(g);
    requestAnimationFrame(loop);
  }

  global.addEventListener('resize', relayout);
  global.addEventListener('orientationchange', relayout);
  if (global.visualViewport) global.visualViewport.addEventListener('resize', relayout);
  relayout();
  requestAnimationFrame(loop);

  // debug / preview hook
  global.fingertipGolf = {
    game,
    flick: (i, vLong, vShort) => game.flick(i, vLong, vShort),
    setLane: (n) => { layout = n; relayout(); game.setLayout(layout, true); },
    state: () => ({ layout, vertical: S.vertical, L: S.L, balls: S.balls.map(b => ({ ...b })), hole: { ...S.hole }, bumper: S.bumper && { ...S.bumper } }),
  };
}

global.FingertipGolf = { createGame, LAYOUTS, LAYOUT_NAMES, T, R };
if (typeof module !== 'undefined' && module.exports) module.exports = global.FingertipGolf;
if (typeof document !== 'undefined' && document.getElementById && document.getElementById('c')) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
}
})(typeof window !== 'undefined' ? window : globalThis);
