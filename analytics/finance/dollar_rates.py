"""The day's dollar rates in Argentina (MEP, CCL and crypto, sell side), from dolarapi.com.

dolarapi.com is public and needs no key: GET /v1/dolares returns a list like
    [{"moneda": "USD", "casa": "bolsa", "compra": 1470, "venta": 1480, "fechaActualizacion": "..."}, ...]
"bolsa" is the MEP dollar, "contadoconliqui" the CCL and "cripto" the crypto dollar.

These rates are a nice-to-have: if the site fails, the snapshot is still saved with them empty.
That is why every failure here returns None instead of raising. The standard library is
enough for one GET, so this adds no dependency.
"""

from __future__ import annotations

import json
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

URL = "https://dolarapi.com/v1/dolares"
TIMEOUT_SECONDS = 10
HOUSES = {"mep": "bolsa", "ccl": "contadoconliqui", "crypto": "cripto"}


@dataclass(frozen=True)
class DollarRates:
    """ARS per USD, sell side. None when the site didn't give that one."""

    mep: float | None
    ccl: float | None
    crypto: float | None


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def parse_rates(answer: list[dict[str, Any]]) -> DollarRates:
    """Pick the sell rate of each house we keep from dolarapi's list."""
    sell = {item.get("casa"): _number(item.get("venta")) for item in answer if isinstance(item, dict)}
    return DollarRates(**{name: sell.get(house) for name, house in HOUSES.items()})


def fetch_dollar_rates(opener: Callable[..., Any] = urllib.request.urlopen) -> DollarRates | None:
    """Today's rates, or None if dolarapi.com fails, takes too long or answers something odd.

    `opener` exists only so tests can pass a fake one; normally it is urllib's urlopen.
    """
    request = urllib.request.Request(URL, headers={"User-Agent": "finance-manager", "Accept": "application/json"})
    try:
        # `with` closes the connection even if reading fails (a context manager)
        with opener(request, timeout=TIMEOUT_SECONDS) as answer:
            payload = json.load(answer)
    except (OSError, ValueError):  # HTTPError, URLError and timeouts are OSError; bad JSON is ValueError
        return None
    if not isinstance(payload, list):
        return None
    return parse_rates(payload)
