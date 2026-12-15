"""Tests for the per-asset detail of the snapshot. Made-up tickers (AAA, BBB...) and numbers, no internet."""

from __future__ import annotations

from datetime import date

import pytest

from finance import config
from finance.dollar_rates import DollarRates
from finance.snapshot import (
    HistoryFull,
    MissingLabel,
    asset_block_writes,
    read_assets,
    take_snapshot,
    to_serial,
)

DAY = date(2026, 12, 14)
YESTERDAY = date(2026, 12, 13)
HEADER = ["asset", "name", "asset class", "price (USD)", "quantity", "invested (USD)", "value (USD)",
          "return (USD)", "return %", "manual price (USD)", "price date"]
FIRST = config.FIRST_DATA_ROW


def investments(*assets, extra_rows=()):
    """The investments tab as the API returns B1:Q200: classes on top, then the asset block, then trades.

    Each asset is (ticker, class, price, quantity, invested[, manual price]); value is quantity × price
    when the price is a number, 0 otherwise, as gestor's formula does.
    """
    rows = [[], [], [], [], ["asset class", "target", "value (USD)"], ["Crypto", 0.1, 100], ["total", 1, 300],
            [], ["portfolio"], HEADER]
    for ticker, klass, price, quantity, invested, *manual in assets:
        value = quantity * price if isinstance(price, (int, float)) else 0
        rows.append([ticker, "made-up", klass, price, quantity, invested, value, 0, 0, *manual])
    rows += list(extra_rows)
    rows += [["total", "", "", "", "", 0, 0], [], ["trades"], ["date", "asset", "side", "quantity"],
             ["", "AAA", "buy", 2]]
    return rows


def totals(value, invested=250.0):
    return [["value (USD)", value], ["value (ARS)", value * 1500], ["net invested (USD)", invested]]


class FakeGateway:
    """Stands in for Google Sheets: answers reads from a dict and keeps what was written, cell by cell."""

    def __init__(self, blocks):
        self.blocks = blocks
        self.sheets: dict[str, dict[str, list]] = {}
        self.created: list[str] = []
        self.formats: dict[str, list] = {}

    def ensure_sheet(self, title, rows, cols):
        if title not in self.sheets:
            self.sheets[title] = {}
            self.created.append(title)

    def read(self, ranges):
        return [self.blocks.get(r, []) for r in ranges]

    def write_row(self, sheet, row, first_col, values):
        self.sheets.setdefault(sheet, {})[f"{first_col}{row}"] = values

    def write_blocks(self, sheet, blocks):
        self.sheets.setdefault(sheet, {}).update(blocks)

    def set_number_formats(self, sheet, formats):
        self.formats[sheet] = formats


def gateway_for(assets_grid, value, asset_dates=()):
    return FakeGateway({
        config.TOTALS_RANGE: totals(value),
        config.FX_RANGE: [[1500]],
        config.HISTORY_RANGE: [[to_serial(YESTERDAY), value, 250.0]],
        config.ASSETS_RANGE: assets_grid,
        config.ASSET_HISTORY_DATES: [[d] for d in asset_dates],
    })


def day_rows(gateway):
    """The asset rows written for today, ignoring the blank rows that clear old ones."""
    written = gateway.sheets[config.ASSET_SHEET]
    rows = [row for cells, grid in written.items() if cells[0] == "B" and int(cells[1:].split(":")[0]) >= FIRST
            for row in grid]
    return [row for row in rows if row and row[0] != ""]


def history_row(gateway):
    sheet = gateway.sheets[config.SNAPSHOT_SHEET]
    return next(grid[0] for cells, grid in sheet.items() if cells.startswith("B"))


# --- reading the asset block ---

def test_assets_come_with_their_class_from_the_sheet_and_sold_out_ones_are_left_out():
    grid = investments(("AAA", "Crypto", 50, 2, 120.0), ("BBB", "S&P 500", 20, 10, 180.0), ("EEE", "Stocks", 7, 0, 0))
    assets = read_assets(grid)
    assert [(a.asset, a.klass, a.quantity, a.price, a.value, a.invested, a.status) for a in assets] == [
        ("AAA", "Crypto", 2, 50, 100, 120.0, "ok"),
        ("BBB", "S&P 500", 10, 20, 200, 180.0, "ok"),
    ]


