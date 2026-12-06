"use client";

import { useState } from "react";
import { IcEdit, IcSearch, IcCrown } from "./Icons";
import { HERMES_PRO_URL } from "../lib/format";

const TEAM = [
  ["SO", "Social Media", "Plans content and drafts posts."],
  ["CT", "CTO", "Researches integrations and recommends defensive security improvements."],
  ["SW", "Software Engineer", "Drafts implementation plans, defensive fixes, and test checklists for review."],
  ["AT", "Attorney", "AI peer reviewer for marketing drafts before owner approval."],
];

export default function ChatSidebar({ chats, activeId, onSelect, onNew }) {
  const [tab, setTab] = useState("chat");
  const [q, setQ] = useState("");
  const shown = chats.filter((c) => c.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <aside className="side">
      <div className="seg">
        <button className={tab === "chat" ? "on" : ""} onClick={() => setTab("chat")}>Chat</button>
        <button className={tab === "agents" ? "on" : ""} onClick={() => setTab("agents")}>Agents</button>
      </div>
      {tab === "chat" ? (
        <>
          <div className="side-h"><span>Chats</span><small>{chats.length} recent</small></div>
          <button className="btn-new" onClick={onNew}><IcEdit size={15} /> New chat</button>
          <label className="search"><IcSearch size={14} /><input placeholder="Search chats" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <div className="chat-list">
            {shown.map((c) => (
              <button key={c.id} className={`chat-row ${c.id === activeId ? "on" : ""}`} onClick={() => onSelect(c.id)}>{c.title}</button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="side-h"><span>My agents</span></div>
          <div className="agents-intro">Choose an agent to see its role and latest work.</div>
          <div className="agent-ceo"><div className="ico"><IcCrown size={16} /></div><b>CMC Analyst</b><small>Live here · reads CoinMarketCap, paper trades</small></div>
          {TEAM.map(([t, n, d]) => (
            <div className="agent-card" key={n}><div className="tag">{t}</div><div><b>{n}</b><p>{d}</p><span className="badge-soon">Coming in Hermes Pro</span></div></div>
          ))}
          <a className="btn-white" style={{ textAlign: "center" }} href={HERMES_PRO_URL} target="_blank" rel="noopener noreferrer">+ Add agent in Hermes Pro</a>
        </>
      )}
    </aside>
  );
}
