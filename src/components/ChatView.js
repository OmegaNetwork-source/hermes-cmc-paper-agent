"use client";

import { useEffect, useRef, useState } from "react";
import { IcPlus, IcHeadset, IcMic, IcUp, IcChevron } from "./Icons";
import { RegimeCard, StrategyLine, OrdersCard, PortfolioCard } from "./CMCCards";

const SUGGESTIONS = ["Run CMC cycle", "What's the market regime?", "Show my paper portfolio"];

function Elapsed({ since }) {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS(((Date.now() - since) / 1000)), 200);
    return () => clearInterval(t);
  }, [since]);
  return <span>{s.toFixed(1)}s</span>;
}

function BotMessage({ m, onOpenDash }) {
  return (
    <div className="msg-bot">
      <div className="bot-dot"><img src="/hermes-wing.png" alt="" /></div>
      <div className="bot-body">
        {m.kind === "cmc" ? (
          m.status === "running" ? (
            <div className="thinking"><span className="pulse" />Running a {m.mode === "paper" ? "paper" : "dry-run"} cycle against the CoinMarketCap API… <Elapsed since={m.startedAt} /></div>
          ) : m.status === "error" ? (
            <div className="err">{m.error}</div>
          ) : (
            <>
              <div className="para">{m.data.narrative.split("\n\n")[0]}</div>
              <RegimeCard data={m.data} />
              <StrategyLine data={m.data} />
              <OrdersCard data={m.data} />
              <PortfolioCard data={m.data} />
              <div><button className="btn-ghost" onClick={onOpenDash}>Open full CMC dashboard</button></div>
            </>
          )
        ) : (
          <div className="para">{m.text}</div>
        )}
      </div>
    </div>
  );
}

export default function ChatView({ messages, onSend, onOpenDash, running }) {
  const [text, setText] = useState("");
  const scroller = useRef(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [messages]);

  const submit = (e) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText("");
    onSend(t);
  };

  return (
    <>
      <div className="chat-scroll" ref={scroller} style={messages.length ? undefined : { display: "flex", flexDirection: "column" }}>
        {messages.length === 0 ? (
          <div className="hero">
            <div className="hero-tile"><img src="/hermes-wing.png" alt="Hermes Pro" /></div>
            <h1>Hermes Pro</h1>
            <p>The fastest way to do everything in Web3.</p>
            <div className="chips">
              {SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => onSend(s)} disabled={running}>{s}</button>)}
            </div>
          </div>
        ) : (
          <div className="chat-col">
            {messages.map((m) => m.role === "user"
              ? <div key={m.id} className="msg-user">{m.text}</div>
              : <BotMessage key={m.id} m={m} onOpenDash={onOpenDash} />)}
          </div>
        )}
      </div>
      <div className="composer-wrap">
        <form className="composer" onSubmit={submit}>
          <button type="button" className="ic" aria-label="Attach (coming in Hermes Pro)"><IcPlus size={18} /></button>
          <span className="sep" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message Hermes Pro…" aria-label="Message Hermes Pro" autoFocus />
          <button type="button" className="ic" aria-label="Voice (coming in Hermes Pro)"><IcHeadset size={17} /></button>
          <button type="button" className="ic" aria-label="Dictate (coming in Hermes Pro)"><IcMic size={17} /></button>
          <button type="submit" className="send" aria-label="Send"><IcUp size={16} /></button>
        </form>
        <div className="composer-foot">
          <span className="engine"><i />CMC Paper Agent <IcChevron size={12} /></span>
          <span>Try: &ldquo;run CMC cycle&rdquo;</span>
        </div>
      </div>
    </>
  );
}
