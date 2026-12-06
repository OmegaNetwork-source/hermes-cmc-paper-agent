/**
 * Offline tests for the CMC Paper Agent - port of Python tests to JavaScript.
 * Uses Node's native test runner (node --test).
 *
 * Run: node --test lib/cmc-agent/__tests__/cmc-agent.test.mjs
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CMCClient, redact } from "../client.mjs";
import {
  buildRegime,
  scoreListings,
  enrichWithHistory,
  STABLE_SYMBOLS,
  usd,
  Regime,
} from "../signals.mjs";
import { plan, targetWeights, PLAYBOOK, MAX_WEIGHT } from "../policy.mjs";
import { PaperPortfolio } from "../broker.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FX = join(__dirname, "fixtures");

function loadData(name) {
  const content = readFileSync(join(FX, `${name}.json`), "utf8");
  return JSON.parse(content).data;
}

class FakeCMC extends CMCClient {
  static ROUTES = {
    "/v1/global-metrics/quotes/latest": "v1_global-metrics_quotes_latest",
    "/v3/fear-and-greed/latest": "v3_fear-and-greed_latest",
    "/v3/fear-and-greed/historical": "v3_fear-and-greed_historical",
    "/v1/altcoin-season-index/latest": "v1_altcoin-season-index_latest",
    "/v3/index/cmc20-latest": "v3_index_cmc20-latest",
    "/v1/cryptocurrency/listings/latest": "v1_cryptocurrency_listings_latest",
    "/v3/cryptocurrency/quotes/historical": "v3_cryptocurrency_quotes_historical",
  };

  async get(path) {
    this.calls.push({
      endpoint: path,
      http_status: 200,
      latency_ms: 0,
      cmc_status: { credit_count: 0 },
    });
    return loadData(FakeCMC.ROUTES[path]);
  }
}

describe("Signals", () => {
  let regime;
  let scored;

  test("setup", () => {
    regime = buildRegime(
      loadData("v1_global-metrics_quotes_latest"),
      loadData("v3_fear-and-greed_latest"),
      loadData("v3_fear-and-greed_historical"),
      loadData("v1_altcoin-season-index_latest"),
      loadData("v3_index_cmc20-latest")
    );
    scored = scoreListings(loadData("v1_cryptocurrency_listings_latest"), 50);
  });

  test("regime bounds and label", () => {
    assert.ok(regime.label in PLAYBOOK, `Label ${regime.label} should be in playbook`);
    assert.ok(regime.riskScore >= -1, "Risk score >= -1");
    assert.ok(regime.riskScore <= 1, "Risk score <= 1");
    assert.ok(regime.reasons.length > 0, "Should have reasons");
  });

  test("stablecoins excluded", () => {
    const syms = new Set(scored.map((a) => a.symbol));
    for (const stable of STABLE_SYMBOLS) {
      assert.ok(!syms.has(stable), `${stable} should be excluded`);
    }
    assert.ok(scored.length > 0, "Should score some assets");
  });

  test("v1 and v3 quote shapes", () => {
    assert.equal(usd({ quote: { USD: { price: 1 } } }).price, 1);
    assert.equal(usd({ quote: [{ symbol: "USD", price: 2 }] }).price, 2);
  });

  test("history enrichment", () => {
    const hist = loadData("v3_cryptocurrency_quotes_historical");
    let cid;
    if (typeof hist === "object" && !Array.isArray(hist)) {
      cid = parseInt(Object.keys(hist)[0], 10);
    } else {
      cid = hist.id;
    }
    const a = scored.find((x) => x.cmcId === cid);
    if (a) {
      enrichWithHistory(a, hist);
      assert.ok(a.trendUp !== null, "trendUp should be set");
    }
  });
});

describe("Policy and Broker", () => {
  test("weights respect caps", () => {
    const scored = scoreListings(loadData("v1_cryptocurrency_listings_latest"));
    const w = targetWeights(scored.slice(0, 6), 0.9);
    for (const [sym, val] of Object.entries(w)) {
      assert.ok(val <= MAX_WEIGHT, `${sym} weight ${val} should be <= ${MAX_WEIGHT}`);
    }
  });

  test("stop-loss and take-profit", () => {
    const pf = new PaperPortfolio(2000, 2000);
    pf.buy("AAA", 1, 1000, 10.0, "t");
    pf.buy("BBB", 2, 900, 10.0, "t");

    const regime = new Regime(
      "NEUTRAL", 0, 50, "Neutral", 0, 1e12, 0, 50, 0, 50, 0, 5
    );
    const { orders } = plan(regime, [], pf, { AAA: 8.0, BBB: 13.0 });

    const reasons = {};
    for (const o of orders) {
      reasons[o.symbol] = o.reason;
    }
    assert.ok(reasons.AAA?.includes("stop-loss"), "AAA should have stop-loss");
    assert.ok(reasons.BBB?.includes("take-profit"), "BBB should have take-profit");
  });

  test("paper fills conserve value (minus fees)", () => {
    const pf = new PaperPortfolio(1000, 1000);
    pf.buy("X", 9, 500, 100.0, "t");
    pf.sell("X", 1.0, 100.0, "t");
    assert.ok(pf.cash < 1000, "Should lose some to fees");
    assert.ok(pf.cash > 997, "Should not lose much");
    assert.deepEqual(pf.positions, {});
  });
});

describe("Agent Loop Offline", async () => {
  const { runCycle } = await import("../agent.mjs");

  test("full cycle dry-run does not mutate state", async () => {
    const cmc = new FakeCMC();
    const brief = await runCycle(cmc, null, "dry-run");
    assert.ok("narrative" in brief || brief.portfolio, "Brief should have portfolio/narrative");
    assert.equal(brief.portfolio_state, null, "Dry run should not persist state");
  });

  test("full cycle paper persists", async () => {
    const cmc = new FakeCMC();
    const brief = await runCycle(cmc, null, "paper");
    assert.ok(brief.portfolio_state !== null, "Paper mode should return state");
  });

  test("live mode refused", async () => {
    const cmc = new FakeCMC();
    try {
      await runCycle(cmc, null, "live");
      assert.fail("Should have thrown for live mode");
    } catch (e) {
      assert.ok(e.message.includes("not implemented"), "Should refuse live mode");
    }
  });
});

describe("Client Safety", () => {
  test("keyless vs keyed URLs", () => {
    const keyless = new CMCClient();
    const keyed = new CMCClient({ apiKey: "test-key" });
    assert.ok(keyless.urlFor("/v1/cryptocurrency/listings/latest").includes("/public-api/"));
    assert.ok(!keyed.urlFor("/v1/cryptocurrency/listings/latest").includes("public-api"));
  });

  test("redaction", () => {
    const result = redact('{"X-CMC_PRO_API_KEY": "SECRET123"}', "SECRET123");
    assert.ok(!result.includes("SECRET123"), "Should redact the key");
    assert.ok(result.includes("<REDACTED_CMC_API_KEY>"), "Should have redacted placeholder");
  });
});

describe("Portfolio Persistence", () => {
  test("fromJSON and toJSON roundtrip", () => {
    const pf = new PaperPortfolio(5000, 10000);
    pf.buy("BTC", 1, 2000, 50000, "test");
    const json = pf.toJSON();
    const pf2 = PaperPortfolio.fromJSON(json);
    assert.equal(pf2.cash, pf.cash);
    assert.equal(pf2.startingCash, pf.startingCash);
    assert.ok("BTC" in pf2.positions);
  });
});

describe("Hardening", () => {
  test("rejects malformed portfolio state from the browser", async () => {
    const { PaperPortfolio } = await import("../broker.mjs");
    assert.throws(() => PaperPortfolio.fromJSON({ cash: "lots" }), /invalid portfolio state/);
    assert.throws(() => PaperPortfolio.fromJSON({ cash: 100, positions: { "<script>": { qty: 1, avg_price: 1 } } }), /symbol/);
    assert.throws(() => PaperPortfolio.fromJSON({ cash: 100, positions: { BTC: { qty: -1, avg_price: 1 } } }), /qty/);
    const ok = PaperPortfolio.fromJSON({ cash: 500, starting_cash: 1000, positions: { BTC: { cmc_id: 1, qty: 0.1, avg_price: 4000 } } });
    assert.equal(ok.positions.BTC.qty, 0.1);
  });

  test("caches identical CMC calls briefly and marks them cached", async () => {
    const { CMCClient, clearResponseCache } = await import("../client.mjs");
    clearResponseCache();
    const realFetch = globalThis.fetch;
    let hits = 0;
    globalThis.fetch = async () => {
      hits++;
      return new Response(JSON.stringify({ status: { error_code: 0, credit_count: 1 }, data: { n: hits } }), { status: 200 });
    };
    try {
      const c = new CMCClient({ minInterval: 0 });
      const a = await c.fearGreedLatest();
      const b = await c.fearGreedLatest();
      assert.equal(hits, 1);
      assert.deepEqual(a, b);
      assert.equal(c.calls[1].cached, true);
    } finally {
      globalThis.fetch = realFetch;
      clearResponseCache();
    }
  });
});

describe("Stale-if-error", () => {
  test("serves the last good response when CMC keeps returning 429", async () => {
    const { CMCClient, clearResponseCache } = await import("../client.mjs");
    clearResponseCache();
    const realFetch = globalThis.fetch;
    let mode = "ok";
    globalThis.fetch = async () =>
      mode === "ok"
        ? new Response(JSON.stringify({ status: { error_code: 0 }, data: { v: 1 } }), { status: 200 })
        : new Response(JSON.stringify({ status: { error_code: 1008, error_message: "rate limited" } }), { status: 429 });
    try {
      // prime the cache with a client that caches
      const primer = new CMCClient({ minInterval: 0, cacheTtl: 30_000 });
      await primer.fearGreedLatest();
      mode = "429";
      const c = new CMCClient({ minInterval: 0, maxRetries: 0, cacheTtl: 0 });
      // cacheTtl 0 skips the fresh-cache path but a stale entry still rescues the final failure
      const v = await c.fearGreedLatest();
      assert.deepEqual(v, { v: 1 });
      assert.equal(c.calls.at(-1).stale, true);
      clearResponseCache();
      await assert.rejects(() => new CMCClient({ minInterval: 0, maxRetries: 0 }).fearGreedLatest(), /429/);
    } finally {
      globalThis.fetch = realFetch;
      clearResponseCache();
    }
  });
});
