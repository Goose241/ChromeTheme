import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "windows11-theme", "DesktopBackground");
fs.mkdirSync(outDir, { recursive: true });

// ---------------------------------------------------------------------------
// Fast Zero-Dependency PNG Writer (level 6 for quick 4K write before JPG/pack)
// ---------------------------------------------------------------------------
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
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
function writePng(filePath, width, height, rgb) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgb.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 2; // RGB (no alpha needed for desktop wallpapers — smaller & faster!)
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
  fs.writeFileSync(filePath, png);
  console.log(`Generated ${path.relative(rootDir, filePath)} (${width}x${height}, ${(png.length / 1024).toFixed(0)} KB)`);
}

// ---------------------------------------------------------------------------
// Exact allenhart.com Palette & Math Helpers
// ---------------------------------------------------------------------------
const W = 3840;
const H = 2160;

const C = {
  bg: [8, 13, 26],           // #080d1a
  surface: [15, 23, 43],     // #0f172b
  cyan: [0, 217, 255],       // #00d9ff
  cyanBright: [0, 229, 255], // #00e5ff
  cobalt: [59, 130, 246],    // #3b82f6
  magenta: [255, 42, 133],   // #ff2a85
  violet: [192, 38, 211],    // #c026d3
  ice: [238, 244, 255],      // #eef4ff
  border: [30, 49, 86],      // #1e3156
};

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : (v + 0.5) | 0);
const lerp = (a, b, t) => a + (b - a) * t;
function spec(t) {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  if (u <= 0.5) {
    const k = u * 2;
    return [lerp(0, 59, k), lerp(229, 130, k), lerp(255, 246, k)];
  }
  const k = (u - 0.5) * 2;
  return [lerp(59, 255, k), lerp(130, 42, k), lerp(246, 133, k)];
}

// Fast integer hash dither (±0.6 LSB) to eliminate dark-mode gradient banding
function dither(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (((h ^ (h >>> 16)) & 0xff) / 255 - 0.5) * 1.1;
}

function distToSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function heartPotential(px, py) {
  const x = px * 2.15;
  const y = -py * 2.15 + 0.14;
  const a = x * x + y * y - 0.72;
  return a * a * a - x * x * y * y * y * 1.18;
}

