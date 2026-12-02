# finance manager

Personal finance dashboard for **gestor** (Google Sheets). It runs entirely in the browser:
you sign in with Google, it reads the spreadsheet (read-only) and draws the dashboard.
Nothing from the spreadsheet is stored in this repository.

- `index.html` — the app (settings at the top of the first script: Google client and the ranges it reads)
- `manifest.webmanifest`, icons — so it installs as an app on iPhone and on the PC
- `sw.js` — keeps the app's own files for fast, offline start (never the data)

Live at https://gaspartr.github.io/finance-manager/
