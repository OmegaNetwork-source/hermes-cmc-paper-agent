"""Optional LLM narration. Works with any OpenAI-compatible /chat/completions endpoint
(Ollama, LM Studio, vLLM, OpenAI, xAI...). Off unless HERMES_LLM_BASE_URL is set.
The LLM only *explains* the plan; the deterministic policy is the source of truth."""
from __future__ import annotations

import json
import os
import urllib.request

SYSTEM = ("You are Hermes, a cautious crypto trading agent. You are given live CoinMarketCap market data and a "
          "paper-trading plan produced by a deterministic risk policy. Explain the plan in 3-5 plain sentences for a "
          "retail user. Cite the actual numbers. Never invent data, never recommend real-money trades, and say it is paper trading.")


def template_narrative(brief: dict) -> str:
    r = brief["regime"]
    m = brief["plan_meta"]
    orders = brief["orders"]
    parts = [f"Market regime: {r['label']} (risk score {r['risk_score']:+.2f}). Fear & Greed is {r['fear_greed']} "
             f"({r['fear_greed_label']}), total crypto market cap is {r['total_mcap_24h_pct']:+.2f}% on the day, "
             f"and the CMC20 index moved {r['cmc20_24h_pct'] if r['cmc20_24h_pct'] is not None else 0:+.2f}%."]
    parts.append(f"Playbook: {m['style']}; target exposure {m['target_exposure']:.0%} of equity.")
    if orders:
        desc = ", ".join(f"{o['side']} {o['symbol']}" + (f" ${o['usd']:,.0f}" if o['side'] == 'BUY' else f" {o['fraction']:.0%}") for o in orders)
        parts.append(f"Paper orders: {desc}.")
    else:
        parts.append("No orders this cycle: portfolio already matches the plan.")
    parts.append("All fills are simulated (paper mode); no exchange, wallet or real money is touched.")
    return " ".join(parts)


def narrate(brief: dict) -> tuple[str, str]:
    base = os.environ.get("HERMES_LLM_BASE_URL")
    if not base:
        return template_narrative(brief), "template"
    model = os.environ.get("HERMES_LLM_MODEL", "gemma3:4b")
    body = {"model": model, "temperature": 0.2,
            "messages": [{"role": "system", "content": SYSTEM},
                         {"role": "user", "content": json.dumps(brief, default=str)[:12000]}]}
    headers = {"Content-Type": "application/json"}
    if os.environ.get("HERMES_LLM_API_KEY"):
        headers["Authorization"] = "Bearer " + os.environ["HERMES_LLM_API_KEY"]
    try:
        req = urllib.request.Request(base.rstrip("/") + "/chat/completions", data=json.dumps(body).encode(), headers=headers)
        with urllib.request.urlopen(req, timeout=60) as r:
            text = json.loads(r.read())["choices"][0]["message"]["content"].strip()
        return text, f"llm:{model}"
    except Exception as e:  # never let narration break the trading loop
        return template_narrative(brief) + f" (LLM unavailable: {type(e).__name__})", "template"
