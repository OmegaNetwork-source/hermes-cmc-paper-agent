"""Turn raw CoinMarketCap payloads into features: a market regime and per-asset scores."""
from __future__ import annotations

import math
import statistics
from dataclasses import dataclass, asdict, field

STABLE_TAGS = {"stablecoin", "usd-stablecoin", "fiat-stablecoin", "asset-backed-stablecoin"}
STABLE_SYMBOLS = {"USDT", "USDC", "DAI", "FDUSD", "TUSD", "USDE", "USDD", "PYUSD", "USD1", "BUSD", "USDS", "RLUSD"}
WRAPPED_HINTS = ("wrapped", "staked", "bridged")


def _usd(entry: dict) -> dict:
    """Quote block is a dict keyed by currency in v1/v2, a list in v3. Accept both."""
    q = entry.get("quote")
    if isinstance(q, dict):
        return q.get("USD") or next(iter(q.values()), {})
    if isinstance(q, list):
        for item in q:
            if item.get("symbol") == "USD":
                return item
        return q[0] if q else {}
    return {}


def _tags(entry: dict) -> set[str]:
    out = set()
    for t in entry.get("tags") or []:
        out.add(t.get("slug") if isinstance(t, dict) else t)
    return out


def is_tradeable(entry: dict) -> bool:
    sym = (entry.get("symbol") or "").upper()
    name = (entry.get("name") or "").lower()
    if sym in STABLE_SYMBOLS or _tags(entry) & STABLE_TAGS:
        return False
    if any(h in name for h in WRAPPED_HINTS):
        return False
    return True


