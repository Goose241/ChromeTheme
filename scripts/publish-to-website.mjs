import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const keysDir = path.join(rootDir, ".keys");
const distDir = path.join(rootDir, "dist");
const siteCandidates = [
  path.resolve(rootDir, "..", "allenhart.com", "site"),
  path.resolve(rootDir, "..", "New Website Project", "allenhart.com", "site"),
];
const siteDir = siteCandidates.find((p) => fs.existsSync(p)) || siteCandidates[0];
const extOutDir = path.join(siteDir, "extensions");
const googleSuiteOutDir = path.join(extOutDir, "google-suite");

const SITE_ORIGIN = "https://www.allenhart.com";
const CHROME_CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
];

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    if (p && fs.existsSync(p)) return p;
  }
  throw new Error("Could not locate chrome.exe to sign CRX3 packages.");
}

function ensureKeyPair(name) {
  fs.mkdirSync(keysDir, { recursive: true });
  const pemPath = path.join(keysDir, `${name}.pem`);
  let privateKey;
  if (fs.existsSync(pemPath)) {
    privateKey = crypto.createPrivateKey(fs.readFileSync(pemPath, "utf8"));
  } else {
    const pair = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    fs.writeFileSync(pemPath, pair.privateKey, { mode: 0o600 });
    privateKey = crypto.createPrivateKey(pair.privateKey);
    console.log(`Generated new persistent signing key: .keys/${name}.pem`);
  }

  const publicDer = crypto.createPublicKey(privateKey).export({ type: "spki", format: "der" });
  const sha256 = crypto.createHash("sha256").update(publicDer).digest();
  // Chrome Extension ID: first 16 bytes -> 32 hex nibbles mapped 0..f -> a..p
  let extId = "";
  for (let i = 0; i < 16; i++) {
    extId += String.fromCharCode(97 + ((sha256[i] >> 4) & 0x0f));
    extId += String.fromCharCode(97 + (sha256[i] & 0x0f));
  }
  return { pemPath, extId };
}

function copyEntry(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyEntry(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function makeZip(stageDir, zipDest) {
  if (fs.existsSync(zipDest)) fs.unlinkSync(zipDest);
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `$ProgressPreference='SilentlyContinue'; Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir}', '${zipDest}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`,
    ],
    { stdio: "inherit" }
  );
}

// Minimal Protobuf wire helpers for spec-exact CRX3 packing
function pbVarint(n) {
  const out = [];
  let v = n >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return Buffer.from(out);
}

function pbBytesField(fieldNum, buf) {
  return Buffer.concat([pbVarint((fieldNum << 3) | 2), pbVarint(buf.length), buf]);
}

