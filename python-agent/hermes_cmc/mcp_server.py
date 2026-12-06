"""Minimal MCP (Model Context Protocol) stdio server so any MCP-capable LLM client
(Claude Desktop, Cursor, etc.) can use the agent as tools. Stdlib only, newline-delimited JSON-RPC 2.0.

Tools: cmc_market_regime, cmc_screen_assets, hermes_plan_trades (dry-run), hermes_paper_portfolio
Run:   python -m hermes_cmc.mcp_server
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from . import agent, __version__
from .broker import PaperPortfolio
from .client import CMCClient

STATE = Path(os.environ.get("HERMES_STATE", "state/portfolio.json"))

TOOLS = [
    {"name": "cmc_market_regime", "description": "Live crypto market regime from CoinMarketCap global metrics, Fear & Greed, Altcoin Season and CMC20.",
     "inputSchema": {"type": "object", "properties": {}}},
    {"name": "cmc_screen_assets", "description": "Score the top-N non-stablecoin assets on CoinMarketCap by momentum, rebound and liquidity.",
     "inputSchema": {"type": "object", "properties": {"top_n": {"type": "integer", "default": 30}, "limit": {"type": "integer", "default": 10}}}},
    {"name": "hermes_plan_trades", "description": "Run a full DRY-RUN agent cycle and return proposed paper orders with reasons. Never trades real money.",
     "inputSchema": {"type": "object", "properties": {"top_n": {"type": "integer", "default": 50}}}},
    {"name": "hermes_paper_portfolio", "description": "Current simulated paper portfolio and trade ledger.",
     "inputSchema": {"type": "object", "properties": {}}},
]


def call_tool(name: str, args: dict) -> object:
    cmc = CMCClient.from_env()
    if name == "cmc_market_regime":
        return agent.observe_market(cmc).to_dict()
    if name == "cmc_screen_assets":
        scored = agent.screen(cmc, top_n=int(args.get("top_n", 30)), history_for=0)
        return [a.to_dict() for a in scored[: int(args.get("limit", 10))]]
    if name == "hermes_plan_trades":
        b = agent.run_cycle(cmc, STATE, "dry-run", int(args.get("top_n", 50)))
        return {k: b[k] for k in ("regime", "plan_meta", "orders", "narrative", "api_calls")}
    if name == "hermes_paper_portfolio":
        pf = PaperPortfolio.load(STATE)
        return {"cash": pf.cash, "positions": {s: vars(p) for s, p in pf.positions.items()}, "ledger": pf.ledger[-20:]}
    raise ValueError(f"unknown tool {name}")


def handle(msg: dict) -> dict | None:
    mid, method = msg.get("id"), msg.get("method")
    if mid is None:
        return None  # notification
    try:
        if method == "initialize":
            res = {"protocolVersion": msg.get("params", {}).get("protocolVersion", "2025-06-18"),
                   "capabilities": {"tools": {}}, "serverInfo": {"name": "hermes-cmc", "version": __version__}}
        elif method == "tools/list":
            res = {"tools": TOOLS}
        elif method == "tools/call":
            p = msg.get("params", {})
            out = call_tool(p["name"], p.get("arguments") or {})
            res = {"content": [{"type": "text", "text": json.dumps(out, default=str)}]}
        elif method == "ping":
            res = {}
        else:
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"method not found: {method}"}}
        return {"jsonrpc": "2.0", "id": mid, "result": res}
    except Exception as e:
        return {"jsonrpc": "2.0", "id": mid, "result": {"isError": True, "content": [{"type": "text", "text": f"{type(e).__name__}: {e}"}]}}


def main() -> None:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        resp = handle(json.loads(line))
        if resp is not None:
            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
