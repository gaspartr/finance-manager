"""The only module that talks to Google Sheets.

Everything else works with plain Python lists, so it can be tested without
internet. The tests replace `GspreadGateway` with a fake that has the same
methods (see tests/test_snapshot.py).
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from typing import Any, Protocol

Grid = list[list[Any]]  # rows of cells, as Google Sheets returns them


class SheetsGateway(Protocol):
    """What the rest of the code needs from a spreadsheet: read ranges, write cells, set number formats."""

    def ensure_sheet(self, title: str, rows: int, cols: int) -> None:
        """Create the tab `title` with that many rows and columns, unless it already exists."""
        ...

    def read(self, ranges: list[str]) -> list[Grid]:
        """Return one grid per range, in the same order. Dates come as serial numbers."""
        ...

    def write_row(self, sheet: str, row: int, first_col: str, values: list[Any]) -> None:
        """Write `values` into `sheet`, starting at column `first_col` of `row`."""
        ...

    def write_blocks(self, sheet: str, blocks: dict[str, Grid]) -> None:
        """Replace whole ranges of `sheet`, all or none: {"B6:C30": rows}. Cells the rows don't reach are emptied."""
        ...

    def set_number_formats(self, sheet: str, formats: list[tuple[str, str, str]]) -> None:
        """Give each range of `sheet` a number format: (range, type, pattern), e.g. ("C8", "NUMBER", "0")."""
        ...


TIMEOUT_SECONDS = 30
RETRY_WAITS = (2, 8, 20)  # seconds before each retry
PASSING_ERRORS = {408, 429, 500, 502, 503, 504}


def with_retries(send: Callable[[], Any]) -> Any:
    """Call `send`; if Google is busy or the connection drops, wait and call it again.

    Repeating is safe because every write goes to fixed cells: twice leaves the same as once.
    (gspread has its own BackOffHTTPClient, but it says it isn't ready for production
    and doesn't retry a dropped connection.)
    """
    from google.auth.exceptions import TransportError
    from requests import ConnectionError, Timeout

    for wait in (*RETRY_WAITS, None):
        try:
            return send()
        except Exception as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            passing = status in PASSING_ERRORS or isinstance(exc, (ConnectionError, Timeout, TransportError))
            if wait is None or not passing:
                raise
        time.sleep(wait)


class GspreadGateway:
    """Real implementation, on top of the gspread library and a service account."""

    def __init__(self, spreadsheet_id: str, service_account_info: dict[str, Any]) -> None:
        import gspread  # imported here so the tests don't need it installed

        class PatientClient(gspread.HTTPClient):
            """gspread's connection, with a timeout and retries on every request."""

            def __init__(self, *args: Any, **kwargs: Any) -> None:
                super().__init__(*args, **kwargs)
                self.set_timeout(TIMEOUT_SECONDS)

            def request(self, *args: Any, **kwargs: Any) -> Any:
                send = super().request
                return with_retries(lambda: send(*args, **kwargs))

        client = gspread.service_account_from_dict(
            service_account_info,
            scopes=["https://www.googleapis.com/auth/spreadsheets"],  # sheets only, no Drive
            http_client=PatientClient,
        )
        self._book = client.open_by_key(spreadsheet_id)

    def ensure_sheet(self, title: str, rows: int, cols: int) -> None:
        # Idempotent: an existing tab (and whatever Gaspo did to it) is left alone.
        if title not in {sheet.title for sheet in self._book.worksheets()}:
            self._book.add_worksheet(title=title, rows=rows, cols=cols)

    def read(self, ranges: list[str]) -> list[Grid]:
        # One request for every range. UNFORMATTED_VALUE gives numbers instead of
        # "US$ 1,234.56", and SERIAL_NUMBER gives dates as numbers (days since 1899-12-30).
        answer = self._book.values_batch_get(
            ranges,
            params={"valueRenderOption": "UNFORMATTED_VALUE", "dateTimeRenderOption": "SERIAL_NUMBER"},
        )
        return [block.get("values", []) for block in answer.get("valueRanges", [])]

    def write_row(self, sheet: str, row: int, first_col: str, values: list[Any]) -> None:
        last_col = _column_letters(_column_number(first_col) + len(values) - 1)
        self.write_blocks(sheet, {f"{first_col}{row}:{last_col}{row}": [values]})

    def write_blocks(self, sheet: str, blocks: dict[str, Grid]) -> None:
        # One request, and Google applies all of it or nothing. RAW: store exactly these numbers
        # (a date goes in as its serial number and the cell's format shows it as dd/mm/yyyy).
        self._book.values_batch_update({
            "valueInputOption": "RAW",
            "data": [{"range": f"'{sheet}'!{cells}", "values": fill(cells, rows)} for cells, rows in blocks.items()],
        })

    def set_number_formats(self, sheet: str, formats: list[tuple[str, str, str]]) -> None:
        # One request for every range. Only the number format changes; colors and fonts stay.
        self._book.worksheet(sheet).batch_format([
            {"range": cells, "format": {"numberFormat": {"type": kind, "pattern": pattern}}}
            for cells, kind, pattern in formats
        ])


def fill(cells: str, rows: Grid) -> Grid:
    """`rows` completed with blanks to the full size of `cells` ("B6:C30"). Too big is an error, not a spill."""
    corners = re.findall(r"([A-Z]+)(\d+)", cells)
    (left, top), (right, bottom) = corners[0], corners[-1]
    width = _column_number(right) - _column_number(left) + 1
    height = int(bottom) - int(top) + 1
    if len(rows) > height or any(len(row) > width for row in rows):
        raise ValueError(f"the block doesn't fit in {cells}")
    return [list(row) + [""] * (width - len(row)) for row in [*rows, *[[]] * (height - len(rows))]]


def _column_letters(number: int) -> str:
    """1 -> 'A', 27 -> 'AA': the opposite of `_column_number`."""
    letters = ""
    while number:
        number, rest = divmod(number - 1, 26)
        letters = chr(ord("A") + rest) + letters
    return letters


def _column_number(letters: str) -> int:
    """'A' -> 1, 'B' -> 2, ..., 'AA' -> 27."""
    number = 0
    for char in letters.upper():
        number = number * 26 + (ord(char) - ord("A") + 1)
    return number
