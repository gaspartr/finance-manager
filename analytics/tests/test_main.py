"""The command line: what ends in red, and that the public logs never show values. Made-up data."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from finance import __main__ as cli
from finance import config

READY = [["value (USD)", 1500.25], ["net invested (USD)", 1400.0]]
LOADING = [["value (USD)", "#N/A"], ["net invested (USD)", 1400.0]]
SECRET = "SHEET-ID-777 amount 98765.43"


class FakeGateway:
    """Answers each read with the next set of totals (the last one repeats) and records writes."""

    def __init__(self, *totals) -> None:
        self.totals, self.reads, self.writes = list(totals), 0, []

    def read(self, ranges):
        answer = self.totals[min(self.reads, len(self.totals) - 1)]
        self.reads += 1
        if isinstance(answer, Exception):
            raise answer
        return [answer if r == config.TOTALS_RANGE else [] for r in ranges]

    def write_row(self, sheet, row, first_col, values):
        self.writes.append(values)


@pytest.fixture
def run(monkeypatch):
    """run(gateway) -> (exit code, waits): the snapshot command without Google and without waiting."""
    def _run(gateway, command="snapshot"):
        waits: list[float] = []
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
