"""Deterministic, auditable trading policy. The LLM (if any) explains decisions; it never makes them."""
from __future__ import annotations

from dataclasses import dataclass, asdict

from .broker import PaperPortfolio
from .signals import AssetScore, Regime

PLAYBOOK = {
    #               target exposure, max CMC rank, max names, style
    "CAPITULATION": (0.30, 10, 3, "staged contrarian accumulation of majors, only on a confirmed bounce"),
    "FEAR":         (0.25, 20, 3, "defensive: large caps with improving momentum"),
    "NEUTRAL":      (0.50, 30, 5, "balanced momentum + rebound"),
    "GREED":        (0.70, 50, 6, "momentum rotation, alts allowed"),
    "EUPHORIA":     (0.25, 10, 2, "take profits, keep only the strongest majors"),
}
MAX_WEIGHT = 0.20
STOP_LOSS = -0.12
TAKE_PROFIT = 0.25
BAND = 0.02


@dataclass
class Order:
    side: str
    symbol: str
    cmc_id: int
    usd: float = 0.0
    fraction: float = 0.0
    price: float = 0.0
    reason: str = ""

    def to_dict(self) -> dict:
        return {k: (round(v, 4) if isinstance(v, float) else v) for k, v in asdict(self).items()}


def target_exposure(regime: Regime) -> tuple[float, str]:
    base, _, _, style = PLAYBOOK[regime.label]
    if regime.label == "CAPITULATION":
        confirmed = (regime.cmc20_24h_pct or 0) > 0 or regime.fear_greed_7d_delta > 0
        if not confirmed:
            return 0.10, style + " (no bounce confirmation yet: 10% starter only)"
    adj = base * (1 + 0.3 * regime.risk_score)
    return round(max(0.0, min(0.9, adj)), 3), style


def select(regime: Regime, scored: list[AssetScore]) -> list[AssetScore]:
    _, max_rank, max_names, _ = PLAYBOOK[regime.label]
    picks = []
    for a in scored:
        if a.rank > max_rank or a.score <= 0:
            continue
        if a.trend_up is False and regime.label not in ("CAPITULATION",):
            continue  # don't fight a down-trend unless we're deliberately buying capitulation
        picks.append(a)
        if len(picks) >= max_names:
            break
    return picks


def target_weights(picks: list[AssetScore], exposure: float) -> dict[str, float]:
    if not picks:
        return {}
    raw = {a.symbol: max(a.score, 0.01) / max(a.daily_vol or 0.04, 0.02) for a in picks}  # inverse-vol
    total = sum(raw.values())
    w = {s: min(MAX_WEIGHT, exposure * v / total) for s, v in raw.items()}
    return {s: round(v, 4) for s, v in w.items()}


def plan(regime: Regime, scored: list[AssetScore], pf: PaperPortfolio, prices: dict[str, float]) -> tuple[list[Order], dict]:
    exposure, style = target_exposure(regime)
    picks = select(regime, scored)
    weights = target_weights(picks, exposure)
    by_sym = {a.symbol: a for a in scored}
    equity = pf.equity(prices)
    orders: list[Order] = []

    # 1) risk exits on existing positions
    for sym, pos in list(pf.positions.items()):
        px = prices.get(sym, pos.avg_price)
        pnl = px / pos.avg_price - 1
        if pnl <= STOP_LOSS:
            orders.append(Order("SELL", sym, pos.cmc_id, fraction=1.0, price=px, reason=f"stop-loss {pnl:+.1%} <= {STOP_LOSS:.0%}"))
        elif pnl >= TAKE_PROFIT:
            orders.append(Order("SELL", sym, pos.cmc_id, fraction=0.5, price=px, reason=f"take-profit {pnl:+.1%}: trim half"))
        elif sym not in weights:
            a = by_sym.get(sym)
            if a is None or a.score < 0 or a.trend_up is False:
                orders.append(Order("SELL", sym, pos.cmc_id, fraction=1.0, price=px,
                                    reason=f"dropped from {regime.label} selection (score {a.score if a else 'n/a'})"))
    exiting = {o.symbol for o in orders}

    # 2) rebalance toward targets
    for sym, tw in weights.items():
        if sym in exiting:
            continue
        a = by_sym[sym]
        cw = pf.weight(sym, prices)
        if cw < tw - BAND:
            usd = (tw - cw) * equity
            orders.append(Order("BUY", sym, a.cmc_id, usd=usd, price=a.price,
                                reason=f"{regime.label}: target {tw:.1%} (now {cw:.1%}); score {a.score:+.2f}, "
                                       f"24h {a.pct_24h:+.1f}%, 7d {a.pct_7d:+.1f}%"))
        elif cw > tw + 2 * BAND and cw > 0:
            orders.append(Order("SELL", sym, a.cmc_id, fraction=(cw - tw) / cw, price=a.price,
                                reason=f"overweight {cw:.1%} vs target {tw:.1%}"))

    meta = {"target_exposure": exposure, "style": style, "target_weights": weights,
            "picks": [a.symbol for a in picks], "equity_before": round(equity, 2)}
    return orders, meta


def execute(orders: list[Order], pf: PaperPortfolio) -> list[dict]:
    fills = []
    for o in sorted(orders, key=lambda o: o.side != "SELL"):  # sells first to free cash
        f = pf.sell(o.symbol, o.fraction, o.price, o.reason) if o.side == "SELL" else pf.buy(o.symbol, o.cmc_id, o.usd, o.price, o.reason)
        if f:
            fills.append(f)
    return fills
