# vik.ink

Personal site of Viki Val: product engineer and ex-founder based in Central Europe.

Plain HTML, CSS and JavaScript. No framework, no build step. Open `index.html` through any static server:

```sh
python3 -m http.server 4173
```

## Notes

- `js/dither.js` renders the hero: a WebGL2 sphere with ordered (Bayer 8×8) dithering. The canvas draws one fragment per 3 CSS pixels and is scaled up with `image-rendering: pixelated`. The sphere follows the box of the `[data-orb]` element, so its size and position live in CSS. The light follows the cursor and drifts on its own when idle. In the top-left corner, `[data-sky]` is the theme switch: a sun by day and a crescent moon by night, swapped by a small eclipse. Around them, a field of single dots fills the sky down to the heading, one per 8×8 cells near the big planet thinning to one per 16×16 at the left, with a slowly shifting edge.
- `js/rocket.js` draws the scroll rocket on a fixed 2D canvas with the same Bayer grid. It leaves the planet as you scroll and rides in the lane right of the text on a slightly under-damped spring. It turns with its direction of travel and leaves smoke pinned to the page. When scrolling stops it cuts the engine and drifts. It lands upright on a pad at the end (`[data-pad]`) and slips back into the planet when you scroll to the top. Each frame it only redraws the cells it touched. It is grounded under reduced motion, also when that setting changes while the page is open, and on screens with no free lane beside the text (phones, most tablets) it stays in the planet and the pad takes no room.
- Colours are `light-dark()` tokens in `css/app.css`. The theme follows the system until toggled; the choice is stored in `localStorage`.
- Motion respects `prefers-reduced-motion`. Without WebGL2 the canvas is hidden, the planet becomes a flat gradient, the switch a plain sun or crescent, and the page still reads fine.

## Credits

The earlier design came from [Jakub Bordáš](https://github.com/ignissak) ([original source](https://github.com/ignissak/ignissak.github.io/tree/main)).
