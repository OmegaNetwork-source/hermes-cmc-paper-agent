# Hermes CMC Paper Agent

**An autonomous, explainable crypto trading agent that reads the market through the CoinMarketCap API and trades a paper portfolio. Paper and dry-run only: no exchange, no wallet, no real money.**

Built for **Build with CMC: API Hackathon, Round 2**, track **AI Agents and Automation**. #BuildwithCMC

Most "AI trading bots" let a language model guess at trades. Hermes does it the other way round:

1. **Observe**: pull live market state from CoinMarketCap (global metrics, Fear & Greed, Altcoin Season, CMC20, listings, daily history).
2. **Orient**: turn that into a **market regime** (CAPITULATION / FEAR / NEUTRAL / GREED / EUPHORIA) with a risk score from -1 to +1, and score the top 50 non-stablecoin assets on momentum, rebound and liquidity.
3. **Decide**: a **deterministic, auditable risk policy** picks names, sizes them by inverse volatility, caps each at 20%, and applies stop-loss and take-profit exits.
4. **Act**: fill orders on a **paper broker** at CMC prices with fees and slippage modelled.
5. **Explain**: an LLM (any OpenAI-compatible endpoint, e.g. local Ollama) writes a plain-English rationale citing the real numbers. **The LLM explains decisions. It never makes them.**

It also ships as an **MCP server**, so Claude Desktop, Cursor or any MCP client can ask "what's the market regime?" or "plan my trades" and get live CMC-grounded answers.

```
== Hermes CMC Paper Agent | 2026-12-06T15:15:13+00:00 | mode=paper | cmc=keyless ==
REGIME  CAPITULATION  risk=+0.09  F&G=3 (Extreme fear)  mcap24h=+7.47%  CMC20=8.64%  altseason=65
PLAN    staged contrarian accumulation of majors, only on a confirmed bounce | target exposure 31% | picks SOL, ETH, HYPE
ORDER   BUY  SOL       $1,034  CAPITULATION: target 10.3% (now 0.0%); score +0.52, 24h +11.8%, 7d -14.7%
ORDER   BUY  ETH       $1,144  CAPITULATION: target 11.4% (now 0.0%); score +0.48, 24h +10.3%, 7d -13.7%
ORDER   BUY  HYPE        $902  CAPITULATION: target 9.0% (now 0.0%); score +0.42, 24h +9.4%, 7d -3.3%
PAPER   equity $9,995.38 (-0.05%)  cash $6,916.92  exposure 31%
```
(Real output from a live run on 6 Dec 2026. Full report: [`evidence/sample_reports/`](evidence/sample_reports/).)

## Demo

- Video: [DEMO VIDEO LINK]. A captioned cut is rendered from the real run output with `python demo/render_demo.py hermes-cmc-demo.mp4` (needs Pillow and ffmpeg).
- Raw terminal output from the live runs: [`demo/run_output_cycle1.txt`](demo/run_output_cycle1.txt), [`demo/run_output_cycle2.txt`](demo/run_output_cycle2.txt), [`demo/run_output_dryrun.txt`](demo/run_output_dryrun.txt).

## CoinMarketCap endpoints used

| Endpoint | Used for |
|---|---|
| `GET /v1/cryptocurrency/listings/latest` | Universe of top assets: price, market cap, volume, 1h/24h/7d/30d change, tags (to drop stablecoins) |
| `GET /v3/cryptocurrency/quotes/latest` | Marking held positions that fell out of the screen |
| `GET /v3/cryptocurrency/quotes/historical` | 30 daily closes per finalist: SMA7 vs SMA20 trend filter and realised volatility for sizing |
| `GET /v1/global-metrics/quotes/latest` | Total market cap and its daily change, BTC dominance and its change, stablecoin share |
| `GET /v3/fear-and-greed/latest` | Sentiment level, which picks the regime |
| `GET /v3/fear-and-greed/historical` | Sentiment trend (today vs prior-week average) and bounce confirmation |
| `GET /v1/altcoin-season-index/latest` | Rotation: BTC-led vs alt-led market |
| `GET /v3/index/cmc20-latest` | Large-cap momentum and bounce confirmation |
| `GET /v2/simple/price` | Lightweight price check (client helper) |

One full cycle costs about 12 calls (about 12 credits on a keyed plan). At the default 15-minute interval that's about 1,150 calls a day.

## Evidence of real API calls

