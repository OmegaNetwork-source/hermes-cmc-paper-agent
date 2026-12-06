"""Thin CoinMarketCap API client.

Two modes, same endpoints, same JSON envelope:
  * keyed    -> https://pro-api.coinmarketcap.com/<path>            + X-CMC_PRO_API_KEY header
  * keyless  -> https://pro-api.coinmarketcap.com/public-api/<path>  (no header, shared IP rate pool)

Every request/response can be written to an evidence log with the key redacted.
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

BASE = "https://pro-api.coinmarketcap.com"
KEYLESS_PREFIX = "/public-api"
USER_AGENT = "hermes-cmc-paper-agent/0.1 (+#BuildwithCMC)"


class CMCError(RuntimeError):
    def __init__(self, status: int, code: Any, message: str, path: str):
        super().__init__(f"CMC {path} -> HTTP {status} error_code={code}: {message}")
        self.status, self.code, self.message, self.path = status, code, message, path


def _redact(text: str, secret: str | None) -> str:
    if secret:
        text = text.replace(secret, "<REDACTED_CMC_API_KEY>")
    return text


@dataclass
class CMCClient:
    api_key: str | None = None
    evidence_dir: Path | None = None
    timeout: float = 20.0
    max_retries: int = 4
    min_interval: float = 1.1  # be polite to the shared keyless pool
    calls: list[dict] = field(default_factory=list)
    _last_call: float = 0.0

    @classmethod
    def from_env(cls, evidence_dir: str | Path | None = None) -> "CMCClient":
        key = os.environ.get("CMC_API_KEY") or None
        return cls(api_key=key, evidence_dir=Path(evidence_dir) if evidence_dir else None)

    @property
    def mode(self) -> str:
        return "keyed" if self.api_key else "keyless"

    def url_for(self, path: str, params: dict | None = None) -> str:
        path = "/" + path.lstrip("/")
        prefix = "" if self.api_key else KEYLESS_PREFIX
        q = "?" + urllib.parse.urlencode(params) if params else ""
        return f"{BASE}{prefix}{path}{q}"

    def get(self, path: str, **params: Any) -> Any:
        """GET an endpoint and return the `data` member of the CMC envelope."""
        params = {k: v for k, v in params.items() if v is not None}
        url = self.url_for(path, params)
        headers = {"Accept": "application/json", "User-Agent": USER_AGENT}
        if self.api_key:
            headers["X-CMC_PRO_API_KEY"] = self.api_key

        delay = 1.5
        for attempt in range(self.max_retries + 1):
            wait = self.min_interval - (time.monotonic() - self._last_call)
            if wait > 0:
                time.sleep(wait)
            self._last_call = time.monotonic()
            started = datetime.now(timezone.utc)
            t0 = time.monotonic()
            try:
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    status, body = resp.status, resp.read().decode("utf-8")
            except urllib.error.HTTPError as e:
                status, body = e.code, e.read().decode("utf-8", "replace")
            ms = round((time.monotonic() - t0) * 1000)

            try:
                payload = json.loads(body)
            except json.JSONDecodeError:
                payload = {"raw": body[:500]}
            st = payload.get("status", {}) if isinstance(payload, dict) else {}
            # keyless returns error_code as a string ("0"), keyed as an int (0): normalise.
            code = st.get("error_code", 0 if status == 200 else status)
            try:
                code_int = int(code)
            except (TypeError, ValueError):
                code_int = -1
            self._record(path, params, status, ms, started, payload, headers)

            retryable = status == 429 or code_int in (500, 1008, 1011) or status >= 500
            if status == 200 and code_int == 0:
                return payload.get("data")
            if retryable and attempt < self.max_retries:
                time.sleep(delay)
                delay *= 2
                continue
            raise CMCError(status, code, st.get("error_message") or str(payload)[:200], path)
        raise CMCError(0, -1, "exhausted retries", path)

    def _record(self, path, params, status, ms, started, payload, headers) -> None:
        entry = {
            "ts_utc": started.isoformat(timespec="seconds"),
            "mode": self.mode,
            "method": "GET",
            "url": self.url_for(path, params),
            "endpoint": "/" + path.lstrip("/"),
            "params": params,
            "request_headers": {k: ("<REDACTED_CMC_API_KEY>" if k == "X-CMC_PRO_API_KEY" else v) for k, v in headers.items()},
            "http_status": status,
            "latency_ms": ms,
            "cmc_status": payload.get("status") if isinstance(payload, dict) else None,
        }
        self.calls.append(entry)
        if not self.evidence_dir:
            return
        self.evidence_dir.mkdir(parents=True, exist_ok=True)
        with open(self.evidence_dir / "api_calls.jsonl", "a") as f:
            f.write(_redact(json.dumps(entry), self.api_key) + "\n")
        slug = entry["endpoint"].strip("/").replace("/", "_")
        if "id" in params:
            slug += f"_id{params['id']}"
        out = {"request": entry, "response": payload}
        (self.evidence_dir / "responses").mkdir(exist_ok=True)
        with open(self.evidence_dir / "responses" / f"{slug}.json", "w") as f:
            f.write(_redact(json.dumps(out, indent=2), self.api_key))

    # ---- named endpoint helpers -------------------------------------------------
    def listings_latest(self, limit: int = 100, convert: str = "USD"):
        return self.get("/v1/cryptocurrency/listings/latest", limit=limit, convert=convert)

    def quotes_latest(self, symbols: list[str], convert: str = "USD"):
        # v3 is available keyless; v2 needs a key. Same core quote fields.
        return self.get("/v3/cryptocurrency/quotes/latest", symbol=",".join(symbols), convert=convert)

    def quotes_historical(self, cmc_id: int, count: int = 30, interval: str = "daily"):
        return self.get("/v3/cryptocurrency/quotes/historical", id=cmc_id, count=count, interval=interval)

    def global_metrics(self):
        return self.get("/v1/global-metrics/quotes/latest")

    def fear_greed_latest(self):
        return self.get("/v3/fear-and-greed/latest")

    def fear_greed_historical(self, limit: int = 14):
        return self.get("/v3/fear-and-greed/historical", limit=limit)

    def altcoin_season(self):
        return self.get("/v1/altcoin-season-index/latest")

    def cmc20_latest(self):
        return self.get("/v3/index/cmc20-latest")

    def cmc100_latest(self):
        return self.get("/v3/index/cmc100-latest")

    def simple_price(self, symbols: list[str], convert: str = "USD"):
        return self.get("/v2/simple/price", symbol=",".join(symbols), convert=convert)
