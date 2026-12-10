/* fingertip golf — physics carried over from the TouchBack Touch Bar prototype.
   Logical units: the lane is T = 60 thick (short axis); the visible long axis is 60 * aspect.
   radius R = T / 18, so the ball is small in the lane.

   Course coordinates (u, c): u runs along the course in the direction of play
   (up on a portrait screen, right on a landscape screen), c runs across the lane, 0..T.
   S.cam is the course-u at the start edge of the view (bottom in portrait, left in landscape).
   The ball is stored in course coordinates (b.u, b.c); the view position (b.x, b.y) is
   derived from the camera every step, so tests and pointer code keep using x/y.

   Endless climb: holes are laid end to end along u. Hole n is generated from (seed, n). */
(function (global) {
'use strict';

const T = 60, R = T / 18;
const START_ALONG = R + 2 + R * 1.4; // tee, along the view from its start edge
// ⛳️ size, by font-size: ~32 CSS px on the phone lane, capped at 34 CSS px.
const GLYPH_CSS = 32, GLYPH_CSS_MAX = 34;
const GLYPH_REF_SCALE = 213 / 60;
// target = base center of the glyph; cup ~0.25em below the glyph's vertical center (text fallback only)
const CUP_BELOW_CENTER = 0.25;
// The flag is drawn from the Noto Emoji image (U+26F3, Apache 2.0), inlined below, so every phone
// shows the same small flag instead of its own emoji. Chrome draws the Noto Color Emoji bitmap at
// 128/109 of the font size, so the image box is font * 128/109 to match that look.
const FLAG_BOX_PER_EM = 128 / 109;
// the cup (dark hole at the foot of the pole) inside the 128x128 artwork, as a fraction of the box
const FLAG_CUP_FX = 66.76 / 128;
const FLAG_CUP_FY = 87.33 / 128;
const FLAG_SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'> <path fill='#94A61D' d='M5.35,78.58c0.29,8.9,14.31,9.69,21.42,15c9.72,7.25,13.51,21.75,24.72,26.04s27.03,6.43,45.15,2.31 s28.43-14.81,25.38-25.71c-3.79-13.51-20.76-26.7-54.38-30.32s-51.08,1.98-54.87,3.46C8.98,70.84,5.19,73.48,5.35,78.58z'/> <path fill='#B7D118' d='M20.84,75.45c0.78,4.23,10.22,4.94,16.48,13.02s8.9,14.87,18.29,18.62 c6.59,2.64,19.15,5.8,38.89-0.33c21.75-6.76,17.44-28.13-16.48-35.26C45.89,64.74,19.69,69.19,20.84,75.45z'/> <path fill='#4A4A29' d='M67.57,81.62c-6.13-0.27-10.37,1.6-10.37,6.04c0,3.79,4.6,5.41,10.37,5.41 c6.95,0,8.84-2.98,8.75-5.59C76.22,84.51,74.08,81.91,67.57,81.62z'/> <path fill='#F7C875' d='M66.59,3.75c-1.71,0-2.44,1.08-2.44,2.35c0,1.9,0,81,0,81s0.71,1.05,2.61,1.05 c1.89,0,2.62-1.05,2.62-1.05L69.02,5.38C69.02,5.38,68.67,3.75,66.59,3.75z'/> <path fill='#FF4F28' d='M117.29,16.92c0.26,0.44-3.01,4.02-7.77,6.68c-6.13,3.43-16.96,8.21-22.37,10.28 c-5.41,2.07-10.32,3.77-13.08,5.32c-2.06,1.16-4.51,4.69-5.05,4.24c-0.28-0.24-0.32-10.59-0.43-20.36 C68.49,14.15,68.76,6,68.93,5.83c0.36-0.36,1.17-0.63,1.9,0s6.8,3.39,15.28,5.91s15.68,4.21,21.72,4.48 C113.87,16.49,117.02,16.47,117.29,16.92z'/> </svg>";
// fraction of the swipe speed given to the ball; lower = less sensitive
const FLICK_GAIN = 0.6;
const SINK_SPEED = 4.5;
const PULL_SPEED = 7;
const FLAG = '\u26F3\uFE0F';
const FR = 0.986, E = 0.9;           // fairway friction, wall restitution
const F_GREEN = 0.9905;              // green rolls a bit longer
const F_ROUGH = 0.945;               // rough drags
const F_SAND = 0.72;                 // sand nearly stops the ball
const ROUGH_W = 0.08 * T;            // rough strip along each long edge
const GREEN_R = 15;                  // green circle around the cup
const WIND_ACC = 0.0011;             // per strength unit, per frame (logical units / frame^2)
const WIND_MAX = 0.5;                // wind never pushes a ball faster than this
const PAN_FRAMES = 48;               // 0.8 s
const BALL_COLOR = '#F4F1EB';
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const MONO = 'ui-monospace,Menlo,Consolas,"DejaVu Sans Mono",monospace';

const COL = {
  fairway: '#151515', rough: '#262b24', green: '#36432f',
  sand: '#6b5e44', sandEdge: '#8d7c5c', water: '#244656', waterEdge: '#3d6a7e',
  tee: '#8f877b', text: '#5a564f', textDim: '#45423d',
};

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

/* ---------------- seeded rng ---------------- */
function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// one stream per (seed, hole number, salt)
function rngFor(seed, n, salt) {
  return mulberry32((hashStr(String(seed) + ':' + n + ':' + (salt || '')) ^ 0x9e3779b9) >>> 0);
}
function daySeed(day) { return hashStr('day:' + day); }
function localDay(d) {
  d = d || new Date();
  const p = v => String(v).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

/* ---------------- geometry helpers ---------------- */
function pointInPoly(u, c, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ui, ci] = pts[i], [uj, cj] = pts[j];
    if ((ci > c) !== (cj > c) && u < (uj - ui) * (c - ci) / (cj - ci) + ui) inside = !inside;
  }
  return inside;
}
function distToSeg(pu, pc, au, ac, bu, bc) {
  const du = bu - au, dc = bc - ac, l2 = du * du + dc * dc;
  let t = l2 ? ((pu - au) * du + (pc - ac) * dc) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(pu - (au + du * t), pc - (ac + dc * t));
}
function distToPoly(u, c, pts) {
  if (pointInPoly(u, c, pts)) return 0;
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) d = Math.min(d, distToSeg(u, c, pts[j][0], pts[j][1], pts[i][0], pts[i][1]));
  return d;
}
function polyBounds(pts) {
  let u0 = Infinity, u1 = -Infinity, c0 = Infinity, c1 = -Infinity;
  for (const [u, c] of pts) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  return { u0, u1, c0, c1 };
}

/* ---------------- hole generation ----------------
   A hole is defined in fractions so it survives rotation:
     lenF   tee->cup distance / L
     cupCF  cup across / T
     hazards: offsets in fractions of L (along) and T (across)
   The absolute course-u of the tee is holes[n].teeU; hole n+1's tee is hole n's cup. */
function makeBlob(rng, cu, cc, ru, rc) {
  const n = 10 + Math.floor(rng() * 4), pts = [];
  const ph = rng() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const ang = ph + i / n * Math.PI * 2;
    const k = 0.74 + rng() * 0.4;
    pts.push([cu + Math.cos(ang) * ru * k, cc + Math.sin(ang) * rc * k]);
  }
  return pts;
}

