# gestor: sheet schema

Layout of **gestor**, the Google Sheet behind the app and the analytics. Everything in it is in
English, locale en_GB. It is edited by hand, so treat these addresses as the last known layout
and re-read the sheet before writing to a fixed address.

No real data here: amounts in this file are examples.

## How the data flows

```
📋 transactions (entries, base in L:W) ──▶ 📅 daily history ──▶ 📈 monthly history
        │                                                        ▲
        └──────────▶ 📊 dashboard, 💳 credit card               the app reads it
💼 investments (classes, assets, trades) ──▶ portfolio totals J6:K11
                                              │
             Python snapshot (4×/day) ────────┴─▶ 📸 portfolio history ──▶ 🧮 portfolio analytics
```

All of it is formulas except the rows Gaspo (or the app) types in, and the two tabs Python writes.

**Start date:** dashboard I10 (1 Nov 2026). Nothing earlier enters the base, not even trades; the
investments holdings do count old trades.

## 📊 dashboard

| Range | Content |
|---|---|
| B16:E55 | categories: B name, C budget (folded), D actual this month, E group (`income` / `expense` / `saving` / `investment`); F colour code |
| D5 | month selector |
| K7/K8 | category list used for validation |
| H8:I15 | settings (the app reads this block) |
| H16:I22 | quick net worth (the app reads this block) |
| I24 | exchange rate for USD operations: `=IFERROR(GOOGLEFINANCE("CURRENCY:USDARS"),I8)` |

Settings:

| Cell | Setting |
|---|---|
| I8 | BNA exchange rate, dollar sell (imported from bna.com.ar); Python reads it |
| I9 | backup exchange rate |
| I10 | start date |
| I11 | monthly investment contribution (USD); Python reads it |
| I12 | starting emergency fund (USD) |
| I13 | emergency fund target (ARS) |
| I14 | month analysed |
| I15 | card statement closing day (blank = calendar month) |

Category groups and row colours (the app paints a new row with its group's colour):

| Group | Categories | Colour |
|---|---|---|
| income | primary income, side hustle, others | `#B6D7A8` |
| savings | emergency fund, investments | `#A2C4C9` |
| car | gas, insurance, license plate, maintenance | `#EA9999` |
| food | groceries, dining out | `#F9CB9C` |
| personal | clothing, fun, subscriptions | `#B4A7D6` |
| extra | misc | `#D5A6BD` |
| education | courses | `#CFE2F3` |
| health | gym | `#B6D7A8` |
| not counted as an expense | credit card payment | |

Folded for later: health, utilities (`#FFE599`), housing (`#A4C2F4`). Folded categories don't
appear in the app's form.

## 📋 transactions

Header on **row 4**, entries from **row 5**.

| Col | Header | Content |
|---|---|---|
| B | date | |
| C | description | |
| D | amount ($) | signed |
| E | type | `income` / `expense` (savings and investments count as `expense`) |
| F | category | must exist in dashboard K8 |
| G | payment | `cash`, `transfer`, `debit card`, `credit card` |
| H | notes | |
| I | currency | `ARS` / `USD` |
| J | check | **formula spill, never write here.** `✓ ok` or `⚠ …` (no date, before the start date, no amount, type mismatch with the category, unknown category, USD without exchange rate…) |
| K | FX (ARS per USD) | frozen exchange rate of USD rows, format `#,##0.00` |
| L:W | base | `L4` = base with header (VSTACK), anchored on row 4; the app reads `L4:W` |

Base rules: USD rows → amount ARS = |amount| × K (dashboard I24 if K is empty), amount USD =
|amount|. ARS rows → amount USD = |amount| ÷ BNA of the day. Trades enter the base from
investments: amount USD = investments I; amount ARS = I × investments L when CCL = 1, else paid.

Conditional format on B5:I3000: `=$E5="income"` paints the row green.

## 💼 investments

| Range | Content |
|---|---|
| B5:H12 | asset classes and targets. Row 11 = total; row 12 = FIMA (money-market parking, outside the totals). Python reads B6:D12 |
| J6:K11 | portfolio totals: K6 value USD, K7 value ARS, K8 invested, K9 return USD, K10 return %, K11 core (S&P + Nasdaq). Python reads it |
| B15:L27 | assets (see below). Validation list B16:B26 |
| B31:L500 | trades: B30 explains the convention, header on row 31, data from **row 32** |

Assets (header on row 15, one row per asset, a `total` row at the end). Python finds the block by
its header row (the one starting with `asset`) and every column **by header name**, and reads down to
the `total` row, so rows added by hand count. Renaming one of these headers turns the snapshot red.

| Col | Header | Content |
|---|---|---|
| B | asset | ticker |
| C | name | |
| D | **asset class** | one of the classes of B6:B12. The snapshot takes the class from here; the app's form reads it to tell crypto (Binance) apart |
| E | **price (USD)** | formula: `GOOGLEFINANCE` by `SWITCH` on the ticker, with the CEDEAR ratio (e.g. SPY /60, QQQ /20) or `CURRENCY:xxxUSD` for crypto. A ticker whose quote fails gives `#N/A` (prices still loading: the snapshot waits). No ticker: the manual price of K, or empty |
| F | **quantity** | net quantity, from the trades |
| G | **invested (USD)** | net invested, from the trades |
| H | **value (USD)** | F × E |
| I:J | return (USD), return % | |
| K | **manual price (USD)** | typed by hand, for assets without a ticker (Argentine bonds, small crypto). Only used when there is no ticker |
| L | price date | when the manual price was last updated |

Trades:

| Col | Header | Content |
|---|---|---|
| B | date | |
| C | asset | from B16:B26 |
| D | side | `buy` / `sell` |
| E | quantity | |
| F | **paid** | total with fees (on a sale, what was received). US$ if G = 1, pesos if G > 1 |
| G | **CCL** | `1` = paid in USD (the norm). Paid in pesos: the CCL of the day |
| H | notes | |
| I | amount (USD) | formula: sign × F ÷ G |
| J | net quantity | formula |
| K | month | formula |
| L | FX (ARS per USD) | frozen exchange rate for USD trades (see below) |

The app finds `paid`, `CCL` and `amount (USD)` **by header name**: renaming them breaks it.

**Rate of a trade paid in dollars (L).** The one typed in the form wins (it comes from the broker's
receipt). If none is typed, the form takes the rate of the trade's day from `📸 portfolio history`:
the crypto dollar (I) if the asset's class in D is `Crypto` (those are bought in Binance), else the
MEP (G). If that day has no snapshot, or the snapshot lacks that rate, it uses the closest earlier
one; if there is none, Google Finance (dashboard I24), with a warning. The form shows the suggested
rate and where it comes from before saving. It reads B15:D26 of investments by the headers `asset`
and `asset class`, and the history's columns by `date`, `MEP …` and `crypto dollar …`. Trades paid in
pesos (CCL) and USD rows of transactions (K) are unchanged.

Implied CCL for a CEDEAR paid in pesos: ARS price per unit ÷ (underlying close ÷ ratio); if bought
before the NYSE open, the previous day's close.

## 📸 portfolio history (written by Python)

Header on row 5 (B:J): `date | value (USD) | net invested (USD) | value (ARS) | exchange rate (ARS per USD) |
MEP (ARS per USD) | CCL (ARS per USD) | crypto dollar (ARS per USD) | unpriced assets`.
F is the BNA of dashboard I8. G:I are the day's sell rates from dolarapi.com (`bolsa`, `contadoconliqui`,
`cripto`), empty if the site failed. J lists the tickers held that night without a price, comma-separated.
Python writes the headers of G:J on every run.
Data from **row 6**, one row a day, up to row 2000 (`config.HISTORY_LAST_ROW`). Python overwrites
the day's row if it exists. Not edited by hand except to fix a bad night
([fixing-the-history.md](fixing-the-history.md)). The app reads `B5:J2000` for the "portfolio over
time" chart: J marks the nights with unpriced assets.

