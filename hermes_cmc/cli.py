"""Command line entry point: python -m hermes_cmc <command>"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from . import agent
from .broker import PaperPortfolio
from .client import CMCClient


def _fmt_cycle(b: dict) -> str:
    r, m, p = b["regime"], b["plan_meta"], b["portfolio"]
    out = [f"== Hermes CMC Paper Agent | {b['ts_utc']} | mode={b['mode']} | cmc={b['cmc_access']} ==",
           f"REGIME  {r['label']}  risk={r['risk_score']:+.2f}  F&G={r['fear_greed']} ({r['fear_greed_label']})  "
           f"mcap24h={r['total_mcap_24h_pct']:+.2f}%  CMC20={r['cmc20_24h_pct']}%  altseason={r['altcoin_season_index']}",
           f"PLAN    {m['style']} | target exposure {m['target_exposure']:.0%} | picks {', '.join(m['picks']) or '-'}"]
    for o in b["orders"]:
        size = f"${o['usd']:,.0f}" if o["side"] == "BUY" else f"{o['fraction']:.0%}"
        out.append(f"ORDER   {o['side']:4} {o['symbol']:6} {size:>9}  {o['reason']}")
    if not b["orders"]:
        out.append("ORDER   none")
    out.append(f"PAPER   equity ${p['equity']:,.2f} ({p['pnl_pct']:+.2f}%)  cash ${p['cash']:,.2f}  exposure {p['exposure']:.0%}")
    out.append("CALLS   " + "  ".join(f"{c['endpoint']}[{c['http_status']}]" for c in b["api_calls"]))
    out.append("WHY     " + b["narrative"])
    return "\n".join(out)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="hermes_cmc", description="Agentic paper trader on CoinMarketCap data (no live trading).")
    ap.add_argument("--state", default="state/portfolio.json")
    ap.add_argument("--evidence", default=None, help="write redacted request/response logs here")
    ap.add_argument("--reports", default="reports")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("run", "loop"):
        s = sub.add_parser(name)
        s.add_argument("--mode", choices=["dry-run", "paper"], default="dry-run")
        s.add_argument("--top", type=int, default=50)
        s.add_argument("--cash", type=float, default=10_000.0)
        s.add_argument("--json", action="store_true")
        if name == "loop":
            s.add_argument("--interval", type=int, default=900, help="seconds between cycles")
            s.add_argument("--iterations", type=int, default=0, help="0 = run forever")
    sub.add_parser("regime")
    sub.add_parser("portfolio")
    args = ap.parse_args(argv)

    cmc = CMCClient.from_env(args.evidence)
    if args.cmd == "regime":
        print(json.dumps(agent.observe_market(cmc).to_dict(), indent=2))
        return 0
    if args.cmd == "portfolio":
        pf = PaperPortfolio.load(Path(args.state))
        print(json.dumps({"cash": pf.cash, "positions": {s: vars(p) for s, p in pf.positions.items()},
                          "trades": len(pf.ledger)}, indent=2))
        return 0

    n = 0
    while True:
        cmc.calls.clear()
        b = agent.run_cycle(cmc, Path(args.state), args.mode, args.top, args.cash, Path(args.reports))
        print(json.dumps(b, indent=2, default=str) if args.json else _fmt_cycle(b), flush=True)
        n += 1
        if args.cmd == "run" or (args.iterations and n >= args.iterations):
            return 0
        time.sleep(args.interval)
