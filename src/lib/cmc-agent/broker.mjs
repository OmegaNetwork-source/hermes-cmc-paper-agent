/**
 * Paper broker. No exchange, no wallet, no keys: fills are simulated at CoinMarketCap prices.
 * Port of hermes_cmc/broker.py
 */

const FEE_RATE = 0.001;   // 10 bps taker fee
const SLIPPAGE = 0.0005;  // 5 bps

export class Position {
  constructor(symbol, cmcId, qty, avgPrice) {
    this.symbol = symbol;
    this.cmcId = cmcId;
    this.qty = qty;
    this.avgPrice = avgPrice;
  }

  get cost() {
    return this.qty * this.avgPrice;
  }

  toDict() {
    return {
      symbol: this.symbol,
      cmc_id: this.cmcId,
      qty: this.qty,
      avg_price: this.avgPrice,
    };
  }
}

export class PaperPortfolio {
  constructor(cash = 10000, startingCash = 10000, positions = {}, ledger = []) {
    this.cash = cash;
    this.startingCash = startingCash;
    this.positions = positions;
    this.ledger = ledger;
  }

  static fromJSON(raw, startingCash = 10000) {
    if (!raw) {
      return new PaperPortfolio(startingCash, startingCash);
    }
    // The browser round-trips this state, so treat it as untrusted input.
    const num = (v, label) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) throw new Error(`invalid portfolio state: ${label}`);
      return n;
    };
    const cash = num(raw.cash, "cash");
    const start = num(raw.starting_cash ?? raw.startingCash ?? startingCash, "starting_cash");
    if (!(start > 0)) throw new Error("invalid portfolio state: starting_cash");
    const entries = Object.entries(raw.positions || {});
    if (entries.length > 60) throw new Error("invalid portfolio state: too many positions");
    const ledger = Array.isArray(raw.ledger) ? raw.ledger.slice(-200) : [];
    const pf = new PaperPortfolio(cash, start, {}, ledger);
    for (const [s, p] of entries) {
      if (!/^[A-Za-z0-9._-]{1,20}$/.test(s)) throw new Error("invalid portfolio state: symbol");
      const avg = num(p.avg_price ?? p.avgPrice, "avg_price");
      if (!(avg > 0)) throw new Error("invalid portfolio state: avg_price");
      pf.positions[s] = new Position(s, p.cmc_id ?? p.cmcId, num(p.qty, "qty"), avg);
    }
    return pf;
  }

  toJSON() {
    const positions = {};
    for (const [s, p] of Object.entries(this.positions)) {
      positions[s] = {
        symbol: p.symbol,
        cmc_id: p.cmcId,
        qty: p.qty,
        avg_price: p.avgPrice,
      };
    }
    return {
      cash: this.cash,
      starting_cash: this.startingCash,
      positions,
      ledger: this.ledger,
    };
  }

  equity(prices) {
    let total = this.cash;
    for (const [s, p] of Object.entries(this.positions)) {
      const px = prices[s] ?? p.avgPrice;
      total += p.qty * px;
    }
    return total;
  }

  weight(symbol, prices) {
    const eq = this.equity(prices);
    const p = this.positions[symbol];
    if (!p || !eq) return 0;
    return (p.qty * (prices[symbol] ?? p.avgPrice)) / eq;
  }

  exposure(prices) {
    const eq = this.equity(prices);
    if (!eq) return 0;
    return (eq - this.cash) / eq;
  }

  buy(symbol, cmcId, usd, price, reason) {
    const maxUsd = this.cash / (1 + FEE_RATE);
    usd = Math.min(usd, maxUsd);
    if (usd < 10) return null;

    const fill = price * (1 + SLIPPAGE);
    const qty = usd / fill;
    const fee = usd * FEE_RATE;
    this.cash -= usd + fee;

    const pos = this.positions[symbol];
    if (pos) {
      pos.avgPrice = (pos.cost + qty * fill) / (pos.qty + qty);
      pos.qty += qty;
    } else {
      this.positions[symbol] = new Position(symbol, cmcId, qty, fill);
    }
    return this._log("BUY", symbol, qty, fill, usd, fee, reason);
  }

  sell(symbol, fraction, price, reason) {
    const pos = this.positions[symbol];
    if (!pos || fraction <= 0) return null;

    const qty = pos.qty * Math.min(1.0, fraction);
    const fill = price * (1 - SLIPPAGE);
    const usd = qty * fill;
    const fee = usd * FEE_RATE;
    const pnl = (fill - pos.avgPrice) * qty - fee;
    this.cash += usd - fee;
    pos.qty -= qty;

    if (pos.qty * fill < 1) {
      delete this.positions[symbol];
    }

    const entry = this._log("SELL", symbol, qty, fill, usd, fee, reason);
    entry.realized_pnl = Math.round(pnl * 100) / 100;
    return entry;
  }

  _log(side, symbol, qty, fill, usd, fee, reason) {
    const e = {
      ts_utc: new Date().toISOString(),
      side,
      symbol,
      qty: Math.round(qty * 100000000) / 100000000,
      price: Math.round(fill * 1000000) / 1000000,
      notional_usd: Math.round(usd * 100) / 100,
      fee_usd: Math.round(fee * 100) / 100,
      reason,
      mode: "PAPER",
    };
    this.ledger.push(e);
    return e;
  }
}

export { FEE_RATE, SLIPPAGE };