// ---------------------------------------------------------------------------
// Wallpaper 1: Hero Midnight Neon Emblem (Heart & Pulse + Taskbar Backlight)
// ---------------------------------------------------------------------------
function generateEmblemWallpaper() {
  const buf = Buffer.alloc(W * H * 3);
  // Center emblem slightly right of left-hand desktop icon columns
  const cx = W * 0.54;
  const cy = H * 0.47;
  const radius = H * 0.255;

  const pulsePts = [
    [-0.44, 0.04],
    [-0.20, 0.04],
    [-0.10, -0.11],
    [0.01, 0.22],
    [0.11, -0.09],
    [0.19, 0.04],
    [0.44, 0.04],
  ];

  // Taskbar hairline sits ~88px above bottom edge at 4K (150% DPI Windows 11 taskbar)
  const barY = H - 74;

  for (let y = 0; y < H; y++) {
    const ny = y / (H - 1);
    const barDist = Math.abs(y - barY);
    const topHaloY = Math.exp(-((ny) ** 2) / 0.008);

    for (let x = 0; x < W; x++) {
      const nx = x / (W - 1);

      // Base hero diagonal gradient: #080d1a -> #0f1a36 -> #151434
      const diag = nx * 0.6 + ny * 0.4;
      let r = lerp(8, 18, diag * 0.7);
      let g = lerp(13, 22, (1 - Math.abs(nx - 0.45)) * 0.65);
      let b = lerp(26, 52, diag * 0.75);

      // Ambient cyan upper-left & magenta right clouds (mirroring .welcome-hero)
      const gCyan = Math.exp(-((nx - 0.18) ** 2) / 0.075 - ((ny - 0.22) ** 2) / 0.12);
      const gMag = Math.exp(-((nx - 0.80) ** 2) / 0.08 - ((ny - 0.36) ** 2) / 0.14);
      const gCob = Math.exp(-((nx - 0.52) ** 2) / 0.12 - ((ny - 0.50) ** 2) / 0.18);

      r += C.cyan[0] * gCyan * 0.16 + C.magenta[0] * gMag * 0.16 + C.cobalt[0] * gCob * 0.07;
      g += C.cyan[1] * gCyan * 0.16 + C.magenta[1] * gMag * 0.16 + C.cobalt[1] * gCob * 0.07;
      b += C.cyan[2] * gCyan * 0.16 + C.magenta[2] * gMag * 0.16 + C.cobalt[2] * gCob * 0.07;

      // Subtle architectural dot grid in ambient regions
      const gx = x % 64;
      const gy = y % 64;
      const dxGrid = gx < 32 ? gx : 64 - gx;
      const dyGrid = gy < 32 ? gy : 64 - gy;
      if (dxGrid < 3 && dyGrid < 3) {
        const dd = Math.hypot(dxGrid, dyGrid);
        if (dd < 2.2) {
          const gridA = (1 - dd / 2.2) * (0.04 + 0.14 * (gCyan + gMag));
          const sc = spec(nx);
          r += sc[0] * gridA;
          g += sc[1] * gridA;
          b += sc[2] * gridA;
        }
      }

      // Centerpiece Neon Circular Emblem + Heart + Pulse
      const ex = (x - cx) / radius;
      const ey = (y - cy) / radius;
      const er = Math.hypot(ex, ey);

      if (er < 2.1) {
        // Soft circular aura behind emblem
        const aura = Math.exp(-(er * er) / 0.95);
        const auraCol = spec(Math.min(1, Math.max(0, (ex + 1.2) / 2.4)));
        r += auraCol[0] * aura * 0.11;
        g += auraCol[1] * aura * 0.11;
        b += auraCol[2] * aura * 0.11;

        // Concentric outer orbital rings
        const ringOuter = Math.exp(-((er - 1.38) ** 2) / 0.00018) * 0.28;
        const ringMid = Math.exp(-((er - 1.15) ** 2) / 0.00014) * 0.42;
        const ringMain = Math.exp(-((er - 0.92) ** 2) / 0.00022) * 0.88;
        const ringGlow = Math.exp(-((er - 0.92) ** 2) / 0.005) * 0.24;
        const ringTot = ringOuter + ringMid + ringMain + ringGlow;
        if (ringTot > 0.002) {
          const rc = spec(Math.min(1, Math.max(0, (ex + 1.0) / 2.0)));
          r += rc[0] * ringTot;
          g += rc[1] * ringTot;
          b += rc[2] * ringTot;
        }

        // Stylized neon heart inside circular badge
        if (er < 0.88) {
          const hp = heartPotential(ex, ey);
          const hc = spec(Math.min(1, Math.max(0, (ex + 0.55) / 1.1)));
          if (hp < 0) {
            const edgeFactor = Math.exp(hp * 12);
            const fillA = 0.28 + 0.55 * edgeFactor;
            r = lerp(r, hc[0], fillA);
            g = lerp(g, hc[1], fillA);
            b = lerp(b, hc[2], fillA);
          } else if (hp < 0.8) {
            const hg = Math.exp(-hp * 11) * 0.58;
            r += hc[0] * hg;
            g += hc[1] * hg;
            b += hc[2] * hg;
          }

          // Crisp luminous ECG pulse wave
          if (Math.abs(ex) < 0.48 && Math.abs(ey) < 0.30) {
            let minD = 99;
            for (let i = 0; i < pulsePts.length - 1; i++) {
              const d = distToSeg(ex, ey, pulsePts[i][0], pulsePts[i][1], pulsePts[i + 1][0], pulsePts[i + 1][1]);
              if (d < minD) minD = d;
            }
            if (minD < 0.045) {
              const core = Math.max(0, 1 - minD / 0.014);
              const halo = Math.exp(-minD * 55) * 0.5;
              r += C.cyanBright[0] * halo;
              g += C.cyanBright[1] * halo;
              b += C.cyanBright[2] * halo;
              if (core > 0) {
                r = lerp(r, 245, core * 0.95);
                g = lerp(g, 250, core * 0.95);
                b = lerp(b, 255, core * 0.95);
              }
            }
          }
        }
      }

      // Subtle spectrum hairline just above the Windows 11 taskbar + soft backlit glow
      if (barDist < 38) {
        const sc = spec(nx);
        const coreLine = barDist <= 1.2 ? 0.72 : 0;
        const glowLine = Math.exp(-(barDist * barDist) / 180) * 0.14;
        const tot = coreLine + glowLine;
        r += sc[0] * tot;
        g += sc[1] * tot;
        b += sc[2] * tot;
      }

      // Whisper-soft top edge spectrum tint
      if (topHaloY > 0.02) {
        const sc = spec(nx);
        r += sc[0] * topHaloY * 0.03;
        g += sc[1] * topHaloY * 0.03;
        b += sc[2] * topHaloY * 0.03;
      }

      const d = dither(x, y);
      const idx = (y * W + x) * 3;
      buf[idx] = clamp(r + d);
      buf[idx + 1] = clamp(g + d);
      buf[idx + 2] = clamp(b + d);
    }
  }
  writePng(path.join(outDir, "01-midnight-neon-emblem.png"), W, H, buf);
}