// returns a hole definition (fractions). teeIn = {uF?} only the across of the tee matters for clearance.
function generateHoleDef(seed, n, teeCF) {
  const rng = rngFor(seed, n, 'hole');
  const lenF = 0.46 + rng() * 0.34;                  // cup 46%..80% of the view beyond the tee
  const cupCF = 0.24 + rng() * 0.52;
  const def = { n, lenF, cupCF, teeCF, hazards: [], wind: null };

  // hazards: 0, 1 or 2, between tee and cup
  const r = rng();
  const count = r < 0.28 ? 0 : r < 0.7 ? 1 : 2;
  const sides = rng() < 0.5 ? ['lo', 'hi'] : ['hi', 'lo'];
  for (let i = 0; i < count; i++) {
    const type = rng() < 0.5 ? 'sand' : 'water';
    // along: fraction of the tee->cup span, keep away from tee and from the green
    const spanLo = 0.22 + (count === 2 && i === 1 ? 0.32 : 0);
    const spanHi = count === 2 ? (i === 0 ? 0.5 : 0.8) : 0.78;
    const f = spanLo + rng() * (spanHi - spanLo);
    const ruF = 0.05 + rng() * 0.035;               // half-size along, fraction of L
    const rcF = 0.17 + rng() * 0.08;                // half-size across, fraction of T
    // hug one side so the other side stays open
    const side = sides[i];
    const ccF = side === 'lo' ? 0.08 + rng() * 0.12 : 0.92 - rng() * 0.12;
    const pts = makeBlob(rng, 0, 0, ruF, rcF);
    def.hazards.push({ type, f, ccF, ruF, rcF, shape: pts });
  }

  // wind: about 1 in 4 holes
  if (rng() < 0.26) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]];
    const d = dirs[Math.floor(rng() * dirs.length)];
    def.wind = { du: d[0], dc: d[1], strength: 1 + Math.floor(rng() * 3) };
  }
  return def;
}

/* ---------------- captions ---------------- */
const CAPTIONS = {
  fast:  ['too fast. obviously.', 'right over it. impressive, in a way.', 'it had plans. the hole was not one.'],
  water: ["it can't swim.", 'the water keeps it.', 'splash. back to dry land.'],
  sand:  ['sand. classic.', 'the bunker says stay.', 'sand. it happens to everyone.'],
  ace:   ['hole in one. nobody saw.', 'one flick. suspicious.', 'hole in one. noted by no one.'],
  many:  ['it went in. eventually.', 'persistence. or stubbornness.', 'it got there. eventually.'],
  idle:  ['still here.', 'the ball is waiting. patiently.', 'no rush.'],
};

