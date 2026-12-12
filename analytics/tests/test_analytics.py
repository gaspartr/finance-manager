"""Tests for the step that writes the analytics tab, with a fake spreadsheet."""

from __future__ import annotations

import json
from datetime import date

import numpy as np
import pandas as pd
import pytest

from finance import config
from finance.analytics import cell, update_analytics
from finance.snapshot import to_serial


class FakeGateway:
    """Answers reads from a dict and records writes."""

    def __init__(self, blocks):
        self.blocks = blocks
        self.calls: list[str] = []
        self.writes: dict[str, list] = {}
        self.formats: list = []

    def read(self, ranges):
        return [self.blocks.get(r, []) for r in ranges]

    def write_blocks(self, sheet, blocks):
        assert sheet == config.ANALYTICS_SHEET
        self.calls.append("values")
        self.writes = blocks

    def set_number_formats(self, sheet, formats):
        assert sheet == config.ANALYTICS_SHEET
        self.calls.append("formats")
        self.formats = formats


CLASSES = [["S&P 500", 0.6, 60], ["Crypto", 0.4, 40], ["total", 1, 100]]


def gateway(history, classes=CLASSES, contribution=200):
    return FakeGateway({
        config.HISTORY_RANGE: history,
        config.CLASSES_RANGE: classes,
        config.CONTRIBUTION_RANGE: [[contribution]],
    })


HISTORY = [
    [to_serial(date(2026, 12, 2)), 100.0, 100.0],
    [to_serial(date(2026, 12, 3)), 105.0, 100.0],
]


def test_cell_converts_dates_numbers_and_gaps():
    assert cell(date(2026, 12, 2)) == 46358
    assert cell(pd.Timestamp("2026-12-02")) == 46358
    assert cell(pd.Period("2026-12", "M")) == to_serial(date(2026, 12, 1))
    assert cell(np.float64(1.5)) == 1.5 and type(cell(np.int64(3))) is float
    assert cell(float("nan")) == "" and cell(None) == ""


def summary_of(gw):
    return dict(row for row in gw.writes[config.SUMMARY_CELLS][:11])


def notes_of(gw):
    return [row[0] for row in gw.writes[config.SUMMARY_CELLS][12:]]


def test_update_writes_every_block_at_once():
    gw = gateway(HISTORY)
    counts = update_analytics(gw, date(2026, 12, 3))
    assert counts == {"snapshots": 2, "months": 1, "classes": 2}
    assert gw.calls == ["values", "formats"]
    assert set(gw.writes) == {config.UPDATED_CELL, config.SUMMARY_CELLS, config.MONTHLY_CELLS, config.REBALANCE_CELLS}
    json.dumps(gw.writes)  # everything must be plain JSON for the Sheets API

    summary = summary_of(gw)
    assert len(summary) == 11 and notes_of(gw) == []
    assert summary["time-weighted return (the investments)"] == pytest.approx(0.05)
    assert summary["time-weighted return per year"] == "after 1 year of data"

    month = gw.writes[config.MONTHLY_CELLS][0]
    assert month[0] == to_serial(date(2026, 12, 1)) and month[-1] == pytest.approx(0.05)

    rebalance = gw.writes[config.REBALANCE_CELLS]
    assert rebalance[0][0] == "S&P 500" and rebalance[0][4] == "now"


def test_works_with_a_single_snapshot():
    gw = gateway(HISTORY[:1])
    update_analytics(gw, date(2026, 12, 2))
    summary = summary_of(gw)
    assert summary["time-weighted return (the investments)"] == "needs 2+ snapshots"
    assert gw.writes[config.MONTHLY_CELLS][0][-1] == ""   # no complete period yet


def test_number_formats_are_reapplied_every_run():
    # Text like "after 1 year of data" wipes a cell's format, so each run puts the formats back.
    g = gateway(HISTORY)
    update_analytics(g, date(2026, 12, 3))
    assert g.formats == config.ANALYTICS_FORMATS
    ranges = [r for r, _, _ in g.formats]
    assert "C12:C16" in ranges and "J6:J400" in ranges   # the cells that can switch between text and numbers


