"""How the portfolio is doing, measured from the nightly snapshots.

Two ways to measure a return, and they answer different questions:

* Time-weighted return (TWR): how good were the investments themselves?
  It removes the effect of when and how much money you added, so it is the
  number to compare with an index such as the S&P 500.
* Money-weighted return (MWR, the same idea as XIRR in Excel or Sheets): how
  did *your* money do, given when you added it? Adding a lot right before a
  fall makes the MWR worse than the TWR.

New money comes from the "net invested (USD)" column of the snapshots: if it
went up by US$ 100 between two nights, US$ 100 came in. So the history tab is
the only input, and old trades without a date are simply part of the start.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import pandas as pd

from . import config
from .sheets import Grid
from .snapshot import SHEETS_EPOCH, to_serial

DAYS_PER_YEAR = 365


def _date_is_possible(serials: pd.Series, today: date | None) -> pd.Series:
    return (serials >= 1) & (serials < to_serial(today or date(9999, 12, 30)) + 1)


def bad_dates(grid: Grid, today: date) -> int:
    """How many rows have a date after today, or one that can't exist."""
    serials = pd.to_numeric(pd.Series([row[0] for row in grid if row], dtype=object), errors="coerce").dropna()
    return int((~_date_is_possible(serials, today)).sum())


def history_frame(grid: Grid, today: date | None = None) -> pd.DataFrame:
    """The snapshot rows as a table indexed by date, with columns `value` and `invested`.

    Rows whose cells aren't numbers (empty, text, #N/A) are dropped, and so are dates
    after `today`: one would freeze the summary on that day. If a date
    appears twice, the last row wins.
    """
    rows = [row[:3] for row in grid if len(row) >= 3]
    df = pd.DataFrame(rows, columns=["serial", "value", "invested"])
    # to_numeric(errors="coerce") turns anything that isn't a number into NaN,
    # and dropna() removes those rows in one go.
    df = df.apply(pd.to_numeric, errors="coerce").dropna()
    df = df[_date_is_possible(df["serial"], today)]
    df["date"] = pd.Timestamp(SHEETS_EPOCH) + pd.to_timedelta(df["serial"].astype(int), unit="D")
    df = df.drop_duplicates("date", keep="last").set_index("date").sort_index()
    return df[["value", "invested"]].astype(float)


def with_returns(history: pd.DataFrame) -> pd.DataFrame:
    """Add `flow` (new money since the previous snapshot) and `ret` (that period's return).

        ret = (value today − new money) / value at the previous snapshot − 1

    New money is treated as arriving just before today's snapshot, so it earns
    nothing in its first period. With nightly snapshots the error is tiny.

    A buy typed wrong and fixed the next day looks like money in and out that the value
    never followed: two absurd returns that don't cancel. Those periods are `excluded`
    (`ret` is NaN; `move` keeps the number for the note). A smaller but still big one is
    a `jump`: it counts, and gets a note.
    """
    df = history.copy()
    df["flow"] = df["invested"].diff().fillna(0.0)
    previous = df["value"].shift(1)
    # where(previous > 0) leaves NaN when there was nothing to grow (an empty portfolio).
    df["move"] = (df["value"] - df["flow"]) / previous.where(previous > 0) - 1
    days = df.index.to_series().diff().dt.days
    size = df["move"].abs()
    df["excluded"] = (df["move"] <= -1) | ((size > config.IMPOSSIBLE_MOVE) & (days <= config.IMPOSSIBLE_MOVE_DAYS))
    df["jump"] = (size > config.BIG_MOVE + 1e-9) & ~df["excluded"]
    df["ret"] = df["move"].where(~df["excluded"])
    return df


def time_weighted_return(df: pd.DataFrame) -> float | None:
    """Chain the period returns: (1 + r1) × (1 + r2) × ... − 1."""
    returns = df["ret"].dropna()
    if returns.empty:
        return None
    return float((1 + returns).prod() - 1)


def money_weighted_flows(df: pd.DataFrame) -> list[tuple[date, float]]:
    """The investor's cash flows: the starting value and new money go in (negative),
    the final value comes out (positive)."""
    if len(df) < 2:
        return []
    flows = [(df.index[0].date(), -float(df["value"].iloc[0]))]
    flows += [(day.date(), -float(flow)) for day, flow in df["flow"].iloc[1:].items() if flow != 0]
    flows.append((df.index[-1].date(), float(df["value"].iloc[-1])))
    return flows


