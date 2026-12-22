# CLAUDE.md

Context for Claude Code in this repository. Who Gaspo is and how he likes to work lives in his
global `~/.claude/CLAUDE.md`; private notes (ids, local paths) go in `CLAUDE.local.md`, which is
git-ignored. This file is public, like the rest of the repo.

## What this is

**finance manager**: Gaspo's single-user personal finance system.

| Piece | What | Where |
|---|---|---|
| **gestor** | Google Sheet. The database and the only source of truth | Google Drive (id is a secret, see below) |
| **App** | PWA with no build step: reads gestor, adds, edits and deletes entries | `index.html`, `entry.js`, `sw.js`, `manifest.webmanifest`, `vendor/` (D3) |
| **Analytics** | Python 3.12 back office: daily portfolio snapshot, returns, rebalancing | `analytics/` (package `finance`), run by `.github/workflows/snapshot.yml` |
| **Clock** | Apps Script `reloj.gs` in the gestor Apps Script project. Not in this repo | Starts `snapshot.yml` at 07, 12, 18 and 23 h Buenos Aires, with a backup run |

The spreadsheet layout is in [`docs/sheet-schema.md`](docs/sheet-schema.md). Why the analytics
work the way they do: [`docs/design-notes.md`](docs/design-notes.md). How to fix a bad snapshot:
[`docs/fixing-the-history.md`](docs/fixing-the-history.md).

## Commands

```bash
# App (Node 24 in CI)
npm ci
npm run check      # node --check on every inline <script> of index.html, entry.js and sw.js
npm test           # jsdom tests in tests/, fake Sheets API with made-up data

# Analytics
cd analytics
pip install -r requirements-dev.in       # locally; CI installs the hashed .txt files
python -m pytest
python -m finance snapshot | analytics   # needs GESTOR_SPREADSHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON
```

Before saying a change is done, run the checks for the side you touched: `npm run check && npm test`
for the app, `python -m pytest` for `analytics/`. Both must be green.

## CI

- `pages.yml`: every push to `main` runs the JS tests and **publishes on Pages only if they pass**.
  Then `scripts/check-published.mjs` checks that every published file arrives complete.
- `js-tests.yml`: JS tests on branches and pull requests.
- `tests.yml`: pytest on every change to `analytics/`.
- `snapshot.yml`: snapshot + analytics, started only by `workflow_dispatch` (the clock sends
  `auto=true`). GitHub's own cron never fired for this repo, so there is no schedule in it.

## Hard rules

1. **The repo and the Actions logs are public.** Never put real amounts, emails, personal ids,
   screenshots with real data, or the spreadsheet id in code, tests, commits, docs or logs.
   Tests use invented numbers. Python never prints amounts; errors show only their type.
2. **Secrets never pass through Claude.** `GOOGLE_SERVICE_ACCOUNT_JSON` and
   `GESTOR_SPREADSHEET_ID` are repository secrets; the clock's token lives in Script Properties.
   Gaspo loads them himself. Same for Google OAuth permissions and GitHub settings.
3. **No push to `main` without Gaspo's OK.** Work on a branch `brief/<slug>`; commits mention the
   brief ID when there is one.
4. **Commits** are authored as Gaspo and end with a single `Co-Authored-By: Claude …` line.
   No `Claude-Session` line.
5. **Out of scope stays out.** If something outside the task is broken, write it in the closing
   report; don't fix it.

## Conventions

**gestor**
- Written entirely in English, locale en_GB (day/month dates, decimal point).
- **Gaspo edits it by hand.** Re-read the current layout before writing to fixed addresses.
- Tab names start with an emoji and need quotes in A1 notation: `'📋 transactions'!B5:I5`.
- Never write into column J of transactions: it is the spill of the check formula.
- Writing text into a number cell wipes its number format. That's why Python re-applies formats
  on every run (`config.ANALYTICS_FORMATS`); if a block moves, update that list.