TODAY = date(2026, 12, 5)


def nights(*rows):
    """One (value, net invested) per night, ending on TODAY."""
    first = to_serial(TODAY) - len(rows) + 1
    return [[first + i, value, invested] for i, (value, invested) in enumerate(rows)]


def test_an_excluded_period_is_explained_with_its_date():
    gw = gateway(nights((1000, 1000), (1100, 2000), (1100, 1100), (1100, 1100)))
    update_analytics(gw, TODAY)
    assert summary_of(gw)["time-weighted return (the investments)"] == pytest.approx(0)
    notes = notes_of(gw)
    assert len(notes) == 2 and all("left out" in n for n in notes)
    assert "03/12/2026" in notes[0] + notes[1] and "04/12/2026" in notes[0] + notes[1]


def test_a_big_move_is_mentioned_for_a_month():
    history = nights((1000, 1000), (850, 1000), (860, 1000))
    for today, expected in [(TODAY, 1), (date(2027, 1, 3), 1), (date(2027, 1, 4), 0)]:
        gw = gateway(history)
        update_analytics(gw, today)
        assert len(notes_of(gw)) == expected, today


def test_many_notes_fit_in_their_block():
    gw = gateway(nights(*[(1000, 1000), (1000, 3000)] * 20))
    update_analytics(gw, TODAY)
    assert len(gw.writes[config.SUMMARY_CELLS]) <= 25
    assert "more" in notes_of(gw)[-1]


def test_future_dates_do_not_freeze_the_summary():
    gw = gateway(nights((100, 100), (101, 100)) + [[to_serial(date(2027, 12, 5)), 1, 1]])
    update_analytics(gw, TODAY)
    assert summary_of(gw)["as of (last snapshot)"] == to_serial(TODAY)
    assert "future" in notes_of(gw)[0]


@pytest.mark.parametrize("classes, contribution", [
    ([["S&P 500", 0.6, 60], ["Crypto", 0.4, "#N/A"], ["total", 1, "#N/A"]], 200),
    (CLASSES, "#N/A"),
])
def test_a_missing_price_leaves_the_rebalancing_block_alone(classes, contribution):
    gw = gateway(HISTORY, classes, contribution)
    update_analytics(gw, TODAY)
    assert config.REBALANCE_CELLS not in gw.writes
    assert "earlier run" in gw.writes[config.UPDATED_CELL][0][0]
    assert summary_of(gw)["days tracked"] == 1


def test_a_broken_table_gets_a_warning_instead_of_numbers():
    gw = gateway(HISTORY, [["S&P 500", "60%", 60], ["total", 1, 60]])
    assert update_analytics(gw, TODAY)["classes"] == 0
    block = gw.writes[config.REBALANCE_CELLS]
    assert len(block) == 1 and block[0][0].startswith("Not calculated")


def test_months_to_target_is_explained_under_the_block():
    gw = gateway(HISTORY)
    update_analytics(gw, TODAY)
    assert "first month" in gw.writes[config.REBALANCE_CELLS][-1][0]


def test_no_money_weighted_rate_has_its_own_text():
    # 100 in, 230 out, 132 in again: two rates fit (10 % and 20 % a day).
    gw = gateway(nights((100, 100), (0.0001, -130), (0.0001, 2), (0.0001, 2)))
    update_analytics(gw, TODAY)
    text = summary_of(gw)["money-weighted return (your money, like XIRR)"]
    assert text == "no single rate fits"


def test_nothing_is_written_if_the_numbers_cannot_be_computed(monkeypatch):
    def broken(*_):
        raise ValueError
    monkeypatch.setattr("finance.analytics.monthly_table", broken)
    gw = gateway(HISTORY)
    with pytest.raises(ValueError):
        update_analytics(gw, TODAY)
    assert gw.calls == []
