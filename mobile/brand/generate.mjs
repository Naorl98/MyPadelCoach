// The VolleyAlley mark, as code: edit the geometry below and run `npm run build:icons` (from mobile/).
// Writes the editable SVGs next to this file, the PNGs that app.json points at into ../assets, and the web
// icons into ../../web/public. `node brand/generate.mjs --preview` also writes size and mask checks to brand/preview/.
// `--app-only` leaves ../../web/public alone and writes the SVGs and the app's PNGs only.
//
// The mark: a perforated padel racket tilted to meet the ball in the air (a volley). The opening at the throat is
// two lanes that converge on the handle: the alley. The icon background repeats it as a court corner.
// Colours: the icon is the accent (deep green) with the mark in white; inside the app and on the splash screen the
// mark is the accent on paper. The Android adaptive background is the solid colour BG
// (app.json android.adaptiveIcon.backgroundColor).
import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
const here = dirname(fileURLToPath(import.meta.url));
export const BG = '#1E5B45', PAPER = '#F7F4EE', ACCENT = '#1E5B45', INK = '#22252A', WHITE = '#FFFFFF', COURT = '#2F7359', FLOOR = '#174836';
const FONT = "Heebo, 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";

// Racket in its own frame: head centre at 0,0, handle pointing down. White is kept, black is cut away.
const HOLES = { // [radius, centres]
  full: [36, [[-58, -168], [58, -168], [-174, -56], [-58, -56], [58, -56], [174, -56], [-174, 56], [-58, 56], [58, 56], [174, 56], [-58, 168], [58, 168]]],
  small: [50, [[-78, -150], [78, -150], [-156, -10], [0, -10], [156, -10], [-78, 130], [78, 130]]], // for 32 px and below
};
const racket = (small) => {
  const [r, at] = HOLES[small ? 'small' : 'full'];
  return `<g fill="#fff"><ellipse rx="262" ry="270"/><path d="M-200 160 L200 160 L62 400 L-62 400 Z"/><rect x="-62" y="360" width="124" height="262" rx="34"/></g>
    <g fill="#000">${at.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}
    <path d="M-108 286 L-18 286 L-18 384 L-48 384 Z"/><path d="M108 286 L18 286 L18 384 L48 384 Z"/>${small ? '' : '<rect x="-70" y="436" width="140" height="18"/>'}</g>`;
};
// The emblem in a 1024 box, its visual centre near 512,512. Racket tilted 38 degrees, the ball just off the face.
let n = 0;
export const emblem = ({ fg = WHITE, ball = WHITE, small = false } = {}) => {
  const id = `r${n++}`;
  return `<mask id="${id}" maskUnits="userSpaceOnUse" x="-300" y="-300" width="600" height="960">${racket(small)}</mask>
  <g transform="translate(596 404) rotate(38)"><rect x="-300" y="-300" width="600" height="960" fill="${fg}" mask="url(#${id})"/></g>
  <circle cx="232" cy="262" r="${small ? 96 : 88}" fill="${ball}"/>`;
};
// Court corner behind the mark on the full-bleed icon: two boundary lines running in from the edges and meeting.
const court = `<path d="M1100 560 L724 830 L870 1100 L1100 1100 Z" fill="${FLOOR}" stroke="${COURT}" stroke-width="28" stroke-linejoin="round"/>`;
const place = (s, inner, dx = 0, dy = 0) => `<g transform="translate(${512 + dx} ${512 + dy}) scale(${s}) translate(-504 -536)">${inner}</g>`;
const svg = (body, bg, size = 1024) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${size}" height="${size}">${bg ? `<rect width="1024" height="1024" fill="${BG}"/>` : ''}${body}</svg>\n`;
const wordmark = (x, y, size, anchor = 'middle', bold = 0) => `<text${bold ? ` stroke-width="${bold}" stroke-linejoin="round" paint-order="stroke"` : ''} x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="800" letter-spacing="${bold ? size * 0.03 : -size * 0.02}" text-anchor="${anchor}" fill="${INK}"${bold ? ` stroke="${INK}"` : ''}>Volley<tspan fill="${ACCENT}"${bold ? ` stroke="${ACCENT}"` : ''}>Alley</tspan></text>`;
const files = {
  'icon.svg': svg(court + place(0.92, emblem()), true),                // iOS master: full bleed, opaque, square corners
  'icon-small.svg': svg(place(1.0, emblem({ small: true })), true),    // 48 px and below: fewer, larger holes
  'adaptive-foreground.svg': svg(place(0.64, emblem()), false),        // Android: the mark inside the central 62%
  'adaptive-background.svg': svg('', true),                            // Android: solid BG (app.json uses the colour)
  'monochrome.svg': svg(place(0.64, emblem({ fg: '#FFFFFF', ball: '#FFFFFF' })), false), // Android themed icon
  'emblem.svg': svg(place(1.1, emblem({ fg: ACCENT, ball: ACCENT })), false), // splash and sign-in: the mark alone, on paper
  'wordmark.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1040 240" width="1040" height="240">${wordmark(520, 168, 176)}</svg>\n`,
  'og.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630"><rect width="1200" height="630" fill="${PAPER}"/><path d="M1300 330 L1010 505 L1090 700 L1300 700 Z" fill="#EFEAE1" stroke="#E3DCD0" stroke-width="18" stroke-linejoin="round"/><g transform="translate(70 115) scale(0.39)">${place(1.1, emblem({ fg: ACCENT, ball: ACCENT }))}</g>${wordmark(462, 362, 128, 'start', 7)}</svg>\n`,
};
for (const [name, text] of Object.entries(files)) writeFileSync(join(here, name), text);

