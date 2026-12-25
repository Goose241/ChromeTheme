# Hart Midnight Neon Chrome Theme & Web Extension — Compact Handoff

**Last Updated:** 2026-12-24 | **Archived Thread:** `3a7a8af1-04bd-411b-a5ab-b11d2556366b` (760 turns)

## Current State
- **Deployed Version:** Web Extension **`v4.4.0`** & Chrome Theme **`v1.0.6`**, deployed live to `allenhart.com/extensions/`.
- **Recent Fixes (`v4.4.0` + `v1.0.6`):**
  - Chrome Theme `v1.0.6`: Improved active & multi-selected tab contrast using Option A (Slate + Cyan Text): deeper obsidian frame (`#050812`) & background tabs (`#070b17`), elevated slate-navy active tab & toolbar (`#1d2e52`), electric cyan active tab text (`#00e5ff`), muted inactive tab text (`#7c91b5`), and recessed omnibox (`#0b1326`).
  - Web Extension `v4.4.0`: Self-Update **Check** & **Update Now** now detect Chrome Browser Theme updates too, download & install them straight into the unpacked `ChromeTheme` folder via the user-level Chrome Native Messaging host (`com.allenhart.midnight_neon`, `scripts/native-updater.mjs`), clear `Cached Theme.pak`, and offer a 1-click **Copy `chrome://restart`** button so all Chrome windows/tabs stay intact.
- **Recent Fixes (`v4.3.0`):**
  - Fixed white-on-white HTML email tables in Gmail `midnight` body mode (`gmail-theme/styles/allenhart-gmail.css` & `scripts/content.js`, cleanly cleared in `Crisp Card` / `Adaptive` modes).
  - Fixed remaining white-on-white surfaces in Google Chat via Open Shadow DOM walker, GM3 token overrides (`google-core.css`, `chat-meet.css`), and dual-direction Effective-Background Contrast Failsafe.
  - Icons synced to Option 2 (Max Fill + Bold) transparent neon hearts (`heart-full-{16,48,128}.png`).

## Next Steps (if continuing)
- Start a **fresh chat** and reference `@HANDOFF.md` + the specific CSS/JS file for any site contrast fixes.
