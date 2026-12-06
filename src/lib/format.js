export const HERMES_PRO_URL = "https://olympus.omeganetwork.co/hermes/pro";

export function usd(n, digits) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "n/a";
  if (digits == null && v !== 0 && Math.abs(v) < 0.01) {
    // tiny prices (PEPE, SHIB): keep 3 significant digits instead of rounding to $0.00
    return `$${v.toPrecision(3)}`;
  }
  const d = digits ?? (Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 1 ? 2 : 4);
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: d === 0 ? 0 : Math.min(2, d), maximumFractionDigits: d });
}

export function money(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "n/a";
  return v.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function pct(n, digits = 2) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "n/a";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;
}

export function compact(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "n/a";
  if (v >= 1e12) return `$${(v / 1e12).toFixed(2)}T`;
  if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  return usd(v);
}

export const sign = (n) => (Number(n) >= 0 ? "up" : "down");