def test_a_new_asset_added_by_hand_enters_without_code_changes():
    grid = investments(("AAA", "Crypto", 50, 2, 120.0), extra_rows=[["CCC", "new", "Stocks", 4, 3, 12.0, 12, 0, 0]])
    assert [a.asset for a in read_assets(grid)] == ["AAA", "CCC"]


@pytest.mark.parametrize("price", ["", "no quote", None])
def test_an_asset_without_price_is_no_price_with_an_empty_value(price):
    (ddd,) = read_assets(investments(("DDD", "Stocks", price, 5, 40.0)))
    assert ddd.status == "no price"
    assert ddd.value is None and ddd.price is None


@pytest.mark.parametrize("price", ["#N/A", "#REF!", "Loading..."])
def test_a_price_that_is_an_error_is_still_loading(price):
    (aaa,) = read_assets(investments(("AAA", "Crypto", price, 2, 120.0)))
    assert aaa.status == "loading"


def test_a_price_typed_by_hand_is_a_manual_price():
    (arg,) = read_assets(investments(("ARG", "Stocks", 3.5, 4, 14.0, 3.5)))
    assert arg.status == "manual price" and arg.value == 14


def test_a_manual_price_the_formula_does_not_use_is_not_reported_as_manual():
    (aaa,) = read_assets(investments(("AAA", "Crypto", 50, 2, 120.0, 49)))
    assert aaa.status == "ok"


def test_a_renamed_header_is_named_in_the_error():
    grid = [[c.replace("asset class", "type") for c in row] if row and row[0] == "asset" else row
            for row in investments(("AAA", "Crypto", 50, 2, 120.0))]
    with pytest.raises(MissingLabel, match="'asset class'"):
        read_assets(grid)


def test_no_asset_block_is_an_error():
    with pytest.raises(MissingLabel, match="asset"):
        read_assets([["portfolio"], ["value (USD)", 10]])


# --- where the day's block goes ---

def test_the_first_block_starts_on_the_first_data_row():
    writes = asset_block_writes([], DAY, [["a"], ["b"]])
    assert writes == {f"B{FIRST}:I{FIRST + 1}": [["a"], ["b"]]}


def test_a_new_day_goes_below_the_other_days():
    dates = [[to_serial(YESTERDAY)]] * 3
    assert asset_block_writes(dates, DAY, [["a"]]) == {f"B{FIRST + 3}:I{FIRST + 3}": [["a"]]}


def test_a_second_run_replaces_the_day_and_clears_what_is_left():
    dates = [[to_serial(YESTERDAY)], [to_serial(DAY)], [to_serial(DAY)]]
    assert asset_block_writes(dates, DAY, [["a"]]) == {f"B{FIRST + 1}:I{FIRST + 2}": [["a"], [""] * 8]}


def test_rows_of_the_day_out_of_place_are_cleared():
    dates = [[to_serial(DAY)], [to_serial(YESTERDAY)]]
    writes = asset_block_writes(dates, DAY, [["a"]])
    assert writes == {f"B{FIRST}:I{FIRST}": [[""] * 8], f"B{FIRST + 2}:I{FIRST + 2}": [["a"]]}


def test_a_full_asset_history_is_an_error_not_an_overwrite():
    used = config.ASSET_HISTORY_LAST_ROW - FIRST          # one free row left
    dates = [[to_serial(YESTERDAY)]] * used
    assert asset_block_writes(dates, DAY, [["a"]]) == {
        f"B{config.ASSET_HISTORY_LAST_ROW}:I{config.ASSET_HISTORY_LAST_ROW}": [["a"]]}
    with pytest.raises(HistoryFull, match=str(config.ASSET_HISTORY_LAST_ROW)):
        asset_block_writes(dates, DAY, [["a"], ["b"]])


# --- the whole snapshot ---

