/**
 * Turn raw CoinMarketCap payloads into features: a market regime and per-asset scores.
 * Port of hermes_cmc/signals.py
 */

const STABLE_TAGS = new Set([
  "stablecoin", "usd-stablecoin", "fiat-stablecoin", "asset-backed-stablecoin"
]);
const STABLE_SYMBOLS = new Set([
  "USDT", "USDC", "DAI", "FDUSD", "TUSD", "USDE", "USDD", "PYUSD", "USD1", "BUSD", "USDS", "RLUSD"
]);
const WRAPPED_HINTS = ["wrapped", "staked", "bridged"];

function usd(entry) {
  const q = entry.quote;
  if (typeof q === "object" && q !== null && !Array.isArray(q)) {
    return q.USD || Object.values(q)[0] || {};
  }
  if (Array.isArray(q)) {
    const found = q.find((item) => item.symbol === "USD");
    return found || q[0] || {};
  }
  return {};
}

function tags(entry) {
  const out = new Set();
  for (const t of entry.tags || []) {
    if (typeof t === "object" && t !== null) {
      out.add(t.slug);
    } else {
      out.add(t);
    }
  }
  return out;
}

export function isTradeable(entry) {
  const sym = (entry.symbol || "").toUpperCase();
  const name = (entry.name || "").toLowerCase();
  if (STABLE_SYMBOLS.has(sym)) return false;
  const entryTags = tags(entry);
  for (const st of STABLE_TAGS) {
    if (entryTags.has(st)) return false;
  }
  for (const h of WRAPPED_HINTS) {
    if (name.includes(h)) return false;
  }
  return true;
}

function clamp(x, lo = -1.0, hi = 1.0) {
  return Math.max(lo, Math.min(hi, x));
}

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function pstdev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  const variance = arr.reduce((sum, x) => sum + (x - m) ** 2, 0) / arr.length;
  return Math.sqrt(variance);
}

export class Regime {
  constructor(label, riskScore, fearGreed, fearGreedLabel, fearGreed7dDelta,
    totalMcapUsd, totalMcap24hPct, btcDominance, btcDominance24hPct,
    altcoinSeasonIndex, cmc2024hPct, stablecoinMcapShare, reasons = []) {
    this.label = label;
    this.riskScore = riskScore;
    this.fearGreed = fearGreed;
    this.fearGreedLabel = fearGreedLabel;
    this.fearGreed7dDelta = fearGreed7dDelta;
    this.totalMcapUsd = totalMcapUsd;
    this.totalMcap24hPct = totalMcap24hPct;
    this.btcDominance = btcDominance;
    this.btcDominance24hPct = btcDominance24hPct;
    this.altcoinSeasonIndex = altcoinSeasonIndex;
    this.cmc2024hPct = cmc2024hPct;
    this.stablecoinMcapShare = stablecoinMcapShare;
    this.reasons = reasons;
  }

  toDict() {
    return {
      label: this.label,
      risk_score: this.riskScore,
      fear_greed: this.fearGreed,
      fear_greed_label: this.fearGreedLabel,
      fear_greed_7d_delta: this.fearGreed7dDelta,
      total_mcap_usd: this.totalMcapUsd,
      total_mcap_24h_pct: this.totalMcap24hPct,
      btc_dominance: this.btcDominance,
      btc_dominance_24h_pct: this.btcDominance24hPct,
      altcoin_season_index: this.altcoinSeasonIndex,
      cmc20_24h_pct: this.cmc2024hPct,
      stablecoin_mcap_share: this.stablecoinMcapShare,
      reasons: this.reasons,
    };
  }
}

