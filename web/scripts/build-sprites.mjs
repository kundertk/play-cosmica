// Prepares the ship sprites for the viewer. Run with `npm run sprites -w web` (the dev server and the build run it first
// when the output is missing).
//
// Input:  Packages/anw/gui/media/<hull>b_<empire>.png   512 px sprites, one per hull abbreviation and empire number 0 to 8
// Output: web/public/sprites/<hull>_<empire>.webp       256 px copies, drawn on top of the extruded ships
//         web/public/sprites/<hull>_normal.png          a normal map made from the sprite's painted shading (bright is
//                                                       raised) and its edge (it slopes down to the outline), for lighting
//         web/public/sprites/hulls.json                 for each hull: its outline (from its transparent edge), as points
//                                                       and its "inset": how far each point of a 64 by 64 grid is inside
//                                                       the hull (0 outside, 255 at INSET_FULL or deeper), for the rounded
//                                                       pillow shape of the hull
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
const INSET_GRID = 64;
/** Distance from the edge (in sprite sides) at which the pillow reaches its full height. */
const INSET_FULL = 0.14;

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

/** How far inside the hull each point of an INSET_GRID grid is, as base64 bytes (row 0 is the top of the picture). */
async function inset(file) {
  const n = INSET_GRID;
  const fine = 4; // measure on a finer grid, then sample
  const size = n * fine;
  const { data } = await sharp(file).resize(size, size, { fit: 'fill' }).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  const inside = (x, y) => x >= 0 && y >= 0 && x < size && y < size && data[y * size + x] >= 128;
  // distance to the nearest outside pixel, two pass chamfer (3-4) on the fine grid
  const big = 1e9;
  const d = new Float64Array(size * size).fill(big);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!inside(x, y)) d[y * size + x] = 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : d[y * size + x]);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    d[i] = Math.min(d[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = size - 1; y >= 0; y--) for (let x = size - 1; x >= 0; x--) {
    const i = y * size + x;
    d[i] = Math.min(d[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  const bytes = new Uint8Array((n + 1) * (n + 1));
  for (let gy = 0; gy <= n; gy++) for (let gx = 0; gx <= n; gx++) {
    const x = Math.min(size - 1, gx * fine);
    const y = Math.min(size - 1, gy * fine);
    const distance = d[y * size + x] / 3 / size; // in sprite sides
    bytes[gy * (n + 1) + gx] = Math.round(Math.min(1, distance / INSET_FULL) * 255);
  }
  return Buffer.from(bytes).toString('base64');
}

/**
 * A normal map from the painted shading: brightness is taken as height (the art is lit from the top left, so this is only an
 * approximation), blurred a little so single pixels do not sparkle, and the alpha edge is turned into a rounded rim.
 */
async function normalMap(file, outFile) {
  const size = SPRITE;
  const { data } = await sharp(file).resize(size, size).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const [r, g, b, a] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3] / 255];
    const light = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    height[i] = a * (0.55 + 0.45 * light);
  }
  const blurred = blur(height, size, 2);
  const out = Buffer.alloc(size * size * 3);
  const strength = 3.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = (xx, yy) => blurred[Math.min(size - 1, Math.max(0, yy)) * size + Math.min(size - 1, Math.max(0, xx))];
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      // image y grows downward, texture v grows upward
      const nx = -dx;
      const ny = dy;
      const nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const o = (y * size + x) * 3;
      out[o] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      out[o + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
    }
  }
  await sharp(out, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 9 }).toFile(outFile);
}

function blur(values, size, radius) {
  const tmp = new Float32Array(values.length);
  const out = new Float32Array(values.length);
  const pass = (src, dst, horizontal) => {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = horizontal ? x + k : x;
          const yy = horizontal ? y : y + k;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          sum += src[yy * size + xx];
          n++;
        }
        dst[y * size + x] = sum / n;
      }
    }
  };
  pass(values, tmp, true);
  pass(tmp, out, false);
  return out;
}

const result = {};
for (const hull of hulls) {
  // the shape is the same in every color, so trace one
  result[hull] = { outline: await outline(join(media, `${hull}b_1.png`)), inset: await inset(join(media, `${hull}b_1.png`)) };
  await normalMap(join(media, `${hull}b_1.png`), join(out, `${hull}_normal.png`));
  for (const m of files.filter((f) => f[1] === hull)) {
    await sharp(join(media, m[0])).resize(SPRITE, SPRITE).webp({ quality: 92, alphaQuality: 100, effort: 5 }).toFile(join(out, `${hull}_${m[2]}.webp`));
  }
}
writeFileSync(join(out, 'hulls.json'), JSON.stringify({ sprite: SPRITE, version: 3, insetGrid: INSET_GRID, hulls: result }));
console.log(`sprites: ${hulls.length} hulls, ${files.length} images, outlines of ${Object.values(result).map((h) => h.outline.length).join('/')} points`);
