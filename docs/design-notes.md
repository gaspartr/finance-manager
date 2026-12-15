# Design notes

Why the analytics code is built the way it is. Each section is a decision, the
alternative I didn't take, and why.

## 1. Spreadsheet as the database, Python as the back office

gestor (Google Sheets) is where I log everything, and its formulas already
answer the day-to-day questions: income, expenses, savings rate, what to buy
this month. Python only does what a spreadsheet does badly:

- keeping a **history** (a formula can't remember yesterday's value),
- **performance measurement** that has to handle money coming in at different times,
- **simulations** (month-by-month loops).

Results go back into a tab of the same spreadsheet, so the app and I read them
from one place. Nothing financial is stored in this public repository.

## 2. The snapshot history is the only input for performance

Returns are computed from `📸 portfolio history` (date, value, net invested).
New money is the change in *net invested* between two snapshots.

Alternative: rebuild cash flows from the trades list. Rejected because some old
trades have no date, and a trade typed in late would show up as a price jump.
Using the change in net invested handles both: whatever I add, on whatever date,
counts as new money the night it appears.

## 3. Two returns, because they answer different questions

| | Time-weighted (TWR) | Money-weighted (MWR, XIRR) |
|---|---|---|
| Question | How good were the investments? | How did *my money* do? |
| Timing of deposits | Removed | Counted |
| Compare with | An index (S&P 500) | My own goals |

Example from the tests: +10 %, then US$ 50 more, then −10 %.
TWR = 1.10 × 0.90 − 1 = **−1 %**, but MWR is about **−5 %**, because more money
was in the portfolio for the fall. Both are right; they measure different things.

TWR chains the period returns: `r = (value today − new money) / value yesterday − 1`.
New money is assumed to arrive just before the snapshot, so it earns nothing
that first night. With daily snapshots the error is negligible.

The weak spot: a trade typed wrong and fixed the next day is money in and out that
the value never followed. A portfolio of 1000 with a buy of 100 typed as 1000 gives
−90 % and then +82 %, which don't cancel. So a period beyond ±50 % in a week or less
is left out and noted, and one beyond ±10 % counts but gets a note. Smaller mistakes
look just like the market: see [fixing the history](fixing-the-history.md).

## 4. The XIRR solver

MWR is the rate that makes the present value of all cash flows zero, the same
definition as `XIRR` in Excel and Sheets. Two choices:

- **Solve for a daily rate, not a yearly one.** +1 % in 3 days is +237 % a year;
  raising numbers like that to fractional powers overflows and makes the solver
  unstable. A daily rate stays small, and converting at the end is exact:
  `yearly = (1 + daily)^365 − 1`.
- **Bisection instead of Newton's method.** Newton is faster but can jump out of
  range or divide by a near-zero derivative. Bisection can't diverge; 200 halvings
  of the interval take microseconds for a few hundred flows.

It is checked against the example on Microsoft's XIRR help page (37.34 %).

## 5. No per-year figures before a year of data

Annualizing 3 weeks of returns multiplies noise by 17. The GIPS performance
standard forbids it, so the tab shows "after 1 year of data" until then.

## 6. Max drawdown on the time-weighted index

The worst fall from a peak is measured on "what US$ 1 invested at the start
became", not on the account value. Otherwise a deposit right after a fall would
hide it.

## 7. Rebalancing: reuse the spreadsheet's rule, then simulate

`💼 investments` already says how to split this month's contribution
(proportional to each class's shortfall). Python uses **exactly the same rule**
(a test checks it gives the spreadsheet's numbers), so the two never disagree.
What Python adds is the loop the spreadsheet can't do: apply that rule month
after month, never selling, and count the months until each class is on target.

"On target" uses the **5/25 rule**: within 5 percentage points or 25 % of the
target, whichever is smaller. A flat ±5 points would call a 5 % target
"on target" at 0 %.

Prices are held flat. The result answers "how long would contributions alone
take?", not "what will happen".

## 8. Code structure

- **I/O at the edge.** Only `sheets.py` talks to Google. Everything else takes
  and returns plain lists or DataFrames, so the tests run in milliseconds with a
  fake spreadsheet (`SheetsGateway` is a `typing.Protocol`: any object with the
  same methods works).
- **Recompute everything, every night.** The analytics tab is replaced in one request and
  rewritten from scratch. The data is tiny, and it means a corrected old
  snapshot or a new target can't leave stale numbers behind (idempotent).
- **Public logs.** The repository is public, so are the Actions logs. Commands
  print what they did (rows, months), never amounts. Credentials live in
  repository secrets.

## 9. Two ways to write the time-weighted return

The plain-Python version, easy to follow:

```python
def twr_loop(values, flows):
    growth = 1.0
    for i in range(1, len(values)):
        period = (values[i] - flows[i]) / values[i - 1] - 1
        growth *= 1 + period
    return growth - 1
```

The pandas version used in `performance.py`:

```python
df["flow"] = df["invested"].diff().fillna(0.0)          # new money per period
df["ret"] = (df["value"] - df["flow"]) / df["value"].shift(1) - 1
twr = (1 + df["ret"].dropna()).prod() - 1
```

Same math. The pandas one works on whole columns at once (`shift(1)` is "the
previous row"), handles missing values explicitly, and the same `ret` column is
reused for the monthly table (`groupby` by month) and the drawdown (`cumprod`,
`cummax`).

## 10. The asset history is long, not wide

`📸 asset history` has one row per asset per day (`date | asset | class | ...`), not one
column per asset. Alternatives:

| | Long (chosen) | Wide (a column per asset) |
|---|---|---|
| A new asset | one more row, nothing to change | a new column, and old rows have a hole |
| Per class | sum the rows of a class | needs a class row or a mapping |
| Size | ~15 rows a day | 1 row a day |
| Reading it by eye | worse | better |

The level stored is the asset, the finest one: classes come from summing, and an asset that
changes class later keeps the class it had that night. The class comes from the sheet
(investments D), never from a list in the code. Net invested per asset is investments G (a
SUMIF over the trades), so Python still doesn't read the trades.

**Idempotent by day block.** A second run on the same day blanks every row with that date and
writes the day again after the last row of any other day, in one request. Fewer assets in the
second run (something sold) leave no leftovers; nothing is ever deleted, only cleared (see the
lesson about `deleteRange` in CLAUDE.md).

**"Loading" vs "no price".** A ticker whose `GOOGLEFINANCE` fails gives `#N/A` (the snapshot
waits and retries, then fails in red as before). An asset without a ticker has an empty price,
or the manual one: it is saved as `no price` (or `manual price`) and the snapshot goes on, because
some assets never have an automatic price. Before 14/12/2026 the price formula turned every
error into an empty cell worth 0, so a price that was still loading went unnoticed.

**Dollar rates.** MEP, CCL and crypto (sell) come from dolarapi.com, fetched once per run with the
standard library (no new dependency). If the site fails the snapshot is saved anyway with those
cells empty: they are context, the totals don't depend on them. BNA (column F) still comes from
dashboard I8.

## Limitations

- Snapshots started on 02/12/2026; returns need at least two.
- Performance is in USD. CEDEARs bought in pesos are converted at the implied
  CCL when logged, so ARS/USD swings are not split out.
- The rebalancing horizon ignores price changes and taxes.