def solve_daily_rate(flows: list[tuple[date, float]]) -> float | None:
    """The daily rate d that makes the present value of the flows zero (the core of XIRR).

    Solving for a *daily* rate instead of a yearly one keeps the numbers small
    when the period is short (+1 % in 3 days is +237 % a year). It uses
    bisection: slower than Newton's method, but it can't diverge.
    Returns None when no rate fits (for example, all the flows have the same sign).
    """
    if len(flows) < 2:
        return None
    start = min(day for day, _ in flows)
    span = max((day - start).days for day, _ in flows)
    if span == 0:
        return None

    def present_value(rate: float) -> float:
        return sum(amount * (1 + rate) ** -(day - start).days for day, amount in flows)

    # Search between "lost 99.9 %" and "multiplied by 1000" over the whole period, and if the
    # rate isn't there, up to a millionth of a millionth and its opposite. These limits also
    # keep the powers far from overflowing.
    for limit in (1e3, 1e6, 1e9, 1e12):
        low, high = (1 / limit) ** (1 / span) - 1, limit ** (1 / span) - 1
        pv_low = present_value(low)
        if pv_low * present_value(high) <= 0:
            break
    else:              # no break: the sign never changed, so there is no rate, or there are two
        return None
    for _ in range(200):
        middle = (low + high) / 2
        pv_middle = present_value(middle)
        if pv_low * pv_middle <= 0:
            high = middle
        else:
            low, pv_low = middle, pv_middle
    return (low + high) / 2


def max_drawdown(df: pd.DataFrame) -> float | None:
    """The worst fall from a peak, measured on the time-weighted index (so new money can't hide a fall)."""
    returns = df["ret"].dropna()
    if returns.empty:
        return None
    wealth = (1 + returns).cumprod()            # what US$ 1 invested at the start became
    peak = wealth.cummax().clip(lower=1.0)      # the highest point so far (the start counts as 1)
    return float((wealth / peak - 1).min())


def annualize(period_return: float, days: int) -> float:
    """Turn a return over `days` into a per-year return."""
    return (1 + period_return) ** (DAYS_PER_YEAR / days) - 1


@dataclass(frozen=True)
class Summary:
    """The headline numbers. Per-year figures stay None until there is a full year of data:
    annualizing a few weeks multiplies noise (the GIPS standard forbids it too)."""

    as_of: date | None
    since: date | None
    days: int
    value: float | None
    new_money: float
    market: float | None
    twr: float | None
    mwr: float | None
    twr_per_year: float | None
    mwr_per_year: float | None
    max_drawdown: float | None


def summarize(df: pd.DataFrame) -> Summary:
    """Headline numbers for the whole tracked period. `df` comes from `with_returns`."""
    if df.empty:
        return Summary(None, None, 0, None, 0.0, None, None, None, None, None, None)
    days = (df.index[-1] - df.index[0]).days
    new_money = float(df["flow"].sum())
    market = float(df["value"].iloc[-1] - df["value"].iloc[0] - new_money)
    twr = time_weighted_return(df)
    daily = solve_daily_rate(money_weighted_flows(df))
    mwr = None if daily is None else (1 + daily) ** days - 1
    full_year = days >= DAYS_PER_YEAR
    return Summary(
        as_of=df.index[-1].date(),
        since=df.index[0].date(),
        days=days,
        value=float(df["value"].iloc[-1]),
        new_money=new_money,
        market=market,
        twr=twr,
        mwr=mwr,
        twr_per_year=annualize(twr, days) if full_year and twr is not None and twr > -1 else None,
        mwr_per_year=(1 + daily) ** DAYS_PER_YEAR - 1 if full_year and daily is not None else None,
        max_drawdown=max_drawdown(df),
    )


MONTHLY_COLUMNS = ["start", "new_money", "market", "end", "twr"]


def monthly_table(df: pd.DataFrame) -> pd.DataFrame:
    """One row per calendar month: start value, new money, market result, end value, TWR.

    end − start = new money + market result, so each row explains *why* the
    portfolio changed: because money came in, or because prices moved.
    """
    if df.empty:
        return pd.DataFrame(columns=MONTHLY_COLUMNS)
    months = df.index.to_period("M")
    by_month = df.groupby(months)
    end = by_month["value"].last()
    # A month starts where the previous one ended; the first month starts at the first snapshot.
    start = end.shift(1).fillna(by_month["value"].first())
    new_money = by_month["flow"].sum()
    return pd.DataFrame({
        "start": start,
        "new_money": new_money,
        "market": end - start - new_money,
        "end": end,
        # min_count=1: a month with no complete period gets NaN instead of a fake 0 %.
        "twr": (1 + df["ret"]).groupby(months).prod(min_count=1) - 1,
    })
