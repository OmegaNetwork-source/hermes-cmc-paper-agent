import { usd, money, pct, compact, sign } from "../lib/format";

function Card({ eyebrow, tag, right, children, className = "" }) {
  return (
    <section className={`card ${className}`}>
      <div className="card-h">
        <div className="eyebrow">{tag && <b>{tag}</b>}{eyebrow}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Stat({ k, v, s, cls = "" }) {
  return (
    <div className="stat">
      <div className="k">{k}</div>
      <div className={`v ${cls}`}>{v}</div>
      {s ? <div className="s">{s}</div> : null}
    </div>
  );
}

export function RegimeCard({ data, className }) {
  const r = data.regime;
  const fg = Number(r.fear_greed);
  const alt = r.altcoin_season_index;
  return (
    <Card tag="CMC AGENT" eyebrow="Market regime" className={className} right={<span className="eyebrow">{data.cmc_access} API</span>}>
      <div className="regime">
        <span className={`regime-tag ${r.label}`}>{r.label}</span>
        <span className="muted">risk score {r.risk_score >= 0 ? "+" : ""}{Number(r.risk_score).toFixed(2)}</span>
      </div>
      <div className="stat-grid">
        <Stat k="Fear & Greed" v={Number.isFinite(fg) ? fg : "n/a"} s={r.fear_greed_label} />
        <Stat k="CMC20 24h" v={r.cmc20_24h_pct == null ? "n/a" : pct(r.cmc20_24h_pct)} cls={r.cmc20_24h_pct == null ? "" : sign(r.cmc20_24h_pct)} s="large-cap index" />
        <Stat k="Altcoin season" v={alt == null ? "n/a" : `${alt}/100`} s={alt == null ? "" : alt >= 75 ? "alt-led" : alt <= 25 ? "BTC-led" : "mixed"} />
        <Stat k="BTC dominance" v={`${Number(r.btc_dominance).toFixed(1)}%`} s={`${pct(r.btc_dominance_24h_pct)} 24h`} />
        <Stat k="Total market cap" v={compact(r.total_mcap_usd)} s={`${pct(r.total_mcap_24h_pct)} 24h`} />
        <Stat k="Stablecoin share" v={`${Number(r.stablecoin_mcap_share).toFixed(1)}%`} s="of total cap" />
      </div>
      {Number.isFinite(fg) && <div className="gauge"><i style={{ left: `${Math.max(0, Math.min(100, fg))}%` }} /></div>}
      {r.reasons?.length > 0 && <div className="reasons">{r.reasons.map((x, i) => <div key={i}>{x}</div>)}</div>}
    </Card>
  );
}

export function StrategyLine({ data }) {
  const m = data.plan_meta;
  return (
    <div className="note" style={{ fontSize: 12, color: "var(--muted)" }}>
      Strategy: <span style={{ color: "var(--text)" }}>{m.style}</span>. Target exposure{" "}
      <b style={{ color: "var(--text)" }}>{(m.target_exposure * 100).toFixed(0)}%</b>
      {m.picks?.length ? <> across <b style={{ color: "var(--text)" }}>{m.picks.join(", ")}</b></> : null}.
    </div>
  );
}

export function WatchlistCard({ data, className }) {
  const rows = data.top_scores || [];
  return (
    <Card tag="CMC AGENT" eyebrow="Scored watchlist" className={className} right={<span className="eyebrow">top {rows.length} of 50</span>}>
      <table>
        <thead><tr><th>Asset</th><th>Price</th><th>24h</th><th>7d</th><th>Trend</th><th>Score</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.cmc_id}>
              <td className="asset"><b>{a.symbol}</b><small>#{a.rank} {a.name}</small></td>
              <td>{usd(a.price)}</td>
              <td className={sign(a.pct_24h)}>{pct(a.pct_24h)}</td>
              <td className={sign(a.pct_7d)}>{pct(a.pct_7d)}</td>
              <td className={a.trend_up ? "up" : "muted"}>{a.trend_up ? "SMA7 > 20" : "SMA7 < 20"}</td>
              <td className={sign(a.score)} style={{ fontWeight: 700 }}>{a.score >= 0 ? "+" : ""}{Number(a.score).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

export function OrdersCard({ data, className }) {
  const orders = data.orders || [];
  const paper = data.mode === "paper";
  return (
    <Card tag="PAPER" eyebrow={paper ? "Orders & fills" : "Planned orders (dry run)"} className={className}
      right={<span className="eyebrow">{orders.length} planned · {data.fills?.length || 0} filled</span>}>
      {orders.length === 0 && <div className="muted">No orders needed: portfolio is already inside its target bands.</div>}
      {orders.map((o, i) => (
        <div className="order" key={`${o.symbol}-${i}`}>
          <div className="order-top">
            <span className={`side-tag ${o.side}`}>{o.side}</span>
            <span>{o.symbol}</span>
            <span className="muted" style={{ fontWeight: 400 }}>@ {usd(o.price)}</span>
            <span className="amt">{o.side === "BUY" ? money(o.usd) : `${Math.round(o.fraction * 100)}% of position`}</span>
          </div>
          <p>{o.reason}</p>
        </div>
      ))}
    </Card>
  );
}

export function PortfolioCard({ data, className }) {
  const p = data.portfolio;
  const pos = Object.entries(p.positions || {});
  const pnl = Number(p.pnl_pct);
  const paper = data.mode === "paper";
  return (
    <Card tag="PAPER" eyebrow="Portfolio & P&L" className={className} right={<span className="eyebrow">{paper ? "paper account" : "dry run: nothing saved"}</span>}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, marginBottom: 10 }}>
        <span className="pnl-big">{money(p.equity)}</span>
        <span className={sign(pnl)} style={{ fontWeight: 700 }}>{pct(pnl)}</span>
        <span className="muted">since {money(p.starting_cash ?? 10000)} start</span>
      </div>
      <div className="stat-grid" style={{ marginBottom: pos.length ? 10 : 0 }}>
        <Stat k="Cash" v={money(p.cash)} />
        <Stat k="Exposure" v={`${(p.exposure * 100).toFixed(0)}%`} s={`target ${(data.plan_meta.target_exposure * 100).toFixed(0)}%`} />
        <Stat k="Positions" v={pos.length} />
      </div>
      {pos.length > 0 && (
        <table>
          <thead><tr><th>Position</th><th>Qty</th><th>Avg</th><th>Mark</th><th>P&L</th></tr></thead>
          <tbody>
            {pos.map(([s, x]) => {
              const d = (x.mark / x.avg_price - 1) * 100;
              return (
                <tr key={s}>
                  <td className="asset"><b>{s}</b></td>
                  <td>{x.qty < 1 ? x.qty.toFixed(4) : x.qty.toFixed(2)}</td>
                  <td>{usd(x.avg_price)}</td>
                  <td>{usd(x.mark)}</td>
                  <td className={sign(d)}>{pct(d)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="note" style={{ marginTop: 8 }}>Simulated fills at CMC prices with 10 bps fee and 5 bps slippage. No wallet, no exchange, no real trades.</div>
    </Card>
  );
}

export function ApiLogCard({ data, className }) {
  const calls = data.api_calls || [];
  const credits = calls.reduce((a, c) => a + (c.credit_count || 0), 0);
  const ms = calls.reduce((a, c) => a + (c.latency_ms || 0), 0);
  return (
    <Card tag="CMC" eyebrow="API call log" className={className} right={<span className="eyebrow">{calls.length} calls · {credits} credits · {ms} ms</span>}>
      <table>
        <thead><tr><th>Endpoint</th><th>HTTP</th><th>ms</th><th>Credits</th></tr></thead>
        <tbody>
          {calls.map((c, i) => (
            <tr key={i}>
              <td className="mono" style={{ textAlign: "left" }}>{c.endpoint}{c.stale ? " (stale cache after CMC error)" : c.cached ? " (cached)" : ""}</td>
              <td className={c.http_status === 200 ? "up" : "down"}>{c.http_status}</td>
              <td>{c.latency_ms}</td>
              <td>{c.credit_count ?? "n/a"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