def clamp(x: float, lo: float = -1.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


@dataclass
class Regime:
    label: str
    risk_score: float          # -1 (max risk-off) .. +1 (max risk-on)
    fear_greed: int
    fear_greed_label: str
    fear_greed_7d_delta: float
    total_mcap_usd: float
    total_mcap_24h_pct: float
    btc_dominance: float
    btc_dominance_24h_pct: float
    altcoin_season_index: int | None
    cmc20_24h_pct: float | None
    stablecoin_mcap_share: float
    reasons: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def build_regime(global_metrics: dict, fg_latest: dict, fg_hist: list[dict] | None,
                 altseason: dict | None, cmc20: dict | None) -> Regime:
    usd = global_metrics["quote"]["USD"]
    fg = int(fg_latest["value"])
    hist_vals = [int(p["value"]) for p in (fg_hist or [])]
    # historical is newest-first; compare today vs the average of the prior week
    prior = hist_vals[1:8] if len(hist_vals) > 1 else []
    fg_delta = fg - statistics.mean(prior) if prior else 0.0
    mcap_pct = float(usd.get("total_market_cap_yesterday_percentage_change") or 0.0)
    dom = float(global_metrics.get("btc_dominance") or 0.0)
    dom_pct = float(global_metrics.get("btc_dominance_24h_percentage_change") or 0.0)
    alt_idx = int(altseason["altcoin_index"]) if altseason and "altcoin_index" in altseason else None
    c20 = float(cmc20["value_24h_percentage_change"]) if cmc20 and "value_24h_percentage_change" in cmc20 else None
    stable_share = float(usd.get("stablecoin_market_cap") or 0.0) / float(usd["total_market_cap"]) * 100

    reasons: list[str] = []
    # Components, each roughly in [-1, 1]
    sentiment = (fg - 50) / 50
    sentiment_trend = clamp(fg_delta / 15)
    breadth = clamp(mcap_pct / 5)
    rotation = clamp(((alt_idx or 50) - 50) / 40)
    dominance = clamp(-dom_pct / 2)  # rising BTC dominance = alts bleeding = risk-off
    momentum = clamp((c20 or 0.0) / 6)

    risk = clamp(0.30 * sentiment + 0.15 * sentiment_trend + 0.20 * breadth +
                 0.10 * rotation + 0.05 * dominance + 0.20 * momentum)

    if fg <= 12:
        label = "CAPITULATION"
        reasons.append(f"Fear & Greed at {fg} ({fg_latest.get('value_classification')}): historically a contrarian accumulation zone")
    elif fg <= 35:
        label = "FEAR"
    elif fg < 65:
        label = "NEUTRAL"
    elif fg < 85:
        label = "GREED"
    else:
        label = "EUPHORIA"
        reasons.append(f"Fear & Greed at {fg}: crowded long, de-risk")

    reasons.append(f"Total market cap {mcap_pct:+.2f}% vs yesterday (${float(usd['total_market_cap'])/1e12:.2f}T)")
    reasons.append(f"Fear & Greed {fg} vs prior-week avg: {fg_delta:+.1f}")
    if c20 is not None:
        reasons.append(f"CMC20 index {c20:+.2f}% over 24h")
    if alt_idx is not None:
        reasons.append(f"Altcoin Season Index {alt_idx}/100 ({'alt-led' if alt_idx >= 75 else 'BTC-led' if alt_idx <= 25 else 'mixed'})")
    reasons.append(f"BTC dominance {dom:.2f}% ({dom_pct:+.2f}% 24h); stablecoins {stable_share:.1f}% of total cap")

    return Regime(label, round(risk, 3), fg, fg_latest.get("value_classification", ""), round(fg_delta, 2),
                  float(usd["total_market_cap"]), round(mcap_pct, 3), round(dom, 3), round(dom_pct, 3),
                  alt_idx, c20, round(stable_share, 2), reasons)


@dataclass
class AssetScore:
    cmc_id: int
    symbol: str
    name: str
    rank: int
    price: float
    market_cap: float
    pct_1h: float
    pct_24h: float
    pct_7d: float
    pct_30d: float
    turnover: float            # volume_24h / market_cap
    momentum: float            # blended, roughly -1..1
    rebound: float             # bounce off a falling 7d: 24h up while 7d down
    score: float
    trend_up: bool | None = None      # SMA7 > SMA20 from daily history
    daily_vol: float | None = None    # stdev of daily returns
    notes: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def score_listings(listings: list[dict], top_n: int = 50) -> list[AssetScore]:
    out: list[AssetScore] = []
    for e in listings:
        if not is_tradeable(e) or (e.get("cmc_rank") or 9999) > top_n:
            continue
        q = _usd(e)
        mcap = float(q.get("market_cap") or 0)
        vol = float(q.get("volume_24h") or 0)
        if mcap <= 0 or not q.get("price"):
            continue
        p1, p24, p7, p30 = (float(q.get(k) or 0) for k in ("percent_change_1h", "percent_change_24h", "percent_change_7d", "percent_change_30d"))
        turnover = vol / mcap
        momentum = clamp(0.15 * clamp(p1 / 2) + 0.45 * clamp(p24 / 10) + 0.40 * clamp(p7 / 25))
        rebound = clamp(p24 / 10) * clamp(-p7 / 25) if p24 > 0 and p7 < 0 else 0.0
        liquidity = clamp(math.log10(max(turnover, 1e-4) / 0.03))  # ~0 at 3% daily turnover
        rank = int(e.get("cmc_rank") or 9999)
        size_bonus = 0.15 if rank <= 10 else 0.05 if rank <= 25 else 0.0
        score = 0.45 * momentum + 0.25 * rebound + 0.15 * liquidity + size_bonus
        out.append(AssetScore(int(e["id"]), e["symbol"], e["name"], rank, float(q["price"]), mcap,
                              p1, p24, p7, p30, round(turnover, 4), round(momentum, 3), round(rebound, 3), round(score, 3)))
    out.sort(key=lambda a: a.score, reverse=True)
    return out


def enrich_with_history(asset: AssetScore, hist: dict) -> AssetScore:
    """hist: data from /v3/cryptocurrency/quotes/historical (dict keyed by id, or a single object)."""
    node = hist.get(str(asset.cmc_id)) if isinstance(hist, dict) and str(asset.cmc_id) in hist else hist
    if isinstance(node, list):
        node = node[0] if node else {}
    quotes = (node or {}).get("quotes") or []
    closes = [float(_usd(q).get("price") or 0) for q in quotes]
    closes = [c for c in closes if c > 0]
    if len(closes) >= 8:
        sma7 = statistics.mean(closes[-7:])
        sma20 = statistics.mean(closes[-20:]) if len(closes) >= 20 else statistics.mean(closes)
        rets = [closes[i] / closes[i - 1] - 1 for i in range(1, len(closes))]
        asset.trend_up = sma7 > sma20
        asset.daily_vol = round(statistics.pstdev(rets), 4) if len(rets) > 1 else None
        asset.notes.append(f"SMA7 {'>' if asset.trend_up else '<'} SMA{min(20, len(closes))}; daily vol {asset.daily_vol:.1%}")
    return asset
