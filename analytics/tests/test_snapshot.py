"""Tests for the nightly snapshot. They use made-up numbers and no internet."""

from __future__ import annotations

from datetime import date, datetime, timezone

import pytest

from finance import config
from finance.snapshot import (
    HistoryFull,
    ImpossibleValue,
    build_snapshot,
    from_serial,
    parse_pairs,
    take_snapshot,
    target_row,
    to_serial,
    today_in_gestor,
)

TOTALS = [
    ["value (USD)", 1500.25],
    ["value (ARS)", 2_460_410],
    ["net invested (USD)", 1400.0],
    ["return (USD)", 100.25],
    ["return %", 0.0716],
    ["core S&P 500 + Nasdaq-100 (USD)", 900.0],
]
FX = [[1640]]
DAY = date(2026, 12, 2)


# An asset block with no assets held: the per-asset detail has its own tests (test_asset_history.py).
NO_ASSETS = [["asset", "name", "asset class", "price (USD)", "quantity", "invested (USD)", "value (USD)"], ["total"]]


class FakeGateway:
    """Stands in for Google Sheets: answers reads from a dict and records the history rows written."""

    def __init__(self, blocks: dict[str, list]) -> None:
        self.blocks = {config.ASSETS_RANGE: NO_ASSETS, **blocks}
        self.writes: list[tuple] = []

    def ensure_sheet(self, title, rows, cols):
        pass

    def read(self, ranges):
        return [self.blocks.get(r, []) for r in ranges]

    def write_blocks(self, sheet, blocks):
        for cells, rows in blocks.items():
            if sheet == config.SNAPSHOT_SHEET and cells.startswith("B"):
                self.writes.append((sheet, int(cells[1:].split(":")[0]), "B", rows[0]))

    def set_number_formats(self, sheet, formats):
        pass


def test_serial_dates_round_trip():
    assert to_serial(date(2026, 12, 2)) == 46358  # same number gestor shows for 02/12/2026
    assert from_serial(46358) == date(2026, 12, 2)


def test_today_uses_buenos_aires_time():
    # 01:30 UTC on 3 Dec is still 22:30 on 2 Dec in Buenos Aires
    assert today_in_gestor(datetime(2026, 12, 3, 1, 30, tzinfo=timezone.utc)) == date(2026, 12, 2)


def test_parse_pairs_ignores_titles_and_blanks():
    assert parse_pairs([["portfolio"], [], ["value (USD)", 10]]) == {"value (USD)": 10}


def test_build_snapshot_reads_the_totals():
    snap = build_snapshot(TOTALS, FX, DAY)
    assert snap is not None
    assert snap.as_row() == [46358, 1500.25, 1400.0, 2_460_410, 1640, "", "", "", ""]


@pytest.mark.parametrize("bad", ["#N/A", "Loading...", "", True])
def test_build_snapshot_skips_when_prices_are_not_ready(bad):
    totals = [["value (USD)", bad], ["net invested (USD)", 1400.0]]
    assert build_snapshot(totals, FX, DAY) is None


def test_missing_exchange_rate_leaves_the_cell_empty():
    snap = build_snapshot(TOTALS, [], DAY)
    assert snap is not None and snap.as_row()[4] == ""


def test_first_snapshot_goes_in_the_first_data_row():
    assert target_row([], DAY) == config.FIRST_DATA_ROW


def test_new_day_goes_below_the_last_row():
    dates = [[to_serial(date(2026, 11, 30))], [to_serial(date(2026, 12, 1))]]
    assert target_row(dates, DAY) == config.FIRST_DATA_ROW + 2


def test_same_day_overwrites_instead_of_duplicating():
    dates = [[to_serial(date(2026, 12, 1))], [to_serial(DAY)]]
    assert target_row(dates, DAY) == config.FIRST_DATA_ROW + 1


