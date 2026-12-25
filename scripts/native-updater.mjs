import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const themeRoot = path.resolve(__dirname, "..");
const ALLOWED_ORIGIN_PREFIX = "https://www.allenhart.com/extensions/";

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

async function updateChromeTheme(zipUrl) {
  const url = String(zipUrl || `${ALLOWED_ORIGIN_PREFIX}allenhart-chrome-theme.zip`);
  if (!url.startsWith(ALLOWED_ORIGIN_PREFIX) || !url.endsWith(".zip")) {
    throw new Error("Untrusted Chrome Theme download URL");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ah-theme-update-"));
  const zipPath = path.join(tmpDir, "theme.zip");
  const extractDir = path.join(tmpDir, "extracted");

  try {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(zipPath, buf);

    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `$ProgressPreference='SilentlyContinue'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath}', '${extractDir}')`,
      ],
      { stdio: "ignore" }
    );

    const manifestSrc = path.join(extractDir, "manifest.json");
    const imagesSrc = path.join(extractDir, "images");
    if (!fs.existsSync(manifestSrc)) {
      throw new Error("Downloaded package missing manifest.json");
    }

    const parsed = JSON.parse(fs.readFileSync(manifestSrc, "utf8"));
    fs.copyFileSync(manifestSrc, path.join(themeRoot, "manifest.json"));
    if (fs.existsSync(imagesSrc)) {
      copyDir(imagesSrc, path.join(themeRoot, "images"));
    }

    const pakPath = path.join(themeRoot, "Cached Theme.pak");
    try {
      if (fs.existsSync(pakPath)) fs.unlinkSync(pakPath);
    } catch (_e) {
      // Chrome may hold a lock while running; restart helper deletes it after exit.
    }

    return {
      ok: true,
      version: parsed.version || "",
      needsRestart: true,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function sendNativeMessage(obj) {
  const payload = Buffer.from(JSON.stringify(obj), "utf8");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(payload.length, 0);
  process.stdout.write(Buffer.concat([header, payload]));
}

async function handleMessage(msg) {
  try {
    if (!msg || typeof msg !== "object") {
      return { ok: false, error: "Invalid message" };
    }
    if (msg.action === "ping") {
      const manifest = JSON.parse(fs.readFileSync(path.join(themeRoot, "manifest.json"), "utf8"));
      return { ok: true, themeVersion: manifest.version || "" };
    }
    if (msg.action === "update_chrome_theme") {
      return await updateChromeTheme(msg.zipUrl);
    }
    return { ok: false, error: `Unknown action: ${msg.action}` };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

if (process.argv.includes("--self-test")) {
  handleMessage({ action: "ping" }).then((r) => {
    console.log(JSON.stringify(r));
    process.exit(r.ok ? 0 : 1);
  });
} else {
  let buffer = Buffer.alloc(0);
  process.stdin.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const msgLen = buffer.readUInt32LE(0);
      if (buffer.length < 4 + msgLen) break;
      const body = buffer.subarray(4, 4 + msgLen).toString("utf8");
      buffer = buffer.subarray(4 + msgLen);
      let parsed = null;
      try {
        parsed = JSON.parse(body);
      } catch (_e) {}
      handleMessage(parsed).then((resp) => {
        sendNativeMessage(resp);
        process.exit(0);
      });
    }
  });
}
