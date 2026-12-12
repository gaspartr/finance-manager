# finance manager

Personal finance dashboard on top of **gestor**, a Google Sheets workbook where I log
income, expenses and investments. Two parts:

| Part | Language | Runs on | Does |
|---|---|---|---|
| App (`index.html`, `entry.js`, `sw.js`, `manifest.webmanifest`) | JavaScript, HTML, CSS, D3 | the browser (installable PWA on iPhone and PC), hosted on GitHub Pages | Google sign-in, reads gestor through the Sheets API, draws the dashboard, and adds, edits or deletes entries in gestor |
| Analytics (`analytics/`) | Python 3.12, pandas | GitHub Actions | snapshot of the portfolio (started by an Apps Script clock), then time- and money-weighted returns, monthly attribution and a rebalancing projection, written back to gestor; tested with pytest |

Nothing from the spreadsheet is stored in this repository, and the scripts never print amounts
(the Actions logs of a public repository are public).

## How the pieces fit

```
 iPhone / PC ──sign in with Google──▶ app (GitHub Pages) ◀─read / write─▶ gestor (Google Sheets)
                                                                          ▲
 GitHub Actions, 4 times a day ──────▶ python -m finance snapshot ──writes one row
 (07, 12, 18 and 23 h Buenos Aires)    (service account)                 a day in "📸 portfolio history"
                                   ──▶ python -m finance analytics ──rewrites "🧮 portfolio analytics"
```

The clock is an Apps Script in gestor that starts the workflow; each run overwrites that day's row.
The app's "Portfolio over time" chart reads that history.

## Analytics (Python)

```
analytics/
  finance/
    config.py       where things live in gestor + settings from environment variables
    sheets.py       the only module that talks to Google Sheets (gspread, service account)
    snapshot.py     the daily snapshot: pure functions, no internet
    performance.py  time-weighted and money-weighted (XIRR) returns, drawdown, monthly table (pandas)
    rebalance.py    the spreadsheet's contribution rule, simulated month by month (5/25 bands)
    analytics.py    reads gestor, runs the two modules above, rewrites the analytics tab
    __main__.py     command line: python -m finance snapshot | analytics
  tests/            pytest, with a fake spreadsheet (the XIRR solver is checked against Excel's example)
docs/design-notes.md  why it's built this way: TWR vs MWR, the solver, the 5/25 rule, trade-offs
docs/fixing-the-history.md  how to correct a bad night, and what each red run means
```

Design choices:

- **I/O kept at the edge.** `snapshot.py` works with plain lists and gets the spreadsheet
  through a small `SheetsGateway` protocol, so the tests swap in a fake and run in milliseconds.
- **Idempotent.** Running twice on the same day overwrites that day's row instead of adding one.
- **Fails safe.** If prices are still loading (`#N/A`), it retries for three minutes and then fails in red, rather than saving a wrong value.
- **Time zone aware.** "Today" is today in Buenos Aires, not on the server.
- **Two returns.** Time-weighted (how good the investments are) and money-weighted (how my money did, like XIRR); per-year figures only after a full year.

Run it locally:

```bash
cd analytics
pip install -r requirements-dev.in     # on Windows or Mac; the .txt files are the exact Linux versions CI installs
python -m pytest                      # tests
export GESTOR_SPREADSHEET_ID=...      # the spreadsheet id
export GOOGLE_SERVICE_ACCOUNT_JSON="$(cat key.json)"
python -m finance snapshot
python -m finance analytics
```

In GitHub, the same two values are repository secrets used by `.github/workflows/snapshot.yml`.

## App

- `index.html` — settings at the top of the first script (Google OAuth client and the ranges it reads)
- `entry.js` — the "+" form: adds income, expenses, savings and trades to gestor, and edits or deletes all but trades
- `vendor/` — D3 7.9.0, served from here instead of a CDN (a test checks its hash)
- `manifest.webmanifest`, icons — installable on iPhone ("Add to Home Screen") and on Chrome/Edge
- `sw.js` — caches the app's own files for a fast, offline start (never the data)

Tests (Node 24; a fake Sheets API with made-up data):

```bash
npm ci
npm run check    # syntax of every inline <script>, entry.js and sw.js
npm test
```

Every push to `main` runs them in `.github/workflows/pages.yml`, which publishes the site only if
they pass. If they fail, the previous version stays live.

Live at https://gaspartr.github.io/finance-manager/
