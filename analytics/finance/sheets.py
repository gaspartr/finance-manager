"""The only module that talks to Google Sheets.

Everything else works with plain Python lists, so it can be tested without
internet. The tests replace `GspreadGateway` with a fake that has the same two
methods (see tests/test_snapshot.py).
"""

from __future__ import annotations

from typing import Any, Protocol

Grid = list[list[Any]]  # rows of cells, as Google Sheets returns them


class SheetsGateway(Protocol):
    """What the rest of the code needs from a spreadsheet: read ranges, write a row."""

    def read(self, ranges: list[str]) -> list[Grid]:
        """Return one grid per range, in the same order. Dates come as serial numbers."""
        ...

    def write_row(self, sheet: str, row: int, first_col: str, values: list[Any]) -> None:
        """Write `values` into `sheet`, starting at column `first_col` of `row`."""
        ...


class GspreadGateway:
    """Real implementation, on top of the gspread library and a service account."""

    def __init__(self, spreadsheet_id: str, service_account_info: dict[str, Any]) -> None:
        import gspread  # imported here so the tests don't need it installed

        client = gspread.service_account_from_dict(
            service_account_info,
            scopes=["https://www.googleapis.com/auth/spreadsheets"],  # sheets only, no Drive
        )
        self._book = client.open_by_key(spreadsheet_id)

    def read(self, ranges: list[str]) -> list[Grid]:
        # One request for every range. UNFORMATTED_VALUE gives numbers instead of
        # "US$ 1,234.56", and SERIAL_NUMBER gives dates as numbers (days since 1899-12-30).
        answer = self._book.values_batch_get(
            ranges,
            params={"valueRenderOption": "UNFORMATTED_VALUE", "dateTimeRenderOption": "SERIAL_NUMBER"},
        )
        return [block.get("values", []) for block in answer.get("valueRanges", [])]

    def write_row(self, sheet: str, row: int, first_col: str, values: list[Any]) -> None:
        from gspread.utils import ValueInputOption, rowcol_to_a1

        start = f"{first_col}{row}"
        last_col = rowcol_to_a1(row, _column_number(first_col) + len(values) - 1)
        # RAW: store exactly these numbers (a date goes in as its serial number and
        # the column's date format shows it as dd/mm/yyyy).
        self._book.worksheet(sheet).update(
            [values], range_name=f"{start}:{last_col}", value_input_option=ValueInputOption.raw
        )


def _column_number(letters: str) -> int:
    """'A' -> 1, 'B' -> 2, ..., 'AA' -> 27."""
    number = 0
    for char in letters.upper():
        number = number * 26 + (ord(char) - ord("A") + 1)
    return number