/* ===================================================================== */
function createGame(opts) {
  opts = opts || {};
  const rnd = opts.random || Math.random;   // only for the small sideways flick jitter
  const S = {
    vertical: false,
    L: 2170,
    cam: 0,
    balls: [],
    hole: {},            // current cup, view coords {x, y} (+ u, c)
    holes: {},           // n -> hole record {n, teeU, teeC, cupU, cupC, def, hazards, wind}
    seed: opts.seed != null ? opts.seed : 1,
    n: opts.hole || 1,
    mode: 'endless',     // 'endless' | 'daily'
    pan: null,           // {from, to, t}
    phase: 'play',       // 'play' | 'sunk' | 'pan' | 'dailyDone'
    flicks: 0,
    reduced: false,
    events: [],          // caption triggers consumed by the page
  };

  /* ---- coordinate mapping ---- */
  function worldW() { return S.vertical ? T : S.L; }
  function worldH() { return S.vertical ? S.L : T; }
  // view-along a (from the start edge of the view) -> screen (x, y)
  function xy(a, c) { return S.vertical ? [c, S.L - a] : [a, c]; }
  function ac(x, y) { return S.vertical ? [S.L - y, x] : [x, y]; }
  function vxy(a, c) { return S.vertical ? [c, -a] : [a, c]; }
  function vac(x, y) { return S.vertical ? [-y, x] : [x, y]; }
  // course -> view
  function cxy(u, c) { return xy(u - S.cam, c); }
  function courseOf(x, y) { const [a, c] = ac(x, y); return [a + S.cam, c]; }

  function syncBall(b) { const [x, y] = cxy(b.u, b.c); b.x = x; b.y = y; const [vx, vy] = vxy(b.vu, b.vc); b.vx = vx; b.vy = vy; }
  function syncAll() {
    for (const b of S.balls) syncBall(b);
    const h = current();
    if (h) { const [x, y] = cxy(h.cupU, h.cupC); S.hole.x = x; S.hole.y = y; S.hole.u = h.cupU; S.hole.c = h.cupC; }
  }

  /* ---- holes ---- */
  function getHole(n) {
    if (S.holes[n]) return S.holes[n];
    let teeU, teeC;
    if (n <= 1 || !S.holes[n - 1]) {
      teeU = n <= 1 ? START_ALONG : (getHole(n - 1).cupU);
      teeC = n <= 1 ? T / 2 : getHole(n - 1).cupC;
    } else { teeU = S.holes[n - 1].cupU; teeC = S.holes[n - 1].cupC; }
    const def = generateHoleDef(S.seed, n, teeC / T);
    const h = { n, teeU, teeC, def };
    h.cupU = teeU + def.lenF * S.L;
    h.cupC = def.cupCF * T;
    h.hazards = def.hazards.map(z => {
      const cu = teeU + z.f * (h.cupU - teeU);
      const cc = z.ccF * T;
      const pts = z.shape.map(([du, dc]) => [cu + du * S.L, cc + dc * T]);
      return { type: z.type, u: cu, c: cc, pts, b: polyBounds(pts) };
    });
    h.wind = def.wind;
    S.holes[n] = h;
    separateHazards(h);
    return h;
  }
  function current() { return S.holes[S.n]; }

  // move hazards off the tee, the cup and its green; keep a fairway route past each one
  function shiftHazard(z, du) {
    z.u += du; z.pts = z.pts.map(([u, c]) => [u + du, c]); z.b = polyBounds(z.pts);
  }
  function minDistPolyTo(z, u, c) {
    let d = distToPoly(u, c, z.pts);
    return d;
  }
  function separateHazards(h) {
    const teeClear = R * 3 + 4;
    const cupClear = GREEN_R + R;
    for (const z of h.hazards) {
      for (let it = 0; it < 30; it++) {
        const dt = minDistPolyTo(z, h.teeU, h.teeC);
        const dc = minDistPolyTo(z, h.cupU, h.cupC);
        if (dt < teeClear) { shiftHazard(z, (teeClear - dt) + 0.5); continue; }
        if (dc < cupClear) { shiftHazard(z, -((cupClear - dc) + 0.5)); continue; }
        break;
      }
    }
    // drop a hazard that still cannot fit between tee and cup
    h.hazards = h.hazards.filter(z => minDistPolyTo(z, h.teeU, h.teeC) >= teeClear - 1e-6 && minDistPolyTo(z, h.cupU, h.cupC) >= cupClear - 1e-6);
  }

  function camForTee(h) { return h.teeU - START_ALONG; }

  function makeBall() {
    S.balls = [{ u: 0, c: 0, vu: 0, vc: 0, x: 0, y: 0, vx: 0, vy: 0, col: BALL_COLOR, sq: 0, a: 0, sink: 0, gone: false, t: 0 }];
  }
  function putBallOnTee(h, fade) {
    const b = S.balls[0];
    b.u = h.teeU; b.c = h.teeC; b.vu = b.vc = 0;
    b.sink = 0; b.water = 0; b.gone = false; b.advanced = false; b.fade = fade ? 0 : 1; b.shot = null;
    b.dry = [b.u, b.c];
    syncBall(b);
  }

  // start / restart at hole n with seed
  function startRun(seed, n, mode) {
    S.seed = seed; S.n = n; S.mode = mode || 'endless';
    S.holes = {}; S.pan = null; S.phase = 'play'; S.flicks = 0;
    // rebuild chain from hole 1 so tee positions are deterministic
    for (let i = 1; i <= n; i++) getHole(i);
    getHole(n + 1);
    const h = current();
    S.cam = camForTee(h);
    if (!S.balls.length) makeBall();
    putBallOnTee(h, false);
    syncAll();
  }

  /* ---- surfaces ---- */
  function hazardAt(u, c) {
    for (const k of [S.n - 1, S.n, S.n + 1]) {
      const h = S.holes[k]; if (!h) continue;
      for (const z of h.hazards) {
        const bb = z.b;
        if (u < bb.u0 || u > bb.u1 || c < bb.c0 || c > bb.c1) continue;
        if (pointInPoly(u, c, z.pts)) return z;
      }
    }
    return null;
  }
  function onGreen(u, c) {
    for (const k of [S.n - 1, S.n, S.n + 1]) {   // the previous green stays, and it is where this tee is
      const h = S.holes[k]; if (!h) continue;
      if (Math.hypot(u - h.cupU, c - h.cupC) < GREEN_R) return true;
    }
    return false;
  }
  function surfaceAt(u, c) {
    const z = hazardAt(u, c);
    if (z) return z.type;
    if (onGreen(u, c)) return 'green';
    if (c < ROUGH_W || c > T - ROUGH_W) return 'rough';
    return 'fairway';
  }
  function frictionAt(u, c) {
    const s = surfaceAt(u, c);
    return s === 'sand' ? F_SAND : s === 'rough' ? F_ROUGH : s === 'green' ? F_GREEN : FR;
  }

  /* ---- events / captions ---- */
  function emit(kind) { S.events.push(kind); }

  /* ---- sink / advance ---- */
  function onSunk() {
    if (S.mode === 'daily') { S.phase = 'dailyDone'; emit('dailyDone'); return; }
    // endless: pan so the finished cup becomes the next tee
    const next = getHole(S.n + 1);
    getHole(S.n + 2);
    S.pan = { from: S.cam, to: camForTee(next), t: 0 };
    S.phase = 'pan';
  }
  function finishPan() {
    S.cam = S.pan.to;
    S.pan = null;
    S.n += 1;
    S.flicks = 0;
    S.phase = 'play';
    // forget holes far behind
    for (const k of Object.keys(S.holes)) if (+k < S.n - 1) delete S.holes[k];
    putBallOnTee(current(), true);
    syncAll();
    emit('advanced');
  }

  function hit(b, nu, nc, speed) {
    const k = S.reduced ? 0.35 : 1;
    b.sq = Math.max(b.sq, Math.min(1, speed / 15) * k);
    const [nx, ny] = vxy(nu, nc);
    b.a = Math.atan2(ny, nx);
  }

  /* ---- step ---- */
  function step(k) {
    // camera pan
    if (S.banner) S.banner.age += k;
    if (S.pan) {
      S.pan.t += k / PAN_FRAMES;
      const t = clamp(S.pan.t, 0, 1);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      S.cam = S.pan.from + (S.pan.to - S.pan.from) * e;
      if (t >= 1) finishPan();
      syncAll();
      return;
    }
    const b = S.balls[0];
    if (!b) return;

    if (b.gone) {
      b.t -= k;
      if (b.t <= 0 && !b.advanced) { b.advanced = true; b.sink = 0; onSunk(); }   // ball stays hidden; putBallOnTee brings it back
      syncBall(b);
      return;
    }
    if (b.sink > 0) {
      b.sink += k / 14;
      b.u += (S.hole.u - b.u) * 0.25 * k; b.c += (S.hole.c - b.c) * 0.25 * k;
      if (b.sink >= 1) { b.gone = true; b.t = 36; }   // short pause, then pan
      syncBall(b);
      return;
    }
    if (b.water > 0) {
      // sinking in water: fade, then drop at the last dry spot
      b.water += k / 22;
      if (b.water >= 1) {
        b.water = 0; b.vu = b.vc = 0;
        b.u = b.dry[0]; b.c = b.dry[1]; b.fade = 0;
      }
      syncBall(b);
      return;
    }
    if (b.fade !== undefined && b.fade < 1) b.fade = Math.min(1, b.fade + k / 30);
    if (S.phase === 'dailyDone') { syncBall(b); return; }

    const h = current();
    // cup
    {
      const dx = b.u - h.cupU, dy = b.c - h.cupC, d = Math.hypot(dx, dy), sp = Math.hypot(b.vu, b.vc);
      if (d < 0.9 * R && sp < SINK_SPEED) {
        b.sink = 0.001; b.vu = b.vc = 0;
        S.banner = { n: S.n, strokes: S.flicks, age: 0, hole: h };
        if (S.flicks === 1) emit('ace');
        else if (S.flicks > 6) emit('many');
        else emit({ kind: 'in', strokes: S.flicks });
        syncBall(b); return;
      }
      else if (d < 1.6 * R && sp < PULL_SPEED) { b.vu -= dx * 0.02 * k; b.vc -= dy * 0.02 * k; }
      // skipped over the cup: fast, close, and moving away
      if (d < 3.2 * R && sp >= SINK_SPEED && b.shot && !b.shot.skipSaid) {
        const away = (b.vu * dx + b.vc * dy) > 0;
        if (b.shot.minD !== undefined && d > b.shot.minD + 0.05 && away && b.shot.minD < 3.2 * R) {
          b.shot.skipped = true;   // said only if this shot ends without sinking
        }
      }
      if (b.shot) b.shot.minD = Math.min(b.shot.minD === undefined ? Infinity : b.shot.minD, d);
    }

    const sp0 = Math.hypot(b.vu, b.vc);
    // wind: gentle, only while the ball is rolling
    if (h.wind && sp0 > 0.05) {
      const w = h.wind, acc = WIND_ACC * w.strength;
      const nu = b.vu + w.du * acc * k, nc = b.vc + w.dc * acc * k;
      // don't let wind alone accelerate past WIND_MAX
      if (Math.hypot(nu, nc) <= Math.max(sp0, WIND_MAX)) { b.vu = nu; b.vc = nc; }
    }

    const pu = b.u, pc = b.c;
    b.u += b.vu * k; b.c += b.vc * k;
    const surf = surfaceAt(b.u, b.c);
    const f = Math.pow(surf === 'water' ? FR : frictionAt(b.u, b.c), k);
    b.vu *= f; b.vc *= f;
    if (Math.hypot(b.vu, b.vc) < 0.03) b.vu = b.vc = 0;

    if (surf === 'water') {
      b.water = 0.001; b.vu = b.vc = 0;
      // last dry spot: the position before this move, nudged back if needed
      let du = pu, dc = pc;
      if (surfaceAt(du, dc) === 'water') { du = b.dry ? b.dry[0] : h.teeU; dc = b.dry ? b.dry[1] : h.teeC; }
      b.dry = [du, dc];
      emit('water');
      syncBall(b);
      return;
    }
    b.dry = [b.u, b.c];

    // walls: the two long edges, and the two ends of the view
    const lo = S.cam + R, hi = S.cam + S.L - R;
    if (b.c < R) { b.c = R; b.vc = -b.vc * E; hit(b, 0, 1, Math.abs(b.vc)); }
    if (b.c > T - R) { b.c = T - R; b.vc = -b.vc * E; hit(b, 0, 1, Math.abs(b.vc)); }
    // the two ends of the view stop the ball instead of bouncing it back toward the hole
    if (b.u < lo) { b.u = lo; if (b.vu < 0) b.vu = 0; }
    if (b.u > hi) { b.u = hi; if (b.vu > 0) b.vu = 0; }

    // stopped in sand
    const sp = Math.hypot(b.vu, b.vc);
    if (b.shot && !b.shot.moved && sp0 > 0.5) b.shot.moved = true;
    if (sp === 0 && b.shot && b.shot.moved && b.shot.skipped && !b.shot.skipSaid) {
      b.shot.skipSaid = true; emit('fast');
    }
    if (sp === 0 && b.shot && b.shot.moved && !b.shot.sandSaid && surfaceAt(b.u, b.c) === 'sand') {
      b.shot.sandSaid = true; emit('sand');
    }
    b.sq *= Math.pow(S.reduced ? 0.6 : 0.8, k);
    syncBall(b);
  }

  /* ---- drawing ---- */
  function blobPath(g, pts) {
    // smooth closed curve through midpoints
    const n = pts.length;
    const mid = (i, j) => [(pts[i][0] + pts[j][0]) / 2, (pts[i][1] + pts[j][1]) / 2];
    const m0 = mid(n - 1, 0);
    g.beginPath(); g.moveTo(m0[0], m0[1]);
    for (let i = 0; i < n; i++) {
      const p = pts[i], m = mid(i, (i + 1) % n);
      g.quadraticCurveTo(p[0], p[1], m[0], m[1]);
    }
    g.closePath();
  }


  /* ---- course texture: deterministic, anchored to course coords so it scrolls with the course ---- */
  function hash2(i, j, salt) {
    let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(salt | 0, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  // value noise, smooth, 0..1
  function vnoise(x, y, salt) {
    const i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = hash2(i, j, salt), b = hash2(i + 1, j, salt), c = hash2(i, j + 1, salt), d = hash2(i + 1, j + 1, salt);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  }
  function fbm(x, y, salt) {
    return 0.55 * vnoise(x, y, salt) + 0.3 * vnoise(x * 2.1, y * 2.1, salt + 1) + 0.15 * vnoise(x * 4.3, y * 4.3, salt + 2);
  }
  // Pre-rendered, seamless texture tiles in course coordinates (u along, c across).
  // Built once per scale; drawing is just drawImage, so frames stay cheap.
  const TILE_U = 120;                 // logical units along the course per tile
  const tiles = {};
  let tileKey = '';
  function buildTile(kind, ppu) {
    const cv = document.createElement('canvas');
    const w = Math.max(2, Math.round(TILE_U * ppu)), h = Math.max(2, Math.round(T * ppu));
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(w, h), D = img.data;
    // periodic noise so the tile repeats without a seam along u
    const per = TILE_U;
    const pn = (u, c, salt, freq) => {
      const a = u / per * Math.PI * 2;
      const r = per * freq / (Math.PI * 2);
      return vnoise(Math.cos(a) * r + 50, Math.sin(a) * r + c * freq + 50, salt);
    };
    for (let py = 0; py < h; py++) {
      const c = (py + 0.5) / ppu;
      for (let px = 0; px < w; px++) {
        const u = (px + 0.5) / ppu;
        let r, gg, b;
        if (kind === 'fairway') {
          const grain = hash2(px, py, 3) - 0.5;
          const mott = 0.6 * pn(u, c, 5, 0.05) + 0.4 * pn(u, c, 6, 0.14) - 0.5;
          // mowing stripes across the lane, soft-edged
          const stripe = Math.tanh(Math.sin(u / 15 * Math.PI * 2) * 2.2);
          const v = 25 + grain * 10 + mott * 8 + stripe * 3.2;
          r = v; gg = v + 1.2; b = v - 1.2;
        } else if (kind === 'rough') {
          const grain = hash2(px, py, 7) - 0.5;
          const clump = pn(u, c, 9, 0.25) - 0.5;
          const v = 41 + grain * 16 + clump * 12;
          r = v - 3; gg = v + 3; b = v - 5;
        } else if (kind === 'green') {
          const grain = hash2(px, py, 13) - 0.5;
          const v = 56 + grain * 7 + (pn(u, c, 14, 0.3) - 0.5) * 5;
          r = v - 9; gg = v + 5; b = v - 13;
        } else if (kind === 'sand') {
          const grain = hash2(px, py, 23) - 0.5;
          const fine = hash2(px >> 1, py >> 1, 24) - 0.5;
          // faint rake lines running across the lane, slightly wavering
          const rake = Math.sin((c * 1.15 + 0.9 * (pn(u, c, 21, 0.07) - 0.5)) * Math.PI * 2 * 0.55);
          const v = 101 + grain * 20 + fine * 8 + rake * 5;
          r = v; gg = v * 0.9; b = v * 0.68;
        } else { // water
          const rip = Math.sin((u * 0.32 + 1.4 * (pn(u, c, 31, 0.05) - 0.5)) * Math.PI * 2 * 0.5);
          const rip2 = pn(u, c, 33, 0.25) - 0.5;
          const glint = Math.pow(Math.max(0, rip), 3);
          const v = 62 + glint * 16 + rip2 * 7;
          r = v * 0.40; gg = v * 0.76; b = v;
        }
        const o = (py * w + px) * 4;
        D[o] = r; D[o + 1] = gg; D[o + 2] = b; D[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }
  function paintTexture(g, kind, uLo, uHi) {
    const m = g.getTransform();
    const ppu = Math.max(1, Math.min(6, Math.hypot(m.a, m.b)));
    const key = ppu.toFixed(2);
    if (key !== tileKey) { for (const k in tiles) delete tiles[k]; tileKey = key; }
    const tile = tiles[kind] || (tiles[kind] = buildTile(kind, ppu));
    const first = Math.floor(uLo / TILE_U) * TILE_U;
    g.save();
    g.imageSmoothingEnabled = true;
    for (let u = first; u < uHi; u += TILE_U) g.drawImage(tile, u, 0, TILE_U, T);
    g.restore();
  }

  function draw(g, scale) {
    scale = scale || 1;
    const W = worldW(), H = worldH();
    g.save();
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    g.fillStyle = COL.fairway; g.fillRect(0, 0, W, H);

    // transform course (u, c) -> view (x, y)
    if (S.vertical) g.transform(0, -1, 1, 0, 0, S.L + S.cam);
    else g.transform(1, 0, 0, 1, -S.cam, 0);

    const uLo = S.cam - 5, uHi = S.cam + S.L + 5;
    // rough strips along the long edges
    // fairway texture over the flat fill
    g.save(); g.beginPath(); g.rect(uLo, 0, uHi - uLo, T); g.clip();
    paintTexture(g, 'fairway', uLo, uHi);
    g.restore();

    // rough along the long edges: straight band that fades into the fairway
    for (const side of [0, 1]) {
      g.save(); g.beginPath();
      const rw = ROUGH_W * 1.6;
      if (side) g.rect(uLo, T - rw, uHi - uLo, rw); else g.rect(uLo, 0, uHi - uLo, rw);
      g.clip();
      paintTexture(g, 'rough', uLo, uHi);
      const grd = side ? g.createLinearGradient(0, T - rw, 0, T) : g.createLinearGradient(0, rw, 0, 0);
      grd.addColorStop(0, 'rgba(21,21,21,0.85)'); grd.addColorStop(1, 'rgba(21,21,21,0)');
      g.fillStyle = grd; g.fillRect(uLo, side ? T - rw : 0, uHi - uLo, rw);
      g.restore();
    }

    const vis = [];
    for (const k of [S.n - 1, S.n, S.n + 1, S.n + 2]) { const h = S.holes[k]; if (h && !vis.includes(h)) vis.push(h); }

    // greens
    for (const h of vis) {
      if (h.cupU < uLo - GREEN_R || h.cupU > uHi + GREEN_R) continue;
      g.save();
      g.beginPath();
      const gn = 28;
      for (let i = 0; i <= gn; i++) {
        const a = i / gn * Math.PI * 2;
        const k = 0.82 + 0.3 * vnoise(Math.cos(a) * 1.6 + h.n * 3.1, Math.sin(a) * 1.6, 51);
        const x = h.cupU + Math.cos(a) * GREEN_R * k, y = h.cupC + Math.sin(a) * GREEN_R * k * 0.9;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath(); g.clip();
      paintTexture(g, 'green', uLo, uHi);
      g.restore();
    }
    // hazards
    for (const h of vis) for (const z of h.hazards) {
      if (z.b.u1 < uLo || z.b.u0 > uHi) continue;
      g.save();
      blobPath(g, z.pts); g.clip();
      paintTexture(g, z.type === 'sand' ? 'sand' : 'water', uLo, uHi);
      // soft inner shading instead of an outline: sand darker toward its rim (a dug-out bunker),
      // water darker in the middle
      const cu = (z.b.u0 + z.b.u1) / 2, cc = (z.b.c0 + z.b.c1) / 2;
      const rad = Math.max(z.b.u1 - z.b.u0, z.b.c1 - z.b.c0) / 2;
      const rg = g.createRadialGradient(cu, cc, rad * 0.25, cu, cc, rad * 1.05);
      if (z.type === 'sand') {
        rg.addColorStop(0, 'rgba(255,240,205,0.06)'); rg.addColorStop(0.7, 'rgba(40,32,18,0.05)'); rg.addColorStop(1, 'rgba(30,24,12,0.38)');
      } else {
        rg.addColorStop(0, 'rgba(4,12,18,0.35)'); rg.addColorStop(0.75, 'rgba(4,12,18,0.08)'); rg.addColorStop(1, 'rgba(150,190,205,0.10)');
      }
      g.fillStyle = rg; g.fillRect(z.b.u0 - 1, z.b.c0 - 1, z.b.u1 - z.b.u0 + 2, z.b.c1 - z.b.c0 + 2);
      g.restore();
    }
    // tee markers: a tiny pair of dots across the lane, either side of the tee spot
    for (const h of vis) {
      if (h.n < S.n) continue;
      if (h.teeU < uLo || h.teeU > uHi) continue;
      g.fillStyle = COL.tee;
      for (const s of [-1, 1]) {
        g.beginPath(); g.arc(h.teeU, h.teeC + s * 7.5, 0.9, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();

    // ball (under the glyph)
    const ball = S.balls[0];
    if (ball && !ball.gone) { drawClub(g, ball, performance.now()); drawBall(g, ball); }

    // current cup glyph; during/after a daily finish it's still the current one
    const cssFont = Math.min(GLYPH_CSS_MAX, GLYPH_CSS * scale / GLYPH_REF_SCALE);
    const font = cssFont / scale;
    const cur = current();
    const next = S.holes[S.n + 1];
    const glyphs = [];
    if (cur && !(S.pan && S.mode === 'endless')) glyphs.push(cur);
    if (S.pan && next) glyphs.push(next);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const h of glyphs) {
      const [x, y] = cxy(h.cupU, h.cupC);
      if (y < -font || y > H + font || x < -font || x > W + font) continue;
      drawFlag(g, x, y, font);
      if (h.wind && h.n === (S.pan ? S.n + 1 : S.n)) drawWind(g, scale, h, x, y, font, W, H);
    }

    drawCorner(g, scale, W);
    drawBanner(g, scale, W, H);
    g.globalAlpha = 1;
  }

  // Noto flag image; loaded once. Until it is ready (or if it fails) the text glyph is used.
  let flagImg = null, flagOk = false;
  if (typeof Image !== 'undefined') {
    flagImg = new Image();
    flagImg.onload = () => { flagOk = flagImg.naturalWidth > 0; };
    flagImg.onerror = () => { flagOk = false; };
    flagImg.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(FLAG_SVG);
  }
  function drawFlag(g, x, y, font) {
    if (flagOk) {
      // put the image's cup on the sink target (x, y)
      const box = font * FLAG_BOX_PER_EM;
      g.drawImage(flagImg, x - FLAG_CUP_FX * box, y - FLAG_CUP_FY * box, box, box);
      return;
    }
    g.font = font + 'px ' + EMOJI;
    g.fillStyle = '#fff';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(FLAG, x, y - CUP_BELOW_CENTER * font);
  }

  function windArrow(w) {
    // screen direction of the wind
    const [sx, sy] = vxy(w.du, w.dc);
    const ax = Math.abs(sx), ay = Math.abs(sy);
    if (ax > ay * 2) return sx > 0 ? '\u2192' : '\u2190';
    if (ay > ax * 2) return sy > 0 ? '\u2193' : '\u2191';
    if (sx > 0) return sy > 0 ? '\u2198' : '\u2197';
    return sy > 0 ? '\u2199' : '\u2196';
  }
  function drawWind(g, scale, h, x, y, font, W, H) {
    const px = Math.min(10, 9.5 * scale / GLYPH_REF_SCALE + 1);
    const fs = px / scale;
    g.font = fs + 'px ' + MONO;
    g.fillStyle = COL.text;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // beside the flag, on the side with more room
    const off = font * 0.95;
    let tx = x + off + fs * 2.6;
    if (tx + fs * 3.2 > W - fs) tx = x - off - fs * 2.6;
    const ty = y - font * 0.8;
    g.fillText('wind ' + windArrow(h.wind) + ' ' + h.wind.strength, clamp(tx, fs * 2.2, W - fs * 2.2), clamp(ty, fs, H - fs));
  }
  function drawCorner(g, scale, W) {
    const px = Math.min(10, 9.5 * scale / GLYPH_REF_SCALE + 1);
    const fs = px / scale;
    g.font = fs + 'px ' + MONO;
    g.fillStyle = '#cfc8bc';
    // top-left: the far end is where a ball that runs past the hole comes to rest
    g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText(S.mode === 'daily' ? 'today' : 'hole ' + S.n, fs * 0.8, fs * 0.7);
  }

  /* ---- sunk banner: "in." with the flicks it took, centered just below the green ---- */
  function drawBanner(g, scale, W, H) {
    const bn = S.banner;
    if (!bn) return;
    const fadeIn = Math.min(1, bn.age / 6);
    const fadeOut = S.pan ? Math.max(0, 1 - Math.max(0, S.pan.t - 0.55) / 0.4) : 1;
    const alpha = fadeIn * fadeOut;
    if (alpha <= 0.01) { if (S.pan && S.pan.t >= 0.9) S.banner = null; return; }
    const h = bn.hole;
    const [x, y] = cxy(h.cupU, h.cupC);
    const px = 17 * Math.min(1.15, Math.max(0.9, scale / GLYPH_REF_SCALE));
    const fs = px / scale;
    const strokes = bn.strokes;
    const line2 = strokes === 1 ? 'one flick.' : strokes + ' flicks.';
    const rise = (1 - fadeIn) * fs * 0.6;   // small settle upward as it appears
    g.save();
    g.globalAlpha = alpha;
    g.font = fs + 'px ' + MONO;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let tx = x, ty;
    if (S.vertical) {
      ty = y + GREEN_R * 1.05 + fs * 1.5 + rise;
    } else {
      // horizontal lane is short: sit beside the green, on the side with more room
      const gap = GREEN_R * 1.15 + fs * 0.8;
      const w2 = Math.max(g.measureText('in.').width, g.measureText(line2).width * 0.82);
      tx = x - gap - w2 / 2;
      if (tx - w2 / 2 < fs) tx = x + gap + w2 / 2;
      ty = y - fs * 0.55 + rise;
    }
    g.fillStyle = '#f4efe6';
    g.fillText('in.', tx, ty);
    g.fillStyle = '#d2cbc0';
    g.font = (fs * 0.82) + 'px ' + MONO;
    g.fillText(line2, tx, ty + fs * 1.3);
    g.restore();
    g.globalAlpha = 1;
  }


  /* ---- club: a slim blade putter behind the ball. Shown while the ball waits; fades out once it rolls. ---- */
  const club = { ang: null, swing: 0, last: 0, vis: 1, mirror: 1, wantMirror: 1 };
  function strokeAngle() {
    const [fx, fy] = vxy(1, 0);
    return Math.atan2(fy, fx);
  }
  // club outline in its own frame: +x is the stroke direction, the head sits behind the ball at -x,
  // the shaft leaves the heel on the +y side
  const CLUB_PTS = (() => {
    const gap = R + 0.9, depth = 1.05, half = 2.9;
    const face = -gap, back = face - depth;
    const hx = (face + back) / 2 - 0.2, hy = half - 0.2;
    return [[face, -half], [face, half], [back, -half], [back, half],
      [hx, hy], [hx - 1.6, hy + 2.2], [hx - 2.6, hy + 9.5]];
  })();
  // Resting club always stands behind the ball on the line from the hole through the ball,
  // so the face points at the hole, even when the ball is parked past the hole or at the far end.
  // The shaft keeps its usual lifted side: right in portrait, below in landscape.
  // It may stick out past the lane into the black margin; the canvas is padded for that.
  function restingClubPose(b) {
    const fallback = strokeAngle();
    let du = S.hole.u - b.u, dc = S.hole.c - b.c;
    if (Math.hypot(du, dc) < R * 1.2) { du = 1; dc = 0; }
    const [tx, ty] = vxy(du, dc);
    const want = Math.atan2(ty, tx);
    const a = Number.isFinite(want) ? want : fallback;
    const tip = CLUB_PTS[CLUB_PTS.length - 1];
    const ca = Math.cos(a), sa = Math.sin(a);
    const shaft = mir => {
      const ly = tip[1] * mir;
      return [tip[0] * ca - ly * sa, tip[0] * sa + ly * ca];
    };
    const pref = S.vertical ? [1, 0] : [0, 1];
    const s1 = shaft(1), sm = shaft(-1);
    const mirror = (sm[0] * pref[0] + sm[1] * pref[1]) > (s1[0] * pref[0] + s1[1] * pref[1]) ? -1 : 1;
    return { ang: a, mirror };
  }
  // Swiping does not turn the club. It keeps facing the hole.
  function setClubAim() {}
  function swingClub() { club.swing = 1; }
  function drawClub(g, b, t) {
    const dt = club.last ? Math.min(3, (t - club.last) / 16.7) : 1;
    club.last = t;
    if (club.swing > 0) club.swing = Math.max(0, club.swing - dt / 22);
    const moving = Math.hypot(b.vu, b.vc) > 0.15;
    const want = moving ? 0 : 1;
    club.vis += (want - club.vis) * Math.min(1, dt / (want ? 9 : 2.5));
    const pose = restingClubPose(b);
    const base = pose.ang;
    if (club.ang === null) club.ang = base;
    if (!moving && club.swing === 0) {
      // settle back to addressing the hole once the ball has stopped
      club.wantMirror = pose.mirror;
      let d = base - club.ang;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      club.ang += d * Math.min(1, dt / 10);
    }
    let alpha = (b.fade === undefined ? 1 : b.fade) * (b.sink > 0 ? 1 - b.sink : 1);
    if (b.water > 0) alpha *= 1 - b.water;
    alpha *= club.vis;
    if (alpha <= 0.01) return;
    const a = club.ang;
    // swing: small pull-back, then through
    const sw = club.swing;
    const push = sw > 0.7 ? -(sw - 0.7) / 0.3 * 1.0 : Math.sin((0.7 - sw) / 0.7 * Math.PI) * 1.3;
    g.save();
    g.globalAlpha = alpha;
    club.mirror = club.wantMirror;
    g.translate(b.x, b.y);
    g.rotate(a);
    g.scale(1, club.mirror);
    const gap = R + 0.9 - push;
    const depth = 1.05;           // head thickness along the stroke
    const half = 2.9;             // half length of the blade across
    const face = -gap;
    const back = face - depth;
    // blade: thin, with softly rounded toe and heel
    const grad = g.createLinearGradient(face, 0, back, 0);
    grad.addColorStop(0, '#d9d3c8');
    grad.addColorStop(1, '#8e887d');
    g.fillStyle = grad;
    g.beginPath();
    const rr = 0.35;
    g.moveTo(face - rr, -half);
    g.lineTo(face, -half + rr);
    g.lineTo(face, half - rr);
    g.lineTo(face - rr, half);
    g.lineTo(back + rr, half);
    g.quadraticCurveTo(back, half, back, half - rr);
    g.lineTo(back, -half + rr);
    g.quadraticCurveTo(back, -half, back + rr, -half);
    g.closePath();
    g.fill();
    // alignment line on the blade, centered
    g.strokeStyle = 'rgba(30,28,25,0.6)';
    g.lineWidth = 0.18;
    g.beginPath(); g.moveTo(face + 0.05, 0); g.lineTo(back - 0.05, 0); g.stroke();
    // shaft leaves the heel and runs sideways toward the player, across the lane
    const hx = (face + back) / 2 - 0.2, hy = half - 0.2;
    g.strokeStyle = '#8d877c';
    g.lineWidth = 0.48;
    g.lineCap = 'round';
    g.beginPath(); g.moveTo(hx, hy); g.quadraticCurveTo(hx - 0.9, hy + 0.9, hx - 1.6, hy + 2.2); g.stroke();
    const sx0 = hx - 1.6, sy0 = hy + 2.2;
    const sx1 = hx - 2.6, sy1 = hy + 9.5;
    const sg = g.createLinearGradient(sx0, sy0, sx1, sy1);
    sg.addColorStop(0, '#c9c3b8'); sg.addColorStop(1, '#8f897e');
    g.strokeStyle = sg;
    g.lineWidth = 0.36;
    g.beginPath(); g.moveTo(sx0, sy0); g.lineTo(sx1, sy1); g.stroke();
    g.strokeStyle = '#5c574f';
    g.lineWidth = 0.72;
    g.beginPath();
    g.moveTo(sx1 + (sx0 - sx1) * 0.28, sy1 + (sy0 - sy1) * 0.28);
    g.lineTo(sx1, sy1);
    g.stroke();
    g.restore();
    g.globalAlpha = 1;
  }

  function drawBall(g, b) {
    const k = b.sink > 0 ? 1 - b.sink : 1;
    let alpha = (b.fade === undefined ? 1 : b.fade) * (b.sink > 0 ? 1 - b.sink * 0.6 : 1);
    if (b.water > 0) alpha *= 1 - b.water;
    g.globalAlpha = alpha;
    g.fillStyle = b.col; g.beginPath();
    g.ellipse(b.x, b.y, R * k * (1 - 0.1 * b.sq), R * k * (1 + 0.06 * b.sq), b.a, 0, 7);
    g.fill();
    g.globalAlpha = 1;
  }

  /* ---- input ---- */
  function canPlay() {
    const b = S.balls[0];
    return b && !b.gone && !(b.sink > 0) && !(b.water > 0) && !S.pan && S.phase === 'play';
  }
  function countFlick(b) {
    S.flicks++;
    b.shot = { moved: false };
  }
  function flickFromHistory(b, hist) {
    if (!canPlay()) return;
    const p0 = hist[0], p1 = hist[hist.length - 1], dt = (p1[2] - p0[2]) || 16;
    let [la, lc] = vac((p1[0] - p0[0]) / dt * 16.7, (p1[1] - p0[1]) / dt * 16.7);
    la = clamp(la * FLICK_GAIN, -80, 80);
    lc = lc * 1.3;
    // tiny random sideways only, so a straight swipe stays nearly straight (was 0.2-0.5 of the forward speed)
    if (Math.abs(lc) < Math.abs(la) * 0.15) lc = (rnd() < .5 ? -1 : 1) * Math.abs(la) * (0.05 + rnd() * 0.05);
    lc = clamp(lc * FLICK_GAIN, -40, 40);
    b.vu = la; b.vc = lc;
    countFlick(b);
    syncBall(b);
  }
  function flick(i, vLong, vShort) {
    const b = S.balls[i];
    if (!canPlay()) return;
    b.vu = vLong; b.vc = vShort || 0;
    countFlick(b);
    syncBall(b);
  }
  function pickBall(x, y, minReach) {
    const b = S.balls[0];
    if (!canPlay()) return null;
    return Math.hypot(b.x - x, b.y - y) <= Math.max(R * 3, minReach || 0) ? b : null;
  }

  /* ---- resize / rotate ----
     Along-course quantities are stored in logical units of the current L; rescale by newL/oldL. */
  function setGeometry(vertical, L) {
    const oL = S.L, r = L / oL;
    S.vertical = vertical;
    S.L = L;
    if (r !== 1) {
      S.cam *= r;
      if (S.pan) { S.pan.from *= r; S.pan.to *= r; }
      for (const k of Object.keys(S.holes)) {
        const h = S.holes[k];
        h.teeU *= r; h.cupU *= r;
        for (const z of h.hazards) { z.u *= r; z.pts = z.pts.map(([u, c]) => [u * r, c]); z.b = polyBounds(z.pts); }
      }
      for (const b of S.balls) { b.u *= r; b.vu *= r; if (b.dry) b.dry[0] *= r; }
    }
    syncAll();
  }

  return {
    S, step, draw, setGeometry, startRun, getHole, surfaceAt, hazardAt, frictionAt,
    flick, flickFromHistory, pickBall, setClubAim, swingClub, cxy, courseOf, xy, ac, vxy, vac, worldW, worldH,
    camForTee, syncAll, windArrow,
  };
}

/* ---------------- browser wiring ---------------- */
const LS_KEY = 'fingertipGolf.climb';

function loadClimb() {
  try {
    const v = JSON.parse(global.localStorage.getItem(LS_KEY) || 'null');
    if (v && Number.isFinite(v.seed) && Number.isInteger(v.hole) && v.hole >= 1) return v;
  } catch (_) {}
  return null;
}
function saveClimb(seed, hole) {
  try { global.localStorage.setItem(LS_KEY, JSON.stringify({ seed, hole })); } catch (_) {}
}

function boot() {
  const doc = global.document;
  const canvas = doc.getElementById('c');
  const lane = doc.getElementById('lane');
  const g = canvas.getContext('2d');
  const captionEl = doc.getElementById('caption');
  const todayLink = doc.getElementById('today');
  const shareLink = doc.getElementById('share');
  const climbLink = doc.getElementById('climb');
  const game = createGame();
  const S = game.S;
  const mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (mq) { S.reduced = mq.matches; mq.addEventListener && mq.addEventListener('change', e => { S.reduced = e.matches; }); }

  const DEFAULT_NOTE = 'flick a ball. there is a hole. no score. obviously.';
  let scale = 1;
  let clubPadPx = 0;
  const CLUB_PAD_UNITS = 14;   // room outside the lane so a club aimed at the hole is not cut off

  // endless progress
  let climb = loadClimb();
  if (!climb) { climb = { seed: (Math.random() * 4294967296) >>> 0, hole: 1 }; saveClimb(climb.seed, climb.hole); }

  const params = new URLSearchParams(global.location.search);
  const dayParam = params.get('day');
  const dayOk = dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam);
  let first = true;

  function beginDaily(day) {
    game.startRun(daySeed(day), 1, 'daily');
    S.day = day;
    setLinks();
    showCaption(null);
  }
  function beginClimb() {
    game.startRun(climb.seed, climb.hole, 'endless');
    S.day = null;
    setLinks();
    showCaption(null);
  }
  function setUrl(day) {
    try {
      const u = new URL(global.location.href);
      u.search = '';
      if (day) u.searchParams.set('day', day);
      global.history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (_) {}
  }
  function setLinks() {
    if (S.mode === 'daily') {
      todayLink.hidden = true;
      climbLink.hidden = false;
      shareLink.hidden = false;
    } else {
      todayLink.hidden = false;
      climbLink.hidden = true;
      shareLink.hidden = true;
    }
  }

  function computeLaneSize(vertical) {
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
      let t = clamp(vh * 0.25, 200, 224);
      t = Math.min(t, availH);
      return [w, t];
    }
    const h = Math.min(availH, 1100);
    let t = clamp(vw * 0.55, 200, 220);
    t = Math.min(t, availW);
    return [t, h];
  }

  function relayout() {
    const vertical = global.innerHeight > global.innerWidth;
    const [w, h] = computeLaneSize(vertical);
    lane.style.width = w + 'px';
    lane.style.height = h + 'px';
    const cw = lane.clientWidth, ch = lane.clientHeight;
    const short = vertical ? cw : ch;
    scale = short / T;
    clubPadPx = Math.ceil(CLUB_PAD_UNITS * scale);
    lane.style.setProperty('--club-pad', clubPadPx + 'px');
    const dpr = Math.min(global.devicePixelRatio || 1, 3);
    canvas.width = Math.round((cw + 2 * clubPadPx) * dpr);
    canvas.height = Math.round((ch + 2 * clubPadPx) * dpr);
    const L = (vertical ? ch : cw) / scale;
    if (first) {
      game.S.vertical = vertical; game.S.L = L;
      if (dayOk) beginDaily(dayParam); else beginClimb();
      first = false;
    } else game.setGeometry(vertical, L);
  }

  /* captions */
  const lastPick = {};
  let capTimer = null, capFade = null, sticky = null;
  function pickCaption(kind) {
    const list = CAPTIONS[kind];
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === lastPick[kind]) i = (i + 1) % list.length;
    lastPick[kind] = i;
    return list[i];
  }
  function showCaption(text, hold) {
    clearTimeout(capTimer); clearTimeout(capFade);
    if (sticky && text !== sticky) return;       // daily-done line stays
    if (!text) { captionEl.textContent = DEFAULT_NOTE; captionEl.classList.add('base', 'show'); return; }
    captionEl.classList.remove('base');
    captionEl.textContent = text;
    captionEl.classList.add('show');
    if (hold) return;
    capTimer = setTimeout(() => {
      captionEl.classList.remove('show');
      capFade = setTimeout(() => { captionEl.textContent = DEFAULT_NOTE; captionEl.classList.add('base', 'show'); }, 500);
    }, 2500);
  }
  captionEl.textContent = DEFAULT_NOTE;
  captionEl.classList.add('base', 'show');

  function handleEvents() {
    if (!S.events.length) return;
    const evs = S.events.splice(0);
    for (const e of evs) {
      if (e === 'advanced') { if (S.mode === 'endless') { climb.hole = S.n; saveClimb(climb.seed, climb.hole); } continue; }
      if (e === 'dailyDone') {
        sticky = 'that was today. come back tomorrow.';
        showCaption(sticky, true);
        climbLink.hidden = false;
        continue;
      }
      if (e && e.kind === 'in') { showCaption('in. ' + e.strokes + ' flicks.'); continue; }
      if (CAPTIONS[e]) showCaption(pickCaption(e));
    }
  }

  todayLink.addEventListener('click', e => {
    e.preventDefault(); todayLink.blur();
    const day = localDay();
    sticky = null;
    beginDaily(day); setUrl(day);
  });
  climbLink.addEventListener('click', e => {
    e.preventDefault(); climbLink.blur();
    sticky = null;
    beginClimb(); setUrl(null);
  });
  shareLink.addEventListener('click', async e => {
    e.preventDefault(); shareLink.blur();
    const url = global.location.href;
    const touch = global.matchMedia && global.matchMedia('(pointer: coarse)').matches;
    if (touch && global.navigator.share) {
      try { await global.navigator.share({ url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
    }
    let ok = false;
    try { await global.navigator.clipboard.writeText(url); ok = true; } catch (_) {
      try {
        const ta = doc.createElement('textarea'); ta.value = url; ta.setAttribute('readonly', '');
        ta.style.position = 'fixed'; ta.style.opacity = '0'; doc.body.appendChild(ta); ta.select();
        ok = doc.execCommand('copy'); ta.remove();
      } catch (_) {}
    }
    const old = shareLink.textContent;
    shareLink.textContent = ok ? 'copied.' : 'copy the url.';
    setTimeout(() => { shareLink.textContent = old; }, 1400);
  });

  // pointer
  let drag = null;
  let lastActive = performance.now(), idleSaid = false;
  function pos(e) {
    const r = lane.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  }
  // Swipe anywhere on the page: the direction of the swipe is the direction of the shot.
  // No need to start on the ball.
  const isLink = e => !!(e.target && e.target.closest && e.target.closest('a,button'));
  // A swipe anywhere, even starting on a link, strikes the ball. A plain tap on a link still opens it.
  let suppressClick = false;
  doc.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const link = isLink(e);
    if (!link && e.cancelable) e.preventDefault();
    lastActive = performance.now(); idleSaid = false;
    const [x, y] = pos(e);
    const b = S.balls[0];
    if (!b) return;
    drag = { b, link, cx: e.clientX, cy: e.clientY, far: 0, h: [[x, y, performance.now()]] };
    if (!link) { try { doc.documentElement.setPointerCapture(e.pointerId); } catch (_) {} }
  });
  // Desktop trackpad / mouse: a quick slide of the cursor across the ball, with no button
  // pressed, flicks it too. Touch screens keep the press-and-flick gesture.
  let glide = [], glideLock = 0;
  const GLIDE_MIN_SPEED = 1.0;   // logical units per frame (~220 CSS px/s on desktop)
  function glideMove(e) {
    if (e.pointerType === 'touch' || e.buttons) { glide = []; return; }
    const [x, y] = pos(e), t = performance.now();
    glide.push([x, y, t]);
    glide = glide.filter(p => t - p[2] < 120);
    if (glide.length < 3 || t < glideLock) return;
    const p0 = glide[0], p1 = glide[glide.length - 1], dt = p1[2] - p0[2];
    if (dt < 16) return;
    const speed = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / dt * 16.7;
    if (speed < GLIDE_MIN_SPEED) return;
    const b = S.balls[0];
    if (!b) return;
    const before = S.flicks;
    game.setClubAim(glide);
    game.flickFromHistory(b, glide);
    if (S.flicks !== before) { lastActive = t; idleSaid = false; game.swingClub(); }
    glideLock = t + 450;
    glide = [];
  }
  doc.addEventListener('pointermove', e => {
    if (!drag) { glideMove(e); return; }
    const [x, y] = pos(e), t = performance.now();
    drag.far = Math.max(drag.far, Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy));
    drag.h.push([x, y, t]);
    const recent = drag.h.filter(p => t - p[2] < 80);
    drag.h = recent.length >= 2 ? recent : drag.h.slice(-2);
    game.setClubAim(drag.h);
  });
  function release() {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.link && d.far < 10) return;   // a tap on a link: let the link do its job
    if (d.link) suppressClick = true;
    const before = S.flicks;
    game.setClubAim(d.h);
    game.flickFromHistory(d.b, d.h);
    if (S.flicks !== before) { lastActive = performance.now(); idleSaid = false; game.swingClub(); }
  }
  doc.addEventListener('click', e => {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault(); e.stopPropagation();
  }, true);
  doc.addEventListener('pointerup', release);
  doc.addEventListener('pointercancel', () => { drag = null; });
  doc.addEventListener('pointerleave', () => { glide = []; });

  // Mac trackpad two-finger swipe is a wheel event, not a pointer move.
  // Horizontal two-finger swipes are also the browser back/forward gesture.
  // Treat the swipe as a shot. On macOS natural scrolling the wheel delta is
  // opposite the finger, so flip it: fingers to the right send the ball right.
  let wheelAccX = 0, wheelAccY = 0, wheelT0 = 0, wheelLock = 0;
  doc.addEventListener('wheel', e => {
    if (e.cancelable) e.preventDefault();
    const t = performance.now();
    if (t < wheelLock) return;
    if (!wheelT0 || t - wheelT0 > 180) { wheelAccX = 0; wheelAccY = 0; wheelT0 = t; }
    wheelAccX += -e.deltaX;
    wheelAccY += -e.deltaY;
    const dist = Math.hypot(wheelAccX, wheelAccY);
    if (dist < 28) return;
    const b = S.balls[0];
    if (!b) return;
    const dt = Math.max(16, t - wheelT0);
    const hist = [
      [0, 0, t - dt],
      [wheelAccX / scale, wheelAccY / scale, t]
    ];
    const before = S.flicks;
    game.flickFromHistory(b, hist);
    if (S.flicks !== before) { lastActive = t; idleSaid = false; game.swingClub(); }
    wheelLock = t + 450;
    wheelAccX = wheelAccY = 0; wheelT0 = 0;
  }, { passive: false });


  let last = performance.now();
  function loop(t) {
    const k = Math.min(3, (t - last) / 16.7); last = t;
    for (let i = 0; i < 6; i++) game.step(k / 6);
    handleEvents();
    // idle caption
    const b = S.balls[0];
    if (!idleSaid && S.phase === 'play' && b && !drag && Math.hypot(b.vu, b.vc) === 0 && t - lastActive > 20000) {
      idleSaid = true; showCaption(pickCaption('idle'));
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const dpr = canvas.width / canvas.clientWidth;
    g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * clubPadPx, dpr * clubPadPx);
    game.draw(g, scale);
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
    caption: (kind) => showCaption(pickCaption(kind)),
    state: () => {
      const h = S.holes[S.n];
      return {
        vertical: S.vertical, L: S.L, cam: S.cam, mode: S.mode, holeNo: S.n, seed: S.seed, phase: S.phase, day: S.day || null,
        balls: S.balls.map(b => ({ ...b })), hole: { ...S.hole },
        hazards: h ? h.hazards.map(z => ({ type: z.type, u: z.u, c: z.c })) : [], wind: h ? h.wind : null,
      };
    },
  };
}

global.FingertipGolf = { createGame, T, R, daySeed, localDay, generateHoleDef, rngFor, pointInPoly, distToPoly, CAPTIONS, GREEN_R, ROUGH_W };
if (typeof module !== 'undefined' && module.exports) module.exports = global.FingertipGolf;
if (typeof document !== 'undefined' && document.getElementById && document.getElementById('c')) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
}
})(typeof window !== 'undefined' ? window : globalThis);
