// Ordered (Bayer 8×8) dithering of a lit, slowly turning sphere.
// The canvas renders one fragment per dither cell and is scaled up with
// `image-rendering: pixelated`, so the cost stays tiny at any DPR.
// Layout lives in CSS: the sphere follows the box of `[data-orb]`.

const VERT = `#version 300 es
in vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;

uniform float uTime;
uniform vec2  uCenter;  // sphere centre, cells
uniform float uRadius;  // sphere radius, cells
uniform vec2  uA;       // top-left of the heading, cells: the dot field ends here
uniform vec2  uSky;     // the sun/moon theme toggle: centre and radius, cells (radius 0 = none)
uniform float uSkyR;
uniform float uDay;     // 0 = moon (dark theme) … 1 = sun (light theme), eased
uniform float uHover;   // 0..1, pointer or focus on the toggle
uniform vec2  uLight;   // -1..1, from the pointer
uniform float uFade;    // 0..1, scroll progress out of the hero
uniform vec3  uInk;
uniform vec3  uPaper;

out vec4 outColor;

// Bayer matrix, built recursively from 2×2.
float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float bayer16(vec2 a) { return bayer8(0.5 * a) * 0.25 + bayer2(a); }

// Compact 3D value noise + fbm.
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
                 mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
                 mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}

mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c,0,-s, 0,1,0, s,0,c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1,0,0, 0,c,s, 0,-s,c); }

void main() {
  vec2 cell = gl_FragCoord.xy;
  vec2 q = (cell - uCenter) / uRadius;          // sphere space, y up
  float r2 = dot(q, q);
  float t = uTime;

  vec3 L = normalize(vec3(uLight.x * 1.4 - 0.35, uLight.y * 1.1 + 0.45, 0.9));
  float v = 0.0;     // tone for the planets, dithered on the 8×8 grid
  float dots = 0.0;  // density for the dot field, dithered on the 16×16 grid

  vec2 mq = (cell - uSky) / max(uSkyR, 1.0);
  float m2 = dot(mq, mq);
  float mr = sqrt(m2);

  if (uSkyR > 0.5 && m2 < 1.0) {
    // Sun or moon. A shadow disc carves the crescent; by day it slides off
    // the face, so the theme switch plays out as a small eclipse.
    vec2 occ = mix(vec2(0.42, 0.2), vec2(2.3, 1.1), uDay);
    float lit = smoothstep(0.86, 0.9, length(mq - occ));
    vec3 n = vec3(mq, sqrt(1.0 - m2));
    vec3 s = rotY(t * 0.05) * n;
    float crater = smoothstep(0.5, 0.58, fbm(s * 2.6 + 7.0));
    float moon = 0.92 - 0.38 * crater;
    float sun = mix(1.0, 0.62, m2 * m2);                 // limb darkening
    float face = smoothstep(0.08, 0.9, mix(moon, sun, uDay) + 0.08 * uHover);
    v = lit * face + (1.0 - lit) * 0.05;                  // the night side: just an outline of dots
  } else if (r2 < 1.0) {
    vec3 n = vec3(q, sqrt(1.0 - r2));
    // Surface coordinates turn with time; the light does not.
    vec3 s = rotX(0.4) * rotY(t * 0.07) * n;
    float warp = fbm(s * 1.8 + vec3(0.0, t * 0.025, 0.0));
    float lines = smoothstep(0.15, 0.85, 0.5 + 0.5 * sin(s.y * 18.0 + warp * 5.0));
    float lambert = dot(n, L);
    float diff = smoothstep(-0.2, 1.0, lambert);
    float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 40.0);
    float rim = pow(1.0 - n.z, 4.0) * smoothstep(-0.4, 0.4, lambert);
    v = 0.03 + diff * (0.62 + 0.38 * lines) * 0.82 + spec * 0.12 + rim * 0.1;
    // More contrast: no lone stray dots in the shadow, denser mid-tones.
    v = smoothstep(0.1, 0.85, v);
  } else {
    // A field of single dots above an organic edge that keeps clear of both
    // planets and comes down to the heading. Densest near the big planet (one
    // dot per 8×8 cells), thinning to one per 16×16 towards the left.
    float rr = sqrt(r2);
    vec2 b = vec2(uCenter.x + 1.3 * uRadius, uCenter.y - 0.3 * uRadius);
    vec2 ab = b - uA;
    float below = dot(cell - uA, normalize(vec2(-ab.y, ab.x))); // < 0 under the line
    float halo = (rr - 1.45) * uRadius;                         // < 0 near the planet
    float k = 0.9 * uRadius;                                     // smooth union fills the corner
    float h = clamp(0.5 + 0.5 * (halo - below) / k, 0.0, 1.0);
    float d = mix(halo, below, h) - k * h * (1.0 - h);
    d += (fbm(vec3(cell / uRadius * 1.3, t * 0.05)) - 0.47) * 1.1 * uRadius;   // broad, slow swells
    d += (noise(vec3(cell / uRadius * 5.0, t * 0.08)) - 0.5) * 0.3 * uRadius; // a ragged fringe
    if (uSkyR > 0.5) d = min(d, (mr - 2.6) * uSkyR);           // clear sky round the toggle
    float near = 1.0 - smoothstep(1.7, 4.2, rr);
    dots = d > 0.0 ? mix(1.0, 4.0, near) / 256.0 : 0.0;

    if (uSkyR > 0.5 && mr < 2.6) {
      // By day: rays that turn slowly and reach further on hover.
      float ang = atan(mq.y, mq.x);
      float spin = t * (0.18 + 0.5 * uHover);
      float a = max(0.0, 0.5 + 0.5 * cos(ang * 10.0 + spin));
      float b2 = max(0.0, 0.5 + 0.5 * cos(ang * 10.0 + spin + 3.14159));
      float reach = 1.7 + 0.45 * uHover;
      float rays = a * a * a * a * a * a * (1.0 - smoothstep(1.2, reach, mr))
                 + b2 * b2 * b2 * b2 * b2 * b2 * (1.0 - smoothstep(1.15, 1.35 + 0.2 * uHover, mr)) * 0.8;
      rays *= smoothstep(1.06, 1.16, mr);
      float glow = (1.0 - smoothstep(1.0, 1.22, mr)) * 0.3;
      float sky = max(rays * 0.95, glow) * uDay;
      // By night: on hover, a faint ring of dots.
      float ring = (mr - 1.5) / 0.07;
      sky = max(sky, (1.0 - uDay) * uHover * 0.45 * exp(-ring * ring));
      v = sky;
    }
  }

  float fade = 1.0 - uFade;
  float ink = max(step(bayer8(cell) + 0.001, v * fade), step(bayer16(cell) + 0.0001, dots * fade));
  outColor = vec4(mix(uPaper, uInk, ink), 1.0);
}`;

