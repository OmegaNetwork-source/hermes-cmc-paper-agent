/**
 * CoinMarketCap API client - port of hermes_cmc/client.py
 * Two modes: keyed (X-CMC_PRO_API_KEY header) or keyless (/public-api prefix, shared rate limit)
 */

const BASE = "https://pro-api.coinmarketcap.com";
const KEYLESS_PREFIX = "/public-api";
const USER_AGENT = "hermes-cmc-paper-agent/0.1 (+#BuildwithCMC)";

export class CMCError extends Error {
  constructor(status, code, message, path) {
    super(`CMC ${path} -> HTTP ${status} error_code=${code}: ${message}`);
    this.status = status;
    this.code = code;
    this.cmcMessage = message;
    this.path = path;
  }
}

function redact(text, secret) {
  if (secret) {
    return text.split(secret).join("<REDACTED_CMC_API_KEY>");
  }
  return text;
}

// Short-lived response cache shared by every request in this server process.
// A full cycle is ~12 calls; this keeps repeat clicks fast and polite to CMC.
const CACHE_TTL_MS = 30_000;
// If CMC keeps answering 429/5xx, fall back to the last good response up to this old.
const STALE_MAX_MS = 10 * 60_000;
const responseCache = new Map();

export function clearResponseCache() {
  responseCache.clear();
}

export class CMCClient {
  constructor({ apiKey = null, timeout = 20000, maxRetries = 4, minInterval = 350, cacheTtl = CACHE_TTL_MS } = {}) {
    this.apiKey = apiKey;
    this.timeout = timeout;
    this.maxRetries = maxRetries;
    this.minInterval = minInterval;
    this.cacheTtl = cacheTtl;
    this.calls = [];
    this._lastCall = 0;
  }

  static fromEnv() {
    const key = typeof process !== "undefined" ? process.env.CMC_API_KEY : null;
    return new CMCClient({ apiKey: key || null });
  }

  get mode() {
    return this.apiKey ? "keyed" : "keyless";
  }

  urlFor(path, params = null) {
    path = "/" + path.replace(/^\//, "");
    const prefix = this.apiKey ? "" : KEYLESS_PREFIX;
    const q = params && Object.keys(params).length > 0
      ? "?" + new URLSearchParams(params).toString()
      : "";
    return `${BASE}${prefix}${path}${q}`;
  }

  async get(path, params = {}) {
    const cleanParams = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v != null)
    );
    const url = this.urlFor(path, cleanParams);
    const headers = {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    };
    if (this.apiKey) {
      headers["X-CMC_PRO_API_KEY"] = this.apiKey;
    }

    const cacheKey = `${this.mode}:${url}`;
    const hit = this.cacheTtl > 0 ? responseCache.get(cacheKey) : null;
    if (hit && Date.now() - hit.at < this.cacheTtl) {
      this._record(path, cleanParams, 200, 0, new Date().toISOString(), hit.payload, headers, true);
      return hit.payload.data;
    }

    let delay = 1500;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const wait = this.minInterval - (Date.now() - this._lastCall);
      if (wait > 0) {
        await new Promise((r) => setTimeout(r, wait));
      }
      this._lastCall = Date.now();
      const started = new Date().toISOString();
      const t0 = Date.now();

      let status, body;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeout);
        const res = await fetch(url, { headers, signal: controller.signal });
        clearTimeout(timeoutId);
        status = res.status;
        body = await res.text();
      } catch (e) {
        if (e.name === "AbortError") {
          status = 0;
          body = JSON.stringify({ error: "timeout" });
        } else {
          status = 0;
          body = JSON.stringify({ error: e.message });
        }
      }
      const ms = Date.now() - t0;

      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        payload = { raw: body.slice(0, 500) };
      }

      const st = typeof payload === "object" && payload !== null ? payload.status || {} : {};
      let code = st.error_code ?? (status === 200 ? 0 : status);
      let codeInt;
      try {
        codeInt = parseInt(code, 10);
      } catch {
        codeInt = -1;
      }
      if (isNaN(codeInt)) codeInt = -1;

      this._record(path, cleanParams, status, ms, started, payload, headers);

      const retryable = status === 429 || [500, 1008, 1011].includes(codeInt) || status >= 500;
      if (status === 200 && codeInt === 0) {
        if (this.cacheTtl > 0) responseCache.set(cacheKey, { at: Date.now(), payload });
        return payload.data;
      }
      if (retryable && attempt < this.maxRetries) {
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }
      const old = responseCache.get(cacheKey);
      if (old && Date.now() - old.at < STALE_MAX_MS) {
        this._record(path, cleanParams, 200, 0, new Date().toISOString(), old.payload, headers, true, true);
        return old.payload.data;
      }
      throw new CMCError(status, code, st.error_message || String(payload).slice(0, 200), path);
    }
    throw new CMCError(0, -1, "exhausted retries", path);
  }

  _record(path, params, status, ms, started, payload, headers, cached = false, stale = false) {
    const entry = {
      ts_utc: started,
      mode: this.mode,
      method: "GET",
      url: this.urlFor(path, params),
      endpoint: "/" + path.replace(/^\//, ""),
      params,
      request_headers: Object.fromEntries(
        Object.entries(headers).map(([k, v]) =>
          [k, k === "X-CMC_PRO_API_KEY" ? "<REDACTED_CMC_API_KEY>" : v]
        )
      ),
      http_status: status,
      latency_ms: ms,
      cached,
      stale,
      cmc_status: typeof payload === "object" && payload !== null ? payload.status : null,
    };
    this.calls.push(entry);
  }

  async listingsLatest(limit = 100, convert = "USD") {
    return this.get("/v1/cryptocurrency/listings/latest", { limit, convert });
  }

  async quotesLatest(symbols, convert = "USD") {
    return this.get("/v3/cryptocurrency/quotes/latest", {
      symbol: symbols.join(","),
      convert,
    });
  }

  async quotesHistorical(cmcId, count = 30, interval = "daily") {
    return this.get("/v3/cryptocurrency/quotes/historical", {
      id: cmcId,
      count,
      interval,
    });
  }

  async globalMetrics() {
    return this.get("/v1/global-metrics/quotes/latest");
  }

  async fearGreedLatest() {
    return this.get("/v3/fear-and-greed/latest");
  }

  async fearGreedHistorical(limit = 14) {
    return this.get("/v3/fear-and-greed/historical", { limit });
  }

  async altcoinSeason() {
    return this.get("/v1/altcoin-season-index/latest");
  }

  async cmc20Latest() {
    return this.get("/v3/index/cmc20-latest");
  }

  async simplePrice(symbols, convert = "USD") {
    return this.get("/v2/simple/price", {
      symbol: symbols.join(","),
      convert,
    });
  }
}

export { redact };
