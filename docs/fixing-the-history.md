# Fixing a bad night in the history

`🧮 portfolio analytics` is recomputed from `📸 portfolio history` on every run.
Fix the history and the next run fixes the analytics. Nothing else has to be undone.

## What the notes mean

They appear under the summary, from cell B18.

| Note | What happened | Counts in the returns? |
|---|---|---|
| "... is not possible, left out of the returns" | More than ±50 % in a week or less, or a loss of 100 % or more | No |
| "... without new money. It counts" | More than ±10 % between two snapshots. Shown for 30 days | Yes |
| "... future or impossible date: ignored" | A date typed by hand is wrong | No |

A mistake that is small next to the portfolio gets no note. If you typed a trade wrong
and a snapshot ran before you fixed it, correct that night by hand.

## A trade was typed wrong and fixed later

Example: a buy of 100 typed as 1000. That night has 900 too much in *net invested*.

1. Fix the trade first, if you haven't.
2. Find the night's row by its date in the history tab (column B).
3. In column D (*net invested*), type the right number: the previous night's, plus what you really added.
4. Leave the value (column C) alone if it was right.
5. If two or more nights have the mistake, fix each one.

Not sure of the right number? Delete the cells B:F of that row. The return then goes
from the night before to the night after, and only that day's detail is lost.

## The value itself is wrong

A price was missing or partial that night: delete the cells B:F of that row.

## A bad night in the asset history

`📸 asset history` has one row per asset for each night. Nothing reads it for the returns yet,
so a bad night there only shows in the detail.

1. Filter column B by the night's date.
2. If the totals of that night were fixed by hand in `📸 portfolio history`, fix the asset rows to
   match (their values add up to the night's value), or clear the cells B:I of every row of that
   night: the night then has no detail, which is better than a wrong one.
3. Don't delete rows (right-click > Delete): clear the cells. Python looks for the night's rows by
   date, so blank rows in the middle are fine.

For today, don't fix it by hand: run the *Portfolio snapshot* workflow again; it rewrites the day.

## Today's row

Don't fix it by hand. Fix the trade, then run the *Portfolio snapshot* workflow again:
it overwrites today's row.

## The run is green with a note

| Note | What it means |
|---|---|
| "N assets without price" | Some asset held has no ticker and no manual price. It is saved with status `no price` and the total is short by its value. Type its price in investments K |
| "dolarapi.com didn't answer" | MEP, CCL and crypto stay empty that run. The next run fills them in |
| "the assets ... don't add up to the portfolio value" | Usually an asset row added below the `SUM` of the investments total row. Extend the sum |

## The run is red

| Message | What to do |
|---|---|
| "isn't a number (prices still loading)" | Wait for the next run |
| "the portfolio value is 0..." or "is negative" | Look at the totals in `💼 investments`: a formula may be showing 0 instead of an error |
| "missing in ..." | A label was renamed or moved. Put it back, or change `analytics/finance/config.py` |
| "is full (row 2000)" | Raise `HISTORY_LAST_ROW` in `config.py` and add rows to the tab |
| "'📸 asset history' is full (row 20000)" | Raise `ASSET_HISTORY_LAST_ROW` in `config.py` and add rows to that tab |
| "missing in the asset block: ..." | A header of the assets in `💼 investments` was renamed. Put it back, or change `ASSET_LABELS` in `config.py` |
| "failed with APIError (HTTP 5xx)" | Google failed four times in a row. Wait for the next run |

## The clock (Apps Script)

- It expects GitHub to answer **204**, which is right for the API version it asks for,
  supported until 10 March 2028. Newer versions answer 200: change both together.
- `instalarDisparadores()` can be run again at any time. It replaces its triggers
  and leaves 8. If it stops halfway there are fewer, and running it again fixes that.
- If the script is attached to gestor, anyone who can edit the spreadsheet can also read
  the script's token. Share gestor as view only.
