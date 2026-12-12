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

## Today's row

Don't fix it by hand. Fix the trade, then run the *Portfolio snapshot* workflow again:
it overwrites today's row.

## The run is red

| Message | What to do |
|---|---|
| "isn't a number (prices still loading)" | Wait for the next run |
| "the portfolio value is 0..." or "is negative" | Look at the totals in `💼 investments`: a formula may be showing 0 instead of an error |
| "missing in ..." | A label was renamed or moved. Put it back, or change `analytics/finance/config.py` |
| "is full (row 2000)" | Raise `HISTORY_LAST_ROW` in `config.py` and add rows to the tab |
| "failed with APIError (HTTP 5xx)" | Google failed four times in a row. Wait for the next run |

## The clock (Apps Script)

- It expects GitHub to answer **204**, which is right for the API version it asks for,
  supported until 10 March 2028. Newer versions answer 200: change both together.
- `instalarDisparadores()` can be run again at any time. It replaces its triggers
  and leaves 8. If it stops halfway there are fewer, and running it again fixes that.
- If the script is attached to gestor, anyone who can edit the spreadsheet can also read
  the script's token. Share gestor as view only.
