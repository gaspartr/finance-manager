"""The only module that talks to Google Sheets.

Everything else works with plain Python lists, so it can be tested without
internet. The tests replace `GspreadGateway` with a fake that has the same
methods (see tests/test_snapshot.py).
"""

from __future__ import annotations

from typing import Any, Protocol

Grid = list[list[Any]]  # rows of cells, as Google Sheets returns them


class SheetsGateway(Protocol):
    """What the rest of the code needs from a spreadsheet: read ranges, write and clear cells, set number formats."""

    def read(self, ranges: list[str]) -> list[Grid]:
        """Return one grid per range, in the same order. Dates come as serial numbers."""
        ...

    def write_row(self, sheet: str, row: int, first_col: str, values: list[Any]) -> None:
        """Write `values` into `sheet`, starting at column `first_col` of `row`."""
        ...

    def write_block(self, sheet: str, top_left: str, rows: Grid) -> None:
        """Write a block of rows into `sheet`, with its top-left corner at `top_left` (e.g. "E6")."""
        ...

    def clear(self, ranges: list[str]) -> None:
        """Empty these ranges (values only; the formatting stays)."""
        ...

    def set_number_formats(self, sheet: str, formats: list[tuple[str, str, str]]) -> None:
        """Give each range of `sheet` a number format: (range, type, pattern), e.g. ("C8", "NUMBER", "0")."""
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
        self.write_block(sheet, f"{first_col}{row}", [values])

    def write_block(self, sheet: str, top_left: str, rows: Grid) -> None:
        from gspread.utils import ValueInputOption, rowcol_to_a1

        if not rows:
            return
        width = max(len(row) for row in rows)
        padded = [list(row) + [""] * (width - len(row)) for row in rows]  # the API wants a rectangle
        letters = "".join(char for char in top_left if char.isalpha())
        first_row = int(top_left[len(letters):])
        bottom_right = rowcol_to_a1(first_row + len(rows) - 1, _column_number(letters) + width - 1)
        # RAW: store exactly these numbers (a date goes in as its serial number and
        # the cell's date format shows it as dd/mm/yyyy).
        self._book.worksheet(sheet).update(
            padded, range_name=f"{top_left}:{bottom_right}", value_input_option=ValueInputOption.raw
        )

    def clear(self, ranges: list[str]) -> None:
        self._book.values_batch_clear(body={"ranges": ranges})

    def set_number_formats(self, sheet: str, formats: list[tuple[str, str, str]]) -> None:
        # One request for every range. Only the number format changes; colors and fonts stay.
        self._book.worksheet(sheet).batch_format([
            {"range": cells, "format": {"numberFormat": {"type": kind, "pattern": pattern}}}
            for cells, kind, pattern in formats
        ])


def _column_number(letters: str) -> int:
    """'A' -> 1, 'B' -> 2, ..., 'AA' -> 27."""
    number = 0
    for char in letters.upper():
        number = number * 26 + (ord(char) - ord("A") + 1)
    return number
