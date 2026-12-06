"""Offline tests against real CoinMarketCap responses captured in tests/fixtures (no network)."""
import json
import tempfile
import unittest
from pathlib import Path

from hermes_cmc import policy, signals, mcp_server
from hermes_cmc.broker import PaperPortfolio
from hermes_cmc.client import CMCClient, _redact

FX = Path(__file__).parent / "fixtures"


def data(name):
    return json.loads((FX / f"{name}.json").read_text())["data"]


class FakeCMC(CMCClient):
    """Serves fixtures instead of the network, so the whole agent loop runs offline."""
    ROUTES = {
        "/v1/global-metrics/quotes/latest": "v1_global-metrics_quotes_latest",
        "/v3/fear-and-greed/latest": "v3_fear-and-greed_latest",
        "/v3/fear-and-greed/historical": "v3_fear-and-greed_historical",
        "/v1/altcoin-season-index/latest": "v1_altcoin-season-index_latest",
        "/v3/index/cmc20-latest": "v3_index_cmc20-latest",
        "/v1/cryptocurrency/listings/latest": "v1_cryptocurrency_listings_latest",
        "/v3/cryptocurrency/quotes/historical": "v3_cryptocurrency_quotes_historical",
    }

    def get(self, path, **params):
        self.calls.append({"endpoint": path, "http_status": 200, "latency_ms": 0, "cmc_status": {"credit_count": 0}})
        return data(self.ROUTES[path])


class TestSignals(unittest.TestCase):
    def setUp(self):
        self.regime = signals.build_regime(data("v1_global-metrics_quotes_latest"), data("v3_fear-and-greed_latest"),
                                           data("v3_fear-and-greed_historical"), data("v1_altcoin-season-index_latest"),
                                           data("v3_index_cmc20-latest"))
        self.scored = signals.score_listings(data("v1_cryptocurrency_listings_latest"), top_n=50)

    def test_regime_bounds_and_label(self):
        self.assertIn(self.regime.label, policy.PLAYBOOK)
        self.assertGreaterEqual(self.regime.risk_score, -1)
        self.assertLessEqual(self.regime.risk_score, 1)
        self.assertTrue(self.regime.reasons)

    def test_stablecoins_excluded(self):
        syms = {a.symbol for a in self.scored}
        self.assertFalse(syms & signals.STABLE_SYMBOLS)
        self.assertTrue(self.scored, "should score some assets")

    def test_v1_and_v3_quote_shapes(self):
        self.assertEqual(signals._usd({"quote": {"USD": {"price": 1}}})["price"], 1)
        self.assertEqual(signals._usd({"quote": [{"symbol": "USD", "price": 2}]})["price"], 2)

    def test_history_enrichment(self):
        hist = data("v3_cryptocurrency_quotes_historical")
        cid = int(next(iter(hist))) if isinstance(hist, dict) else hist["id"]
        a = next((x for x in self.scored if x.cmc_id == cid), None)
        if a:
            signals.enrich_with_history(a, hist)
            self.assertIsNotNone(a.trend_up)


class TestPolicyAndBroker(unittest.TestCase):
    def test_weights_respect_caps(self):
        scored = signals.score_listings(data("v1_cryptocurrency_listings_latest"))
        w = policy.target_weights(scored[:6], 0.9)
        self.assertTrue(all(v <= policy.MAX_WEIGHT for v in w.values()))

    def test_stop_loss_and_take_profit(self):
        pf = PaperPortfolio(cash=2000)
        pf.buy("AAA", 1, 1000, 10.0, "t")
        pf.buy("BBB", 2, 900, 10.0, "t")
        regime = signals.Regime("NEUTRAL", 0, 50, "Neutral", 0, 1e12, 0, 50, 0, 50, 0, 5)
        orders, _ = policy.plan(regime, [], pf, {"AAA": 8.0, "BBB": 13.0})
        reasons = {o.symbol: o.reason for o in orders}
        self.assertIn("stop-loss", reasons["AAA"])
        self.assertIn("take-profit", reasons["BBB"])

    def test_paper_fills_conserve_value(self):
        pf = PaperPortfolio(cash=1000, starting_cash=1000)
        pf.buy("X", 9, 500, 100.0, "t")
        pf.sell("X", 1.0, 100.0, "t")
        self.assertLess(pf.cash, 1000)          # fees + slippage cost something
        self.assertGreater(pf.cash, 997)
        self.assertEqual(pf.positions, {})


class TestAgentLoopOffline(unittest.TestCase):
    def test_full_cycle_dry_run_does_not_mutate_state(self):
        from hermes_cmc import agent
        with tempfile.TemporaryDirectory() as d:
            state = Path(d) / "pf.json"
            b = agent.run_cycle(FakeCMC(), state, "dry-run", report_dir=Path(d) / "r")
            self.assertFalse(state.exists())
            self.assertIn("narrative", b)
            self.assertTrue((Path(d) / "r" / "latest.md").exists())

    def test_full_cycle_paper_persists(self):
        from hermes_cmc import agent
        with tempfile.TemporaryDirectory() as d:
            state = Path(d) / "pf.json"
            agent.run_cycle(FakeCMC(), state, "paper")
            self.assertTrue(state.exists())

    def test_live_mode_refused(self):
        from hermes_cmc import agent
        with self.assertRaises(AssertionError):
            agent.run_cycle(FakeCMC(), Path("/tmp/x.json"), "live")


class TestClientSafety(unittest.TestCase):
    def test_keyless_vs_keyed_urls(self):
        self.assertIn("/public-api/v1/", CMCClient().url_for("/v1/cryptocurrency/listings/latest"))
        self.assertNotIn("public-api", CMCClient(api_key="k").url_for("/v1/cryptocurrency/listings/latest"))

    def test_redaction(self):
        self.assertNotIn("SECRET123", _redact('{"X-CMC_PRO_API_KEY": "SECRET123"}', "SECRET123"))


class TestMCP(unittest.TestCase):
    def test_initialize_and_list(self):
        r = mcp_server.handle({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
        self.assertEqual(r["result"]["serverInfo"]["name"], "hermes-cmc")
        r = mcp_server.handle({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        self.assertEqual(len(r["result"]["tools"]), 4)


if __name__ == "__main__":
    unittest.main()
