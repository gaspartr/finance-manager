"""The real gateway over a fake connection: what it sends, and what it does when Google fails. No internet."""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

gspread = pytest.importorskip("gspread")
import requests  # noqa: E402 - comes with gspread

from finance import sheets  # noqa: E402

META = {"spreadsheetId": "x", "properties": {"title": "made up"},
        "sheets": [{"properties": {"sheetId": 7, "title": "tab", "index": 0, "sheetType": "GRID",
                                   "gridProperties": {"rowCount": 50, "columnCount": 20}}}]}


class Session:
    """Answers each request with the next planned failure, if any is left for it; otherwise with a 200."""

    def __init__(self):
        self.sent, self.failures = [], []

    def request(self, method, url, json=None, params=None, timeout=None, **_):
        self.sent.append(SimpleNamespace(method=method, url=url, json=json, params=params, timeout=timeout))
        problem = self.failures.pop(0) if self.failures else None
        if isinstance(problem, Exception):
            raise problem
        return answer(problem or 200, self.body(url))

    @staticmethod
    def body(url):
        if "values:batchGet" in url:
            return {"valueRanges": [{"values": [[1]]}, {}]}
        return META if url.endswith("/x") else {}


def answer(code, body):
    response = requests.Response()
    response.status_code = code
    response._content = json.dumps(
        body if code == 200 else {"error": {"code": code, "message": "made up", "status": "X"}}).encode()
    return response


@pytest.fixture
def google(monkeypatch):
    session, waits = Session(), []
    monkeypatch.setattr(gspread, "service_account_from_dict", lambda info, scopes, http_client:
                        gspread.Client(auth=None, session=session, http_client=http_client))
    monkeypatch.setattr(sheets.time, "sleep", waits.append)
    gateway = sheets.GspreadGateway("x", {})
    session.sent.clear()
    return SimpleNamespace(gateway=gateway, session=session, waits=waits)


def test_reads_everything_in_one_request_with_a_timeout(google):
    assert google.gateway.read(["'tab'!A1", "'tab'!B1"]) == [[[1]], []]
    [sent] = google.session.sent
    assert sent.timeout == 30
    assert sent.params["valueRenderOption"] == "UNFORMATTED_VALUE"


def test_writes_every_block_in_one_request_filled_with_blanks(google):
    google.gateway.write_blocks("tab", {"B4": [["hi"]], "B6:C8": [["a", 1], ["b"]]})
    [sent] = google.session.sent
    assert sent.url.endswith("values:batchUpdate")
    assert sent.json["valueInputOption"] == "RAW"
    assert sent.json["data"] == [
        {"range": "'tab'!B4", "values": [["hi"]]},
        {"range": "'tab'!B6:C8", "values": [["a", 1], ["b", ""], ["", ""]]},    # blanks erase the old rows
    ]


def test_a_block_that_does_not_fit_is_an_error(google):
    with pytest.raises(ValueError):
        google.gateway.write_blocks("tab", {"B6:C7": [["a"], ["b"], ["c"]]})
    with pytest.raises(ValueError):
        google.gateway.write_blocks("tab", {"B6:C7": [["a", 1, 2]]})
    assert google.session.sent == []


def test_write_row(google):
    google.gateway.write_row("tab", 9, "B", [1, 2, ""])
    [sent] = google.session.sent
    assert sent.json["data"] == [{"range": "'tab'!B9:D9", "values": [[1, 2, ""]]}]


def test_number_formats(google):
    google.gateway.set_number_formats("tab", [("C8", "NUMBER", "0")])
    body = google.session.sent[-1].json["requests"][0]["repeatCell"]
    assert body["cell"]["userEnteredFormat"]["numberFormat"] == {"type": "NUMBER", "pattern": "0"}


@pytest.mark.parametrize("problem", [503, 429, 500, requests.ConnectionError("cut"), requests.Timeout("slow")])
def test_a_passing_failure_is_tried_again(google, problem):
    google.session.failures = [problem, problem]
    google.gateway.write_row("tab", 9, "B", [1])
    assert google.waits == [2, 8]
    assert len({json.dumps(s.json) for s in google.session.sent}) == 1    # the same cells each time


def test_it_gives_up_after_three_retries(google):
    google.session.failures = [503] * 10
    with pytest.raises(gspread.exceptions.APIError):
        google.gateway.read(["A1"])
    assert google.waits == [2, 8, 20] and len(google.session.sent) == 4


@pytest.mark.parametrize("code", [400, 403, 404])
def test_a_permanent_error_is_not_tried_again(google, code):
    google.session.failures = [code]
    with pytest.raises(gspread.exceptions.APIError):
        google.gateway.read(["A1"])
    assert google.waits == []
