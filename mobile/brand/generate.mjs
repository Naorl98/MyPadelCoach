// The Víbora mark, as code: edit the paths below and run `npm run build:icons`. Writes the editable SVGs
// next to this file and the PNGs that app.json points at into ../assets.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
const here = dirname(fileURLToPath(import.meta.url));
export const BG = '#0A1F16', LIME = '#B8F53B';
// The emblem in its own 1024 box. One silhouette: a teardrop padel face whose upper right becomes a viper head.
export const emblem = (fg = LIME, cut = BG) => `
  <path fill="${fg}" d="M444 716 C318 652 214 540 214 404 C214 262 318 158 462 158 L612 146 L716 172 L786 222 L912 318 L918 364 L872 412 L760 446 L722 506 C708 590 632 668 532 716 L532 872 C532 898 512 912 488 912 C464 912 444 898 444 872 Z"/>
  <g fill="${cut}">
    <path d="M922 360 L712 372 L664 346 L694 402 L884 398 Z"/>
    <path d="M618 226 L772 262 L800 308 L676 298 Z"/>
    <rect x="430" y="742" width="116" height="20"/>
    <circle cx="372" cy="318" r="37"/><circle cx="484" cy="318" r="37"/><circle cx="316" cy="416" r="37"/><circle cx="428" cy="416" r="37"/><circle cx="540" cy="416" r="37"/><circle cx="372" cy="514" r="37"/><circle cx="484" cy="514" r="37"/><circle cx="596" cy="514" r="37"/><circle cx="428" cy="612" r="37"/><circle cx="540" cy="612" r="37"/>
  </g>
  <path fill="${fg}" d="M712 256 L734 262 L728 300 L706 298 Z"/>
  <path fill="${fg}" d="M900 372 L962 366 L1006 338 L982 380 L1012 414 L960 400 L896 398 Z"/>`;
const place = (s, inner) => `<g transform="translate(512 512) scale(${s}) translate(-612 -535)">${inner}</g>`;
const svg = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${bg ? `<rect width="1024" height="1024" fill="${BG}"/>` : ''}${body}</svg>\n`;
const files = {
  'icon.svg': svg(place(0.84, emblem()), true),                 // iOS master: full bleed, no transparency
  'adaptive-foreground.svg': svg(place(0.60, emblem()), false), // Android: the mark inside the 66% safe zone
  'emblem.svg': svg(place(1.16, emblem()), false),              // splash and sign-in
  'monochrome.svg': svg(place(0.60, emblem('#FFFFFF', '#000000').replace(/<g fill="#000000">[\s\S]*?<\/g>/, '')), false),
};
for (const [name, text] of Object.entries(files)) writeFileSync(join(here, name), text);
await initWasm(readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')));
const png = (from, to, width) => writeFileSync(join(here, '../assets', to), new Resvg(files[from], { fitTo: { mode: 'width', value: width } }).render().asPng());
png('icon.svg', 'icon.png', 1024);
png('adaptive-foreground.svg', 'android-icon-foreground.png', 1024);
png('monochrome.svg', 'android-icon-monochrome.png', 1024);
png('emblem.svg', 'emblem.png', 768);
png('emblem.svg', 'splash-icon.png', 768);
png('icon.svg', 'favicon.png', 64);
