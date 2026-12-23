// What a wallet can spend, and how much of a fund the pool can take. Pure,
// relative imports only.
import { usageBps } from "./pricing.ts";
import type { Quote, VaultState } from "./types.ts";

/// 0.10 USDC. Arc charges network fees in USDC, so a wallet that pays its own
/// keeps this much back.
export const GAS_RESERVE = 100_000n;

/// USDC a wallet needs in hand to pay `cost`.
export function usdcNeeded(cost: bigint, paysGas: boolean): bigint {
  return paysGas ? cost + GAS_RESERVE : cost;
}

/// USDC a wallet can put in, after keeping the network fee back.
export function usdcSpendable(usdc: bigint, paysGas: boolean): bigint {
  if (!paysGas) return usdc;
  return usdc > GAS_RESERVE ? usdc - GAS_RESERVE : 0n;
}

const FULL = 10_000n;
type Pool = Pick<VaultState, "idle" | "deployed" | "totalAssets" | "utilSlopeBps">;
type SizedQuote = Pick<Quote, "nav" | "value" | "payout" | "saleFee" | "capacityLeft" | "baseBps" | "utilBps" | "timeBps" | "creditBps" | "staleBps" | "protocolBps">;

/// USDC the pool can pay out for this fund now: what is left of the fund's limit
/// or the pool's spare cash, whichever is less. It covers the seller's payout and the sale fee.
export function poolRoom(q: Pick<Quote, "capacityLeft">, pool: Pick<VaultState, "idle"> | undefined): bigint {
  return pool && pool.idle < q.capacityLeft ? pool.idle : q.capacityLeft;
}

/// Keeps the first three digits of an amount, rounding down.
function roundDown(v: bigint): bigint {
  const unit = 10n ** BigInt(Math.max(0, v.toString().length - 3));
  return (v / unit) * unit;
}

/// The largest sale the pool can take, for a quote it turned down for size, with
/// what the seller would receive. A smaller sale moves pool usage less, so it is
/// priced a little better than this quote: each size is priced again as
/// ClaimPricer.sol does. Null when nothing worth offering fits.
export function largestSale(q: SizedQuote, pool: Pool | undefined): { amount: bigint; payout: bigint } | null {
  const room = poolRoom(q, pool);
  if (q.nav <= 0n || room <= 0n) return null;
  const others = BigInt(q.baseBps + q.timeBps + q.creditBps + q.staleBps + q.protocolBps);
  const at = (value: bigint) => {
    // Without the pool's figures, assume no usage: the best price, so the smallest safe size.
    const spread = others + BigInt(pool ? usageBps(pool.utilSlopeBps, pool.totalAssets, pool.deployed, value) : 0);
    const payout = spread >= FULL ? 0n : (value * (FULL - spread)) / FULL;
    return { payout, cost: payout + (value * BigInt(q.protocolBps)) / FULL };
  };
  let low = 0n;
  let high = q.value;
  while (low < high) {
    const mid = (low + high + 1n) / 2n;
    if (at(mid).cost <= room) low = mid;
    else high = mid - 1n;
  }
  // The pool's figures are up to a minute old. If they say this size fits, they are behind the quote.
  if (low >= q.value) return null;
  const amount = roundDown((low * 10n ** 30n) / q.nav);
  const { payout } = at((amount * q.nav) / 10n ** 30n);
  return payout > 0n ? { amount, payout } : null;
}
