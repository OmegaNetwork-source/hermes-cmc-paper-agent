# Architecture

## Modules

| File | Responsibility |
|---|---|
| `hermes_cmc/client.py` | HTTP client for the CMC Pro API. Keyed (`X-CMC_PRO_API_KEY`) or keyless (`/public-api` prefix) with an identical interface. Rate-spacing (≥1.1 s between calls), exponential backoff on 429 and 5xx/`1008`/`1011`. Normalises `status.error_code` (string in keyless, int in keyed). Writes a redacted JSONL call log and the full response per endpoint. |
| `hermes_cmc/signals.py` | Feature engineering. `build_regime()` blends six signals into a risk score in [-1, 1] and labels the regime from Fear & Greed. `score_listings()` drops stablecoins and wrapped/staked tokens, then scores momentum (1h/24h/7d), rebound (24h up while 7d down), liquidity (volume ÷ market cap) and a size bonus. `enrich_with_history()` adds an SMA7/SMA20 trend flag and daily realised volatility. Handles both v1 (dict) and v3 (list) `quote` shapes. |
| `hermes_cmc/policy.py` | Deterministic decisions. Regime playbook → target exposure → pick up to N names (trend filter, except in capitulation) → inverse-volatility weights capped at 20% → orders. Exits: -12% stop-loss, +25% take-profit (trim half), and dropping names that leave the selection with a negative score or a down-trend. 2% rebalance band. |
| `hermes_cmc/broker.py` | Paper portfolio: cash, positions, average cost, ledger, 10 bps fee, 5 bps slippage, JSON persistence. |
| `hermes_cmc/narrator.py` | Optional LLM explanation through any OpenAI-compatible `/chat/completions`. Falls back to a deterministic template, and never blocks the loop. |
| `hermes_cmc/agent.py` | One observe → orient → decide → act → explain cycle, plus the Markdown/JSON report. |
| `hermes_cmc/cli.py` | `run`, `loop` (autonomous), `regime`, `portfolio`. |
| `hermes_cmc/mcp_server.py` | Stdio MCP server exposing the agent as four tools. |

## Why the LLM doesn't place trades

LLMs are good at explaining and bad at being consistent with money. Here the policy is a pure function of CMC data and portfolio state, so every order can be reproduced from the logged responses. The LLM gets the full brief (regime, scores, orders) and can only add a narrative. If it's offline, the template narrative is used.

## Cycle data flow

1. `global-metrics/quotes/latest`, `fear-and-greed/latest`, `fear-and-greed/historical`, `altcoin-season-index/latest` and `index/cmc20-latest` produce a `Regime`.
2. `cryptocurrency/listings/latest` (about 70 rows) produces `AssetScore[]`.
3. `cryptocurrency/quotes/historical` (30 daily points) runs for the top 6 finalists to get trend and volatility.
4. `cryptocurrency/quotes/latest` runs only for held symbols outside the screen.
5. `policy.plan()` produces orders. In `paper` mode `policy.execute()` fills them (sells first).
6. Reports go to `reports/latest.md`, `reports/latest.json` and `reports/cycle-<ts>.md`.

## Extending

- Swap `PaperPortfolio` for an exchange testnet adapter that has the same `buy` and `sell` signatures. Testnet only, behind an explicit flag.
- Add DEX signals from `/v4/dex/pairs/quotes/latest` or `/v1/k-line/candles` for long-tail tokens.
- With a keyed plan, add `/v1/cryptocurrency/trending/latest` and `/v1/cryptocurrency/trending/gainers-losers` as attention signals.
