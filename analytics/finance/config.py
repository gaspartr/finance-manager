"""Where things live in gestor, and the settings that come from the environment.

Secrets (the service account key) are never written in the code: GitHub Actions
passes them as environment variables. Locally you can export the same variables.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from typing import Any

# --- Layout of gestor. If a block moves in the spreadsheet, change it here. ---
SNAPSHOT_SHEET = "📸 portfolio history"
FIRST_DATA_ROW = 6                       # row 5 holds the column headers
TOTALS_RANGE = "'💼 investments'!J6:K11"  # label / value pairs: value (USD), net invested (USD)...
FX_RANGE = "'📊 dashboard'!I8"            # BNA exchange rate (ARS per USD)
HISTORY_LAST_ROW = 2000                  # one row a day: full in 2032. Then raise it here and add rows to the tab
HISTORY_RANGE = f"'{SNAPSHOT_SHEET}'!B{FIRST_DATA_ROW}:D{HISTORY_LAST_ROW}"  # date | value (USD) | net invested (USD)
CLASSES_RANGE = "'💼 investments'!B6:D12"       # asset class | target | value (USD), until "total"
CONTRIBUTION_RANGE = "'📊 dashboard'!I11"         # monthly investment contribution (USD)
# Columns G:J of the history: the day's dollar rates (dolarapi.com, sell) and the assets left without a price.
HISTORY_EXTRA_HEADERS = ["MEP (ARS per USD)", "CCL (ARS per USD)", "crypto dollar (ARS per USD)", "unpriced assets"]
HISTORY_EXTRA_FORMATS = [(f"G{FIRST_DATA_ROW}:I{HISTORY_LAST_ROW}", "NUMBER", "#,##0.00")]

# --- The asset block of investments, found by its header row (the one starting with "asset"). ---
# Read wide and tall on purpose: Gaspo adds rows by hand. The block ends at its "total" row.
ASSETS_RANGE = "'💼 investments'!B1:Q200"
ASSET_LABELS = {  # what the code calls each column -> its header in gestor
    "asset": "asset",
    "class": "asset class",
    "price": "price (USD)",
    "quantity": "quantity",
    "invested": "invested (USD)",
    "value": "value (USD)",
}
MANUAL_PRICE_LABEL = "manual price (USD)"  # optional column: a price typed by hand, for assets without a ticker

# --- The asset history tab, written by Python: one row per asset per snapshot (long format). ---
ASSET_SHEET = "📸 asset history"
ASSET_HISTORY_LAST_ROW = 20000           # about 15 assets a day: full in 2030. Then raise it here (the tab grows itself only when created)
ASSET_HISTORY_DATES = f"'{ASSET_SHEET}'!B{FIRST_DATA_ROW}:B{ASSET_HISTORY_LAST_ROW}"
ASSET_HISTORY_HEADERS = ["date", "asset", "class", "quantity", "price (USD)", "value (USD)",
                         "net invested (USD)", "status"]   # B:I
ASSET_HISTORY_INTRO = [
    ["asset history"],
    ["One row per asset with a quantity other than 0, for every snapshot (written by Python, "
     "finance snapshot). A second run on the same day replaces that day's rows. "
     "To fix a bad night, see docs/fixing-the-history.md in the repository."],
]
ASSET_FORMATS = [
    (f"B{FIRST_DATA_ROW}:B{ASSET_HISTORY_LAST_ROW}", "DATE", "dd/mm/yyyy"),
    (f"E{FIRST_DATA_ROW}:E{ASSET_HISTORY_LAST_ROW}", "NUMBER", "#,##0.########"),
    (f"F{FIRST_DATA_ROW}:F{ASSET_HISTORY_LAST_ROW}", "CURRENCY", "\"US$ \"#,##0.0000"),
    (f"G{FIRST_DATA_ROW}:H{ASSET_HISTORY_LAST_ROW}", "CURRENCY", "\"US$ \"#,##0.00;\"-US$ \"#,##0.00"),
]

# --- The tab Python writes (portfolio analytics). Its number formats expect this layout. ---
ANALYTICS_SHEET = "🧮 portfolio analytics"
# Each block is written whole, blanks included, so old rows disappear without clearing first.
UPDATED_CELL = "B4"            # "updated dd/mm/yyyy"
SUMMARY_CELLS = "B6:C30"       # label | value, one metric per row; from B18, notes about nights to check
MONTHLY_CELLS = "E6:J400"      # one row per month
REBALANCE_CELLS = "L6:Q30"     # one row per asset class
# Number formats, re-applied on every run: writing text into a number cell (e.g. "after 1 year
# of data") wipes its format, so the cell would show 0.12 instead of +12.0 % once a number comes back.
USD = "\"US$ \"#,##0.00;\"-US$ \"#,##0.00"
CHANGE = "+0.0%;-0.0%;0.0%"
ANALYTICS_FORMATS = [  # (range, Sheets number format type, pattern)
    ("C6:C7", "DATE", "dd/mm/yyyy"),      # as of, tracking since
    ("C8", "NUMBER", "0"),                 # days tracked
    ("C9:C11", "CURRENCY", USD),           # value, new money, market result
    ("C12:C16", "PERCENT", CHANGE),        # returns and drawdown
    ("E6:E400", "DATE", "mmm yyyy"),       # month
    ("F6:I400", "CURRENCY", USD),          # start, new money, market result, end
    ("J6:J400", "PERCENT", CHANGE),        # month's return
    ("M6:N30", "PERCENT", "0.0%"),         # target, weight now
    ("O6:O30", "CURRENCY", "\"US$ \"#,##0.00"),  # over target now
    ("P6:P30", "NUMBER", "0"),             # months to target
    ("Q6:Q30", "PERCENT", "0.0%"),         # weight in 12 months
]
# "5/25 rule": on target within 5 percentage points or 25 % of the target, whichever is smaller.
REBALANCE_BAND_ABSOLUTE = 0.05
REBALANCE_BAND_RELATIVE = 0.25

# --- Nights that look wrong (return between two snapshots, new money already taken out) ---
BIG_MOVE = 0.10          # counted, but mentioned: since 1957 the S&P 500 fell this much in a day only in 1987 and 2020
BIG_MOVE_NOTE_DAYS = 30  # how long it stays mentioned
IMPOSSIBLE_MOVE = 0.50   # left out of the returns: almost surely a typing mistake...
IMPOSSIBLE_MOVE_DAYS = 7  # ...unless many days went by between the two snapshots

# gestor's own time zone: "today" means today in Buenos Aires, not on the server.
TIMEZONE = "America/Argentina/Buenos_Aires"


@dataclass(frozen=True)
class Settings:
    """Everything the scripts need to reach gestor."""

    spreadsheet_id: str
    service_account_info: dict[str, Any]


def load_settings(env: dict[str, str] | None = None) -> Settings:
    """Read the settings from environment variables.

    `env` exists only so tests can pass a fake environment; normally it is
    `os.environ`.
    """
    env = os.environ if env is None else env
    spreadsheet_id = env.get("GESTOR_SPREADSHEET_ID", "").strip()
    raw_key = env.get("GOOGLE_SERVICE_ACCOUNT_JSON", "").strip()

    missing = [name for name, value in (("GESTOR_SPREADSHEET_ID", spreadsheet_id),
                                        ("GOOGLE_SERVICE_ACCOUNT_JSON", raw_key)) if not value]
    if missing:
        raise RuntimeError("Missing environment variables: " + ", ".join(missing))

    try:
        info = json.loads(raw_key)
    except json.JSONDecodeError as exc:  # never print the key itself
        raise RuntimeError("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON") from exc

    return Settings(spreadsheet_id=spreadsheet_id, service_account_info=info)
