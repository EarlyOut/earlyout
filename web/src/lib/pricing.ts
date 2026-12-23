import type { Fund, VaultState } from "./types.ts";
import { roundUpToWindow } from "./types.ts";

const DAY = 86_400;
const YEAR = 365 * DAY;
const FULL = 10_000;
/// A fund that has paused payouts is priced as if it paid this share per round,
/// the smallest one FundRegistry accepts.
const MIN_FILL_BPS = 500;

export type PriceTerms = Pick<Fund, "volBps" | "creditBps" | "staleBpsPerDay" | "rollPeriod" | "fillBps">;
export type Market = { baseBps: number; utilBps: number; moneyBps: number; protocolBps?: number };

/// Seconds the money is expected to be out on average: the time to the first
/// payout, plus the later rounds when the fund pays each one only in part.
export function expectedWait(t: PriceTerms, secsToPayout: number): number {
  const fill = t.fillBps === 0 ? MIN_FILL_BPS : t.fillBps;
  return Math.max(0, secsToPayout) + Math.floor(((FULL - fill) * t.rollPeriod) / fill);
}

/// Pool usage averaged over before and after a sale worth `value`, in bps of price.
export function usageBps(slopeBps: number, assets: bigint, deployed: bigint, value = 0n): number {
  if (assets <= 0n) return 0;
  const cap = (x: bigint) => (x > assets ? assets : x);
  const both = cap(deployed) + cap(deployed + value);
  return Number((BigInt(slopeBps) * both + assets) / (2n * assets));
}

/// ClaimPricer.sol's price terms in bps, each rounded to the nearest one.
export function spreadTerms(t: PriceTerms, m: Market, secsToPayout: number, navAge: number) {
  const wait = expectedWait(t, secsToPayout);
  const years = wait / YEAR;
  const timeBps = Math.round(m.moneyBps * years + t.volBps * Math.sqrt(years));
  const creditBps = Math.round(t.creditBps * years);
  const staleBps = Math.round((t.staleBpsPerDay * Math.max(0, navAge)) / DAY);
  const protocolBps = m.protocolBps ?? 0;
  return {
    baseBps: m.baseBps,
    utilBps: m.utilBps,
    timeBps,
    creditBps,
    staleBps,
    protocolBps,
    expectedWait: wait,
    totalBps: m.baseBps + m.utilBps + timeBps + creditBps + staleBps + protocolBps,
  };
}

/// ACRED's terms with an idle pool and a fresh NAV: the example on the site's pricing sections.
const EXAMPLE_FUND: PriceTerms = { volBps: 400, creditBps: 120, staleBpsPerDay: 10, rollPeriod: 90 * DAY, fillBps: FULL };
export function exampleTerms(days: number, protocolBps = 50) {
  return spreadTerms(EXAMPLE_FUND, { baseBps: 50, utilBps: 0, moneyBps: 500, protocolBps }, days * DAY, 0);
}

/// The Vault's price for one unit, worked out in the browser for the funds
/// table. Saves one RPC call per row; the sale itself always uses the Vault's quote.
export function indicativeBid(f: Fund, now: number, market: Market) {
  const settleAt = roundUpToWindow(now + f.settlementDelay, f.window);
  const spreadBps = spreadTerms(f, market, settleAt - now, now - f.navUpdatedAt).totalBps;
  const navUsdc = f.nav / 10n ** 12n; // 18dp NAV to 6dp USDC per unit
  const perUnit = spreadBps >= FULL ? 0n : (navUsdc * BigInt(FULL - spreadBps)) / BigInt(FULL);
  return { spreadBps, perUnit };
}

/// The terms every fund shares, for a sale too small to change pool usage.
export function marketFrom(v: VaultState | undefined): Market | undefined {
  if (!v) return undefined;
  return { baseBps: v.baseBps, utilBps: usageBps(v.utilSlopeBps, v.totalAssets, v.deployed), moneyBps: v.moneyBps, protocolBps: v.protocolBps };
}
