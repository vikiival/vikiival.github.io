import { mountDither } from './dither.js';
import { mountRocket } from './rocket.js';

const $ = (s, el = document) => el.querySelector(s);
const root = document.documentElement;

/* — Theme ——————————————————————————————————————————————— */
const dark = matchMedia('(prefers-color-scheme: dark)');
const current = () => root.dataset.theme ?? (dark.matches ? 'dark' : 'light');

// The sun/moon in the hero is the switch.
const toggles = document.querySelectorAll('[data-theme-toggle]');
const paint = () => {
  // Keep the browser chrome in step with a manual choice, not just the system one.
  const bg = getComputedStyle(root).backgroundColor;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', bg));
};
const label = () => {
  const next = current() === 'dark' ? 'light' : 'dark';
  toggles.forEach((t) => t.setAttribute('aria-label', `Switch to ${next} theme`));
};

const switchTheme = (e) => {
  const next = current() === 'dark' ? 'light' : 'dark';
  const apply = () => {
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch {}
    label();
    paint();
  };
  // The wipe grows from wherever the switch was pressed (or its centre, from the keyboard).
  const r = e.currentTarget.getBoundingClientRect();
  root.style.setProperty('--vt-x', `${e.clientX || r.left + r.width / 2}px`);
  root.style.setProperty('--vt-y', `${e.clientY || r.top + r.height / 2}px`);
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) apply();
  else document.startViewTransition(apply);
};
toggles.forEach((t) => t.addEventListener('click', switchTheme));
label();
if (root.dataset.theme) paint();
dark.addEventListener('change', label);

/* — Dither orb ——————————————————————————————————————————— */

const canvas = $('.hero > canvas');
const orb = $('[data-orb]');
if (canvas && orb) {
  try {
    mountDither(canvas, orb, { head: $('h1'), sky: $('[data-sky]') });
  } catch (err) {
    canvas.dataset.fallback = '';
    console.warn(err);
  }
}

/* — Rocket ——————————————————————————————————————————————— */
// It flies in the free lane right of the text (null when there is none) and lands on the pad.
const rocketCanvas = $('canvas.rocket');
const column = $('main > .wrap');
const laneX = () => {
  const w = column.getBoundingClientRect();
  const textRight = w.left + Math.min(w.width, 54 * 16);
  return w.right - textRight > 90 ? (textRight + w.right) / 2 : null;
};
// Reduced motion grounds it, and that can change while the page is open.
const still = matchMedia('(prefers-reduced-motion: reduce)');
let landRocket = null;
// The landing pad only takes up room when there is a rocket to land on it.
const padRoom = () => root.toggleAttribute('data-rocket', !!landRocket && laneX() !== null);
const fly = () => {
  if (still.matches) { landRocket?.(); landRocket = null; }
  else if (!landRocket && rocketCanvas && orb && column) {
    try { landRocket = mountRocket(rocketCanvas, orb, laneX, $('[data-pad]')); } catch (err) { console.warn(err); }
  }
  padRoom();
};
fly();
still.addEventListener('change', fly);
addEventListener('resize', padRoom);

/* — Reveal ——————————————————————————————————————————————— */
// Blocks below the fold arrive once, the first time they come into view.
// Whatever is on screen at load is left alone, and a block scrolled past is shown too.
if ('IntersectionObserver' in window && !still.matches) {
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting && e.boundingClientRect.top > 0) continue;
      e.target.dataset.reveal = 'in';
      seen.unobserve(e.target);
    }
  }, { rootMargin: '0px 0px -6% 0px' });
  for (const el of document.querySelectorAll('.reveal, .rows, .sheet-title')) {
    if (el.getBoundingClientRect().top < innerHeight) continue;
    el.dataset.reveal = 'wait';
    seen.observe(el);
  }
}

/* — Optical alignment ——————————————————————————————————— */
// Big headings carry each letter's side bearing, so their ink starts a few
// pixels right of the years below. Measure the first letter's ink and pull
// the heading left by exactly that much (in em, so it holds at any size).
const alignHeadings = () => {
  const ruler = document.createElement('canvas').getContext('2d');
  if (!ruler) return;
  for (const el of document.querySelectorAll('.sheet-title')) {
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    ruler.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    const text = cs.textTransform === 'uppercase' ? el.textContent.trim().toUpperCase() : el.textContent.trim();
    const { actualBoundingBoxLeft: left } = ruler.measureText(text);
    el.style.marginLeft = `${(left / size).toFixed(4)}em`;
  }
};
document.fonts?.ready.then(alignHeadings);
