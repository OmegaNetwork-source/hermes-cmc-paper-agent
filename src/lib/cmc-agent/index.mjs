/**
 * Hermes CMC Paper Agent - CoinMarketCap market analysis and paper trading
 * Built for the CoinMarketCap "Build with CMC API" hackathon
 */

export { CMCClient, CMCError, redact } from "./client.mjs";
export {
  Regime,
  AssetScore,
  buildRegime,
  scoreListings,
  enrichWithHistory,
  isTradeable,
  STABLE_SYMBOLS,
  STABLE_TAGS,
} from "./signals.mjs";
export {
  Order,
  plan,
  execute,
  targetExposure,
  select,
  targetWeights,
  PLAYBOOK,
  MAX_WEIGHT,
  STOP_LOSS,
  TAKE_PROFIT,
} from "./policy.mjs";
export {
  PaperPortfolio,
  Position,
  FEE_RATE,
  SLIPPAGE,
} from "./broker.mjs";
export {
  observeMarket,
  screen,
  runCycle,
  generateNarrative,
} from "./agent.mjs";