export function buildRegime(globalMetrics, fgLatest, fgHist, altseason, cmc20) {
  const usdQuote = globalMetrics.quote?.USD || globalMetrics.quote || {};
  const fg = parseInt(fgLatest.value, 10);
  const histVals = (fgHist || []).map((p) => parseInt(p.value, 10));
  const prior = histVals.length > 1 ? histVals.slice(1, 8) : [];
  const fgDelta = prior.length ? fg - mean(prior) : 0;
  const mcapPct = parseFloat(usdQuote.total_market_cap_yesterday_percentage_change || 0);
  const dom = parseFloat(globalMetrics.btc_dominance || 0);
  const domPct = parseFloat(globalMetrics.btc_dominance_24h_percentage_change || 0);
  const altIdx = altseason && "altcoin_index" in altseason ? parseInt(altseason.altcoin_index, 10) : null;
  const c20 = cmc20 && "value_24h_percentage_change" in cmc20 ? parseFloat(cmc20.value_24h_percentage_change) : null;
  const stableShare = (parseFloat(usdQuote.stablecoin_market_cap || 0) / parseFloat(usdQuote.total_market_cap)) * 100;

  const reasons = [];
  const sentiment = (fg - 50) / 50;
  const sentimentTrend = clamp(fgDelta / 15);
  const breadth = clamp(mcapPct / 5);
  const rotation = clamp(((altIdx ?? 50) - 50) / 40);
  const dominance = clamp(-domPct / 2);
  const momentum = clamp((c20 ?? 0) / 6);

  const risk = clamp(
    0.30 * sentiment + 0.15 * sentimentTrend + 0.20 * breadth +
    0.10 * rotation + 0.05 * dominance + 0.20 * momentum
  );

  let label;
  if (fg <= 12) {
    label = "CAPITULATION";
    reasons.push(`Fear & Greed at ${fg} (${fgLatest.value_classification || "Extreme Fear"}): historically a contrarian accumulation zone`);
  } else if (fg <= 35) {
    label = "FEAR";
  } else if (fg < 65) {
    label = "NEUTRAL";
  } else if (fg < 85) {
    label = "GREED";
  } else {
    label = "EUPHORIA";
    reasons.push(`Fear & Greed at ${fg}: crowded long, de-risk`);
  }

  reasons.push(`Total market cap ${mcapPct >= 0 ? "+" : ""}${mcapPct.toFixed(2)}% vs yesterday ($${(parseFloat(usdQuote.total_market_cap) / 1e12).toFixed(2)}T)`);
  reasons.push(`Fear & Greed ${fg} vs prior-week avg: ${fgDelta >= 0 ? "+" : ""}${fgDelta.toFixed(1)}`);
  if (c20 !== null) {
    reasons.push(`CMC20 index ${c20 >= 0 ? "+" : ""}${c20.toFixed(2)}% over 24h`);
  }
  if (altIdx !== null) {
    const altLabel = altIdx >= 75 ? "alt-led" : altIdx <= 25 ? "BTC-led" : "mixed";
    reasons.push(`Altcoin Season Index ${altIdx}/100 (${altLabel})`);
  }
  reasons.push(`BTC dominance ${dom.toFixed(2)}% (${domPct >= 0 ? "+" : ""}${domPct.toFixed(2)}% 24h); stablecoins ${stableShare.toFixed(1)}% of total cap`);

  return new Regime(
    label,
    Math.round(risk * 1000) / 1000,
    fg,
    fgLatest.value_classification || "",
    Math.round(fgDelta * 100) / 100,
    parseFloat(usdQuote.total_market_cap),
    Math.round(mcapPct * 1000) / 1000,
    Math.round(dom * 1000) / 1000,
    Math.round(domPct * 1000) / 1000,
    altIdx,
    c20,
    Math.round(stableShare * 100) / 100,
    reasons
  );
}

export class AssetScore {
  constructor(cmcId, symbol, name, rank, price, marketCap,
    pct1h, pct24h, pct7d, pct30d, turnover, momentum, rebound, score) {
    this.cmcId = cmcId;
    this.symbol = symbol;
    this.name = name;
    this.rank = rank;
    this.price = price;
    this.marketCap = marketCap;
    this.pct1h = pct1h;
    this.pct24h = pct24h;
    this.pct7d = pct7d;
    this.pct30d = pct30d;
    this.turnover = turnover;
    this.momentum = momentum;
    this.rebound = rebound;
    this.score = score;
    this.trendUp = null;
    this.dailyVol = null;
    this.notes = [];
  }

