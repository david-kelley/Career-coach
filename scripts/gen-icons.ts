/**
 * Generates the PWA icons (a simple open-book glyph) as PNGs without any
 * image dependencies — pixels are drawn procedurally and encoded by hand.
 * Output is committed; re-run only if the design changes:
 *
 *   npx tsx scripts/gen-icons.ts
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

type RGBA = [number, number, number, number];

const BG: RGBA = [30, 58, 138, 255]; // indigo-900
const PAGE: RGBA = [241, 245, 249, 255]; // slate-100
const SPINE: RGBA = [30, 58, 138, 255];
const RIBBON: RGBA = [245, 158, 11, 255]; // amber-500

/** Draw at unit coordinates (0..1) so every size renders identically. */
function pixel(x: number, y: number, size: number): RGBA {
  const u = x / size;
  const v = y / size;

  // Rounded-square background (radius 20%); content kept within the inner
  // 80% so the maskable variant crops safely.
  const r = 0.2;
  const cx = Math.max(r - u, u - (1 - r), 0);
  const cy = Math.max(r - v, v - (1 - r), 0);
  if (cx * cx + cy * cy > r * r) return [0, 0, 0, 0];

  // Open book: two pages meeting at a center spine; both contours dip
  // toward the spine the way an open book's silhouette does.
  const inBookX = u > 0.22 && u < 0.78;
  const distFromCenter = Math.abs(u - 0.5) / 0.28; // 0 center → 1 edge
  const top = 0.3 + 0.07 * (1 - distFromCenter);
  const bottom = 0.66 + 0.07 * (1 - distFromCenter);
  if (inBookX && v > top && v < bottom) {
    if (Math.abs(u - 0.5) < 0.012) return SPINE;
    // Bookmark ribbon on the right page.
    if (u > 0.6 && u < 0.66 && v < top + 0.14) return RIBBON;
    return PAGE;
  }
  return BG;
}

// ---- minimal PNG encoder (8-bit RGBA, no filtering) ----

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 8 + data.length);
  return out;
}

function encodePng(size: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA

  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const row = y * (1 + size * 4);
    raw[row] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5, size);
      raw.set([r, g, b, a], row + 1 + x * 4);
    }
  }

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('src/client/public/icons', { recursive: true });
for (const size of [192, 512]) {
  const file = `src/client/public/icons/icon-${size}.png`;
  writeFileSync(file, encodePng(size));
  console.log(`wrote ${file}`);
}