- Investments are in USD unless Gaspo says otherwise. Every USD operation freezes an exchange
  rate (transactions K, investments L): the one he typed, or else Google Finance's
  (dashboard I24). A trade paid in dollars without a typed rate takes instead the rate of its day
  from `📸 portfolio history`: the crypto dollar if the asset's class is crypto (bought in Binance),
  else the MEP; with no snapshot that day, the closest one before; with none, Google Finance.

**App**
- No build and no runtime dependencies. D3 7.9.0 is served from `vendor/` (a test checks its hash).
- Settings (OAuth client, ranges it reads) are at the top of the first `<script>` in `index.html`.
  The app finds trade columns by header name (`paid`, `CCL`, `amount (USD)`): renaming them in
  gestor means updating `index.html`.
- Two looks: **Volt** (default) and **Dusk**, stored in `localStorage` `gg-estetica`. They share one
  markup (`.dk`, `.dk-login`) and Dusk's CSS (`html[data-estetica="dusk"]`, always set). Volt adds `html[data-foil]`,
  which turns the orange cards, main buttons and monthly bars iridescent: a visual change goes once, in Dusk, then
  check it in Volt. `window.ggFoil` picks where the colours fan out from: always under something solid or outside
  on the black, and a new spot per visit and per tab.
- The first Volt (its own markup, `.gg-tile` etc.) is archived: hidden, never shown, kept only because tests read it.
- Other `localStorage` keys: `gg-cache` (last data), `gg-lang` (EN/ES), `gg-tab`, `gg-rango` (range of
  the portfolio chart), `gg-borrador` (open form draft). Keep these names: renaming one loses users' saved state.
- `sw.js` is network-first and caches only the app's own files, **never data**. Bump its cache
  version when app files change.
- `entry.js` `writeRow(sheet, row, values, color, extra)`: `extra` = {column index (A = 0): value}
  for cells outside the contiguous block (K = 10, L = 11).
- The portfolio chart's maths (ranges, TWR, market result, missing nights, flows, class series) lives
  once in the pure block `window.ggCartera` of `index.html`, tested in `tests/cartera.test.mjs`. Its TWR
  cases are shared with Python in `analytics/tests/fixtures/twr-cases.json`: change both sides together.
- Form options go from least used (top) to most used (bottom).
- Phone layout is ≤ 700 px wide (Gaspo uses an iPhone 16 Pro); mind iOS safe areas.

**Analytics**
- I/O at the edge: `sheets.py` is the only module that talks to Google; the rest are pure
  functions tested with a fake gateway.
- Idempotent: a second run on the same day overwrites that day's row.
- "Today" is today in `America/Argentina/Buenos_Aires`.
- Performance reads only `📸 portfolio history`, never the trades table.
- The snapshot also writes `📸 asset history` (one row per asset per day) and the day's MEP, CCL and
  crypto dollar from dolarapi.com (`dollar_rates.py`, the only call outside Google; if it fails the
  snapshot is still saved). It finds the asset block of investments by header names.
- Dependencies are locked with hashes (`requirements*.txt`, generated from the `.in` files).

## Lessons learned

- Google login does not work on localhost (the OAuth client is tied to github.io). To see the app
  locally, intercept the Sheets API with made-up data, as `tests/helpers/fake-sheets.mjs` does.
- `deleteRange` with a partial shift breaks open-ended ranges, and `insertDimension` adds blank rows
  to side-by-side blocks. Prefer clearing values to deleting cells in gestor.
- `GOOGLEFINANCE` can lag when the spreadsheet is closed; the snapshot retries for three minutes on
  `#N/A` and then fails in red instead of saving a wrong value. This only works because the price
  formula of investments returns `#N/A` for a ticker that fails: an `IFERROR(..., "")` there turns a
  loading price into a silent 0 (it did until 14/12/2026).
- Git history was rewritten on 03/12/2026. An older clone updates with
  `git fetch` + `git reset --hard origin/main`.