## 📸 asset history (written by Python)

Created by Python if it doesn't exist. Header on row 5 (B:I):
`date | asset | class | quantity | price (USD) | value (USD) | net invested (USD) | status`.
Data from **row 6**: one row per asset with a quantity other than 0, for each snapshot day, up to row
20000 (`config.ASSET_HISTORY_LAST_ROW`). A second run on the same day blanks that day's rows and writes
them again. The values of a day add up to value (USD) of `📸 portfolio history`. The app reads
`B5:I20000` to filter the chart by class (headers `date`, `class`, `value (USD)`, `asset`,
`net invested (USD)`, `status`, found by name); if the tab is missing the chart still works, without
the class filter.

| status | Meaning | price and value |
|---|---|---|
| `ok` | price from `GOOGLEFINANCE` | filled |
| `manual price` | price typed in investments K | filled |
| `no price` | no ticker and no manual price | empty |

## 🧮 portfolio analytics (written by Python)

| Range | Block |
|---|---|
| B4 | "updated dd/mm/yyyy" |
| B6:C30 | summary: as of, since, days, value, new money, market result, TWR, MWR (XIRR), per-year returns after 365 days, max drawdown; notes about nights to check from B18 |
| E6:J400 | monthly table |
| L6:Q30 | rebalancing projection (5/25 band) |

Each block is written whole and its number formats re-applied on every run
(`config.ANALYTICS_FORMATS`). If a block moves here, change `analytics/finance/config.py`.

## 📅 daily history, 📈 monthly history, 💳 credit card

Formulas only. Daily covers 12 months from the start month; monthly has months in D5:O5
(`mmm/yy`) and the app reads `C5:O50`. Rows 47–48 of monthly (budget) are unused. Credit card
summarises 12 months (rows 8–19) and the purchases of the chosen statement (B23:G…).

## Gotchas

- Tab names have emojis: quote them in A1 notation.
- Writing text into a number cell wipes its number format.
- `deleteRange` with a partial shift breaks open-ended ranges; `insertDimension` adds blank rows to
  side-by-side blocks.
- Formula spills count for Apps Script's `getLastRow()`.