await initWasm(readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')));
const web = join(here, '../../web/public');
const heebo = join(web, 'fonts/Heebo.ttf'); // the wordmark is only rasterized for og.png
const font = existsSync(heebo) ? { fontBuffers: [readFileSync(heebo)], loadSystemFonts: false, defaultFontFamily: 'Heebo' } : { loadSystemFonts: true };
const render = (text, width) => new Resvg(text, { fitTo: { mode: 'width', value: width }, font }).render().asPng();
const png = (from, to, width, dir = join(here, '../assets')) => writeFileSync(join(dir, to), render(files[from], width));
png('icon.svg', 'icon.png', 1024);
png('adaptive-foreground.svg', 'android-icon-foreground.png', 1024);
png('monochrome.svg', 'android-icon-monochrome.png', 1024);
png('emblem.svg', 'emblem.png', 768);
png('emblem.svg', 'splash-icon.png', 768);
png('icon-small.svg', 'favicon.png', 64);

const appOnly = process.argv.includes('--app-only');
// Web: the browser rounds nothing for us, so the small favicon carries its own rounded square.
const rounded = (name) => files[name].replace(`<rect width="1024" height="1024" fill="${BG}"/>`, `<rect width="1024" height="1024" rx="224" fill="${BG}"/>`);
files['favicon.svg'] = rounded('icon-small.svg');
if (!appOnly) {
writeFileSync(join(web, 'favicon.svg'), files['favicon.svg']);
writeFileSync(join(web, 'emblem.svg'), files['emblem.svg']);
png('favicon.svg', 'favicon-32.png', 32, web);
png('icon.svg', 'apple-touch-icon.png', 180, web); // iOS masks it itself: opaque and square
png('icon.svg', 'icon-192.png', 192, web);
png('icon.svg', 'icon-512.png', 512, web);
png('og.svg', 'og.png', 1200, web);
}

if (process.argv.includes('--preview')) {
  const dir = join(here, 'preview');
  mkdirSync(dir, { recursive: true });
  const out = (name, text, width) => writeFileSync(join(dir, name), render(text, width));
  for (const w of [1024, 180, 48, 32]) out(`icon-${w}.png`, files[w <= 48 ? 'icon-small.svg' : 'icon.svg'], w);
  out('icon-full-48.png', files['icon.svg'], 48);
  out('wordmark.png', files['wordmark.svg'].replace('<text', `<rect width="1040" height="240" fill="${PAPER}"/><text`), 1040);
  const inner = (name) => files[name].replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const uri = (text, w) => `data:image/png;base64,${Buffer.from(render(text, w)).toString('base64')}`;
  // Android launchers show the central 72/108 of both layers, then mask it.
  const android = (x, y, size, clip, fgName = 'adaptive-foreground.svg', bg = BG) => `<g clip-path="url(#${clip})" transform="translate(${x} ${y})"><rect width="${size}" height="${size}" fill="${bg}"/><svg width="${size}" height="${size}" viewBox="171 171 682 682">${inner(fgName)}</svg><circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.62 * 1.5 / 2}" fill="none" stroke="#f0f" stroke-width="1" stroke-dasharray="4 4"/></g>`;
  const squircle = 'M150 0 C30 0 0 30 0 150 C0 270 30 300 150 300 C270 300 300 270 300 150 C300 30 270 0 150 0 Z';
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1360 760" width="1360" height="760"><rect width="1360" height="760" fill="#8a8f98"/>
    <defs><clipPath id="ios"><rect width="300" height="300" rx="67"/></clipPath><clipPath id="circ"><circle cx="150" cy="150" r="150"/></clipPath><clipPath id="sq"><path d="${squircle}"/></clipPath></defs>
    <g clip-path="url(#ios)" transform="translate(30 30)"><svg width="300" height="300" viewBox="0 0 1024 1024">${inner('icon.svg')}</svg></g>
    ${android(360, 30, 300, 'circ')}${android(690, 30, 300, 'sq')}${android(1020, 30, 300, 'circ', 'monochrome.svg', '#3b4a6b')}
    <image x="30" y="380" width="180" height="180" xlink:href="${uri(files['icon.svg'], 180)}"/>
    <image x="240" y="380" width="48" height="48" xlink:href="${uri(files['icon-small.svg'], 48)}"/>
    <image x="310" y="380" width="32" height="32" xlink:href="${uri(files['favicon.svg'], 32)}"/>
    <image x="380" y="380" width="16" height="16" xlink:href="${uri(files['favicon.svg'], 16)}"/>
    <image x="240" y="450" width="288" height="288" image-rendering="pixelated" xlink:href="${uri(files['icon-small.svg'], 48)}"/>
    <image x="560" y="450" width="288" height="288" image-rendering="pixelated" xlink:href="${uri(files['favicon.svg'], 32)}"/>
    <image x="880" y="450" width="288" height="288" image-rendering="pixelated" xlink:href="${uri(files['icon.svg'], 32)}"/>
    <rect x="1190" y="450" width="150" height="150" fill="#fff"/><svg x="1190" y="450" width="150" height="150" viewBox="0 0 1024 1024">${inner('emblem.svg')}</svg>
    <rect x="1190" y="610" width="150" height="150" fill="${PAPER}"/><svg x="1190" y="610" width="150" height="150" viewBox="0 0 1024 1024">${inner('emblem.svg')}</svg>
  </svg>`;
  out('sheet.png', sheet, 1360);
}