const PX = 3; // target CSS pixels per dither cell; snapped to whole device pixels

export function parseColor(str) {
  // Resolve any CSS colour (oklch, light-dark(), …) to sRGB via a 1×1 canvas.
  const c = parseColor.ctx ??= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  c.clearRect(0, 0, 1, 1);
  c.fillStyle = '#000';
  c.fillStyle = str;
  c.fillRect(0, 0, 1, 1);
  const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

function build(gl) {
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  return Object.fromEntries(
    ['uTime', 'uCenter', 'uRadius', 'uA', 'uSky', 'uSkyR', 'uDay', 'uHover', 'uLight', 'uFade', 'uInk', 'uPaper']
      .map((k) => [k, gl.getUniformLocation(prog, k)])
  );
}

export function mountDither(canvas, orb, { head, sky, onPointer } = {}) {
  const host = canvas.parentElement;
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  if (!gl) { canvas.dataset.fallback = ''; return () => {}; }

  let u = build(gl);
  let lost = false;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const state = {
    w: 0, h: 0, cell: PX, cx: 0, cy: 0, r: 1, ax: 0, ay: 0, mx: 0, my: 0, mr: 0,
    day: -1, dayTarget: 1, hover: 0, hoverTarget: 0,
    light: { x: 0.35, y: 0.25 }, target: { x: 0.35, y: 0.25 },
    fade: 0, visible: true, raf: 0, t0: performance.now(), last: performance.now(),
    lastMove: -1e9, lastReadout: 0,
  };

  const readColors = () => {
    if (lost) return;
    // `color` / `background-color` come back fully resolved (light-dark() included).
    const cs = getComputedStyle(canvas);
    const paper = parseColor(cs.backgroundColor);
    gl.uniform3fv(u.uInk, parseColor(cs.color));
    gl.uniform3fv(u.uPaper, paper);
    // Light paper means day: the toggle shows the sun.
    state.dayTarget = 0.2126 * paper[0] + 0.7152 * paper[1] + 0.0722 * paper[2] > 0.5 ? 1 : 0;
    if (state.day < 0) state.day = state.dayTarget;
  };

  const layout = () => {
    if (lost) return;
    // A whole number of device pixels per cell keeps the Bayer grid free of moiré at any DPR.
    const dpr = devicePixelRatio || 1;
    const cell = Math.max(1, Math.round(PX * dpr));
    const rect = host.getBoundingClientRect();
    state.cell = cell;
    state.w = Math.max(1, Math.ceil((rect.width * dpr) / cell));
    state.h = Math.max(1, Math.ceil((rect.height * dpr) / cell));
    canvas.width = state.w;
    canvas.height = state.h;
    canvas.style.width = `${(state.w * cell) / dpr}px`;   // may overhang by < 1 cell; host clips
    canvas.style.height = `${(state.h * cell) / dpr}px`;
    gl.viewport(0, 0, state.w, state.h);
    const k = dpr / cell; // CSS px → cells
    const o = orb.getBoundingClientRect();
    state.cx = (o.left - rect.left + o.width / 2) * k;
    state.cy = state.h - (o.top - rect.top + o.height / 2) * k; // GL y is up
    state.r = (Math.min(o.width, o.height) / 2) * k;
    // The dot field comes down to just above the heading (or level with the globe without one).
    const h = head?.getBoundingClientRect();
    state.ax = h ? (h.left - rect.left) * k : 0;
    state.ay = h ? state.h - (h.top - rect.top - h.height * 0.5) * k : state.cy;
    const m = sky?.getBoundingClientRect();
    if (m && m.width) {
      state.mx = (m.left - rect.left + m.width / 2) * k;
      state.my = state.h - (m.top - rect.top + m.height / 2) * k;
      state.mr = (m.width / 2) * k;
    } else state.mr = 0;
    draw(performance.now());
  };

  const readout = (x, y, now) => {
    if (now - state.lastReadout < 100) return; // ~10 Hz is plenty for text
    state.lastReadout = now;
    onPointer?.(x, y);
  };

  const draw = (now) => {
    if (lost) return;
    const dt = Math.min(0.1, (now - state.last) / 1000);
    state.last = now;
    if (!reduced.matches && now - state.lastMove > 2500) {
      // Nobody is steering: let the light drift on a slow ellipse.
      const a = (now / 1000) * 0.22;
      state.target.x = Math.cos(a) * 0.75;
      state.target.y = 0.35 + Math.sin(a) * 0.45;
      readout(state.light.x, state.light.y, now);
    }
    const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 3);
    state.light.x += (state.target.x - state.light.x) * k;
    state.light.y += (state.target.y - state.light.y) * k;
    const ks = reduced.matches ? 1 : 1 - Math.exp(-dt * 4);
    state.day += (state.dayTarget - state.day) * ks;
    state.hover += (state.hoverTarget - state.hover) * (reduced.matches ? 1 : 1 - Math.exp(-dt * 8));
    const t = reduced.matches ? 12 : (now - state.t0) / 1000;
    gl.uniform1f(u.uTime, t);
    gl.uniform2f(u.uCenter, state.cx, state.cy);
    gl.uniform1f(u.uRadius, state.r);
    gl.uniform2f(u.uA, state.ax, state.ay);
    gl.uniform2f(u.uSky, state.mx, state.my);
    gl.uniform1f(u.uSkyR, state.mr);
    gl.uniform1f(u.uDay, state.day);
    gl.uniform1f(u.uHover, state.hover);
    gl.uniform2f(u.uLight, state.light.x, state.light.y);
    gl.uniform1f(u.uFade, state.fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const loop = (now) => {
    state.raf = 0;
    draw(now);
    if (state.visible && !reduced.matches && !lost) state.raf = requestAnimationFrame(loop);
  };
  const start = () => {
    if (!state.raf && state.visible && !reduced.matches && !lost) {
      state.last = performance.now();
      state.raf = requestAnimationFrame(loop);
    }
  };

  const onMove = (e) => {
    const o = orb.getBoundingClientRect();
    const x = (e.clientX - (o.left + o.width / 2)) / (o.width / 2);
    const y = -(e.clientY - (o.top + o.height / 2)) / (o.height / 2);
    const now = performance.now();
    state.lastMove = now;
    state.target.x = Math.max(-1.5, Math.min(1.5, x));
    state.target.y = Math.max(-1.5, Math.min(1.5, y));
    readout(x, y, now);
    if (reduced.matches) draw(now);
  };

  const onScroll = () => {
    const h = host.getBoundingClientRect();
    state.fade = Math.min(1, Math.max(0, -h.top / (h.height * 0.9)));
    if (reduced.matches) draw(performance.now());
  };

  // Safari/iOS drop WebGL contexts under memory pressure; rebuild when it comes back.
  const onLost = (e) => { e.preventDefault(); lost = true; cancelAnimationFrame(state.raf); state.raf = 0; };
  const onRestored = () => {
    lost = false;
    try { u = build(gl); } catch (err) { canvas.dataset.fallback = ''; console.warn(err); return; }
    readColors(); layout(); start();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  const ro = new ResizeObserver(layout);
  ro.observe(host);
  ro.observe(orb);
  if (head) ro.observe(head);
  if (sky) {
    ro.observe(sky);
    const hover = (on) => () => { state.hoverTarget = on ? 1 : 0; start(); if (reduced.matches) draw(performance.now()); };
    sky.addEventListener('pointerenter', hover(true));
    sky.addEventListener('pointerleave', hover(false));
    sky.addEventListener('focus', hover(true));
    sky.addEventListener('blur', hover(false));
  }
  const io = new IntersectionObserver(([entry]) => {
    state.visible = entry.isIntersecting;
    start();
  });
  io.observe(host);
  // Web fonts can shift the orb without resizing it.
  document.fonts?.ready.then(layout);

  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const recolor = () => { readColors(); draw(performance.now()); };
  const mo = new MutationObserver(recolor);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  scheme.addEventListener('change', recolor);
  reduced.addEventListener('change', () => { draw(performance.now()); start(); });

  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('scroll', onScroll, { passive: true });

  readColors();
  layout();
  onScroll();
  start();

  return () => {
    cancelAnimationFrame(state.raf);
    ro.disconnect(); io.disconnect(); mo.disconnect();
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    removeEventListener('pointermove', onMove);
    removeEventListener('scroll', onScroll);
  };
}
