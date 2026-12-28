// A small dithered rocket that leaves the planet as you scroll, rides down
// the right side of the page trailing 1-bit smoke, and lands on a pad at the
// end. It hangs on a spring, so it has a little inertia; when the scrolling
// stops it drifts in place; flown back, it slips into the planet.
// Positions live in document space, so the smoke stays where it was puffed
// while the page moves.

import { parseColor } from './dither.js';

const PX = 3; // target CSS pixels per dither cell, same grid as the hero

// Bayer 8×8 thresholds, built the same way as in the hero shader.
const BAYER = (() => {
  const b2 = (x, y) => ((x / 2 + y * y * 0.75) % 1);
  const b4 = (x, y) => b2(Math.floor(x / 2), Math.floor(y / 2)) * 0.25 + b2(x, y);
  const t = new Float32Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    t[y * 8 + x] = b4(Math.floor(x / 2), Math.floor(y / 2)) * 0.25 + b2(x % 2, y % 2);
  }
  return t;
})();

// Packed little-endian RGBA, for writing straight into ImageData.
const rgba = (r, g, b) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
const angleLerp = (a, b, t) => a + wrap(b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

// Rocket shape in cells: u runs nose-ward, w across. Returns ink 0..1, or -1 for "cut out".
// Solid ink reads best at this size; only the flame is dithered.
const S = 1.45; // scale
function rocket(u, w, flame) {
  u /= S; w /= S;
  const aw = Math.abs(w);
  if ((u - 1.3) ** 2 + w * w < 0.75) return -1;                       // window
  let rad = 0;
  if (u >= -3.2 && u <= 1.2) rad = 1.9;                               // body
  else if (u > 1.2 && u <= 4.6) rad = 1.9 * Math.sqrt(1 - ((u - 1.2) / 3.4) ** 2); // nose
  if (aw < rad) return 1;
  if (u >= -4.4 && u <= -1.2 && aw < 1.9 + (-1.2 - u) * 0.75) return 1; // fins
  if (flame > 0 && u < -3.2 && u > -3.2 - 3.6 * flame && aw < 1.2 * (1 - (-3.2 - u) / (3.6 * flame))) return 0.5;
  return 0;
}

// Landing pad in cells, origin at the middle of its deck: x across, y down.
function pad(x, y) {
  const ax = Math.abs(x);
  if (y >= 0 && y < 2 && ax < 10) return 1;                       // deck
  if (y >= 2 && y < 6 && ax >= 6 && ax < 8) return 1;             // legs
  if (y >= 6 && y < 7) {                                          // ground: a dotted line
    if (ax < 22) return (x & 1) ? 0 : 1;
    if (ax < 40) return (x % 4) ? 0 : 1;
  }
  return 0;
}

// Spring that pulls the rocket to where the scroll says it should be.
const OMEGA = 9;      // stiffness, rad/s
const ZETA = 0.72;    // a touch under-damped: it overshoots, just barely
const UPRIGHT = -Math.PI / 2;

export function mountRocket(canvas, orb, laneX, padEl) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  let W = 0, H = 0, cell = PX, k = 1, buf, img, px32;
  // Only the cells something was drawn into are processed, this frame's box
  // plus last frame's (to wipe what moved away), so a tiny rocket costs a tiny area.
  const box = { x0: 0, y0: 0, x1: -1, y1: -1 };   // drawn this frame
  const prev = { x0: 0, y0: 0, x1: -1, y1: -1 };  // drawn last frame
  const grow = (x0, y0, x1, y1) => {
    if (box.x1 < box.x0) { box.x0 = x0; box.y0 = y0; box.x1 = x1; box.y1 = y1; return; }
    box.x0 = Math.min(box.x0, x0); box.y0 = Math.min(box.y0, y0);
    box.x1 = Math.max(box.x1, x1); box.y1 = Math.max(box.y1, y1);
  };
  let ink = 0xff000000;
  const smoke = [];
  const st = {
    x: 0, y: 0, vx: 0, vy: 0, ang: Math.PI / 2, init: false,
    docked: true,        // inside the planet: hidden, no smoke
    float: 0,            // 0 while scrolling, eases to 1 once the page rests
    lastScroll: -1e9, emit: 0,
    last: performance.now(), raf: 0,
  };

  const recolor = () => {
    const [r, g, b] = parseColor(getComputedStyle(canvas).color);
    ink = rgba(Math.round(r * 255), Math.round(g * 255), Math.round(b * 255));
    kick();
  };

  const resize = () => {
    const dpr = devicePixelRatio || 1;
    cell = Math.max(1, Math.round(PX * dpr));
    W = Math.ceil((innerWidth * dpr) / cell);
    H = Math.ceil((innerHeight * dpr) / cell);
    canvas.width = W; canvas.height = H;
    canvas.style.width = `${(W * cell) / dpr}px`;
    canvas.style.height = `${(H * cell) / dpr}px`;
    k = dpr / cell;
    buf = new Float32Array(W * H);
    img = ctx.createImageData(W, H);
    px32 = new Uint32Array(img.data.buffer);
    prev.x1 = -1; // a resized canvas starts blank
    kick();
  };

  const planet = () => {
    const o = orb.getBoundingClientRect();
    return { x: o.left + o.width / 2, y: o.top + o.height / 2 + scrollY, r: Math.min(o.width, o.height) / 2 };
  };

  // The pad's deck, in document coordinates.
  const padAt = () => {
    if (!padEl) return null;
    const r = padEl.getBoundingClientRect();
    return { x: laneX() ?? r.left + r.width / 2, y: r.top + scrollY + r.height * 0.6 };
  };

  // Where the rocket wants to be for the current scroll: in the planet at the
  // top, then a lane right of the text at ~58% of the viewport, then, over the
  // last half screen of scrolling, down onto the pad.
  const target = (pl) => {
    const s = scrollY;
    const p = smooth(0, innerHeight * 0.6, s);
    const lane = laneX() ?? innerWidth - 9;
    let y = lerp(pl.y - s, innerHeight * 0.58, p) + s;
    let x = lerp(pl.x, lane, p) + Math.sin(y / 240) * 16 * p;
    const end = document.documentElement.scrollHeight - innerHeight;
    const pd = padAt();
    const land = pd ? smooth(end - innerHeight * 0.55, end - 2, s) : 0;
    if (land > 0) {
      x = lerp(x, pd.x, land);
      y = lerp(y, pd.y - (4.4 * S + 0.5) / k, land); // fins rest on the deck
    }
    return { x, y, land, pd };
  };

  // A soft disc of smoke into the buffer, in cells, screen-blended.
  const splat = (cx, cy, r, amp) => {
    if (cy < -r || cy > H + r || cx < -r || cx > W + r) return;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
    grow(x0, y0, x1, y1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d2 = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
      if (d2 >= 1) continue;
      const v = amp * (1 - d2);
      const j = y * W + x;
      buf[j] = 1 - (1 - buf[j]) * (1 - v);
    }
  };

  const frame = (now) => {
    st.raf = 0;
    const dt = Math.min(0.05, (now - st.last) / 1000);
    st.last = now;
    // No free lane beside the text (phones, tablets): it stays home in the planet.
    if (laneX() === null) {
      smoke.length = 0; st.init = false; st.vx = st.vy = 0;
      clear();
      return;
    }
    const pl = planet();
    const t = target(pl);
    if (!st.init) {
      st.x = t.x; st.y = t.y; st.init = true;
      st.docked = Math.hypot(st.x - pl.x, st.y - pl.y) < pl.r;
    }

    // Spring with a little inertia; substeps keep it stable on slow frames.
    const px = st.x, py = st.y;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      st.vx += (OMEGA * OMEGA * (t.x - st.x) - 2 * ZETA * OMEGA * st.vx) * h;
      st.vy += (OMEGA * OMEGA * (t.y - st.y) - 2 * ZETA * OMEGA * st.vy) * h;
      st.x += st.vx * h; st.y += st.vy * h;
    }
    const dist = Math.hypot(st.x - px, st.y - py);
    const speed = Math.hypot(st.vx, st.vy);

    // In and out of the planet: emerge from its surface, vanish on the way back in.
    const inside = Math.hypot(st.x - pl.x, st.y - pl.y) / pl.r;
    if (st.docked && inside > 1.02) st.docked = false;
    else if (!st.docked && inside < 0.9) st.docked = true;

    // Point where it is going; on the way down to the pad, turn upright.
    let want = speed > 25 ? Math.atan2(st.vy, st.vx) : st.ang;
    if (t.land > 0) want = angleLerp(want, UPRIGHT, smooth(0, 0.45, t.land));
    st.ang = angleLerp(st.ang, want, 1 - Math.exp(-dt * 10));

    // Once the page rests, the engine cuts and the rocket drifts in place.
    const resting = now - st.lastScroll > 220 && speed < 30;
    st.float = lerp(st.float, resting ? 1 : 0, 1 - Math.exp(-dt * (resting ? 1.5 : 6)));
    const drift = st.float * (1 - smooth(0.5, 0.95, t.land));
    const s1 = now / 1000;
    const fx = (Math.sin(s1 * 0.9) * 3 + Math.sin(s1 * 0.53 + 1.7) * 2) * drift;
    const fy = (Math.sin(s1 * 1.1 + 0.4) * 4 + Math.sin(s1 * 0.37 + 2.1) * 2) * drift;
    const sway = (Math.sin(s1 * 0.7 + 0.8) * 0.14 + Math.sin(s1 * 0.31) * 0.06) * drift;

    // Smoke: a puff every few pixels travelled, from the tail.
    if (!st.docked) {
      st.emit += dist;
      while (st.emit > 7) {
        st.emit -= 7;
        const tail = (4.6 * S) / k;
        smoke.push({
          x: st.x - Math.cos(st.ang) * tail + rand(-2, 2),
          y: st.y - Math.sin(st.ang) * tail + rand(-2, 2),
          r: rand(1.5, 2.5), age: 0, life: rand(0.8, 1.5),
          dx: rand(-12, 12), dy: rand(-12, 12),
        });
      }
      if (smoke.length > 500) smoke.splice(0, smoke.length - 500);
    } else st.emit = 0;

    // Draw into an intensity buffer, then threshold it with the Bayer grid.
    // The buffer is only ever dirty inside last frame's box.
    for (let y = prev.y0; y <= prev.y1; y++) buf.fill(0, y * W + prev.x0, y * W + prev.x1 + 1);
    box.x1 = -1;
    const sy = scrollY;
    for (let i = smoke.length - 1; i >= 0; i--) {
      const q = smoke[i];
      q.age += dt;
      if (q.age > q.life) { smoke.splice(i, 1); continue; }
      q.x += q.dx * dt; q.y += q.dy * dt;
      const f = q.age / q.life;
      splat(q.x * k, (q.y - sy) * k, q.r + f * 7, 0.6 * (1 - f) ** 1.8); // grows as it fades
    }
    if (t.pd) {
      const ppx = Math.round(t.pd.x * k), ppy = Math.round((t.pd.y - sy) * k);
      if (ppy > -10 && ppy < H + 10) {
        const y0 = Math.max(0, ppy), y1 = Math.min(H - 1, ppy + 7);
        const x0 = Math.max(0, ppx - 40), x1 = Math.min(W - 1, ppx + 40);
        if (y0 <= y1 && x0 <= x1) grow(x0, y0, x1, y1);
        for (let y = y0; y <= y1; y++) {
          for (let x = Math.max(0, ppx - 40); x <= Math.min(W - 1, ppx + 40); x++) {
            const v = pad(x - ppx, y - ppy);
            if (v > 0) buf[y * W + x] = Math.max(buf[y * W + x], v);
          }
        }
      }
    }

    if (!st.docked) {
      const cx = (st.x + fx) * k, cy = (st.y + fy - sy) * k;
      const a = st.ang + sway;
      const c = Math.cos(a), s = Math.sin(a);
      const flame = st.float > 0.6 ? 0 : smooth(30, 400, speed) * (0.75 + 0.25 * Math.sin(now / 40));
      const R = 11;
      const y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(H - 1, Math.ceil(cy + R));
      const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(W - 1, Math.ceil(cx + R));
      if (y0 <= y1 && x0 <= x1) grow(x0, y0, x1, y1);
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const ox = x + 0.5 - cx, oy = y + 0.5 - cy;
          const v = rocket(ox * c + oy * s, -ox * s + oy * c, flame);
          const j = y * W + x;
          if (v < 0) buf[j] = 0;
          else if (v > 0) buf[j] = Math.max(buf[j], v);
        }
      }
    }

    // Threshold and upload the union of both boxes; everything else is already blank.
    const u = { ...box };
    if (prev.x1 >= prev.x0) {
      if (u.x1 < u.x0) Object.assign(u, prev);
      else { u.x0 = Math.min(u.x0, prev.x0); u.y0 = Math.min(u.y0, prev.y0); u.x1 = Math.max(u.x1, prev.x1); u.y1 = Math.max(u.y1, prev.y1); }
    }
    for (let y = u.y0; y <= u.y1; y++) {
      const row = y * W, by = (y & 7) * 8;
      for (let x = u.x0; x <= u.x1; x++) {
        const v = buf[row + x];
        px32[row + x] = v > 0 && v > BAYER[by + (x & 7)] + 0.001 ? ink : 0;
      }
    }
    if (u.x1 >= u.x0) ctx.putImageData(img, 0, 0, u.x0, u.y0, u.x1 - u.x0 + 1, u.y1 - u.y0 + 1);
    Object.assign(prev, box);

    // Keep going while anything moves; a drifting rocket on screen counts.
    const onScreen = !st.docked && st.y - sy > -40 && st.y - sy < innerHeight + 40;
    const settled = Math.abs(t.x - st.x) < 0.3 && Math.abs(t.y - st.y) < 0.3 && speed < 1;
    if (smoke.length || !settled || (onScreen && drift > 0.001) || Math.abs(wrap(want - st.ang)) > 0.01) kick();
  };

  function clear() {
    buf.fill(0); px32.fill(0); prev.x1 = -1;
    ctx.clearRect(0, 0, W, H);
  }

  function kick() { if (!st.raf) { st.last = performance.now(); st.raf = requestAnimationFrame(frame); } }
  const onScroll = () => { st.lastScroll = performance.now(); kick(); };

  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const mo = new MutationObserver(recolor);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  scheme.addEventListener('change', recolor);
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', resize);

  resize();
  recolor();

  return () => {
    cancelAnimationFrame(st.raf);
    clear();
    mo.disconnect();
    scheme.removeEventListener('change', recolor);
    removeEventListener('scroll', onScroll);
    removeEventListener('resize', resize);
  };
}
