# allenhart.com — Midnight Neon for Windows 11

A native Windows 11 Dark Mode theme pack matching **allenhart.com** (`#080d1a` midnight navy, electric cyan `#00d9ff`, cobalt `#3b82f6`, and hot magenta `#ff2a85`), complete with three 4K (3840×2160) desktop wallpapers and a matching Windows Terminal color scheme.

## Quick 1-Click Install

1. Double-click **`dist/allenhart-midnight-neon.deskthemepack`** (or `dist/allenhart-midnight-neon-magenta.deskthemepack` for the hot-magenta accent variant).
2. Windows 11 automatically installs and applies:
   - **Dark Mode** for both Windows (`SystemMode=Dark`) and Apps (`AppMode=Dark`)
   - **Electric Cyan Accent Color** (`#00B4E6` — or `#FF2A85` in the Magenta variant)
   - **4K Wallpaper Slideshow** cycling every 30 minutes across 3 custom 3840×2160 wallpapers:
     1. `01-midnight-neon-emblem.jpg` — Neon heart & ECG pulse emblem with concentric rings and taskbar spectrum backlight
     2. `02-midnight-neon-horizon.jpg` — Minimalist aurora neon ribbons for distraction-free focus
     3. `03-midnight-neon-matrix.jpg` — Perspective cyan → cobalt → magenta infrastructure grid

*(Tip: To keep a single favorite wallpaper instead of the slideshow, open **Settings → Personalization → Background** and switch from Slideshow to Picture.)*

## Optional: Show Accent Color on Title Bars & Taskbar
In **Settings → Personalization → Colors**, you can enable **Show accent color on title bars and window borders** so active windows get a crisp cyan (or magenta) outline matching `allenhart.com`.

## Bonus: Windows Terminal Color Scheme
Open Windows Terminal → **Settings** → **Open JSON file**, paste the object from `allenhart-windows-terminal.json` into the `"schemes": [ ... ]` array, and set `"colorScheme": "allenhart.com — Midnight Neon"` under `"profiles.defaults"`.

## Rebuilding the Theme Pack
```powershell
node scripts/generate-win11-wallpapers.mjs
cd windows11-theme
makecab /f theme.ddf
makecab /f theme-magenta.ddf
```