- [`evidence/api_calls.jsonl`](evidence/api_calls.jsonl): every request the agent made: URL, params, HTTP status, latency, CMC `status` block (credit_count, error_code). Retries after HTTP 429 are visible too.
- [`evidence/responses/`](evidence/responses/): the full JSON response for each endpoint, paired with its request.
- [`evidence/curl/`](evidence/curl/): plain `curl` calls and raw responses, including a 403 (key-only endpoint) and a 429 (keyless rate limit).
- [`evidence/mcp_session.jsonl`](evidence/mcp_session.jsonl): an MCP client session calling `cmc_market_regime` live.
- [`evidence/sample_reports/`](evidence/sample_reports/): the Markdown/JSON report from each cycle and the resulting paper portfolio.

Any API key is replaced with `<REDACTED_CMC_API_KEY>` before it reaches a log. These runs used the keyless endpoint, so no key was involved.

## Run it

Python 3.10+, **standard library only**, so there's nothing to install.

```bash
git clone <this repo> && cd hermes-cmc-paper-agent

# 1) No key needed: uses CMC's Keyless Public API (https://pro-api.coinmarketcap.com/public-api)
python -m hermes_cmc run                     # one dry-run cycle: plan only, no state change
python -m hermes_cmc run --mode paper        # simulate fills and persist state/portfolio.json
python -m hermes_cmc loop --mode paper --interval 900   # autonomous agent, every 15 min
python -m hermes_cmc regime                  # just the market regime as JSON
python -m hermes_cmc portfolio               # paper portfolio
python -m hermes_cmc --evidence evidence run # also log redacted requests/responses

# 2) With your own key (higher limits, full catalogue): same code, same parsing
export CMC_API_KEY=...        # never commit this; .env is gitignored
python -m hermes_cmc run --mode paper

# 3) Optional LLM narration (any OpenAI-compatible server)
export HERMES_LLM_BASE_URL=http://localhost:11434/v1   # e.g. Ollama
export HERMES_LLM_MODEL=gemma3:4b
python -m hermes_cmc run

# Tests: offline, against real captured CMC responses
python -m unittest -v
```

### Use it from an LLM (MCP)

```json
{ "mcpServers": { "hermes-cmc": { "command": "python", "args": ["-m", "hermes_cmc.mcp_server"],
  "cwd": "/path/to/hermes-cmc-paper-agent", "env": { "CMC_API_KEY": "optional" } } } }
```
Tools: `cmc_market_regime`, `cmc_screen_assets`, `hermes_plan_trades` (dry-run only), `hermes_paper_portfolio`.

## Architecture

```
            +-------------------- CoinMarketCap API ---------------------+
            | listings | quotes(+hist) | global-metrics | F&G | altseason | CMC20 |
            +---------------------------+---------------------------------+
                                        |  client.py: keyed or keyless, backoff on 429,
                                        |  redacted evidence log
                     +------------------v------------------+
                     | signals.py                          |
                     |  build_regime()  -> Regime          |
                     |  score_listings()-> AssetScore[]    |
                     |  enrich_with_history() SMA / vol    |
                     +------------------+------------------+
                                        |
                     +------------------v------------------+      +-------------------+
                     | policy.py  (deterministic)          |      | narrator.py       |
                     |  regime playbook -> exposure        +----->| LLM or template   |
                     |  inverse-vol weights, 20% cap       |      | explains, never   |
                     |  stop-loss -12%, take-profit +25%   |      | decides           |
                     +------------------+------------------+      +-------------------+
                                        |
                     +------------------v------------------+
                     | broker.py  PaperPortfolio           |  state/portfolio.json
                     |  10 bps fee, 5 bps slippage, ledger |
                     +------------------+------------------+
                                        |
              agent.py run_cycle() -> reports/latest.md|json  <- cli.py (run / loop)
                                                          <- mcp_server.py (MCP tools)
```

Details are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Feedback on the API itself is in [`docs/API_NOTE.md`](docs/API_NOTE.md).

## Regime playbook

| Regime | Trigger (Fear & Greed) | Target exposure* | Universe | Style |
|---|---|---|---|---|
| CAPITULATION | 12 or below | 30% (10% until a bounce is confirmed by CMC20 > 0 or F&G rising) | top 10 | staged contrarian accumulation |
| FEAR | 13-35 | 25% | top 20 | large caps with improving momentum |
| NEUTRAL | 36-64 | 50% | top 30 | balanced momentum + rebound |
| GREED | 65-84 | 70% | top 50 | momentum rotation, alts allowed |
| EUPHORIA | 85 or above | 25% | top 10 | take profits |

*Scaled by (1 + 0.3 × risk score), where the risk score blends sentiment level and trend, total-cap breadth, CMC20 momentum, altcoin season and BTC-dominance drift.

## Safety

- `live` mode does not exist: `run_cycle` asserts `mode in ("dry-run", "paper")`.
- No exchange SDKs, no private keys, no wallets.
- API keys are read from the environment only, redacted in every log, and `.env` is gitignored.
- This is not financial advice. It's a research and education tool.

## License

MIT
