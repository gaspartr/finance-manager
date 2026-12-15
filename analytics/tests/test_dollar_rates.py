"""Tests for the day's dollar rates (dolarapi.com). A fake opener: no internet. Made-up rates."""

from __future__ import annotations

import io
import json
import socket
import urllib.error

from finance.dollar_rates import DollarRates, fetch_dollar_rates, parse_rates

ANSWER = [
    {"moneda": "USD", "casa": "oficial", "compra": 1000, "venta": 1050},
    {"moneda": "USD", "casa": "bolsa", "compra": 1470, "venta": 1480},
    {"moneda": "USD", "casa": "contadoconliqui", "compra": 1500, "venta": 1510.5},
    {"moneda": "USD", "casa": "cripto", "compra": 1490, "venta": 1500},
]


def opener_returning(payload):
    def opener(request, timeout):
        assert timeout > 0
        return io.BytesIO(json.dumps(payload).encode())
    return opener


def opener_raising(exc):
    def opener(request, timeout):
        raise exc
    return opener


def test_the_sell_rates_of_mep_ccl_and_crypto_are_read():
    assert parse_rates(ANSWER) == DollarRates(mep=1480, ccl=1510.5, crypto=1500)


def test_a_missing_house_or_a_non_number_leaves_only_that_rate_empty():
    answer = [{"casa": "bolsa", "venta": "n/a"}, {"casa": "cripto", "venta": 1500}]
    assert parse_rates(answer) == DollarRates(mep=None, ccl=None, crypto=1500)


def test_fetch_returns_the_rates():
    assert fetch_dollar_rates(opener_returning(ANSWER)) == DollarRates(1480, 1510.5, 1500)


def test_an_error_500_gives_no_rates():
    error = urllib.error.HTTPError("https://dolarapi.com/v1/dolares", 500, "Server Error", {}, None)
    assert fetch_dollar_rates(opener_raising(error)) is None


def test_a_timeout_gives_no_rates():
    assert fetch_dollar_rates(opener_raising(socket.timeout("timed out"))) is None


def test_an_answer_that_is_not_json_gives_no_rates():
    def opener(request, timeout):
        return io.BytesIO(b"<html>maintenance</html>")
    assert fetch_dollar_rates(opener) is None


def test_an_answer_that_is_not_a_list_gives_no_rates():
    assert fetch_dollar_rates(opener_returning({"error": "x"})) is None
