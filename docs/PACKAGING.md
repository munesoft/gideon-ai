# Windows packaging

## One command from a clean checkout

```powershell
npm ci
npm run package
```

This runs lint-free production builds (`electron-vite build` via `npm run build`, which also typechecks) and then `electron-builder`, producing:

- `dist/win-unpacked/Gideon.exe` — the unpacked application for direct inspection.
- `dist/Gideon-Setup-0.1.0.exe` — the NSIS installer (per-user, no admin required; assisted mode with a changeable install directory, start-menu and desktop shortcuts, and an uninstall entry).

`npm run package:dir` builds only the unpacked directory (faster iteration).

## What ships

Configuration lives in [electron-builder.yml](../electron-builder.yml). The artifact contains the compiled `out/` bundles (main, preload with inlined Zod, renderer, and the utility runtime), `package.json`, production `node_modules` (including `@munesoft/agent`), and application icons — inside an integrity-checked asar. The window icon, AGPLv3 license, and third-party notices ship as readable resources (`resources/icon.png`, `resources/LICENSE.txt`, and `resources/THIRD-PARTY-NOTICES.md`), and the assisted NSIS installer displays the AGPLv3 license before installation.

Excluded by construction: tests, logs, local databases, credentials, development files, TypeScript sources, and source maps (none are emitted; the config also blocklists `*.map` defensively).

## Verification

- `npm run verify:packaged` launches the actual `dist/win-unpacked/Gideon.exe` under Playwright with an isolated profile and asserts the main, preload, renderer, and utility processes all come up with no missing-module errors.
- Installer behavior (verified on 2026-07-14): silent install (`/S`) creates the application under `%LOCALAPPDATA%\Programs\Gideon`, both shortcuts, and the HKCU uninstall entry; silent uninstall removes all of them. Interactive uninstall asks whether to keep or permanently delete local Gideon data (see `build/installer.nsh`); silent uninstall preserves data.

## Not yet (Step 8)

Code signing, signed auto-updates, release channels, checksums, SBOM, and clean-machine acceptance testing are Step 8 scope. Until signing lands, Windows SmartScreen will warn on the installer — expected for an unsigned test artifact.