def test_take_snapshot_writes_one_row():
    gateway = FakeGateway({config.TOTALS_RANGE: TOTALS, config.FX_RANGE: FX,
                           config.HISTORY_RANGE: [[to_serial(date(2026, 12, 1)), 1490.0, 1400.0]]})
    saved = take_snapshot(gateway, DAY)
    row = saved.row
    assert saved.jump is False
    assert row == config.FIRST_DATA_ROW + 1
    assert gateway.writes == [(config.SNAPSHOT_SHEET, row, "B", [46358, 1500.25, 1400.0, 2_460_410, 1640, "", "", "", ""])]


def test_take_snapshot_writes_nothing_when_skipped():
    gateway = FakeGateway({config.TOTALS_RANGE: [["value (USD)", "#N/A"], ["net invested (USD)", 1400.0]], config.FX_RANGE: FX})
    assert take_snapshot(gateway, DAY) is None
    assert gateway.writes == []


def test_settings_come_from_the_environment():
    settings = config.load_settings({"GESTOR_SPREADSHEET_ID": "abc",
                                     "GOOGLE_SERVICE_ACCOUNT_JSON": '{"type": "service_account"}'})
    assert settings.spreadsheet_id == "abc"
    assert settings.service_account_info == {"type": "service_account"}


def test_missing_settings_are_reported_by_name():
    with pytest.raises(RuntimeError, match="GOOGLE_SERVICE_ACCOUNT_JSON"):
        config.load_settings({"GESTOR_SPREADSHEET_ID": "abc"})


def night(value, invested, *history):
    """A gateway where gestor shows these totals tonight, and `history` is (day, value, net invested)."""
    return FakeGateway({config.TOTALS_RANGE: [["value (USD)", value], ["net invested (USD)", invested]],
                        config.HISTORY_RANGE: [[to_serial(d), v, i] for d, v, i in history]})


YESTERDAY = date(2026, 12, 1)


@pytest.mark.parametrize("value, invested, history", [
    (-5, 1000, [(YESTERDAY, 1000, 1000)]),
    (0, 1000, [(YESTERDAY, 1000, 1000)]),      # a formula hid an #N/A
    (0, 1000, []),                             # the same, on the first night
    (0, 1000, [(YESTERDAY, 1000, 1000), (DAY, 0, 1000)]),   # today's own row doesn't excuse it
])
def test_an_impossible_value_is_not_saved(value, invested, history):
    gateway = night(value, invested, *history)
    with pytest.raises(ImpossibleValue):
        take_snapshot(gateway, DAY)
    assert gateway.writes == []


@pytest.mark.parametrize("value, invested, history", [
    (0, 0, []),                                # nothing invested yet
    (0, 200, [(YESTERDAY, 800, 1000)]),        # sold everything at a loss: invested stays above 0
    (0, 200, [(YESTERDAY, 0, 200)]),           # and the nights after that
])
def test_an_empty_portfolio_is_saved(value, invested, history):
    gateway = night(value, invested, *history)
    assert take_snapshot(gateway, DAY).jump is False
    assert len(gateway.writes) == 1


@pytest.mark.parametrize("value, invested, jump", [(606, 1000, True), (1095, 1000, False), (1500, 1500, False)])
def test_a_big_move_without_new_money_is_saved_and_flagged(value, invested, jump):
    gateway = night(value, invested, (YESTERDAY, 1000, 1000))
    assert take_snapshot(gateway, DAY).jump is jump
    assert len(gateway.writes) == 1


def test_a_future_date_at_the_end_does_not_make_today_repeat():
    dates = [[to_serial(YESTERDAY)], [to_serial(DAY)], [to_serial(date(2027, 12, 2))]]
    assert target_row(dates, DAY) == config.FIRST_DATA_ROW + 1


def test_a_full_history_is_an_error_not_an_overwrite():
    rows = config.HISTORY_LAST_ROW - config.FIRST_DATA_ROW + 1
    full = [[to_serial(DAY) - rows + i] for i in range(rows)]
    with pytest.raises(HistoryFull, match="2000"):
        target_row(full, DAY)
    assert target_row(full[:-1], DAY) == config.HISTORY_LAST_ROW