  toDict() {
    return {
      cmc_id: this.cmcId,
      symbol: this.symbol,
      name: this.name,
      rank: this.rank,
      price: this.price,
      market_cap: this.marketCap,
      pct_1h: this.pct1h,
      pct_24h: this.pct24h,
      pct_7d: this.pct7d,
      pct_30d: this.pct30d,
      turnover: this.turnover,
      momentum: this.momentum,
      rebound: this.rebound,
      score: this.score,
      trend_up: this.trendUp,
      daily_vol: this.dailyVol,
      notes: this.notes,
    };
  }
}

export function scoreListings(listings, topN = 50) {
  const out = [];
  for (const e of listings) {
    if (!isTradeable(e) || (e.cmc_rank || 9999) > topN) {
      continue;
    }
    const q = usd(e);
    const mcap = parseFloat(q.market_cap || 0);
    const vol = parseFloat(q.volume_24h || 0);
    if (mcap <= 0 || !q.price) {
      continue;
    }
    const p1 = parseFloat(q.percent_change_1h || 0);
    const p24 = parseFloat(q.percent_change_24h || 0);
    const p7 = parseFloat(q.percent_change_7d || 0);
    const p30 = parseFloat(q.percent_change_30d || 0);
    const turnover = vol / mcap;
    const momentum = clamp(0.15 * clamp(p1 / 2) + 0.45 * clamp(p24 / 10) + 0.40 * clamp(p7 / 25));
    const rebound = p24 > 0 && p7 < 0 ? clamp(p24 / 10) * clamp(-p7 / 25) : 0;
    const liquidity = clamp(Math.log10(Math.max(turnover, 1e-4) / 0.03));
    const rank = parseInt(e.cmc_rank, 10) || 9999;
    const sizeBonus = rank <= 10 ? 0.15 : rank <= 25 ? 0.05 : 0;
    const score = 0.45 * momentum + 0.25 * rebound + 0.15 * liquidity + sizeBonus;

    out.push(new AssetScore(
      parseInt(e.id, 10),
      e.symbol,
      e.name,
      rank,
      parseFloat(q.price),
      mcap,
      p1, p24, p7, p30,
      Math.round(turnover * 10000) / 10000,
      Math.round(momentum * 1000) / 1000,
      Math.round(rebound * 1000) / 1000,
      Math.round(score * 1000) / 1000
    ));
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

export function enrichWithHistory(asset, hist) {
  let node = hist;
  if (typeof hist === "object" && hist !== null && String(asset.cmcId) in hist) {
    node = hist[String(asset.cmcId)];
  }
  if (Array.isArray(node)) {
    node = node[0] || {};
  }
  const quotes = (node || {}).quotes || [];
  const closes = quotes
    .map((q) => parseFloat(usd(q).price || 0))
    .filter((c) => c > 0);

  if (closes.length >= 8) {
    const sma7 = mean(closes.slice(-7));
    const sma20 = closes.length >= 20 ? mean(closes.slice(-20)) : mean(closes);
    const rets = [];
    for (let i = 1; i < closes.length; i++) {
      rets.push(closes[i] / closes[i - 1] - 1);
    }
    asset.trendUp = sma7 > sma20;
    asset.dailyVol = rets.length > 1 ? Math.round(pstdev(rets) * 10000) / 10000 : null;
    const smaLen = Math.min(20, closes.length);
    asset.notes.push(`SMA7 ${asset.trendUp ? ">" : "<"} SMA${smaLen}; daily vol ${(asset.dailyVol * 100).toFixed(1)}%`);
  }
  return asset;
}

export { usd, STABLE_SYMBOLS, STABLE_TAGS };