TWO = investments(("AAA", "Crypto", 50, 2, 120.0), ("BBB", "S&P 500", 20, 10, 180.0))
RATES = DollarRates(mep=1480.0, ccl=1510.0, crypto=1500.0)


def test_the_snapshot_saves_the_totals_and_one_row_per_asset_that_add_up():
    gateway = gateway_for(TWO, 300)
    saved = take_snapshot(gateway, DAY, RATES)
    assert history_row(gateway) == [to_serial(DAY), 300, 250.0, 450000, 1500, 1480.0, 1510.0, 1500.0, ""]
    rows = day_rows(gateway)
    assert [row[:3] for row in rows] == [[to_serial(DAY), "AAA", "Crypto"], [to_serial(DAY), "BBB", "S&P 500"]]
    assert sum(row[5] for row in rows) == 300
    assert saved.unpriced == 0 and saved.mismatch is False


def test_the_tab_is_created_with_headers_and_formats_on_every_run():
    gateway = gateway_for(TWO, 300)
    take_snapshot(gateway, DAY, RATES)
    sheet = gateway.sheets[config.ASSET_SHEET]
    assert gateway.created == [config.ASSET_SHEET]
    assert sheet["B5:I5"] == [config.ASSET_HISTORY_HEADERS]
    assert gateway.formats[config.ASSET_SHEET] == config.ASSET_FORMATS
    assert gateway.sheets[config.SNAPSHOT_SHEET]["G5:J5"] == [config.HISTORY_EXTRA_HEADERS]
    assert gateway.formats[config.SNAPSHOT_SHEET] == config.HISTORY_EXTRA_FORMATS


def test_a_second_run_after_selling_everything_of_one_asset_leaves_one_row():
    first = gateway_for(TWO, 300)
    take_snapshot(first, DAY, RATES)
    sold = investments(("AAA", "Crypto", 50, 2, 120.0), ("BBB", "S&P 500", 20, 0, 0))
    second = gateway_for(sold, 100, asset_dates=[to_serial(DAY), to_serial(DAY)])
    take_snapshot(second, DAY, RATES)
    assert second.sheets[config.ASSET_SHEET][f"B{FIRST}:I{FIRST + 1}"][1] == [""] * 8
    assert [row[1] for row in day_rows(second)] == ["AAA"]


def test_an_asset_without_price_is_saved_and_named_in_the_history():
    grid = investments(("AAA", "Crypto", 50, 2, 120.0), ("DDD", "Stocks", "", 5, 40.0))
    gateway = gateway_for(grid, 100)
    saved = take_snapshot(gateway, DAY, RATES)
    assert saved.unpriced == 1
    assert history_row(gateway)[-1] == "DDD"
    ddd = day_rows(gateway)[1]
    assert ddd[1] == "DDD" and ddd[4:6] == ["", ""] and ddd[7] == "no price"


def test_a_price_still_loading_saves_nothing_so_it_can_retry():
    grid = investments(("AAA", "Crypto", "#N/A", 2, 120.0), ("BBB", "S&P 500", 20, 10, 180.0))
    gateway = gateway_for(grid, 200)
    assert take_snapshot(gateway, DAY, RATES) is None
    assert config.SNAPSHOT_SHEET not in gateway.sheets
    assert gateway.sheets.get(config.ASSET_SHEET) == {}


def test_without_dollar_rates_the_snapshot_is_saved_with_those_cells_empty():
    gateway = gateway_for(TWO, 300)
    take_snapshot(gateway, DAY, None)
    assert history_row(gateway)[5:8] == ["", "", ""]


def test_assets_that_do_not_add_up_to_the_total_are_flagged_but_saved():
    gateway = gateway_for(TWO, 300.02)
    saved = take_snapshot(gateway, DAY, RATES)
    assert saved.mismatch is True
    assert len(day_rows(gateway)) == 2


def test_a_cent_of_rounding_is_not_a_mismatch():
    gateway = gateway_for(TWO, 300.01)
    assert take_snapshot(gateway, DAY, RATES).mismatch is False
