import { CMCClient } from "../../../lib/cmc-agent/client.mjs";
import { observeMarket, runCycle, generateNarrative } from "../../../lib/cmc-agent/agent.mjs";

// Always run on the server per request: this route talks to CoinMarketCap.
export const dynamic = "force-dynamic";

function callLog(cmc) {
  return cmc.calls.map((c) => ({
    endpoint: c.endpoint,
    http_status: c.http_status,
    latency_ms: c.latency_ms,
    cached: !!c.cached,
    stale: !!c.stale,
  }));
}

function fail(cmc, e, status = 500) {
  console.error("CMC Agent error:", e?.message || e);
  return Response.json(
    { ok: false, error: e?.message || "CMC Agent failed", cmc_access: cmc.mode, api_calls: callLog(cmc) },
    { status }
  );
}

// GET /api/cmc-agent?action=regime   -> market regime only (cheap, 5 CMC calls)
// GET /api/cmc-agent?action=run      -> one dry-run cycle (no state kept)
export async function GET(request) {
  const action = new URL(request.url).searchParams.get("action") || "regime";
  const cmc = CMCClient.fromEnv();
  try {
    if (action === "regime") {
      const regime = await observeMarket(cmc);
      return Response.json({ ok: true, regime: regime.toDict(), cmc_access: cmc.mode, api_calls: callLog(cmc) });
    }
    if (action === "run") {
      const brief = await runCycle(cmc, null, "dry-run");
      brief.narrative = generateNarrative(brief);
      return Response.json({ ok: true, ...brief });
    }
    return Response.json({ ok: false, error: `Unknown action: ${action}` }, { status: 400 });
  } catch (e) {
    return fail(cmc, e);
  }
}

// POST { mode: "paper" | "dry-run", portfolio?: <paper state> } -> one full cycle.
// The paper portfolio lives in the browser (localStorage); the server keeps no state.
export async function POST(request) {
  const cmc = CMCClient.fromEnv();
  try {
    const body = await request.json().catch(() => ({}));
    const mode = body.mode === "paper" ? "paper" : "dry-run";
    const brief = await runCycle(cmc, body.portfolio || null, mode);
    brief.narrative = generateNarrative(brief);
    return Response.json({ ok: true, ...brief });
  } catch (e) {
    return fail(cmc, e, /invalid portfolio state/.test(e?.message || "") ? 400 : 500);
  }
}
