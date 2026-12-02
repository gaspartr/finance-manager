"""Tests for the return calculations. Small made-up histories whose answers can be checked by hand."""

from __future__ import annotations

import math
from datetime import date

import pytest

from finance.performance import (
    history_frame,
    max_drawdown,
    monthly_table,
    solve_daily_rate,
    summarize,
    time_weighted_return,
    with_returns,
)
from finance.snapshot import to_serial


def grid(*rows):
    """Snapshot rows as the API returns them: date serial | value | net invested."""
    return [[to_serial(day), value, invested] for day, value, invested in rows]


# +10 %, then US$ 50 of new money with no price change, then −10 %.
HISTORY = grid(
    (date(2026, 11, 29), 100.0, 100.0),
    (date(2026, 11, 30), 110.0, 100.0),
    (date(2026, 12, 1), 160.0, 150.0),
    (date(2026, 12, 2), 144.0, 150.0),
)


def frame(rows=HISTORY):
    return with_returns(history_frame(rows))


def test_history_frame_drops_bad_rows_sorts_and_keeps_the_last_duplicate():
    rows = [
        [to_serial(date(2026, 12, 2)), 2.0, 1.0],
        [to_serial(date(2026, 12, 1)), "#N/A", 1.0],    # prices were loading
        [to_serial(date(2026, 12, 2)), 3.0, 1.0],       # same day again: this one wins
        [to_serial(date(2026, 11, 30)), 1.0, 1.0],
        [to_serial(date(2026, 11, 29))],                # incomplete row
    ]
    df = history_frame(rows)
    assert list(df.index.date) == [date(2026, 11, 30), date(2026, 12, 2)]
    assert list(df["value"]) == [1.0, 3.0]


def test_new_money_is_not_counted_as_return():
    df = frame()
    assert list(df["flow"]) == [0.0, 0.0, 50.0, 0.0]
    assert df["ret"].iloc[1:].round(6).tolist() == [0.10, 0.0, -0.10]


def test_time_weighted_return_chains_the_periods():
    assert time_weighted_return(frame()) == pytest.approx(1.10 * 1.00 * 0.90 - 1)


def test_max_drawdown_is_measured_from_the_peak():
    assert max_drawdown(frame()) == pytest.approx(0.99 / 1.10 - 1)


def test_daily_rate_matches_excel_xirr_documented_example():
    # Microsoft's XIRR help page: these flows give 0.373362535 (37.34 % a year).
    flows = [
        (date(2008, 1, 1), -10000),
        (date(2008, 3, 1), 2750),
        (date(2008, 10, 30), 4250),
        (date(2009, 2, 15), 3250),
        (date(2009, 4, 1), 2750),
    ]
    daily = solve_daily_rate(flows)
    assert (1 + daily) ** 365 - 1 == pytest.approx(0.373362535, abs=1e-6)


def test_no_rate_when_every_flow_has_the_same_sign():
    assert solve_daily_rate([(date(2026, 1, 1), -100), (date(2026, 2, 1), -50)]) is None


def test_money_added_before_a_fall_makes_your_return_worse_than_the_investments():
    s = summarize(frame())
    assert s.days == 3
    assert s.new_money == 50.0
    assert s.market == pytest.approx(144 - 100 - 50)
    assert s.mwr < s.twr < 0
    # Per-year figures wait for a full year of data.
    assert s.twr_per_year is None and s.mwr_per_year is None


def test_per_year_figures_appear_after_a_year():
    rows = grid((date(2025, 1, 1), 100.0, 100.0), (date(2026, 1, 1), 110.0, 100.0))
    s = summarize(frame(rows))
    assert s.twr_per_year == pytest.approx(0.10)
    assert s.mwr_per_year == pytest.approx(0.10, abs=1e-9)


def test_one_snapshot_is_not_enough_for_returns():
    s = summarize(frame(HISTORY[:1]))
    assert s.value == 100.0 and s.days == 0
    assert s.twr is None and s.mwr is None and s.max_drawdown is None


def test_no_snapshots_at_all():
    s = summarize(frame([]))
    assert s.as_of is None and s.value is None
    assert monthly_table(frame([])).empty


def test_monthly_table_splits_new_money_from_market_result():
    table = monthly_table(frame())
    nov, dec = table.iloc[0], table.iloc[1]
    assert (nov["start"], nov["new_money"], nov["market"], nov["end"]) == (100.0, 0.0, 10.0, 110.0)
    assert nov["twr"] == pytest.approx(0.10)
    assert (dec["start"], dec["new_money"], dec["market"], dec["end"]) == (110.0, 50.0, -16.0, 144.0)
    assert dec["twr"] == pytest.approx(-0.10)


def test_first_month_with_a_single_snapshot_has_no_return():
    table = monthly_table(frame(HISTORY[:1]))
    assert math.isnan(table.iloc[0]["twr"])
