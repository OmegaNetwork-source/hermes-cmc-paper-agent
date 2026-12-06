/**
 * One agent cycle: observe (CMC) -> orient (regime + scores) -> decide (policy) -> act (paper) -> explain.
 * Port of hermes_cmc/agent.py
 */

import { PaperPortfolio } from "./broker.mjs";
import { buildRegime, scoreListings, enrichWithHistory, usd } from "./signals.mjs";
import * as policy from "./policy.mjs";

export async function observeMarket(cmc) {
  const gm = await cmc.globalMetrics();
  const fg = await cmc.fearGreedLatest();
  let fgh = null;
  try {
    fgh = await cmc.fearGreedHistorical(8);
  } catch {
    // historical may fail on keyless
  }
  let alt = null;
  try {
    alt = await cmc.altcoinSeason();
  } catch {
    // may be 403 on keyless
  }
  let c20 = null;
  try {
    c20 = await cmc.cmc20Latest();
  } catch {
    // may be 403 on keyless
  }
  return buildRegime(gm, fg, fgh, alt, c20);
}

export async function screen(cmc, topN = 50, historyFor = 6) {
  const listings = await cmc.listingsLatest(Math.max(topN + 20, 60));
  const scored = scoreListings(listings, topN);
  for (const a of scored.slice(0, historyFor)) {
    try {
      const hist = await cmc.quotesHistorical(a.cmcId, 30);
      enrichWithHistory(a, hist);
    } catch (e) {
      a.notes.push(`history unavailable: ${e.constructor.name}`);
    }
  }
  return scored;
}

export async function runCycle(cmc, portfolioState, mode = "dry-run", topN = 50, startingCash = 10000) {
  if (mode !== "dry-run" && mode !== "paper") {
    throw new Error("live trading is intentionally not implemented");
  }

  const pf = PaperPortfolio.fromJSON(portfolioState, startingCash);
  const regime = await observeMarket(cmc);
  const scored = await screen(cmc, topN);

  const prices = {};
  for (const a of scored) {
    prices[a.symbol] = a.price;
  }

  const missing = Object.keys(pf.positions).filter((s) => !(s in prices));
  if (missing.length) {
    try {
      const quotes = await cmc.quotesLatest(missing);
      for (const q of quotes || []) {
        prices[q.symbol] = parseFloat(usd(q).price);
      }
    } catch {
      // ignore quote failures for missing
    }
  }

  const { orders, meta } = policy.plan(regime, scored, pf, prices);
  const fills = mode === "paper" ? policy.execute(orders, pf) : [];

  const equity = pf.equity(prices);
  const positionsDict = {};
  for (const [s, p] of Object.entries(pf.positions)) {
    positionsDict[s] = {
      qty: Math.round(p.qty * 100000000) / 100000000,
      avg_price: Math.round(p.avgPrice * 1000000) / 1000000,
      mark: Math.round((prices[s] ?? p.avgPrice) * 1000000) / 1000000,
    };
  }

  const brief = {
    ts_utc: new Date().toISOString(),
    mode,
    cmc_access: cmc.mode,
    regime: regime.toDict(),
    plan_meta: meta,
    top_scores: scored.slice(0, 10).map((a) => a.toDict()),
    orders: orders.map((o) => o.toDict()),
    fills,
    ledger: pf.ledger.slice(-20).reverse(),
    portfolio: {
      starting_cash: pf.startingCash,
      cash: Math.round(pf.cash * 100) / 100,
      equity: Math.round(equity * 100) / 100,
      pnl_pct: Math.round((equity / pf.startingCash - 1) * 100 * 1000) / 1000,
      exposure: Math.round(pf.exposure(prices) * 10000) / 10000,
      positions: positionsDict,
    },
    portfolio_state: mode === "paper" ? { ...pf.toJSON(), ledger: pf.ledger.slice(-50) } : null,
    api_calls: cmc.calls.map((c) => ({
      endpoint: c.endpoint,
      http_status: c.http_status,
      latency_ms: c.latency_ms,
      cached: !!c.cached,
      stale: !!c.stale,
      credit_count: c.cmc_status?.credit_count ?? null,
    })),
  };

  return brief;
}

export function generateNarrative(brief) {
  const r = brief.regime;
  const p = brief.portfolio;
  const meta = brief.plan_meta;

  let narrative = `Market regime is ${r.label} with a risk score of ${r.risk_score >= 0 ? "+" : ""}${r.risk_score.toFixed(2)}. `;
  narrative += `Fear & Greed Index at ${r.fear_greed} (${r.fear_greed_label}). `;

  if (r.cmc20_24h_pct !== null) {
    narrative += `CMC20 index moved ${r.cmc20_24h_pct >= 0 ? "+" : ""}${r.cmc20_24h_pct.toFixed(2)}% in 24h. `;
  }

  narrative += `\n\nStrategy: ${meta.style}. `;
  narrative += `Target exposure ${(meta.target_exposure * 100).toFixed(0)}%. `;

  if (meta.picks.length) {
    narrative += `Picks: ${meta.picks.join(", ")}. `;
  }

  if (brief.orders.length) {
    narrative += `\n\n${brief.orders.length} order(s) planned: `;
    const orderSummary = brief.orders.map((o) => {
      if (o.side === "BUY") {
        return `BUY $${o.usd.toFixed(0)} of ${o.symbol}`;
      } else {
        return `SELL ${(o.fraction * 100).toFixed(0)}% of ${o.symbol}`;
      }
    });
    narrative += orderSummary.join("; ") + ". ";
  } else {
    narrative += "\n\nNo orders needed. ";
  }

  narrative += `\n\nPortfolio: equity $${p.equity.toLocaleString(undefined, { minimumFractionDigits: 2 })}, `;
  narrative += `${p.pnl_pct >= 0 ? "+" : ""}${p.pnl_pct.toFixed(2)}% P&L, `;
  narrative += `${(p.exposure * 100).toFixed(0)}% exposure.`;

  return narrative;
}