// ---------------------------------------------------------------------------
// Wallpaper 2: Clean Minimalist Neon Horizon (Focus / Coding Mode)
// ---------------------------------------------------------------------------
function generateHorizonWallpaper() {
  const buf = Buffer.alloc(W * H * 3);

  for (let y = 0; y < H; y++) {
    const ny = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const nx = x / (W - 1);

      // Deep midnight canvas
      let r = lerp(7, 13, ny * 0.8);
      let g = lerp(11, 20, ny * 0.8);
      let b = lerp(23, 44, ny * 0.9);

      // Sweeping dual sine ribbon curves across the middle-lower viewport
      const wave1 = 0.56 + 0.065 * Math.sin(nx * Math.PI * 2.1 - 0.4) + 0.02 * Math.cos(nx * Math.PI * 4.2);
      const wave2 = 0.60 + 0.055 * Math.cos(nx * Math.PI * 1.8 + 0.5) - 0.015 * Math.sin(nx * Math.PI * 3.6);
      const wave3 = 0.53 + 0.08 * Math.sin(nx * Math.PI * 1.5 + 0.9);

      const d1 = Math.abs(ny - wave1);
      const d2 = Math.abs(ny - wave2);
      const d3 = Math.abs(ny - wave3);

      const sc1 = spec(nx);
      const sc2 = spec(1 - nx * 0.85);

      // Soft aurora clouds anchored to the ribbons
      const aurora1 = Math.exp(-(d1 * d1) / 0.018) * 0.16;
      const aurora2 = Math.exp(-(d2 * d2) / 0.022) * 0.13;
      const line1 = Math.exp(-(d1 * d1) / 0.0000045) * 0.92;
      const line1Glow = Math.exp(-(d1 * d1) / 0.00025) * 0.25;
      const line2 = Math.exp(-(d2 * d2) / 0.000006) * 0.65;
      const line2Glow = Math.exp(-(d2 * d2) / 0.00035) * 0.16;
      const line3 = Math.exp(-(d3 * d3) / 0.000009) * 0.30;

      r += sc1[0] * (aurora1 + line1 + line1Glow) + sc2[0] * (aurora2 + line2 + line2Glow) + C.cobalt[0] * line3;
      g += sc1[1] * (aurora1 + line1 + line1Glow) + sc2[1] * (aurora2 + line2 + line2Glow) + C.cobalt[1] * line3;
      b += sc1[2] * (aurora1 + line1 + line1Glow) + sc2[2] * (aurora2 + line2 + line2Glow) + C.cobalt[2] * line3;

      // Subtle atmospheric depth below the horizon
      if (ny > wave1) {
        const below = Math.exp(-((ny - wave1) ** 2) / 0.05) * 0.08;
        r += sc1[0] * below;
        g += sc1[1] * below;
        b += sc1[2] * below;
      }

      const d = dither(x, y);
      const idx = (y * W + x) * 3;
      buf[idx] = clamp(r + d);
      buf[idx + 1] = clamp(g + d);
      buf[idx + 2] = clamp(b + d);
    }
  }
  writePng(path.join(outDir, "02-midnight-neon-horizon.png"), W, H, buf);
}

