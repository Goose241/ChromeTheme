import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const gmailDir = path.join(rootDir, "gmail-theme");
const iconsDir = path.join(gmailDir, "icons");
const wallpaperDir = path.join(gmailDir, "wallpaper");

fs.mkdirSync(iconsDir, { recursive: true });
fs.mkdirSync(wallpaperDir, { recursive: true });

// 1. Sync crisp 3D neon heart icons from Chrome theme images/
for (const size of [16, 48, 128]) {
  fs.copyFileSync(
    path.join(rootDir, "images", `heart-${size}.png`),
    path.join(iconsDir, `heart-${size}.png`)
  );
  fs.copyFileSync(
    path.join(rootDir, "images", `heart-${size}.png`),
    path.join(iconsDir, `icon-${size}.png`)
  );
}
console.log("Synced 3D heart icons (16, 48, 128) into gmail-theme/icons/");

// 2. Build Stylus-ready UserCSS combining all Hart Midnight Neon stylesheets
const cssFiles = [
  "google-core.css",
  "allenhart-gmail.css",
  "chat-meet.css",
  "workspace-apps.css",
  "youtube.css",
  "reddit.css",
];
const combinedRaw = cssFiles
  .map((f) => fs.readFileSync(path.join(gmailDir, "styles", f), "utf8"))
  .join("\n\n")
  .replace(/html\[data-ah-service(?:="[^"]+")?\]/g, "html");

const indentedCss = combinedRaw
  .split("\n")
  .map((line) => (line.trim() ? `  ${line}` : ""))
  .join("\n");

const userCss = `/* ==UserStyle==
@name           Hart Midnight Neon
@namespace      allenhart.com
@version        4.0.0
@description    Dark navy, electric cyan, cobalt, and hot magenta theme across Gmail, Chat, Meet, Voice, YouTube, Reddit, Calendar, Drive, Docs, Keep, Tasks, Contacts, and Search.
@author         Allen D. Hart / allenhart.com
@homepageURL    https://www.allenhart.com
@license        MIT
==/UserStyle== */

@-moz-document domain("mail.google.com"), domain("chat.google.com"), domain("meet.google.com"), domain("voice.google.com"), domain("youtube.com"), domain("reddit.com"), domain("calendar.google.com"), domain("drive.google.com"), domain("docs.google.com"), domain("keep.google.com"), domain("tasks.google.com"), domain("contacts.google.com") {
${indentedCss}
}
`;
fs.writeFileSync(path.join(gmailDir, "allenhart-gmail.user.css"), userCss, "utf8");
console.log("Generated gmail-theme/allenhart-gmail.user.css (Full Google Workspace Suite)");

// 3. Generate Native Gmail Background Wallpaper (2560x1440)
// Tailored for Gmail Settings -> Theme -> My Photos (Dark text background)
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
function writePng(filePath, width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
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

const P = {
  header: [7, 11, 23],
  bg: [8, 13, 26],
  cyan: [0, 217, 255],
  cyanBright: [0, 229, 255],
  cobalt: [59, 130, 246],
  magenta: [255, 42, 133],
  border: [30, 49, 86],
};
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
const lerp = (a, b, t) => a + (b - a) * t;
const lerpC = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
const spec = (t) => (t <= 0.5 ? lerpC(P.cyanBright, P.cobalt, t * 2) : lerpC(P.cobalt, P.magenta, (t - 0.5) * 2));
const add = (b, g, s) => [b[0] + g[0] * s, b[1] + g[1] * s, b[2] + g[2] * s];
const blend = (b, a, t) => [b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t, b[2] + (a[2] - b[2]) * t];
const dither = (x, y) => {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return (n - Math.floor(n) - 0.5) * 0.9;
};

const w = 2560;
const h = 1440;
const buf = Buffer.alloc(w * h * 4);

for (let y = 0; y < h; y++) {
  const ny = y / (h - 1);
  for (let x = 0; x < w; x++) {
    const nx = x / (w - 1);
    const topBlend = Math.min(1, Math.max(0, (ny - 0.045) / 0.025));
    let rgb = lerpC(P.header, P.bg, topBlend);

    // Peripheral glows framing Gmail's left sidebar & right companion rail
    const leftCyan = Math.exp(-((nx - 0.08) ** 2) / 0.032 - ((ny - 0.24) ** 2) / 0.16);
    const bottomLeftCobalt = Math.exp(-((nx - 0.11) ** 2) / 0.04 - ((ny - 0.82) ** 2) / 0.14);
    const rightMagenta = Math.exp(-((nx - 0.93) ** 2) / 0.032 - ((ny - 0.28) ** 2) / 0.18);
    const bottomRightMagenta = Math.exp(-((nx - 0.88) ** 2) / 0.05 - ((ny - 0.84) ** 2) / 0.16);
    const topAmbient = Math.exp(-((ny - 0.05) ** 2) / 0.008);

    rgb = add(rgb, P.cyan, leftCyan * 0.17);
    rgb = add(rgb, P.cobalt, bottomLeftCobalt * 0.10);
    rgb = add(rgb, P.magenta, rightMagenta * 0.16);
    rgb = add(rgb, P.magenta, bottomRightMagenta * 0.09);
    rgb = add(rgb, spec(nx), topAmbient * 0.055);

    // Subtle dot grid along the sidebar and peripheral rails
    const sideMask = Math.max(
      Math.exp(-((nx - 0.07) ** 2) / 0.018),
      Math.exp(-((nx - 0.94) ** 2) / 0.018)
    );
    if (sideMask > 0.02) {
      const sp = 40;
      const gx = x % sp;
      const gy = y % sp;
      const dx = Math.min(gx, sp - gx);
      const dy = Math.min(gy, sp - gy);
      const dd = Math.hypot(dx, dy);
      if (dd < 1.6) {
        rgb = add(rgb, spec(nx), (1 - dd / 1.6) * 0.22 * sideMask);
      }
    }

    // Crisp 2px neon spectrum hairline right at the top edge
    const sCol = spec(nx);
    if (y < 2) {
      rgb = blend(rgb, sCol, 0.94);
    } else if (y < 18) {
      rgb = add(rgb, sCol, Math.exp(-(y - 1.5) * 0.28) * 0.2);
    }

    const d = dither(x, y);
    const idx = (y * w + x) * 4;
    buf[idx] = clamp(rgb[0] + d);
    buf[idx + 1] = clamp(rgb[1] + d);
    buf[idx + 2] = clamp(rgb[2] + d);
    buf[idx + 3] = 255;
  }
}

writePng(path.join(wallpaperDir, "allenhart-gmail-wallpaper.png"), w, h, buf);
