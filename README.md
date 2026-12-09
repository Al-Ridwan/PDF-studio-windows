# PDF Studio — Offline Windows Desktop App (v1.1.0)

## What's New
- **Native Vector Text Export:** Added and edited text exports directly as crisp, selectable vector PDF text via `pdf-lib` (with automatic raster fallback for non-WinAnsi Unicode/emoji characters).
- **True Destructive Redaction:** Pages containing whiteout/redaction boxes are permanently flattened on export so underlying PDF text cannot be copied or extracted.
- **Direct Existing Text Editing (`Edit Text` tool / `E`):** Opening any PDF automatically detects existing text lines, samples their exact background & ink colors, and lets you click any existing text on the page to edit or erase it cleanly.
- **Modular & Hardened Architecture:** Separated `styles/app.css`, `src/pdf-exporter.js`, and `src/app.js` with Electron `sandbox: true` and automated Node tests (`npm test`).
- **No-Admin Windows `.exe` Build:** `signAndEditExecutable: false` is pre-configured so `Build-Windows-EXE.bat` builds a standalone portable `.exe` without symlink privilege errors.

## Quick Start
1. Extract this folder and double-click **`Build-Windows-EXE.bat`** to build a standalone portable `PDF Studio 1.1.0.exe` in `dist\`.
2. Or double-click **`Run-PDF-Studio.bat`** to launch directly via Electron.
3. Run `npm test` to execute the automated test suite.
