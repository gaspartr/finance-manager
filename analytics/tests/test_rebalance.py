"""Tests for the contribution plan and the months-to-target projection."""

from __future__ import annotations

import math

import pytest

from finance.rebalance import AssetClass, BadClasses, NotReady, horizon, parse_classes, plan_contribution, tolerance

# Made-up portfolio in the shape of 💼 investments B6:D12 (no real amounts in this public repo).
CLASSES_GRID = [
    ["S&P 500", 0.60, 200],
    ["Nasdaq-100", 0.25, 0],
    ["Stocks", 0.05, 0],
    ["Crypto", 0.10, 400],
    ["USD cash", 0, 0],
    ["total", 1, 600],
    ["FIMA · rest of the salary", "rest", ""],
]


def test_parse_classes_stops_at_the_total_row():
    classes = parse_classes(CLASSES_GRID)
    assert [c.name for c in classes] == ["S&P 500", "Nasdaq-100", "Stocks", "Crypto", "USD cash"]
    assert classes[0] == AssetClass("S&P 500", 0.60, 200)


def test_plan_follows_the_spreadsheet_buy_this_month_rule():
    classes = parse_classes(CLASSES_GRID)
    plan = plan_contribution([c.value for c in classes], [c.target for c in classes], 200)
    # By hand: after buying, the portfolio is 800. Shortfalls: S&P 480 - 200 = 280, Nasdaq 200,
    # Stocks 40, Crypto none (80 < 400). Total 520, so S&P gets 200 x 280 / 520, and so on.
    assert plan == pytest.approx([200 * 280 / 520, 200 * 200 / 520, 200 * 40 / 520, 0, 0])
    assert sum(plan) == pytest.approx(200)


def test_without_shortfalls_the_contribution_follows_the_targets():
    assert plan_contribution([60, 40], [0.6, 0.4], 100) == pytest.approx([60, 40])


@pytest.mark.parametrize("target, expected", [(0.60, 0.05), (0.10, 0.025), (0.05, 0.0125), (0, 0)])
def test_tolerance_is_five_points_or_a_quarter_of_the_target(target, expected):
    assert tolerance(target) == pytest.approx(expected)


def test_months_until_crypto_is_back_on_target():
    table = horizon(parse_classes(CLASSES_GRID), 200)
    # Crypto (10 % target, so ±2.5 points) is never bought: it reaches 12.5 % when
    # 400 / (600 + 200 n) <= 0.125, so n = 13.
    assert table.loc["Crypto", "months"] == 13
    assert table.loc["USD cash", "months"] == 0
    assert table.loc["Stocks", "months"] > 0          # 0 % of a 5 % target is not "on target"
    assert table["weight"].sum() == pytest.approx(1)
    assert table.loc["Crypto", "over_target"] == pytest.approx(400 - 0.10 * 600)


def test_without_contributions_an_off_target_portfolio_never_gets_there():
    table = horizon([AssetClass("A", 0.5, 90), AssetClass("B", 0.5, 10)], 0)
    assert math.isnan(table.loc["A", "months"])


def test_no_classes():
    assert horizon([], 200).empty


TOTAL = ["total", 1, 1000]


@pytest.mark.parametrize("rows, reason", [
    ([["S&P", "60%", 600], ["Crypto", 0.4, 400], TOTAL], "target"),
    ([["S&P", 60, 600], ["Crypto", 40, 400], TOTAL], "add up"),
    ([["S&P", 0.8, 600], ["Crypto", 0.4, 400], TOTAL], "add up"),
    ([["S&P", 0.6, 600], ["S&P", 0.2, 200], ["Crypto", 0.2, 200], TOTAL], "twice"),
    ([["S&P", 0.6, 600], ["Crypto", 0.4, 400], ["Total general", 1, 1000]], "total"),
    ([[f"class {i}", 0.125, 100] for i in range(7)], "total"),     # an 8th class falls outside the range
])
def test_a_table_that_makes_no_sense_says_why(rows, reason):
    with pytest.raises(BadClasses, match=reason):
        parse_classes(rows)


@pytest.mark.parametrize("bad", ["#N/A", "Loading...", "#DIV/0!"])
def test_a_missing_price_is_not_a_zero(bad):
    with pytest.raises(NotReady):
        parse_classes([["S&P", 0.6, 600], ["Crypto", 0.4, bad], ["total", 1, bad]])


def test_a_class_with_no_money_yet_is_a_zero_and_targets_may_be_rounded():
    classes = parse_classes([["A", 0.333, 1], ["B", 0.333, ""], ["C", 0.333], ["total", 1, 1]])
    assert [c.value for c in classes] == [1, 0, 0]
