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
  fairway: '#0b0b0b', rough: '#101210', green: '#121512',
  sand: '#1c1914', sandEdge: '#24201a', water: '#0e1418', waterEdge: '#161e24',
  tee: '#34302a', text: '#5a564f', textDim: '#45423d',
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
    if (S.flicks === 1) emit('ace');
    else if (S.flicks > 6) emit('many');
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
      if (d < 0.9 * R && sp < SINK_SPEED) { b.sink = 0.001; b.vu = b.vc = 0; syncBall(b); return; }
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
    if (b.u < lo) { b.u = lo; b.vu = -b.vu * E; hit(b, 1, 0, Math.abs(b.vu)); }
    if (b.u > hi) { b.u = hi; b.vu = -b.vu * E; hit(b, 1, 0, Math.abs(b.vu)); }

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
    g.fillStyle = COL.rough;
    g.fillRect(uLo, 0, uHi - uLo, ROUGH_W);
    g.fillRect(uLo, T - ROUGH_W, uHi - uLo, ROUGH_W);

    const vis = [];
    for (const k of [S.n - 1, S.n, S.n + 1, S.n + 2]) { const h = S.holes[k]; if (h && !vis.includes(h)) vis.push(h); }

    // greens
    for (const h of vis) {
      if (h.cupU < uLo - GREEN_R || h.cupU > uHi + GREEN_R) continue;
      const grd = g.createRadialGradient(h.cupU, h.cupC, GREEN_R * 0.2, h.cupU, h.cupC, GREEN_R);
      grd.addColorStop(0, COL.green); grd.addColorStop(0.75, COL.green); grd.addColorStop(1, 'rgba(18,21,18,0)');
      g.fillStyle = grd; g.beginPath(); g.arc(h.cupU, h.cupC, GREEN_R, 0, Math.PI * 2); g.fill();
    }
    // hazards
    for (const h of vis) for (const z of h.hazards) {
      if (z.b.u1 < uLo || z.b.u0 > uHi) continue;
      blobPath(g, z.pts);
      g.fillStyle = z.type === 'sand' ? COL.sand : COL.water; g.fill();
      g.lineWidth = 0.35; g.strokeStyle = z.type === 'sand' ? COL.sandEdge : COL.waterEdge; g.stroke();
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
    if (ball && !ball.gone) drawBall(g, ball);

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
    g.fillStyle = COL.textDim;
    g.textAlign = 'right'; g.textBaseline = 'top';
    g.fillText(S.mode === 'daily' ? 'today' : 'hole ' + S.n, W - fs * 0.8, fs * 0.7);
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
    la = clamp(la, -80, 80);
    lc = lc * 3;
    if (Math.abs(lc) < Math.abs(la) * 0.15) lc = (rnd() < .5 ? -1 : 1) * Math.abs(la) * (0.2 + rnd() * 0.3);
    lc = clamp(lc, -40, 40);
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
    flick, flickFromHistory, pickBall, cxy, courseOf, xy, ac, vxy, vac, worldW, worldH,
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
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    const dpr = Math.min(global.devicePixelRatio || 1, 3);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    const short = vertical ? cw : ch;
    scale = short / T;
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
    if (!text) { captionEl.classList.remove('show'); captionEl.textContent = DEFAULT_NOTE; captionEl.classList.add('base'); return; }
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
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    lastActive = performance.now(); idleSaid = false;
    const [x, y] = pos(e);
    const b = game.pickBall(x, y, 44 / scale);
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
    const before = S.flicks;
    game.flickFromHistory(drag.b, drag.h);
    if (S.flicks !== before) { lastActive = performance.now(); idleSaid = false; }
    drag = null;
  }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', () => { drag = null; });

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
    g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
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
