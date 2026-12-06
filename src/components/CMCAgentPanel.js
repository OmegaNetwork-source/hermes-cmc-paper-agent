"use client";

import { RegimeCard, StrategyLine, WatchlistCard, OrdersCard, PortfolioCard, ApiLogCard } from "./CMCCards";

export default function CMCAgentPanel({ data, running, error, mode, onMode, onRun, onReset, hasPortfolio }) {
  return (
    <div className="dash">
      <div className="dash-head">
        <div>
          <h2>CMC Paper Agent</h2>
          <p>CoinMarketCap market regime, scored watchlist and simulated orders. Paper only.</p>
        </div>
        <span className="grow" />
        <div className="toggle" role="group" aria-label="Mode">
          <button className={mode === "paper" ? "on" : ""} onClick={() => onMode("paper")}>Paper</button>
          <button className={mode === "dry-run" ? "on" : ""} onClick={() => onMode("dry-run")}>Dry run</button>
        </div>
        {hasPortfolio && <button className="btn-ghost" onClick={onReset} disabled={running}>Reset paper account</button>}
        <button className="btn-white" onClick={onRun} disabled={running}>{running ? "Running…" : "Run cycle"}</button>
      </div>
      {error && <div className="err" style={{ marginBottom: 12 }}>{error}</div>}
      {!data && !running && (
        <div className="empty">
          <h3>No cycle yet</h3>
          <p>Run a cycle to pull live CoinMarketCap data (about 12 API calls) and see what the agent would do.</p>
        </div>
      )}
      {!data && running && <div className="empty"><div className="thinking"><span className="pulse" />Calling the CoinMarketCap API…</div></div>}
      {data && (
        <>
          <div style={{ marginBottom: 12 }}><StrategyLine data={data} /></div>
          <div className="grid">
            <RegimeCard data={data} className="c7" />
            <PortfolioCard data={data} className="c5" />
            <WatchlistCard data={data} className="c7" />
            <OrdersCard data={data} className="c5" />
            <ApiLogCard data={data} className="c12" />
          </div>
          <p className="note" style={{ marginTop: 12 }}>
            Paper trading simulation only. Not financial advice. Data: CoinMarketCap ({data.cmc_access} API) at {new Date(data.ts_utc).toLocaleTimeString()}.
          </p>
        </>
      )}
    </div>
  );
}
