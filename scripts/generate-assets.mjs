import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "images");
fs.mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------------------
// Minimal Zero-Dependency RGBA PNG Encoder
// ---------------------------------------------------------------------------
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePng(filePath, width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // Filter type 0 (None)
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
  console.log(`Generated ${path.relative(rootDir, filePath)} (${width}x${height}, ${(png.length / 1024).toFixed(1)} KB)`);
}

// ---------------------------------------------------------------------------
// Color Helpers — Exact allenhart.com Palette
// ---------------------------------------------------------------------------
const PALETTE = {
  frameBg: [5, 8, 18],        // #050812 (deep recessed tab strip)
  frameInactiveBg: [6, 10, 22], // #060a16
  headerBg: [7, 11, 23],      // #070b17
  bg: [8, 13, 26],            // #080d1a
  surface: [15, 23, 43],      // #0f172b
  surfaceAlt: [22, 34, 61],   // #16223d
  surfaceHover: [29, 46, 82], // #1d2e52 (elevated active tab & toolbar)
  incognitoBg: [13, 7, 24],   // #0d0718
  cyan: [0, 217, 255],        // #00d9ff
  cyanBright: [0, 229, 255],  // #00e5ff
  cobalt: [59, 130, 246],     // #3b82f6
  magenta: [255, 42, 133],    // #ff2a85
  violet: [192, 38, 211],     // #c026d3
  border: [30, 49, 86],       // #1e3156
};

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(c1, c2, t) {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return [
    lerp(c1[0], c2[0], u),
    lerp(c1[1], c2[1], u),
    lerp(c1[2], c2[2], u),
  ];
}

// Signature allenhart.com 3-stop spectrum: #00e5ff -> #3b82f6 -> #ff2a85
function spectrumColor(t) {
  if (t <= 0.5) {
    return lerpColor(PALETTE.cyanBright, PALETTE.cobalt, t * 2);
  }
  return lerpColor(PALETTE.cobalt, PALETTE.magenta, (t - 0.5) * 2);
}

// Incognito spectrum: #ff2a85 -> #c026d3 -> #3b82f6
function incognitoSpectrum(t) {
  if (t <= 0.5) {
    return lerpColor(PALETTE.magenta, PALETTE.violet, t * 2);
  }
  return lerpColor(PALETTE.violet, PALETTE.cobalt, (t - 0.5) * 2);
}

// Deterministic lightweight hash for subtle anti-banding dither
function dither(x, y) {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return (n - Math.floor(n) - 0.5) * 0.9;
}

function screenBlend(base, add, alpha) {
  return [
    base[0] + (add[0] - base[0]) * alpha,
    base[1] + (add[1] - base[1]) * alpha,
    base[2] + (add[2] - base[2]) * alpha,
  ];
}

function additiveGlow(base, glow, strength) {
  return [
    base[0] + glow[0] * strength,
    base[1] + glow[1] * strength,
    base[2] + glow[2] * strength,
  ];
}

// ---------------------------------------------------------------------------
// 1. Frame Images (Active, Inactive, Incognito)
// ---------------------------------------------------------------------------
function generateFrame(filename, baseColor, spectrumFn, lineOpacity, glowStrength) {
  const w = 1920;
  const h = 120;
  const buf = Buffer.alloc(w * h * 4);

  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);
      const spec = spectrumFn(nx);

      // Subtle ambient sheen across the tab bar
      let rgb = [...baseColor];
      const leftGlow = Math.exp(-((nx - 0.14) ** 2) / 0.08 - (ny ** 2) / 0.8);
      const rightGlow = Math.exp(-((nx - 0.86) ** 2) / 0.08 - (ny ** 2) / 0.8);
      rgb = additiveGlow(rgb, spectrumFn(0.05), leftGlow * glowStrength);
      rgb = additiveGlow(rgb, spectrumFn(0.95), rightGlow * glowStrength);

      // Razor-sharp 2px top spectrum hairline + subtle downward glow
      if (y < 2) {
        rgb = screenBlend(rgb, spec, lineOpacity);
      } else if (y < 10) {
        const falloff = Math.exp(-(y - 1.5) * 0.48) * lineOpacity * 0.24;
        rgb = additiveGlow(rgb, spec, falloff);
      }

      const d = dither(x, y);
      const idx = (y * w + x) * 4;
      buf[idx] = clamp255(rgb[0] + d);
      buf[idx + 1] = clamp255(rgb[1] + d);
      buf[idx + 2] = clamp255(rgb[2] + d);
      buf[idx + 3] = 255;
    }
  }
  writePng(path.join(outDir, filename), w, h, buf);
}

