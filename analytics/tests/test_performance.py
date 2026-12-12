"""Tests for the return calculations. Small made-up histories whose answers can be checked by hand."""

from __future__ import annotations

import math
from datetime import date

import pytest

from finance.performance import (
    bad_dates,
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


def nights(*rows, start=date(2026, 12, 1)):
    """One (value, net invested) per night."""
    return [[to_serial(start) + i, value, invested] for i, (value, invested) in enumerate(rows)]


@pytest.mark.parametrize("typed", [1000, 2000])
def test_a_mistyped_buy_fixed_the_next_day_does_not_touch_the_returns(typed):
    # Portfolio of 1000; a buy of 100 typed as `typed` one night and fixed the next.
    df = frame(nights((1000, 1000), (1100, 1000 + typed), (1100, 1100), (1100, 1100)))
    s = summarize(df)
    assert s.twr == pytest.approx(0) and s.max_drawdown == pytest.approx(0)
    assert df["excluded"].tolist() == [False, True, True, False]
    assert monthly_table(df)["twr"].iloc[0] == pytest.approx(0)


def test_a_night_at_zero_in_an_old_history_is_left_out():
    s = summarize(frame(nights((1000, 1000), (1010, 1000), (0, 1000), (1030, 1000))))
    assert s.twr == pytest.approx(0.01)


def test_a_big_move_counts_but_is_marked():
    df = frame(nights((1000, 1000), (850, 1000), (860, 1000)))
    assert df["jump"].tolist() == [False, True, False] and not df["excluded"].any()
    assert summarize(df).twr == pytest.approx(-0.14)


def test_exactly_ten_percent_is_not_a_big_move():
    assert not frame(nights((100, 100), (110, 100), (99, 100)))["jump"].any()


def test_a_big_return_over_many_days_is_possible():
    df = frame(grid((date(2026, 1, 1), 100, 100), (date(2026, 12, 1), 170, 100)))
    assert not df["excluded"].any()
    assert summarize(df).twr == pytest.approx(0.70)


def test_after_a_year_a_huge_mistake_still_gives_real_numbers():
    s = summarize(frame(nights(*[(1000, 1000)] * 200, (1000, 2500), *[(1000, 1000)] * 200)))
    assert s.twr == pytest.approx(0) and s.twr_per_year == pytest.approx(0)


def test_future_and_impossible_dates_are_ignored_and_counted():
    today = date(2026, 12, 2)
    rows = nights((1, 1), (2, 1)) + [[to_serial(date(2027, 12, 2)), 9, 1], [1e300, 9, 1], [-4, 9, 1], ["", "", ""]]
    assert history_frame(rows, today)["value"].tolist() == [1.0, 2.0]
    assert bad_dates(rows, today) == 3


def test_money_weighted_return_of_a_huge_late_deposit():
    rows = nights(*[(100, 100)] * 364, (10100, 10100), (9595, 10100), start=date(2025, 1, 1))
    assert summarize(frame(rows)).mwr < -0.99


def test_two_possible_rates_is_no_rate():
    d = date(2026, 1, 1)
    assert solve_daily_rate([(d, -100), (date(2026, 1, 2), 230), (date(2026, 1, 3), -132)]) is None
