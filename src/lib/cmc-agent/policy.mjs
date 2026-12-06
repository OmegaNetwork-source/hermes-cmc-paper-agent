/**
 * Deterministic, auditable trading policy. The LLM (if any) explains decisions; it never makes them.
 * Port of hermes_cmc/policy.py
 */

const PLAYBOOK = {
  CAPITULATION: { targetExposure: 0.30, maxRank: 10, maxNames: 3, style: "staged contrarian accumulation of majors, only on a confirmed bounce" },
  FEAR: { targetExposure: 0.25, maxRank: 20, maxNames: 3, style: "defensive: large caps with improving momentum" },
  NEUTRAL: { targetExposure: 0.50, maxRank: 30, maxNames: 5, style: "balanced momentum + rebound" },
  GREED: { targetExposure: 0.70, maxRank: 50, maxNames: 6, style: "momentum rotation, alts allowed" },
  EUPHORIA: { targetExposure: 0.25, maxRank: 10, maxNames: 2, style: "take profits, keep only the strongest majors" },
};

const MAX_WEIGHT = 0.20;
const STOP_LOSS = -0.12;
const TAKE_PROFIT = 0.25;
const BAND = 0.02;

export class Order {
  constructor(side, symbol, cmcId, { usd = 0, fraction = 0, price = 0, reason = "" } = {}) {
    this.side = side;
    this.symbol = symbol;
    this.cmcId = cmcId;
    this.usd = usd;
    this.fraction = fraction;
    this.price = price;
    this.reason = reason;
  }

  toDict() {
    return {
      side: this.side,
      symbol: this.symbol,
      cmc_id: this.cmcId,
      usd: Math.round(this.usd * 10000) / 10000,
      fraction: Math.round(this.fraction * 10000) / 10000,
      price: Math.round(this.price * 10000) / 10000,
      reason: this.reason,
    };
  }
}

export function targetExposure(regime) {
  const pb = PLAYBOOK[regime.label];
  if (!pb) return { exposure: 0.5, style: "unknown regime" };

  if (regime.label === "CAPITULATION") {
    const confirmed = (regime.cmc2024hPct || 0) > 0 || regime.fearGreed7dDelta > 0;
    if (!confirmed) {
      return { exposure: 0.10, style: pb.style + " (no bounce confirmation yet: 10% starter only)" };
    }
  }
  const adj = pb.targetExposure * (1 + 0.3 * regime.riskScore);
  return {
    exposure: Math.round(Math.max(0, Math.min(0.9, adj)) * 1000) / 1000,
    style: pb.style,
  };
}

export function select(regime, scored) {
  const pb = PLAYBOOK[regime.label];
  if (!pb) return [];
  const picks = [];
  for (const a of scored) {
    if (a.rank > pb.maxRank || a.score <= 0) continue;
    if (a.trendUp === false && regime.label !== "CAPITULATION") continue;
    picks.push(a);
    if (picks.length >= pb.maxNames) break;
  }
  return picks;
}

export function targetWeights(picks, exposure) {
  if (!picks.length) return {};
  const raw = {};
  for (const a of picks) {
    raw[a.symbol] = Math.max(a.score, 0.01) / Math.max(a.dailyVol || 0.04, 0.02);
  }
  const total = Object.values(raw).reduce((s, v) => s + v, 0);
  const w = {};
  for (const [s, v] of Object.entries(raw)) {
    w[s] = Math.min(MAX_WEIGHT, exposure * v / total);
  }
  return Object.fromEntries(
    Object.entries(w).map(([s, v]) => [s, Math.round(v * 10000) / 10000])
  );
}

export function plan(regime, scored, pf, prices) {
  const { exposure, style } = targetExposure(regime);
  const picks = select(regime, scored);
  const weights = targetWeights(picks, exposure);
  const bySym = new Map(scored.map((a) => [a.symbol, a]));
  const equity = pf.equity(prices);
  const orders = [];

  for (const [sym, pos] of Object.entries(pf.positions)) {
    const px = prices[sym] ?? pos.avgPrice;
    const pnl = px / pos.avgPrice - 1;
    if (pnl <= STOP_LOSS) {
      orders.push(new Order("SELL", sym, pos.cmcId, {
        fraction: 1.0,
        price: px,
        reason: `stop-loss ${(pnl * 100).toFixed(1)}% <= ${(STOP_LOSS * 100).toFixed(0)}%`,
      }));
    } else if (pnl >= TAKE_PROFIT) {
      orders.push(new Order("SELL", sym, pos.cmcId, {
        fraction: 0.5,
        price: px,
        reason: `take-profit ${(pnl * 100).toFixed(1)}%: trim half`,
      }));
    } else if (!(sym in weights)) {
      const a = bySym.get(sym);
      if (!a || a.score < 0 || a.trendUp === false) {
        orders.push(new Order("SELL", sym, pos.cmcId, {
          fraction: 1.0,
          price: px,
          reason: `dropped from ${regime.label} selection (score ${a ? a.score : "n/a"})`,
        }));
      }
    }
  }

  const exiting = new Set(orders.map((o) => o.symbol));

  for (const [sym, tw] of Object.entries(weights)) {
    if (exiting.has(sym)) continue;
    const a = bySym.get(sym);
    if (!a) continue;
    const cw = pf.weight(sym, prices);
    if (cw < tw - BAND) {
      const usdAmt = (tw - cw) * equity;
      orders.push(new Order("BUY", sym, a.cmcId, {
        usd: usdAmt,
        price: a.price,
        reason: `${regime.label}: target ${(tw * 100).toFixed(1)}% (now ${(cw * 100).toFixed(1)}%); score ${a.score >= 0 ? "+" : ""}${a.score.toFixed(2)}, 24h ${a.pct24h >= 0 ? "+" : ""}${a.pct24h.toFixed(1)}%, 7d ${a.pct7d >= 0 ? "+" : ""}${a.pct7d.toFixed(1)}%`,
      }));
    } else if (cw > tw + 2 * BAND && cw > 0) {
      orders.push(new Order("SELL", sym, a.cmcId, {
        fraction: (cw - tw) / cw,
        price: a.price,
        reason: `overweight ${(cw * 100).toFixed(1)}% vs target ${(tw * 100).toFixed(1)}%`,
      }));
    }
  }

  const meta = {
    target_exposure: exposure,
    style,
    target_weights: weights,
    picks: picks.map((a) => a.symbol),
    equity_before: Math.round(equity * 100) / 100,
  };
  return { orders, meta };
}

export function execute(orders, pf) {
  const sortedOrders = [...orders].sort((a, b) => {
    if (a.side === "SELL" && b.side !== "SELL") return -1;
    if (a.side !== "SELL" && b.side === "SELL") return 1;
    return 0;
  });

  const fills = [];
  for (const o of sortedOrders) {
    let f;
    if (o.side === "SELL") {
      f = pf.sell(o.symbol, o.fraction, o.price, o.reason);
    } else {
      f = pf.buy(o.symbol, o.cmcId, o.usd, o.price, o.reason);
    }
    if (f) fills.push(f);
  }
  return fills;
}

export { PLAYBOOK, MAX_WEIGHT, STOP_LOSS, TAKE_PROFIT, BAND };