// ---------------------------------------------------------------------------
// 2. Toolbar & Active Tab Image
// ---------------------------------------------------------------------------
function generateToolbar() {
  const w = 1920;
  const h = 120;
  const buf = Buffer.alloc(w * h * 4);

  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);
      const spec = spectrumColor(nx);

      // Elevated slate-navy active tab & toolbar (#1d2e52) for unmistakable tab separation
      let rgb = lerpColor([33, 53, 94], PALETTE.surfaceHover, Math.min(1, ny * 1.35));

      // Very gentle ambient cyan/magenta edge tint
      const leftGlow = Math.exp(-((nx - 0.12) ** 2) / 0.09);
      const rightGlow = Math.exp(-((nx - 0.88) ** 2) / 0.09);
      rgb = additiveGlow(rgb, PALETTE.cyan, leftGlow * 0.022);
      rgb = additiveGlow(rgb, PALETTE.magenta, rightGlow * 0.018);

      // Subtle top rim highlight catching the spectrum
      if (y === 0) {
        rgb = screenBlend(rgb, spec, 0.24);
      } else if (y < 4) {
        rgb = additiveGlow(rgb, spec, Math.exp(-y * 0.75) * 0.045);
      }

      const d = dither(x, y);
      const idx = (y * w + x) * 4;
      buf[idx] = clamp255(rgb[0] + d);
      buf[idx + 1] = clamp255(rgb[1] + d);
      buf[idx + 2] = clamp255(rgb[2] + d);
      buf[idx + 3] = 255;
    }
  }
  writePng(path.join(outDir, "theme_toolbar.png"), w, h, buf);
}

