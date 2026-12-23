// Generates build/icon.png (1024x1024) and build/icon.ico (256x256 embedded PNG)
// using only Node built-ins, so icon creation works on Linux/Windows/macOS CI.
// macOS .icns is produced in CI via sips + iconutil from the generated PNG.
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, '..', 'build');
fs.mkdirSync(outDir, { recursive: true });

const SIZE = 1024;

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function gradientColor(t) {
  const stops = [
    [0, [34, 211, 238]],
    [0.52, [99, 102, 241]],
    [1, [168, 85, 247]]
  ];
  let a = stops[0];
  let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i += 1) {
    if (t >= stops[i][0] && t <= stops[i + 1][0]) {
      a = stops[i];
      b = stops[i + 1];
      break;
    }
  }
  const localT = (t - a[0]) / Math.max(0.0001, b[0] - a[0]);
  return [lerp(a[1][0], b[1][0], localT), lerp(a[1][1], b[1][1], localT), lerp(a[1][2], b[1][2], localT)];
}

// Rounded-rect signed coverage: 1 inside, 0 outside (with 1.5px anti-alias band).
function roundedRectCoverage(x, y, size, radius) {
  const half = size / 2;
  const cx = Math.max(radius - half, Math.min(half - radius, x - half));
  const cy = Math.max(radius - half, Math.min(half - radius, y - half));
  const dx = x - half - cx;
  const dy = y - half - cy;
  const dist = Math.sqrt(dx * dx + dy * dy);
  return Math.max(0, Math.min(1, radius + 0.75 - dist));
}

// Capsule (rounded vertical bar) coverage centered at (cx, cy), w x h.
// Distance from the sample point to the central segment gives a proper
// anti-aliased rounded-rectangle / capsule field.
function capsuleCoverage(x, y, cx, cy, w, h) {
  const r = w / 2;
  const halfH = h / 2;
  const straight = Math.max(0, halfH - r);
  const px = Math.abs(x - cx);
  const dy = Math.max(0, Math.abs(y - cy) - straight);
  const dist = Math.sqrt(px * px + dy * dy);
  return Math.max(0, Math.min(1, r + 0.75 - dist));
}

function render(size) {
  const scale = size / SIZE;
  const radius = 224 * scale;
  const buf = Buffer.alloc(size * size * 4);

  const bars = [
    { h: 300, w: 66 },
    { h: 520, w: 66 },
    { h: 392, w: 66 },
    { h: 612, w: 66 },
    { h: 344, w: 66 }
  ].map((b) => ({ h: b.h * scale, w: b.w * scale }));
  const gap = 54 * scale;
  const totalW = bars.reduce((s, b) => s + b.w, 0) + gap * (bars.length - 1);
  let cursor = size / 2 - totalW / 2;
  const barRects = bars.map((b) => {
    const rect = { cx: cursor + b.w / 2, w: b.w, h: b.h };
    cursor += b.w + gap;
    return rect;
  });

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const cover = roundedRectCoverage(x + 0.5, y + 0.5, size, radius);
      if (cover <= 0) {
        buf[idx + 3] = 0;
        continue;
      }

      const t = (x + y) / (2 * size);
      let [r, g, b] = gradientColor(t);

      // Glossy highlight across the top.
      const gloss = Math.max(0, 1 - y / (size * 0.55)) * 0.1;
      r = lerp(r, 255, gloss);
      g = lerp(g, 255, gloss);
      b = lerp(b, 255, gloss);

      // Waveform bars in white with soft shadow.
      let barAlpha = 0;
      for (const bar of barRects) {
        const c = capsuleCoverage(x + 0.5, y + 0.5, bar.cx, size / 2 + 6 * scale, bar.w, bar.h);
        barAlpha = Math.max(barAlpha, c);
      }
      if (barAlpha > 0) {
        // Shadow offset downward.
        let shadow = 0;
        for (const bar of barRects) {
          const c = capsuleCoverage(x + 0.5, y + 0.5 - 14 * scale, bar.cx, size / 2 + 6 * scale, bar.w, bar.h);
          shadow = Math.max(shadow, c);
        }
        if (shadow > 0 && barAlpha < 0.9) {
          r = lerp(r, 10, shadow * 0.28);
          g = lerp(g, 14, shadow * 0.28);
          b = lerp(b, 30, shadow * 0.28);
        }
        r = lerp(r, 255, barAlpha * 0.96);
        g = lerp(g, 255, barAlpha * 0.96);
        b = lerp(b, 255, barAlpha * 0.98);
      }

      // Subtle inner top border.
      const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
      if (edge < 3 * scale) {
        const k = 1 - edge / (3 * scale);
        r = lerp(r, 255, k * 0.25);
        g = lerp(g, 255, k * 0.25);
        b = lerp(b, 255, k * 0.3);
      }

      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = Math.round(cover * 255);
    }
  }
  return buf;
}

// ---- Minimal PNG encoder (RGBA, 8-bit) ----
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(rgba, size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0; // filter none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function encodeIco(png256) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count

  const entry = Buffer.alloc(16);
  entry[0] = 0; // width 256
  entry[1] = 0; // height 256
  entry[2] = 0; // palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(png256.length, 8);
  entry.writeUInt32LE(22, 12); // offset = 6 + 16

  return Buffer.concat([header, entry, png256]);
}

const png1024 = encodePng(render(SIZE), SIZE);
fs.writeFileSync(path.join(outDir, 'icon.png'), png1024);

const png256 = encodePng(render(256), 256);
fs.writeFileSync(path.join(outDir, 'icon.ico'), encodeIco(png256));

console.log(`Icons written to ${outDir}`);
console.log(`  icon.png ${(png1024.length / 1024).toFixed(1)} KB (1024x1024)`);
console.log(`  icon.ico ${(encodeIco(png256).length / 1024).toFixed(1)} KB (256x256)`);
