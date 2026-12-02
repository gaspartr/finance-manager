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
HISTORY_DATES_RANGE = f"'{SNAPSHOT_SHEET}'!B{FIRST_DATA_ROW}:B2000"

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
