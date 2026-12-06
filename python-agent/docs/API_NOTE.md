# What the CMC API made possible, and where it got in the way

## What it made possible

- **A regime model from one provider.** Global metrics, Fear & Greed (latest and historical), the Altcoin Season Index and the CMC20 index are CMC-native series. Getting the same picture elsewhere means stitching four vendors together. These signals drive the agent's exposure, not just its picks.
- **Keyless prototyping on real production data.** The `/public-api` prefix let us build and test the whole agent loop before touching a key. Moving to a key means changing the base path and adding one header, and the parsing code stays the same.
- **Rich listings rows.** One `listings/latest` call returns price, 1h/24h/7d/30d/60d/90d change, volume, CEX and DEX volume split, dominance and tags. That's enough to screen 50 assets and drop stablecoins with a single credit.
- **Daily history keyless** (`v3/cryptocurrency/quotes/historical`), which gave us SMA trend filters and volatility-based position sizing.

## Where it got in the way

1. **Keyless rate limiting is opaque.** The first call of almost every cycle returned HTTP 429 (`error_code 1022`, "limit for anonymous access"), and nothing tells you how long to wait: no `Retry-After` or `X-RateLimit-*` headers. We had to add blind exponential backoff (see `evidence/api_calls.jsonl`). A `Retry-After` header would fix it.
2. **Inconsistent `status.error_code` type.** It's the string `"0"` on keyless responses and the integer `0` on the keyed API. Strict parsers break, so we normalise it in the client.
3. **Version split between keyless and keyed.** `v2/cryptocurrency/quotes/latest` returns 403 (`1005 An API Key is required`) keyless while `v3` works. `v1/fear-and-greed/latest` returned `error_code "500" "system is busy"` with HTTP 200 while `v3` worked. The docs list both, so you find out by trial and error.
4. **`quote` changes shape between versions.** It's a dict keyed by currency in v1/v2 and a list of objects in v3. It's an easy break when you mix versions, which keyless coverage forces you to do.
5. **Fear & Greed historical timestamps are Unix-second strings** (`"1796428800"`), while most endpoints use ISO-8601. Consistent ISO timestamps would help.
6. **HTTP 200 with an error inside.** Some failures come back as HTTP 200 with a non-zero `error_code`, so clients have to check both.
7. **Trending, gainers/losers and OHLCV are key-only.** Those are exactly the attention and candle signals an agent wants. Even a heavily rate-limited keyless version would make agent demos richer.
