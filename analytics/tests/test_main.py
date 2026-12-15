"""The command line: what ends in red, and that the public logs never show values. Made-up data."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from finance import __main__ as cli
from finance import config
from finance.dollar_rates import DollarRates

READY = [["value (USD)", 1500.25], ["net invested (USD)", 1400.0]]
HEADER = ["asset", "name", "asset class", "price (USD)", "quantity", "invested (USD)", "value (USD)"]
NO_ASSETS = [HEADER, ["total"]]
# DDD is a made-up ticker: the log must count it, never name it
ONE_UNPRICED = [HEADER, ["AAA", "x", "Crypto", 50, 2, 100, 100], ["DDD", "x", "Stocks", "", 5, 40, 0], ["total"]]
LOADING = [["value (USD)", "#N/A"], ["net invested (USD)", 1400.0]]
SECRET = "SHEET-ID-777 amount 98765.43"


class FakeGateway:
    """Answers each read with the next set of totals (the last one repeats) and records writes."""

    def __init__(self, *totals) -> None:
        self.totals, self.reads, self.writes = list(totals), 0, []
        self.history, self.blocks, self.assets = [], {}, NO_ASSETS

    def ensure_sheet(self, title, rows, cols):
        pass

    def read(self, ranges):
        answer = self.totals[min(self.reads, len(self.totals) - 1)]
        self.reads += 1
        if isinstance(answer, Exception):
            raise answer
        known = {config.TOTALS_RANGE: answer, config.HISTORY_RANGE: self.history, config.ASSETS_RANGE: self.assets}
        return [known.get(r, []) for r in ranges]

    def write_row(self, sheet, row, first_col, values):
        self.writes.append(values)

    def write_blocks(self, sheet, blocks):
        self.blocks = blocks
        if sheet == config.SNAPSHOT_SHEET:
            self.writes += [rows[0] for cells, rows in blocks.items() if cells.startswith("B")]

    def set_number_formats(self, sheet, formats):
        pass


@pytest.fixture
def run(monkeypatch):
    """run(gateway) -> (exit code, waits): the snapshot command without Google, dolarapi.com or waiting."""
    def _run(gateway, command="snapshot", rates=DollarRates(1480.0, 1510.0, 1500.0)):
        waits: list[float] = []
        monkeypatch.setattr(cli, "fetch_dollar_rates", lambda: rates)
        monkeypatch.setattr(cli.config, "load_settings", lambda: SimpleNamespace(spreadsheet_id="x", service_account_info={}))
        monkeypatch.setattr(cli, "GspreadGateway", lambda *_: gateway)
        monkeypatch.setattr(cli.time, "sleep", waits.append)
        return cli.main([command]), waits
    return _run


def test_prices_ready_saves_once_and_is_green(run):
    gateway = FakeGateway(READY)
    assert run(gateway) == (0, [])
    assert len(gateway.writes) == 1


def test_prices_that_load_on_the_second_try_are_saved(run):
    gateway = FakeGateway(LOADING, READY)
    assert run(gateway) == (0, [60])
    assert len(gateway.writes) == 1


def test_prices_that_never_load_end_in_red_after_three_retries(run, capsys):
    gateway = FakeGateway(LOADING)
    assert run(gateway) == (1, [60, 60, 60])
    assert gateway.reads == 4 and gateway.writes == []
    assert "nothing was saved" in capsys.readouterr().err


@pytest.mark.parametrize("label", ["value (USD)", "net invested (USD)"])
def test_a_renamed_label_ends_in_red_at_once_and_is_named(run, capsys, label):
    gateway = FakeGateway([row for row in READY if row[0] != label])
    assert run(gateway) == (1, [])
    assert gateway.writes == []
    assert f"'{label}'" in capsys.readouterr().err


def test_an_unexpected_error_shows_only_its_type(run, capsys):
    assert run(FakeGateway(ValueError(SECRET))) == (1, [])
    out = capsys.readouterr()
    assert "ValueError" in out.err
    assert "777" not in out.out + out.err and "Traceback" not in out.err


def test_a_google_error_also_shows_its_http_code(run, capsys):
    error = RuntimeError(SECRET)
    error.response = SimpleNamespace(status_code=503)
    assert run(FakeGateway(error)) == (1, [])
    err = capsys.readouterr().err
    assert "HTTP 503" in err and "777" not in err


def test_analytics_errors_are_filtered_too(run, capsys):
    assert run(FakeGateway(KeyError(SECRET)), "analytics")[0] == 1
    assert "777" not in capsys.readouterr().err


def test_a_failure_while_connecting_is_filtered(run, monkeypatch, capsys):
    run(FakeGateway(READY))
    def broken(*_):
        raise PermissionError(SECRET)
    monkeypatch.setattr(cli, "GspreadGateway", broken)
    assert cli.main(["snapshot"]) == 1
    assert "777" not in capsys.readouterr().err


ZERO = [["value (USD)", 0], ["net invested (USD)", 1400.0]]


def test_a_zero_waits_like_a_missing_price_and_then_ends_in_red(run, capsys):
    gateway = FakeGateway(ZERO)
    assert run(gateway) == (1, [60, 60, 60])
    assert gateway.writes == []
    assert "nothing was saved" in capsys.readouterr().err


def test_a_zero_that_recovers_is_saved(run):
    gateway = FakeGateway(ZERO, READY)
    assert run(gateway) == (0, [60])
    assert len(gateway.writes) == 1


def test_a_big_move_is_mentioned_without_numbers(run, capsys):
    gateway = FakeGateway(READY)
    gateway.history = [[46000, 3000.0, 1400.0]]
    assert run(gateway)[0] == 0
    out = capsys.readouterr().out
    assert "Check" in out and "3000" not in out and "1500" not in out and "%" not in out


def test_analytics_runs_from_the_command_line(run, capsys):
    gateway = FakeGateway(READY)
    gateway.history = [[46000, 1000.0, 1000.0], [46001, 1010.0, 1000.0]]
    assert run(gateway, "analytics")[0] == 0
    assert gateway.blocks and "2 snapshots" in capsys.readouterr().out


def test_bad_settings_end_with_code_2(monkeypatch, capsys):
    def missing():
        raise RuntimeError("Missing environment variables: X")
    monkeypatch.setattr(cli.config, "load_settings", missing)
    assert cli.main(["snapshot"]) == 2
    assert "Missing" in capsys.readouterr().err


def test_an_asset_without_price_is_counted_in_the_log_but_not_named(run, capsys):
    gateway = FakeGateway(READY)
    gateway.assets = ONE_UNPRICED
    assert run(gateway) == (0, [])
    out = capsys.readouterr().out
    assert "1 asset without price." in out
    assert "DDD" not in out and "40" not in out


def test_dolarapi_down_still_saves_and_ends_green_with_a_warning(run, capsys):
    gateway = FakeGateway(READY)
    assert run(gateway, rates=None) == (0, [])
    assert len(gateway.writes) == 1 and gateway.writes[0][5:8] == ["", "", ""]
    assert "dolarapi.com didn't answer" in capsys.readouterr().out


def test_assets_that_do_not_add_up_are_a_warning_without_amounts(run, capsys):
    gateway = FakeGateway(READY)          # total 1500.25, but the only asset is worth 100
    gateway.assets = [HEADER, ["AAA", "x", "Crypto", 50, 2, 100, 100], ["total"]]
    assert run(gateway) == (0, [])
    out = capsys.readouterr().out
    assert "don't add up" in out and "1500" not in out and "100" not in out


def test_a_price_loading_in_the_asset_block_retries(run):
    gateway = FakeGateway(READY)
    gateway.assets = [HEADER, ["AAA", "x", "Crypto", "#N/A", 2, 100, 0], ["total"]]
    assert run(gateway) == (1, [60, 60, 60])
    assert gateway.writes == []
