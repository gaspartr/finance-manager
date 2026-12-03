"""Read gestor, compute the analytics and rewrite the '🧮 portfolio analytics' tab.

Everything is recalculated from scratch every night: the data is small, and
if an old snapshot or a target changes, the whole tab stays consistent.
"""

from __future__ import annotations

import numbers
from datetime import date, datetime
from typing import Any

import pandas as pd

from . import config
from .performance import Summary, history_frame, monthly_table, summarize, with_returns
from .rebalance import horizon, parse_classes
from .sheets import Grid, SheetsGateway
from .snapshot import to_serial

NOT_YET = "needs 2+ snapshots"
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
    def ratio(x: float | None, missing: str = NOT_YET) -> Any:
        return missing if x is None else x

    return [
        ["as of (last snapshot)", cell(s.as_of)],
        ["tracking since (first snapshot)", cell(s.since)],
        ["days tracked", s.days],
        ["portfolio value (USD)", cell(s.value)],
        ["new money since tracking started (USD)", s.new_money],
        ["market result since tracking started (USD)", cell(s.market)],
        ["time-weighted return (the investments)", ratio(s.twr)],
        ["money-weighted return (your money, like XIRR)", ratio(s.mwr)],
        ["time-weighted return per year", ratio(s.twr_per_year, AFTER_A_YEAR)],
        ["money-weighted return per year", ratio(s.mwr_per_year, AFTER_A_YEAR)],
        ["worst fall from a peak (max drawdown)", ratio(s.max_drawdown)],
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


def update_analytics(gateway: SheetsGateway, today: date) -> dict[str, int]:
    """Recompute and rewrite the tab. Returns how many rows each block got (no amounts, for the log)."""
    history, classes, contribution = gateway.read(
        [config.HISTORY_RANGE, config.CLASSES_RANGE, config.CONTRIBUTION_RANGE])

    df = with_returns(history_frame(history))
    monthly = monthly_rows(monthly_table(df))
    monthly_amount = contribution[0][0] if contribution and contribution[0] else 0
    if not isinstance(monthly_amount, (int, float)) or isinstance(monthly_amount, bool):
        monthly_amount = 0
    plan = rebalance_rows(horizon(parse_classes(classes), float(monthly_amount),
                                  config.REBALANCE_BAND_ABSOLUTE, config.REBALANCE_BAND_RELATIVE))

    sheet = config.ANALYTICS_SHEET
    gateway.clear(config.ANALYTICS_CLEAR)
    gateway.write_block(sheet, config.UPDATED_CELL,
                        [[f"updated {today:%d/%m/%Y} by python -m finance analytics"]])
    gateway.write_block(sheet, config.SUMMARY_CELL, summary_rows(summarize(df)))
    gateway.write_block(sheet, config.MONTHLY_CELL, monthly)
    gateway.write_block(sheet, config.REBALANCE_CELL, plan)
    gateway.set_number_formats(sheet, config.ANALYTICS_FORMATS)
    return {"snapshots": len(df), "months": len(monthly), "classes": len(plan)}
