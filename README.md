# allenhart.com — Midnight Neon (Chrome Theme)

A Manifest V3 Google Chrome theme crafted directly from the color system and visual aesthetic of **allenhart.com**: deep midnight navy surfaces (`#080d1a` / `#0f172b`), elevated slate-blue controls (`#16223d`), and bi-chromatic **electric cyan (`#00d9ff`)**, **cobalt (`#3b82f6`)**, and **hot magenta (`#ff2a85`)** accents.

## Quick Install in Chrome

1. Open Google Chrome and navigate to `chrome://extensions/`.
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked** in the top-left corner.
4. Select this folder (`ChromeTheme`).
5. The theme applies immediately. To revert anytime, go to `chrome://settings/appearance` and click **Reset to default**.

A Chrome Web Store–ready zip archive containing only `manifest.json` and `images/` is also provided at `dist/allenhart-chrome-theme.zip`.

## Palette Mapping (`allenhart.com` → Chrome)

| Site Token (`style.css`) | Hex | RGB | Chrome Theme Surface |
| --- | --- | --- | --- |
| `--header-bg` | `#070b17` | `[7, 11, 23]` | Active window frame & tab strip |
| `--bg` | `#080d1a` | `[8, 13, 26]` | Inactive window frame & New Tab Page base |
| `--surface` | `#0f172b` | `[15, 23, 43]` | Main toolbar, active tab, NTP header |
| `--surface-alt` | `#16223d` | `[22, 34, 61]` | Omnibox (address bar) background |
| `--primary` | `#00d9ff` | `[0, 217, 255]` | Toolbar icons & NTP links |
| `--cobalt` | `#3b82f6` | `[59, 130, 246]` | Tri-stop spectrum gradient bridge |
| `--accent` / `--accent-ink` | `#ff2a85` / `#ff85bc` | `[255, 42, 133]` / `[255, 133, 188]` | Spectrum right accent & Incognito highlights |
| `--text` | `#eef4ff` | `[238, 244, 255]` | Active tab, omnibox, and NTP text |
| `--text-soft` | `#cedbf0` | `[206, 219, 240]` | Bookmarks bar text |
| `--muted` | `#93a7c8` | `[147, 167, 200]` | Inactive tab text |

## Custom Artwork Included

- `images/theme_frame.png` / `theme_frame_inactive.png` — Deep midnight tab strip with `allenhart.com`'s signature 2px cyan → cobalt → magenta top hairline.
- `images/theme_frame_incognito.png` — Midnight plum-navy Incognito frame with a magenta → violet → cobalt hairline.
- `images/theme_toolbar.png` — Elevated `#0f172b` toolbar with subtle top spectrum rim reflection.
- `images/theme_ntp_background.png` — 2560×1440 New Tab Page wallpaper mirroring the hero banner's cyan/magenta ambient glows, top neon hairline, subtle engineering grid, and peripheral orbital rings.
- `images/icon-{16,48,128}.png` — Circular neon-rimmed heart & pulse badge matching the site's header logo.

## Regenerating Assets

All PNG assets are generated deterministically with zero external dependencies using Node.js:

```bash
node scripts/generate-assets.mjs
```
