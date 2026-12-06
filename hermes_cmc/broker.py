"""Paper broker. No exchange, no wallet, no keys: fills are simulated at CoinMarketCap prices."""
from __future__ import annotations

import json
from dataclasses import dataclass, field, asdict
from datetime import datetime, timezone
from pathlib import Path

FEE_RATE = 0.001      # 10 bps taker fee
SLIPPAGE = 0.0005     # 5 bps


@dataclass
class Position:
    symbol: str
    cmc_id: int
    qty: float
    avg_price: float

    @property
    def cost(self) -> float:
        return self.qty * self.avg_price


@dataclass
class PaperPortfolio:
    cash: float = 10_000.0
    starting_cash: float = 10_000.0
    positions: dict[str, Position] = field(default_factory=dict)
    ledger: list[dict] = field(default_factory=list)

    # ---- persistence -------------------------------------------------------
    @classmethod
    def load(cls, path: Path, starting_cash: float = 10_000.0) -> "PaperPortfolio":
        if not path.exists():
            return cls(cash=starting_cash, starting_cash=starting_cash)
        raw = json.loads(path.read_text())
        pf = cls(cash=raw["cash"], starting_cash=raw["starting_cash"], ledger=raw.get("ledger", []))
        pf.positions = {s: Position(**p) for s, p in raw.get("positions", {}).items()}
        return pf

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        data = {"cash": self.cash, "starting_cash": self.starting_cash,
                "positions": {s: asdict(p) for s, p in self.positions.items()}, "ledger": self.ledger}
        path.write_text(json.dumps(data, indent=2))

    # ---- accounting --------------------------------------------------------
    def equity(self, prices: dict[str, float]) -> float:
        return self.cash + sum(p.qty * prices.get(s, p.avg_price) for s, p in self.positions.items())

    def weight(self, symbol: str, prices: dict[str, float]) -> float:
        eq = self.equity(prices)
        p = self.positions.get(symbol)
        return (p.qty * prices.get(symbol, p.avg_price)) / eq if p and eq else 0.0

    def exposure(self, prices: dict[str, float]) -> float:
        eq = self.equity(prices)
        return (eq - self.cash) / eq if eq else 0.0

    # ---- simulated fills ---------------------------------------------------
    def buy(self, symbol: str, cmc_id: int, usd: float, price: float, reason: str) -> dict | None:
        usd = min(usd, self.cash / (1 + FEE_RATE))
        if usd < 10:
            return None
        fill = price * (1 + SLIPPAGE)
        qty = usd / fill
        fee = usd * FEE_RATE
        self.cash -= usd + fee
        pos = self.positions.get(symbol)
        if pos:
            pos.avg_price = (pos.cost + qty * fill) / (pos.qty + qty)
            pos.qty += qty
        else:
            self.positions[symbol] = Position(symbol, cmc_id, qty, fill)
        return self._log("BUY", symbol, qty, fill, usd, fee, reason)

    def sell(self, symbol: str, fraction: float, price: float, reason: str) -> dict | None:
        pos = self.positions.get(symbol)
        if not pos or fraction <= 0:
            return None
        qty = pos.qty * min(1.0, fraction)
        fill = price * (1 - SLIPPAGE)
        usd = qty * fill
        fee = usd * FEE_RATE
        pnl = (fill - pos.avg_price) * qty - fee
        self.cash += usd - fee
        pos.qty -= qty
        if pos.qty * fill < 1:
            del self.positions[symbol]
        entry = self._log("SELL", symbol, qty, fill, usd, fee, reason)
        entry["realized_pnl"] = round(pnl, 2)
        return entry

    def _log(self, side, symbol, qty, fill, usd, fee, reason) -> dict:
        e = {"ts_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "side": side, "symbol": symbol,
             "qty": round(qty, 8), "price": round(fill, 6), "notional_usd": round(usd, 2), "fee_usd": round(fee, 2),
             "reason": reason, "mode": "PAPER"}
        self.ledger.append(e)
        return e
