"""Read gestor, compute the analytics and rewrite the '🧮 portfolio analytics' tab.

Everything is recalculated from scratch every night: the data is small, and
if an old snapshot or a target changes, the whole tab stays consistent.
"""

from __future__ import annotations

import numbers
from datetime import date, datetime, timedelta
from typing import Any

import pandas as pd

from . import config
from .performance import DAYS_PER_YEAR, Summary, bad_dates, history_frame, monthly_table, summarize, with_returns
from .rebalance import BadClasses, NotReady, horizon, parse_classes
from .sheets import Grid, SheetsGateway
from .snapshot import as_number, to_serial

NOT_YET = "needs 2+ snapshots"
NO_PERIOD = "no reliable period yet"    # every period was left out
NO_RATE = "no single rate fits"
MONTHS_NOTE = "months: the first month inside the band, only buying. A class can drift out again later."
NOTES_ROW = 12    # rows below the top of the summary block: B18
MAX_NOTES = 13    # what fits down to B30
AFTER_A_YEAR = "after 1 year of data"


def cell(value: Any) -> Any:
    """A value the Sheets API accepts: dates as serial numbers, numbers as float, missing as ''."""
    if isinstance(value, pd.Period):
        value = value.start_time
    if isinstance(value, datetime):              # pandas Timestamps are datetimes too
        value = value.date()
    if isinstance(value, date):
        return to_serial(value)
    if value is None or (not isinstance(value, str) and pd.isna(value)):
        return ""
    if isinstance(value, numbers.Real):          # includes numpy numbers, which json can't send as is
        return float(value)
    return str(value)


def summary_rows(s: Summary) -> Grid:
    """Label | value. The tab's number formats expect this order (2 dates, 1 count, 3 USD, 5 %)."""
    def ratio(x: float | None, missing: str) -> Any:
        return missing if x is None else x

    no_twr, no_mwr = (NOT_YET, NOT_YET) if s.days == 0 else (NO_PERIOD, NO_RATE)
    young = s.days < DAYS_PER_YEAR
    return [
        ["as of (last snapshot)", cell(s.as_of)],
        ["tracking since (first snapshot)", cell(s.since)],
        ["days tracked", s.days],
        ["portfolio value (USD)", cell(s.value)],
        ["new money since tracking started (USD)", s.new_money],
        ["market result since tracking started (USD)", cell(s.market)],
        ["time-weighted return (the investments)", ratio(s.twr, no_twr)],
        ["money-weighted return (your money, like XIRR)", ratio(s.mwr, no_mwr)],
        ["time-weighted return per year", ratio(s.twr_per_year, AFTER_A_YEAR if young else no_twr)],
        ["money-weighted return per year", ratio(s.mwr_per_year, AFTER_A_YEAR if young else no_mwr)],
        ["worst fall from a peak (max drawdown)", ratio(s.max_drawdown, no_twr)],
    ]


def monthly_rows(table: pd.DataFrame) -> Grid:
    """month | start | new money | market result | end | time-weighted return."""
    return [[cell(month)] + [cell(row[c]) for c in ("start", "new_money", "market", "end", "twr")]
            for month, row in table.iterrows()]


def rebalance_rows(table: pd.DataFrame) -> Grid:
    """asset class | target | weight now | over target now | months to within the 5/25 band | weight in 12 months."""
    rows = []
    for name, row in table.iterrows():
        if pd.isna(row["months"]):
            months: Any = "10+ years"
        elif row["months"] == 0:
            months = "now"
        else:
            months = int(row["months"])
        rows.append([name, cell(row["target"]), cell(row["weight"]), cell(row["over_target"]),
                     months, cell(row["weight_12m"])])
    return rows


def note_rows(df: pd.DataFrame, ignored_dates: int, today: date) -> Grid:
    """What to check in the history, newest first. How to fix it: docs/fixing-the-history.md."""
    notes = []
    if ignored_dates:
        notes.append(f"{ignored_dates} history row(s) with a future or impossible date: ignored. Fix the date.")
    recent = df.index >= pd.Timestamp(today - timedelta(days=config.BIG_MOVE_NOTE_DAYS))
    for day, row in df[df["excluded"]][::-1].iterrows():
        notes.append(f"{day:%d/%m/%Y}: {row['move']:+.0%} is not possible, left out of the returns. "
                     "Check that night and the one before in the history.")
    for day, row in df[df["jump"] & recent][::-1].iterrows():
        notes.append(f"{day:%d/%m/%Y}: {row['move']:+.0%} without new money. It counts; check that night in the history.")
    if len(notes) > MAX_NOTES:
        notes = notes[:MAX_NOTES - 1] + [f"...and {len(notes) - MAX_NOTES + 1} more"]
    return [[note] for note in notes]


def rebalance_block(classes: Grid, contribution: Grid) -> tuple[Grid, int]:
    """The block's rows and how many are classes. Raises NotReady if a number hasn't loaded."""
    monthly = contribution[0][0] if contribution and contribution[0] else 0
    amount = 0.0 if monthly in ("", None) else as_number(monthly)
    if amount is None:
        raise NotReady
    try:
        plan = rebalance_rows(horizon(parse_classes(classes), amount,
                                      config.REBALANCE_BAND_ABSOLUTE, config.REBALANCE_BAND_RELATIVE))
    except BadClasses as exc:
        return [[f"Not calculated: {exc}."]], 0
    return (plan + [[], [MONTHS_NOTE]] if plan else []), len(plan)


def update_analytics(gateway: SheetsGateway, today: date) -> dict[str, int]:
    """Recompute and rewrite the tab. Returns how many rows each block got (no amounts, for the log)."""
    history, classes, contribution = gateway.read(
        [config.HISTORY_RANGE, config.CLASSES_RANGE, config.CONTRIBUTION_RANGE])

    # Everything is ready before anything is written: an error halfway leaves the tab as it was.
    df = with_returns(history_frame(history, today))
    monthly = monthly_rows(monthly_table(df))
    summary = summary_rows(summarize(df))
    notes = note_rows(df, bad_dates(history, today), today)
    if notes:
        summary += [[]] * (NOTES_ROW - len(summary)) + notes
    updated = f"updated {today:%d/%m/%Y} by python -m finance analytics"
    blocks = {config.SUMMARY_CELLS: summary, config.MONTHLY_CELLS: monthly}
    planned = 0
    try:
        blocks[config.REBALANCE_CELLS], planned = rebalance_block(classes, contribution)
    except NotReady:
        updated += " · rebalancing is from an earlier run (a price hadn't loaded)"
    blocks[config.UPDATED_CELL] = [[updated]]

    gateway.write_blocks(config.ANALYTICS_SHEET, blocks)
    gateway.set_number_formats(config.ANALYTICS_SHEET, config.ANALYTICS_FORMATS)
    return {"snapshots": len(df), "months": len(monthly), "classes": planned}
