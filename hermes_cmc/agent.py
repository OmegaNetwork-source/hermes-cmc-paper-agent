"""One agent cycle: observe (CMC) -> orient (regime + scores) -> decide (policy) -> act (paper) -> explain."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from .broker import PaperPortfolio
from .client import CMCClient
from .narrator import narrate
from . import policy, signals


def observe_market(cmc: CMCClient) -> signals.Regime:
    gm = cmc.global_metrics()
    fg = cmc.fear_greed_latest()
    try:
        fgh = cmc.fear_greed_historical(limit=8)
    except Exception:
        fgh = None
    try:
        alt = cmc.altcoin_season()
    except Exception:
        alt = None
    try:
        c20 = cmc.cmc20_latest()
    except Exception:
        c20 = None
    return signals.build_regime(gm, fg, fgh, alt, c20)


def screen(cmc: CMCClient, top_n: int = 50, history_for: int = 6) -> list[signals.AssetScore]:
    listings = cmc.listings_latest(limit=max(top_n + 20, 60))
    scored = signals.score_listings(listings, top_n=top_n)
    for a in scored[:history_for]:
        try:
            signals.enrich_with_history(a, cmc.quotes_historical(a.cmc_id, count=30))
        except Exception as e:
            a.notes.append(f"history unavailable: {type(e).__name__}")
    return scored


def run_cycle(cmc: CMCClient, state_path: Path, mode: str = "dry-run", top_n: int = 50,
              starting_cash: float = 10_000.0, report_dir: Path | None = None) -> dict:
    assert mode in ("dry-run", "paper"), "live trading is intentionally not implemented"
    pf = PaperPortfolio.load(state_path, starting_cash)
    regime = observe_market(cmc)
    scored = screen(cmc, top_n=top_n)

    prices = {a.symbol: a.price for a in scored}
    missing = [s for s in pf.positions if s not in prices]
    if missing:  # mark held positions that fell out of the screen with a direct quote
        for q in cmc.quotes_latest(missing):
            prices[q["symbol"]] = float(signals._usd(q)["price"])

    orders, meta = policy.plan(regime, scored, pf, prices)
    fills = policy.execute(orders, pf) if mode == "paper" else []
    if mode == "paper":
        pf.save(state_path)

    equity = pf.equity(prices)
    brief = {
        "ts_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "mode": mode,
        "cmc_access": cmc.mode,
        "regime": regime.to_dict(),
        "plan_meta": meta,
        "top_scores": [a.to_dict() for a in scored[:10]],
        "orders": [o.to_dict() for o in orders],
        "fills": fills,
        "portfolio": {"cash": round(pf.cash, 2), "equity": round(equity, 2),
                      "pnl_pct": round((equity / pf.starting_cash - 1) * 100, 3),
                      "exposure": round(pf.exposure(prices), 4),
                      "positions": {s: {"qty": round(p.qty, 8), "avg_price": round(p.avg_price, 6),
                                        "mark": round(prices.get(s, p.avg_price), 6)} for s, p in pf.positions.items()}},
        "api_calls": [{"endpoint": c["endpoint"], "http_status": c["http_status"], "latency_ms": c["latency_ms"],
                       "credit_count": (c["cmc_status"] or {}).get("credit_count")} for c in cmc.calls],
    }
    brief["narrative"], brief["narrator"] = narrate(brief)
    if report_dir:
        write_report(brief, report_dir)
    return brief


def write_report(brief: dict, report_dir: Path) -> Path:
    report_dir.mkdir(parents=True, exist_ok=True)
    stamp = brief["ts_utc"].replace(":", "").replace("-", "")
    (report_dir / "latest.json").write_text(json.dumps(brief, indent=2, default=str))
    r, m, p = brief["regime"], brief["plan_meta"], brief["portfolio"]
    lines = [f"# Hermes CMC Paper Agent - cycle {brief['ts_utc']}", "",
             f"Mode: **{brief['mode'].upper()}** | CMC access: {brief['cmc_access']} | narrator: {brief['narrator']}", "",
             f"## Regime: {r['label']} (risk {r['risk_score']:+.2f})", ""]
    lines += [f"- {x}" for x in r["reasons"]]
    lines += ["", f"## Plan: {m['style']}", f"Target exposure {m['target_exposure']:.0%}; picks: {', '.join(m['picks']) or 'none'}", "",
              "| Side | Symbol | Size | Reason |", "|---|---|---|---|"]
    for o in brief["orders"]:
        size = f"${o['usd']:,.0f}" if o["side"] == "BUY" else f"{o['fraction']:.0%} of position"
        lines.append(f"| {o['side']} | {o['symbol']} | {size} | {o['reason']} |")
    lines += ["", "## Top scored assets", "", "| # | Symbol | Price | 24h | 7d | Turnover | Score | Notes |", "|---|---|---|---|---|---|---|---|"]
    for a in brief["top_scores"]:
        lines.append(f"| {a['rank']} | {a['symbol']} | ${a['price']:,.4f} | {a['pct_24h']:+.1f}% | {a['pct_7d']:+.1f}% | "
                     f"{a['turnover']:.1%} | {a['score']:+.2f} | {'; '.join(a['notes'])} |")
    lines += ["", f"## Paper portfolio: equity ${p['equity']:,.2f} ({p['pnl_pct']:+.2f}%), cash ${p['cash']:,.2f}, exposure {p['exposure']:.0%}", "",
              "## Narrative", "", brief["narrative"], "", "## CMC API calls this cycle", "", "| Endpoint | HTTP | ms | credits |", "|---|---|---|---|"]
    for c in brief["api_calls"]:
        lines.append(f"| `{c['endpoint']}` | {c['http_status']} | {c['latency_ms']} | {c['credit_count']} |")
    path = report_dir / f"cycle-{stamp}.md"
    path.write_text("\n".join(lines) + "\n")
    (report_dir / "latest.md").write_text("\n".join(lines) + "\n")
    return path
