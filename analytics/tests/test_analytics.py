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
    """Answers reads from a dict and records clears and writes."""

    def __init__(self, blocks):
        self.blocks = blocks
        self.cleared: list[list[str]] = []
        self.writes: dict[str, list] = {}
        self.formats: list = []

    def read(self, ranges):
        return [self.blocks.get(r, []) for r in ranges]

    def write_row(self, sheet, row, first_col, values):
        self.write_block(sheet, f"{first_col}{row}", [values])

    def write_block(self, sheet, top_left, rows):
        assert sheet == config.ANALYTICS_SHEET
        self.writes[top_left] = rows

    def clear(self, ranges):
        self.cleared.append(ranges)

    def set_number_formats(self, sheet, formats):
        assert sheet == config.ANALYTICS_SHEET
        self.formats = formats


def gateway(history):
    return FakeGateway({
        config.HISTORY_RANGE: history,
        config.CLASSES_RANGE: [["S&P 500", 0.6, 60], ["Crypto", 0.4, 40], ["total", 1, 100]],
        config.CONTRIBUTION_RANGE: [[200]],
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


def test_update_clears_then_writes_every_block():
    gw = gateway(HISTORY)
    counts = update_analytics(gw, date(2026, 12, 3))
    assert counts == {"snapshots": 2, "months": 1, "classes": 2}
    assert gw.cleared == [config.ANALYTICS_CLEAR]
    assert set(gw.writes) == {config.UPDATED_CELL, config.SUMMARY_CELL, config.MONTHLY_CELL, config.REBALANCE_CELL}
    json.dumps(gw.writes)  # everything must be plain JSON for the Sheets API

    summary = dict(gw.writes[config.SUMMARY_CELL])
    assert len(summary) == 11
    assert summary["time-weighted return (the investments)"] == pytest.approx(0.05)
    assert summary["time-weighted return per year"] == "after 1 year of data"

    month = gw.writes[config.MONTHLY_CELL][0]
    assert month[0] == to_serial(date(2026, 12, 1)) and month[-1] == pytest.approx(0.05)

    rebalance = gw.writes[config.REBALANCE_CELL]
    assert rebalance[0][0] == "S&P 500" and rebalance[0][4] == "now"


def test_works_with_a_single_snapshot():
    gw = gateway(HISTORY[:1])
    update_analytics(gw, date(2026, 12, 2))
    summary = dict(gw.writes[config.SUMMARY_CELL])
    assert summary["time-weighted return (the investments)"] == "needs 2+ snapshots"
    assert gw.writes[config.MONTHLY_CELL][0][-1] == ""   # no complete period yet


def test_number_formats_are_reapplied_every_run():
    # Text like "after 1 year of data" wipes a cell's format, so each run puts the formats back.
    g = gateway(HISTORY)
    update_analytics(g, date(2026, 12, 3))
    assert g.formats == config.ANALYTICS_FORMATS
    ranges = [r for r, _, _ in g.formats]
    assert "C12:C16" in ranges and "J6:J400" in ranges   # the cells that can switch between text and numbers
