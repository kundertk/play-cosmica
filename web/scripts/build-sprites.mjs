// Prepares the ship sprites for the viewer. Run with `npm run sprites -w web` (the dev server and the build run it first
// when the output is missing).
//
// Input:  Packages/anw/gui/media/<hull>b_<empire>.png   512 px sprites, one per hull abbreviation and empire number 0 to 8
// Output: web/public/sprites/<hull>_<empire>.webp       256 px copies, drawn on top of the extruded ships
//         web/public/sprites/hulls.json                 the outline of each hull (from its transparent edge), as points
//                                                       of a closed polygon in units of the sprite's side, x to the right,
//                                                       y up, centered on the sprite
// The folder is not committed: it is made from the art that is already in the repository.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contours } from 'd3-contour';
import sharp from 'sharp';
import simplify from 'simplify-js';

const here = dirname(fileURLToPath(import.meta.url));
const media = join(here, '..', '..', 'Packages', 'anw', 'gui', 'media');
const out = join(here, '..', 'public', 'sprites');
mkdirSync(out, { recursive: true });

const GRID = 128; // resolution of the outline tracing
const PAD = 2; // empty border so every outline closes
const SPRITE = 256;

const files = readdirSync(media)
  .map((name) => /^([a-z]{3})b_([0-8])\.png$/.exec(name))
  .filter((m) => m !== null);
const hulls = [...new Set(files.map((m) => m[1]))].sort();

/** The outline of the largest solid area in a sprite. */
async function outline(file) {
  const { data } = await sharp(file).resize(GRID, GRID, { fit: 'fill' }).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const size = GRID + 2 * PAD;
  const values = new Float64Array(size * size);
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) values[(y + PAD) * size + x + PAD] = data[y * GRID + x] / 255;
  const [shape] = contours().size([size, size]).thresholds([0.5]).smooth(true)(values);
  let best = null;
  let bestArea = 0;
  for (const polygon of shape.coordinates) {
    const ring = polygon[0];
    let area = 0;
    for (let i = 0; i < ring.length - 1; i++) area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
    if (Math.abs(area) > bestArea) {
      bestArea = Math.abs(area);
      best = ring;
    }
  }
  if (best === null) throw new Error(`no outline found in ${file}`);
  const points = simplify(best.slice(0, -1).map(([x, y]) => ({ x, y })), 0.45, true);
  return points.map(({ x, y }) => [round((x - PAD) / GRID - 0.5), round(0.5 - (y - PAD) / GRID)]);
}

const round = (v) => Math.round(v * 1000) / 1000;

const result = {};
for (const hull of hulls) {
  // the shape is the same in every color, so trace one
  result[hull] = { outline: await outline(join(media, `${hull}b_1.png`)) };
  for (const m of files.filter((f) => f[1] === hull)) {
    await sharp(join(media, m[0])).resize(SPRITE, SPRITE).webp({ quality: 92, alphaQuality: 100, effort: 5 }).toFile(join(out, `${hull}_${m[2]}.webp`));
  }
}
writeFileSync(join(out, 'hulls.json'), JSON.stringify({ sprite: SPRITE, hulls: result }));
console.log(`sprites: ${hulls.length} hulls, ${files.length} images, outlines of ${Object.values(result).map((h) => h.outline.length).join('/')} points`);
