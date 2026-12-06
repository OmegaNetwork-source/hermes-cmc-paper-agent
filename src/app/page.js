"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import HermesShell, { NAV } from "../components/HermesShell";
import ChatSidebar from "../components/ChatSidebar";
import ChatView from "../components/ChatView";
import CMCAgentPanel from "../components/CMCAgentPanel";
import { HERMES_PRO_URL } from "../lib/format";

const PF_KEY = "hermes-cmc-paper-portfolio-v1";
const CYCLE_INTENT = /\b(cmc|cycle|regime|market|portfolio|paper|p&l|pnl|orders?|trade|fear|greed|dominance|altcoin|run|analy[sz]e)\b/i;
const uid = () => Math.random().toString(36).slice(2, 10);
const newChat = () => ({ id: uid(), title: "New chat", messages: [] });

function ComingSoon({ label }) {
  return (
    <div className="soon">
      <div className="hero-tile"><img src="/hermes-wing.png" alt="" /></div>
      <h2>{label}</h2>
      <p>Coming in Hermes Pro</p>
      <p style={{ maxWidth: 380, fontSize: 12 }}>This lite, open-source build only includes the CMC paper agent. {label} lives in the full Hermes Pro app.</p>
      <a className="btn-white" href={HERMES_PRO_URL} target="_blank" rel="noopener noreferrer">Open Hermes Pro</a>
    </div>
  );
}

export default function Home() {
  const [view, setView] = useState("chat");
  const [chats, setChats] = useState(() => [newChat()]);
  const [activeId, setActiveId] = useState(() => null);
  const [mode, setMode] = useState("paper");
  const [portfolio, setPortfolio] = useState(null);
  const [latest, setLatest] = useState(null);
  const [error, setError] = useState(null);
  const [running, setRunning] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(PF_KEY);
      if (raw) setPortfolio(JSON.parse(raw));
    } catch {}
  }, []);
  useEffect(() => { setActiveId((id) => id ?? chats[0].id); }, [chats]);

  const active = chats.find((c) => c.id === activeId) || chats[0];
  const patchChat = useCallback((id, fn) => setChats((cs) => cs.map((c) => (c.id === id ? fn(c) : c))), []);
  const savePortfolio = (pf) => {
    setPortfolio(pf);
    try { pf ? localStorage.setItem(PF_KEY, JSON.stringify(pf)) : localStorage.removeItem(PF_KEY); } catch {}
  };

  // One cycle at a time. Returns the brief (or null on error).
  const runCycle = useCallback(async () => {
    if (busy.current) return null;
    busy.current = true;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/cmc-agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, portfolio: mode === "paper" ? portfolio : null }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Cycle failed");
      setLatest(json);
      if (json.portfolio_state) savePortfolio(json.portfolio_state);
      return json;
    } catch (e) {
      setError(e.message);
      throw e;
    } finally {
      busy.current = false;
      setRunning(false);
    }
  }, [mode, portfolio]);

  const send = useCallback(async (text) => {
    const chatId = active.id;
    const userMsg = { id: uid(), role: "user", text };
    patchChat(chatId, (c) => ({ ...c, title: c.messages.length ? c.title : text.slice(0, 40), messages: [...c.messages, userMsg] }));
    const reply = (m) => patchChat(chatId, (c) => ({ ...c, messages: [...c.messages, { id: uid(), role: "bot", ...m }] }));

    if (/\breset\b/i.test(text)) {
      savePortfolio(null);
      reply({ text: "Paper account reset to $10,000 cash. Say \"run CMC cycle\" to start again." });
      return;
    }
    if (!CYCLE_INTENT.test(text)) {
      reply({ text: "This lite build of Hermes Pro only runs the CMC paper agent.\nTry \"run CMC cycle\" for the market regime, a scored watchlist and paper orders. Everything else (engines, wallets, Forge, agents) is in the full Hermes Pro." });
      return;
    }
    if (busy.current) {
      reply({ text: "A cycle is already running. One at a time keeps the CMC API calls polite." });
      return;
    }
    const id = uid();
    const startedAt = Date.now();
    patchChat(chatId, (c) => ({ ...c, messages: [...c.messages, { id, role: "bot", kind: "cmc", status: "running", mode, startedAt }] }));
    const upd = (p) => patchChat(chatId, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === id ? { ...m, ...p } : m)) }));
    try {
      const data = await runCycle();
      if (data) upd({ status: "done", data });
      else upd({ status: "error", error: "A cycle is already running." });
    } catch (e) {
      upd({ status: "error", error: e.message });
    }
  }, [active, mode, patchChat, runCycle]);

  const newConversation = () => {
    const c = newChat();
    setChats((cs) => [c, ...cs]);
    setActiveId(c.id);
    setView("chat");
  };

  const topRight = (
    <a className="top-link" href={HERMES_PRO_URL} target="_blank" rel="noopener noreferrer">Get the full Hermes Pro</a>
  );

  return (
    <HermesShell
      view={view}
      onView={setView}
      topRight={topRight}
      sidebar={view === "chat" ? <ChatSidebar chats={chats} activeId={active.id} onSelect={setActiveId} onNew={newConversation} /> : null}
    >
      {view === "chat" && <ChatView messages={active.messages} onSend={send} onOpenDash={() => setView("cmc")} running={running} />}
      {view === "cmc" && (
        <CMCAgentPanel
          data={latest}
          running={running}
          error={error}
          mode={mode}
          onMode={setMode}
          onRun={() => runCycle().catch(() => {})}
          onReset={() => savePortfolio(null)}
          hasPortfolio={!!portfolio}
        />
      )}
      {!["chat", "cmc"].includes(view) && <ComingSoon label={NAV.find((n) => n.id === view)?.label || "Hermes Pro"} />}
    </HermesShell>
  );
}
