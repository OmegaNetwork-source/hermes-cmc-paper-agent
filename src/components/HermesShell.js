"use client";

import { IcChat, IcMarkets, IcForge, IcComputer, IcInbox, IcBolt, IcSetup } from "./Icons";

export const NAV = [
  { id: "chat", label: "Chat", Icon: IcChat, live: true },
  { id: "cmc", label: "CMC", Icon: IcMarkets, live: true },
  { id: "forge", label: "Forge", Icon: IcForge },
  { id: "computer", label: "Computer", Icon: IcComputer },
  { id: "inbox", label: "Inbox", Icon: IcInbox },
  { id: "automate", label: "Automate", Icon: IcBolt },
  { id: "setup", label: "Setup", Icon: IcSetup },
];

export default function HermesShell({ view, onView, sidebar, topRight, children }) {
  return (
    <div className="app">
      <nav className="rail" aria-label="Hermes Pro navigation">
        <div className="rail-logo"><img src="/hermes-wing.png" alt="Hermes Pro" /></div>
        {NAV.map(({ id, label, Icon, live }) => (
          <button key={id} className={`rail-btn ${view === id ? "active" : ""}`} onClick={() => onView(id)} title={live ? label : `${label} (coming in Hermes Pro)`}>
            <Icon />
            <span>{label}</span>
            {live && id === "cmc" && <i className="live" />}
          </button>
        ))}
        <div className="rail-spacer" />
        <div className="rail-avatar" title="Demo user">R</div>
      </nav>
      {sidebar}
      <div className="main">
        <header className="topbar">
          <span className="wordmark">Hermes Pro</span>
          <span className="top-pill paper">Paper only</span>
          <span className="top-pill">#BuildwithCMC</span>
          <span className="grow" />
          {topRight}
        </header>
        {children}
      </div>
    </div>
  );
}