// ---------------------------------------------------------------------------
// 3. New Tab Page Background (2560x1440, top-aligned, seamless #080d1a edges)
// ---------------------------------------------------------------------------
function generateNtpBackground() {
  const w = 2560;
  const h = 1440;
  const buf = Buffer.alloc(w * h * 4);

  // Subtle concentric rings center (right-lower peripheral zone within 1080p/1440p safe area)
  const ringCx = w * 0.72;
  const ringCy = h * 0.42;

  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);

      // Gentle edge fade mask so outer left/right/bottom smoothly melt into #080d1a
      const horizEdge = Math.min(1, Math.min(nx / 0.05, (1 - nx) / 0.05));
      const bottomEdge = Math.min(1, (1 - ny) / 0.14);
      const smoothH = horizEdge * horizEdge * (3 - 2 * horizEdge);
      const smoothB = bottomEdge * bottomEdge * (3 - 2 * bottomEdge);
      const edgeMask = smoothH * smoothB;

      // Subtle diagonal hero-style base depth over #080d1a
      let rgb = [...PALETTE.bg];
      const heroDepth = Math.exp(-((nx - 0.5) ** 2) / 0.22 - ((ny - 0.28) ** 2) / 0.28);
      rgb = lerpColor(rgb, [15, 25, 52], heroDepth * 0.75 * edgeMask);

      // Signature ambient radial glows (cyan upper-left, magenta upper-right, cobalt bridge)
      const cyanGlow = Math.exp(-((nx - 0.26) ** 2) / 0.048 - ((ny - 0.19) ** 2) / 0.095);
      const magentaGlow = Math.exp(-((nx - 0.74) ** 2) / 0.052 - ((ny - 0.28) ** 2) / 0.11);
      const cobaltGlow = Math.exp(-((nx - 0.50) ** 2) / 0.09 - ((ny - 0.12) ** 2) / 0.08);
      const lowerCyan = Math.exp(-((nx - 0.34) ** 2) / 0.08 - ((ny - 0.64) ** 2) / 0.12);

      rgb = additiveGlow(rgb, PALETTE.cyan, cyanGlow * 0.145 * edgeMask);
      rgb = additiveGlow(rgb, PALETTE.magenta, magentaGlow * 0.14 * edgeMask);
      rgb = additiveGlow(rgb, PALETTE.cobalt, cobaltGlow * 0.075 * edgeMask);
      rgb = additiveGlow(rgb, PALETTE.cyan, lowerCyan * 0.045 * edgeMask);

      // Subtle engineering dot-grid matrix (masked away from center search bar)
      const centerDist = Math.hypot((nx - 0.5) * 1.4, (ny - 0.36) * 1.1);
      const centerQuiet = Math.min(1, Math.max(0, (centerDist - 0.18) / 0.28));
      const gridMask = edgeMask * centerQuiet * (0.25 + 0.75 * (cyanGlow + magentaGlow));

      if (gridMask > 0.01) {
        const spacing = 44;
        const gx = ((x % spacing) + spacing) % spacing;
        const gy = ((y % spacing) + spacing) % spacing;
        const dx = Math.min(gx, spacing - gx);
        const dy = Math.min(gy, spacing - gy);
        const dotDist = Math.hypot(dx, dy);

        // Crisp subtle grid intersection dots
        if (dotDist < 1.7) {
          const dotAlpha = Math.max(0, 1 - dotDist / 1.7) * 0.22 * gridMask;
          const dotCol = lerpColor(PALETTE.cyan, PALETTE.magenta, Math.min(1, Math.max(0, (nx - 0.2) / 0.6)));
          rgb = additiveGlow(rgb, dotCol, dotAlpha);
        } else if (dx < 0.6 || dy < 0.6) {
          // Hair-thin structural grid lines
          rgb = additiveGlow(rgb, PALETTE.border, 0.18 * gridMask);
        }
      }

      // Subtle circular emblem-inspired orbital rings in right peripheral zone
      const rd = Math.hypot(x - ringCx, y - ringCy);
      if (rd > 90 && rd < 340) {
        const ringAlphaBase = edgeMask * centerQuiet * 0.26;
        const ring1 = Math.exp(-((rd - 155) ** 2) / 2.2);
        const ring2 = Math.exp(-((rd - 215) ** 2) / 3.5) * 0.55;
        const ring3 = Math.exp(-((rd - 280) ** 2) / 5.0) * 0.25;
        const ringTotal = (ring1 + ring2 + ring3) * ringAlphaBase;
        if (ringTotal > 0.002) {
          const angle = (Math.atan2(y - ringCy, x - ringCx) + Math.PI) / (2 * Math.PI);
          const ringCol = spectrumColor((angle + 0.25) % 1);
          rgb = additiveGlow(rgb, ringCol, ringTotal);
        }
      }

      // Signature 2px neon spectrum hairline across top edge (mirrors .site-header border-bottom!)
      // Map spectrum cleanly across the central 1920px viewport span while continuing smoothly to edges
      const specT = Math.min(1, Math.max(0, (x - 220) / (w - 440)));
      const topSpec = spectrumColor(specT);
      if (y < 2) {
        rgb = screenBlend(rgb, topSpec, 0.92);
      } else if (y < 26) {
        const halo = Math.exp(-(y - 1.5) * 0.22) * 0.24;
        rgb = additiveGlow(rgb, topSpec, halo);
      }

      const d = dither(x, y);
      const idx = (y * w + x) * 4;
      buf[idx] = clamp255(rgb[0] + d);
      buf[idx + 1] = clamp255(rgb[1] + d);
      buf[idx + 2] = clamp255(rgb[2] + d);
      buf[idx + 3] = 255;
    }
  }

  writePng(path.join(outDir, "theme_ntp_background.png"), w, h, buf);
}

// ---------------------------------------------------------------------------
// 4. Extension Icons (128, 48, 16) — 4x Supersampled Neon Heart Emblem Badge
// ---------------------------------------------------------------------------
// Signed distance approx to a clean stylized heart centered at (0, 0)
function heartPotential(px, py) {
  // Flip Y so heart points down; scale to fit nicely inside circular badge
  const x = px * 2.25;
  const y = -py * 2.25 + 0.14;
  // Classic algebraic heart curve: (x^2 + y^2 - 1)^3 - x^2 * y^3 = 0
  const a = x * x + y * y - 0.72;
  return a * a * a - x * x * y * y * y * 1.18;
}

function generateIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 4; // 4x4 supersampling for razor-sharp anti-aliasing

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const ux = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const uy = ((y + (sy + 0.5) / ss) / size) * 2 - 1;
          const r = Math.hypot(ux, uy);

          if (r > 0.98) continue;

          // Circular badge interior
          let rgb = [...PALETTE.bg];

          // Dual-tone interior ambient glow
          const cyanIn = Math.exp(-((ux + 0.25) ** 2 + (uy + 0.15) ** 2) / 0.35);
          const magIn = Math.exp(-((ux - 0.28) ** 2 + (uy - 0.1) ** 2) / 0.35);
          rgb = additiveGlow(rgb, PALETTE.cyan, cyanIn * 0.26);
          rgb = additiveGlow(rgb, PALETTE.magenta, magIn * 0.24);

          // Glowing neon heart core + outline
          const hp = heartPotential(ux, uy);
          const heartT = Math.min(1, Math.max(0, (ux + 0.55) / 1.1));
          const heartCol = spectrumColor(heartT);

          if (hp < 0) {
            // Inside heart: rich luminous gradient fill
            const innerDepth = Math.min(1, Math.abs(hp) * 2.2);
            const fillCol = lerpColor(heartCol, [238, 244, 255], innerDepth * 0.28);
            rgb = screenBlend(rgb, fillCol, 0.86);
          } else {
            // Outer neon glow around the heart
            const heartGlow = Math.exp(-hp * 7.5);
            rgb = additiveGlow(rgb, heartCol, heartGlow * 0.75);
          }

          // Crisp uniform-width ECG pulse line through the heart center (at >= 48px)
          if (size >= 48) {
            const pts = [
              [-0.42, 0.04],
              [-0.20, 0.04],
              [-0.10, -0.10],
              [0.01, 0.21],
              [0.11, -0.09],
              [0.19, 0.04],
              [0.42, 0.04],
            ];
            let minDist = Infinity;
            for (let i = 0; i < pts.length - 1; i++) {
              const [x1, y1] = pts[i];
              const [x2, y2] = pts[i + 1];
              const dx = x2 - x1;
              const dy = y2 - y1;
              const lenSq = dx * dx + dy * dy;
              const t = Math.max(0, Math.min(1, ((ux - x1) * dx + (uy - y1) * dy) / lenSq));
              const d = Math.hypot(ux - (x1 + t * dx), uy - (y1 + t * dy));
              if (d < minDist) minDist = d;
            }
            if (minDist < 0.032) {
              const wAlpha = Math.max(0, Math.min(1, (0.032 - minDist) / 0.014));
              rgb = screenBlend(rgb, [238, 244, 255], wAlpha * 0.96);
            }
          }

          // Circular cyan-to-magenta neon outer rim (like .brand-logo)
          const rimDist = Math.abs(r - 0.87);
          const rimWidth = size <= 16 ? 0.12 : 0.065;
          const rimT = Math.min(1, Math.max(0, (ux + 0.9) / 1.8));
          const rimCol = spectrumColor(rimT);
          if (rimDist < rimWidth) {
            const rimA = 1 - rimDist / rimWidth;
            rgb = screenBlend(rgb, rimCol, Math.min(1, rimA * 1.4));
          } else {
            const rimGlow = Math.exp(-((rimDist - rimWidth) * 12));
            rgb = additiveGlow(rgb, rimCol, rimGlow * 0.45);
          }

          // Smooth circular alpha edge
          const edgeAlpha = r < 0.92 ? 1 : Math.max(0, 1 - (r - 0.92) / 0.06);
          rAcc += clamp255(rgb[0]) * edgeAlpha;
          gAcc += clamp255(rgb[1]) * edgeAlpha;
          bAcc += clamp255(rgb[2]) * edgeAlpha;
          aAcc += edgeAlpha;
        }
      }

      const samples = ss * ss;
      const idx = (y * size + x) * 4;
      if (aAcc > 0) {
        buf[idx] = clamp255(rAcc / aAcc);
        buf[idx + 1] = clamp255(gAcc / aAcc);
        buf[idx + 2] = clamp255(bAcc / aAcc);
        buf[idx + 3] = clamp255((aAcc / samples) * 255);
      }
    }
  }

  writePng(path.join(outDir, `icon-${size}.png`), size, size, buf);
}

// ---------------------------------------------------------------------------
// Execute Generation
// ---------------------------------------------------------------------------
console.log("Generating allenhart.com Chrome Theme assets...");
generateFrame("theme_frame.png", PALETTE.frameBg, spectrumColor, 0.95, 0.032);
generateFrame("theme_frame_inactive.png", PALETTE.frameInactiveBg, spectrumColor, 0.32, 0.015);
generateFrame("theme_frame_incognito.png", PALETTE.incognitoBg, incognitoSpectrum, 0.88, 0.035);
generateToolbar();
generateNtpBackground();
generateIcon(128);
generateIcon(48);
generateIcon(16);
console.log("Done!");