// ---------------------------------------------------------------------------
// Wallpaper 3: Infrastructure Matrix (Perspective Neon Grid for DevOps/AI)
// ---------------------------------------------------------------------------
function generateMatrixWallpaper() {
  const buf = Buffer.alloc(W * H * 3);
  const horizonY = 0.44;

  for (let y = 0; y < H; y++) {
    const ny = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const nx = x / (W - 1);
      const sc = spec(nx);

      // Deep midnight sky above horizon, darker obsidian floor below
      let r = 8;
      let g = 13;
      let b = 26;

      // Ambient twin horizon nebula glows
      const gCyan = Math.exp(-((nx - 0.24) ** 2) / 0.07 - ((ny - horizonY) ** 2) / 0.055);
      const gMag = Math.exp(-((nx - 0.76) ** 2) / 0.07 - ((ny - horizonY) ** 2) / 0.055);
      const gMid = Math.exp(-((nx - 0.50) ** 2) / 0.14 - ((ny - horizonY) ** 2) / 0.03);

      r += C.cyan[0] * gCyan * 0.20 + C.magenta[0] * gMag * 0.20 + C.cobalt[0] * gMid * 0.12;
      g += C.cyan[1] * gCyan * 0.20 + C.magenta[1] * gMag * 0.20 + C.cobalt[1] * gMid * 0.12;
      b += C.cyan[2] * gCyan * 0.20 + C.magenta[2] * gMag * 0.20 + C.cobalt[2] * gMid * 0.12;

      // Crisp horizon spectrum line
      const hd = Math.abs(ny - horizonY);
      if (hd < 0.06) {
        const hCore = Math.exp(-(hd * hd) / 0.0000018) * 0.95;
        const hGlow = Math.exp(-(hd * hd) / 0.0003) * 0.22;
        r += sc[0] * (hCore + hGlow);
        g += sc[1] * (hCore + hGlow);
        b += sc[2] * (hCore + hGlow);
      }

      // Perspective 3D infrastructure grid below the horizon
      if (ny > horizonY + 0.002) {
        const depth = ny - horizonY; // 0 .. 0.56
        const z = 0.24 / depth;      // perspective depth coordinate
        const gx = ((nx - 0.5) * z * 5.2);
        const gz = z * 2.8;

        const fx = Math.abs(((gx % 1) + 1.5) % 1 - 0.5);
        const fz = Math.abs(((gz % 1) + 1.5) % 1 - 0.5);

        // Adaptive line width so lines stay crisp near & far without aliasing
        const wx = 0.012 * Math.min(2.6, z * 0.45);
        const wz = 0.014 * Math.min(2.6, z * 0.45);

        const lx = Math.max(0, 1 - fx / wx);
        const lz = Math.max(0, 1 - fz / wz);
        const line = Math.max(lx, lz);

        if (line > 0.01) {
          // Fade smoothly toward horizon and far outer edges
          const fade = Math.min(1, depth * 5.5) * Math.exp(-((nx - 0.5) ** 2) / 0.36) * 0.38;
          r += sc[0] * line * fade;
          g += sc[1] * line * fade;
          b += sc[2] * line * fade;
        }

        // Subtle glowing intersection nodes
        if (lx > 0.3 && lz > 0.3) {
          const nodeFade = Math.min(1, depth * 4.0) * Math.exp(-((nx - 0.5) ** 2) / 0.28) * 0.45;
          r += C.ice[0] * lx * lz * nodeFade;
          g += C.ice[1] * lx * lz * nodeFade;
          b += C.ice[2] * lx * lz * nodeFade;
        }
      } else {
        // Subtle minimal starfield / telemetry dots in upper midnight sky
        const sx = x % 97;
        const sy = y % 89;
        if (sx === 41 && sy === 37) {
          const skyFade = Math.max(0, 1 - ny / horizonY) * 0.35;
          r += sc[0] * skyFade;
          g += sc[1] * skyFade;
          b += sc[2] * skyFade;
        }
      }

      const d = dither(x, y);
      const idx = (y * W + x) * 3;
      buf[idx] = clamp(r + d);
      buf[idx + 1] = clamp(g + d);
      buf[idx + 2] = clamp(b + d);
    }
  }
  writePng(path.join(outDir, "03-midnight-neon-matrix.png"), W, H, buf);
}

console.log("Generating three 4K (3840x2160) Windows 11 wallpapers...");
generateEmblemWallpaper();
generateHorizonWallpaper();
generateMatrixWallpaper();
console.log("Done!");