function packCrx3(zipPath, pemPath, crxDest) {
  const zipBuf = fs.readFileSync(zipPath);
  const privateKey = crypto.createPrivateKey(fs.readFileSync(pemPath, "utf8"));
  const publicKeyDer = crypto.createPublicKey(privateKey).export({ type: "spki", format: "der" });
  const crxId = crypto.createHash("sha256").update(publicKeyDer).digest().subarray(0, 16);

  // SignedData { bytes crx_id = 1; }
  const signedHeaderData = pbBytesField(1, crxId);

  // Signature payload: "CRX3 SignedData\x00" + uint32le(signedHeaderData.length) + signedHeaderData + zipBuf
  const prefix = Buffer.from("CRX3 SignedData\0", "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(signedHeaderData.length, 0);

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(prefix);
  signer.update(lenBuf);
  signer.update(signedHeaderData);
  signer.update(zipBuf);
  const signature = signer.sign(privateKey);

  // AsymmetricKeyProof { bytes public_key = 1; bytes signature = 2; }
  const proof = Buffer.concat([pbBytesField(1, publicKeyDer), pbBytesField(2, signature)]);

  // CrxFileHeader { repeated AsymmetricKeyProof sha256_with_rsa = 2; bytes signed_header_data = 10000; }
  const header = Buffer.concat([pbBytesField(2, proof), pbBytesField(10000, signedHeaderData)]);

  const magic = Buffer.from("Cr24", "ascii");
  const verBuf = Buffer.alloc(4);
  verBuf.writeUInt32LE(3, 0);
  const hdrLenBuf = Buffer.alloc(4);
  hdrLenBuf.writeUInt32LE(header.length, 0);

  const crxBuf = Buffer.concat([magic, verBuf, hdrLenBuf, header, zipBuf]);
  fs.mkdirSync(path.dirname(crxDest), { recursive: true });
  fs.writeFileSync(crxDest, crxBuf);
  return crxBuf.length;
}

function buildExtension({ name, srcRoot, entries, outBaseName, chromeExe }) {
  const manifest = JSON.parse(fs.readFileSync(path.join(srcRoot, "manifest.json"), "utf8"));
  const { pemPath, extId } = ensureKeyPair(name);

  const tmpParent = fs.mkdtempSync(path.join(os.tmpdir(), `ah-${name}-`));
  const stageDir = path.join(tmpParent, outBaseName);
  fs.mkdirSync(stageDir, { recursive: true });

  try {
    for (const rel of entries) {
      copyEntry(path.join(srcRoot, rel), path.join(stageDir, rel));
    }

    const crxSitePath = path.join(extOutDir, `${outBaseName}.crx`);
    const zipSitePath = path.join(extOutDir, `${outBaseName}.zip`);
    const zipDistPath = path.join(distDir, `${outBaseName}.zip`);

    makeZip(stageDir, zipDistPath);
    fs.copyFileSync(zipDistPath, zipSitePath);
    const crxBytes = packCrx3(zipDistPath, pemPath, crxSitePath);

    const zipBytes = fs.statSync(zipSitePath).size;
    console.log(
      `Packed ${outBaseName} v${manifest.version} (ID: ${extId}) — CRX ${(crxBytes / 1024).toFixed(1)} KB, ZIP ${(zipBytes / 1024).toFixed(1)} KB`
    );

    return {
      id: extId,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      crxUrl: `${SITE_ORIGIN}/extensions/${outBaseName}.crx`,
      zipUrl: `${SITE_ORIGIN}/extensions/${outBaseName}.zip`,
      crxBytes,
      zipBytes,
    };
  } finally {
    fs.rmSync(tmpParent, { recursive: true, force: true });
  }
}

function main() {
  if (!fs.existsSync(siteDir)) {
    throw new Error(`Website directory not found: ${siteDir}`);
  }
  const chromeExe = findChrome();
  fs.mkdirSync(distDir, { recursive: true });
  fs.mkdirSync(extOutDir, { recursive: true });
  fs.mkdirSync(googleSuiteOutDir, { recursive: true });

  // 1. Build both extensions (signed CRX3 + clean ZIP)
  const chromeTheme = buildExtension({
    name: "chrome-theme",
    srcRoot: rootDir,
    entries: ["manifest.json", "images"],
    outBaseName: "allenhart-chrome-theme",
    chromeExe,
  });

  const googleSuite = buildExtension({
    name: "google-suite",
    srcRoot: path.join(rootDir, "gmail-theme"),
    entries: ["manifest.json", "popup.html", "popup.css", "popup.js", "config", "icons", "styles", "scripts"],
    outBaseName: "allenhart-google-suite",
    chromeExe,
  });

  // Keep legacy zip name synced in dist/
  fs.copyFileSync(
    path.join(distDir, "allenhart-google-suite.zip"),
    path.join(distDir, "allenhart-gmail-theme.zip")
  );
  fs.copyFileSync(
    path.join(distDir, "allenhart-google-suite.zip"),
    path.join(distDir, "allenhart-google-suite-theme.zip")
  );

  // 2. Publish live-styles.css + live-config.json (for in-place self-updates!) + UserCSS + Wallpaper
  const cssFiles = ["google-core.css", "allenhart-gmail.css", "chat-meet.css", "workspace-apps.css", "youtube.css", "reddit.css"];
  const liveCss = cssFiles
    .map((f) => fs.readFileSync(path.join(rootDir, "gmail-theme", "styles", f), "utf8"))
    .join("\n\n");
  const liveCssHash = crypto.createHash("sha256").update(liveCss).digest("hex").slice(0, 12);

  const liveConfigRaw = fs.readFileSync(
    path.join(rootDir, "gmail-theme", "config", "default-services.json"),
    "utf8"
  );
  const liveConfigObj = JSON.parse(liveConfigRaw);
  const liveConfigHash = crypto.createHash("sha256").update(liveConfigRaw).digest("hex").slice(0, 12);

  fs.writeFileSync(path.join(googleSuiteOutDir, "live-styles.css"), liveCss, "utf8");
  fs.writeFileSync(path.join(googleSuiteOutDir, "live-config.json"), liveConfigRaw, "utf8");
  fs.copyFileSync(
    path.join(rootDir, "gmail-theme", "allenhart-gmail.user.css"),
    path.join(googleSuiteOutDir, "allenhart-google.user.css")
  );
  fs.copyFileSync(
    path.join(rootDir, "gmail-theme", "wallpaper", "allenhart-gmail-wallpaper.png"),
    path.join(googleSuiteOutDir, "allenhart-gmail-wallpaper.png")
  );
  fs.copyFileSync(
    path.join(rootDir, "images", "heart-full-128.png"),
    path.join(extOutDir, "icon-128.png")
  );

  // 2b. Publish Windows 11 Theme Packs, Windows Terminal Scheme & Android Wallpaper
  const win11OutDir = path.join(extOutDir, "windows11");
  const androidOutDir = path.join(extOutDir, "android");
  fs.mkdirSync(win11OutDir, { recursive: true });
  fs.mkdirSync(androidOutDir, { recursive: true });
  const win11Files = [
    [path.join(distDir, "allenhart-midnight-neon.deskthemepack"), "allenhart-midnight-neon.deskthemepack"],
    [path.join(distDir, "allenhart-midnight-neon-magenta.deskthemepack"), "allenhart-midnight-neon-magenta.deskthemepack"],
    [path.join(rootDir, "windows11-theme", "allenhart-windows-terminal.json"), "allenhart-windows-terminal.json"],
  ];
  for (const [src, destName] of win11Files) {
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(win11OutDir, destName));
    }
  }
  const androidFiles = [
    [path.join(rootDir, "android-wallpaper", "allenhart-android-wallpaper.png"), "allenhart-android-wallpaper.png"],
    [path.join(rootDir, "android-wallpaper", "allenhart-android-wallpaper.jpg"), "allenhart-android-wallpaper.jpg"],
  ];
  for (const [src, destName] of androidFiles) {
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(androidOutDir, destName));
    }
  }

  // 3. Write Chrome Omaha Update Manifest (updates.xml)
  const updatesXml = `<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="${chromeTheme.id}">
    <updatecheck codebase="${chromeTheme.crxUrl}" version="${chromeTheme.version}" />
  </app>
  <app appid="${googleSuite.id}">
    <updatecheck codebase="${googleSuite.crxUrl}" version="${googleSuite.version}" />
  </app>
</gupdate>
`;
  fs.writeFileSync(path.join(extOutDir, "updates.xml"), updatesXml, "utf8");

  // 4. Write releases.json (consumed by extension auto-updater + allenhart.com/extensions page)
  const releases = {
    publishedAt: new Date().toISOString(),
    pageUrl: `${SITE_ORIGIN}/extensions/`,
    updatesXmlUrl: `${SITE_ORIGIN}/extensions/updates.xml`,
    chromeTheme: {
      ...chromeTheme,
      notes: "v1.0.6: High-contrast active tab (#1d2e52 slate-navy + #00e5ff electric cyan title) over a deeper obsidian tab strip (#050812) with recessed omnibox (#0b1326).",
    },
    googleSuite: {
      ...googleSuite,
      liveThemeVersion: liveConfigObj.themeVersion || googleSuite.version,
      minCoreVersion: "4.0.0",
      liveCssUrl: `${SITE_ORIGIN}/extensions/google-suite/live-styles.css`,
      liveCssHash,
      liveConfigUrl: `${SITE_ORIGIN}/extensions/google-suite/live-config.json`,
      liveConfigHash,
      userCssUrl: `${SITE_ORIGIN}/extensions/google-suite/allenhart-google.user.css`,
      wallpaperUrl: `${SITE_ORIGIN}/extensions/google-suite/allenhart-gmail-wallpaper.png`,
      notes: "Hart Midnight Neon v4.4.0: Self-Update button now checks & installs Chrome Browser Theme updates on disk via native helper (com.allenhart.midnight_neon) and copies chrome://restart to apply cleanly across all windows.",
    },
  };
  fs.writeFileSync(path.join(extOutDir, "releases.json"), JSON.stringify(releases, null, 2) + "\n", "utf8");

  // 5. Write optional Windows Chrome Enterprise Policy helper for native .crx self-updates
  const policyPs1 = `# Optional: Allow Google Chrome on this Windows PC to install and auto-update
# allenhart.com extensions directly from https://www.allenhart.com/extensions/updates.xml
# Run in an Administrator PowerShell prompt, then restart Chrome.

$ErrorActionPreference = "Stop"

$sourcesKey   = "HKLM:\\SOFTWARE\\Policies\\Google\\Chrome\\ExtensionInstallSources"
$allowlistKey = "HKLM:\\SOFTWARE\\Policies\\Google\\Chrome\\ExtensionInstallAllowlist"

New-Item -Path $sourcesKey -Force | Out-Null
New-Item -Path $allowlistKey -Force | Out-Null

# Trust https://www.allenhart.com/extensions/* as an install/update source
Set-ItemProperty -Path $sourcesKey -Name "100" -Value "https://www.allenhart.com/extensions/*" -Type String

# Allowlist both signed allenhart.com Extension IDs
Set-ItemProperty -Path $allowlistKey -Name "100" -Value "${chromeTheme.id}" -Type String
Set-ItemProperty -Path $allowlistKey -Name "101" -Value "${googleSuite.id}" -Type String

Write-Host "Configured Chrome to trust and auto-update allenhart.com extensions!" -ForegroundColor Cyan
Write-Host "  Chrome Theme ID : ${chromeTheme.id}"
Write-Host "  Google Suite ID : ${googleSuite.id}"
Write-Host "Restart Chrome (chrome://restart), then open https://www.allenhart.com/extensions/ to install the .crx packages."
`;
  fs.writeFileSync(path.join(extOutDir, "enable-chrome-self-updates.ps1"), policyPs1, "utf8");

  console.log(`\nPublished all release artifacts to ${extOutDir}`);
  console.log(`  updates.xml   -> ${SITE_ORIGIN}/extensions/updates.xml`);
  console.log(`  releases.json -> ${SITE_ORIGIN}/extensions/releases.json`);
  console.log(`  live-styles   -> hash ${liveCssHash}`);
}

main();
