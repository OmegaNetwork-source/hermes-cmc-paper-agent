# Hermes Pro CMC Agent

**A lite, open-source slice of [Hermes Pro](https://olympus.omeganetwork.co/hermes/pro): the chat-first Web3 copilot, running a CoinMarketCap-powered paper-trading agent.**

Built for the CoinMarketCap **Build with CMC API** hackathon (#BuildwithCMC). **Paper only. No real trades, no wallets, no exchange.**

![Hermes Pro CMC Agent](screenshots/04-cmc-dashboard.png)

## What this is

Hermes Pro is a private, full-featured app: chat with any AI engine, wallets, agents, Forge and more. This repo is the small public piece of it, with the same look and the CMC agent in one standalone Next.js app (Next 16, React 19). Type `run CMC cycle` in the Hermes chat, or open the CMC dashboard, and the agent will:

1. **Observe**: pull live CoinMarketCap data (about 12 API calls per cycle).
2. **Orient**: classify the market regime (CAPITULATION, FEAR, NEUTRAL, GREED or EUPHORIA) from Fear & Greed, global metrics, CMC20 and the Altcoin Season Index.
3. **Decide**: score the top 50 non-stablecoin assets and pick targets with a deterministic policy (per-name caps, stop-loss, take-profit, rebalance bands). No LLM places orders.
4. **Act**: simulate fills on a paper account (10 bps fee, 5 bps slippage). The account lives in your browser's localStorage.
5. **Explain**: show orders with their reasoning, the paper P&L, and the full CMC API call log (endpoint, status, latency, credits).

The Hermes Pro integration of this agent lives in the private Hermes Pro app (a preview branch, not production). This repo is the open-source lite version.

## Also in this repo: the Python reference agent and MCP server

`python-agent/` holds the original zero-dependency Python implementation of the same agent (`python -m hermes_cmc run`), its MCP server for Claude Desktop and Cursor, the evidence of real CMC API calls (`python-agent/evidence/`), and 13 offline tests. The Next.js app in this folder is the Hermes Pro UI port of that engine.

```bash
cd python-agent
python -m hermes_cmc run            # dry-run on the keyless CMC API
python -m hermes_cmc.mcp_server     # MCP tools
python -m unittest -v
```

## Screenshots

Real captures of the running app with live CoinMarketCap data:

| Chat-first (type `run CMC cycle`) | Regime, orders and paper P&L in chat |
|---|---|
| ![Home](screenshots/01-hermes-home.png) | ![Chat cycle](screenshots/02-chat-cmc-cycle.png) |
| ![Orders and portfolio](screenshots/03-chat-orders-portfolio.png) | ![Dashboard](screenshots/04-cmc-dashboard.png) |
| ![Watchlist and API log](screenshots/05-cmc-watchlist-api-log.png) | ![Agents](screenshots/06-agents-coming-in-hermes-pro.png) |

## Quick start

```bash
git clone https://github.com/OmegaNetwork-source/hermes-cmc-paper-agent.git
cd hermes-cmc-paper-agent
npm install
npm run dev        # http://localhost:3000
```

A cycle takes about 4 to 5 seconds on the keyless API (12 calls, throttled). Repeat clicks within 30 seconds are served from a short in-memory cache.

### Configuration

No key is needed. Optionally copy `.env.example` to `.env.local` and set `CMC_API_KEY` to use your own CoinMarketCap key (keyed API). The key is read on the server only and is never sent to the browser or committed.

| Variable | Required | Description |
|---|---|---|
| `CMC_API_KEY` | No | Your CoinMarketCap API key. Empty means the keyless public API (shared rate limit; a 429 is retried with backoff and shows up in the call log). |

## API

| Route | What it does |
|---|---|
| `POST /api/cmc-agent` with `{ "mode": "paper" or "dry-run", "portfolio": <saved paper state> }` | Runs one full cycle and returns the brief: regime, scored watchlist, orders with reasons, fills, portfolio, narrative and API call log. |
| `GET /api/cmc-agent?action=regime` | Market regime only (5 CMC calls). |
| `GET /api/cmc-agent?action=run` | One stateless dry-run cycle. |

The posted portfolio state is validated server-side (numeric ranges, symbol format, position count). Any `mode` other than `paper` is a dry run; there is no live mode.

## CoinMarketCap endpoints used

| Endpoint | Purpose |
|---|---|
| `GET /v1/cryptocurrency/listings/latest` | Top assets: price, market cap, volume, 1h/24h/7d/30d changes |
| `GET /v3/cryptocurrency/quotes/historical` | 30-day history for volatility and the SMA7 vs SMA20 trend |
| `GET /v3/cryptocurrency/quotes/latest` | Marks for held positions that fall outside the top list |
| `GET /v1/global-metrics/quotes/latest` | Total market cap, BTC dominance, stablecoin share |
| `GET /v3/fear-and-greed/latest` and `/historical` | Sentiment level and its trend vs the prior week |
| `GET /v1/altcoin-season-index/latest` | BTC-led vs alt-led rotation |
| `GET /v3/index/cmc20-latest` | Large-cap momentum, used to confirm a bounce |

## Project structure

```
src/
  app/
    api/cmc-agent/route.js   # server route that talks to CMC
    page.js                  # chat-first Hermes UI + dashboard state
    globals.css              # Hermes Pro design tokens
  components/
    HermesShell.js           # icon rail, wordmark, top bar
    ChatSidebar.js           # Chat / Agents tabs
    ChatView.js              # hero, chat messages, composer
    CMCAgentPanel.js         # full CMC dashboard
    CMCCards.js              # regime, watchlist, orders, portfolio, API log
  lib/cmc-agent/             # CMC client, signals, policy, paper broker
```

Rail items other than Chat and CMC (Forge, Computer, Inbox, Automate, Setup) are "Coming in Hermes Pro" stubs.

## Tests

```bash
npm test
```

16 offline tests (Node's built-in runner) on real captured CMC responses: regime bounds, stablecoin exclusion, weight caps, stop-loss and take-profit, paper fills conserving value, live mode refused, key redaction, portfolio round-trip and validation, and the response cache.

## Safety

- Paper only: `runCycle` throws for any mode other than `paper` or `dry-run`.
- No wallet, no exchange SDK, no private keys, no auth, no database.
- The optional CMC key stays on the server and is redacted from any logged request.
- This repo contains no private Hermes Pro code.

## Get the full Hermes Pro

Engines (Cursor, ChatGPT, Claude, Antigravity, local models), wallets and DEX, agents that work like a team, Forge, Companion and more: **[Hermes Pro](https://olympus.omeganetwork.co/hermes/pro)**.

## License

MIT, see [LICENSE](LICENSE). Not financial advice.
