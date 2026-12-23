import { test } from "node:test";
import assert from "node:assert/strict";
import { largestSale, poolRoom, usdcNeeded, usdcSpendable } from "../src/lib/spend.ts";
import { usageBps } from "../src/lib/pricing.ts";

const NAV = 1_113_773_200_000_000_000_000n;
const terms = { baseBps: 50, timeBps: 397, creditBps: 30, staleBps: 15, protocolBps: 50 };
type Pool = { idle: bigint; deployed: bigint; totalAssets: bigint; utilSlopeBps: number };

/// The contract's answer for a size: ClaimPricer.sol's payout, fee and two size limits.
function price(amount: bigint, pool: Pool, capacityLeft: bigint) {
  const value = (amount * NAV) / 10n ** 30n;
  const utilBps = usageBps(pool.utilSlopeBps, pool.totalAssets, pool.deployed, value);
  const spread = BigInt(utilBps + 50 + 397 + 30 + 15 + 50);
  const payout = (value * (10_000n - spread)) / 10_000n;
  const saleFee = (value * 50n) / 10_000n;
  return { q: { ...terms, utilBps, nav: NAV, value, payout, saleFee, capacityLeft }, buys: payout + saleFee <= capacityLeft && payout + saleFee <= pool.idle };
}

const cases: [string, Pool, bigint, bigint][] = [
  ["cash is the limit", { idle: 8_000_000n, deployed: 0n, totalAssets: 8_000_000n, utilSlopeBps: 300 }, 20_000_000n, 10n ** 16n],
  ["cash is the limit even when the cap is what refused", { idle: 8_000_000n, deployed: 0n, totalAssets: 8_000_000n, utilSlopeBps: 300 }, 20_000_000n, 5n * 10n ** 16n],
  ["the cap is the limit", { idle: 90_000_000n, deployed: 10_000_000n, totalAssets: 100_000_000n, utilSlopeBps: 300 }, 3_000_000n, 10n ** 18n],
];
for (const [name, pool, cap, asked] of cases) {
  test(`largest sale: ${name}, and the pool would buy it`, () => {
    const no = price(asked, pool, cap);
    assert.equal(no.buys, false);
    const best = largestSale(no.q, pool);
    assert.ok(best);
    const yes = price(best.amount, pool, cap);
    assert.equal(yes.buys, true);
    assert.equal(best.payout, yes.q.payout);
    // Three digits are kept, so it is within 1% of the real limit.
    assert.equal(price((best.amount * 102n) / 100n, pool, cap).buys, false);
  });
}

test("without the pool's figures the size is still safe under the cap", () => {
  const pool = { idle: 90_000_000n, deployed: 10_000_000n, totalAssets: 100_000_000n, utilSlopeBps: 300 };
  const best = largestSale(price(10n ** 18n, pool, 3_000_000n).q, undefined);
  assert.ok(best && price(best.amount, pool, 3_000_000n).buys);
});

test("nothing to offer when there is no room, or the figures are behind the quote", () => {
  const empty = { idle: 0n, deployed: 8_000_000n, totalAssets: 8_000_000n, utilSlopeBps: 300 };
  assert.equal(largestSale(price(10n ** 16n, empty, 20_000_000n).q, empty), null);
  const rich = { idle: 900_000_000n, deployed: 0n, totalAssets: 900_000_000n, utilSlopeBps: 300 };
  assert.equal(largestSale(price(10n ** 15n, rich, 20_000_000n).q, rich), null);
});

test("room is the smaller of the fund limit and the pool's cash", () => {
  assert.equal(poolRoom({ capacityLeft: 20n }, { idle: 8n }), 8n);
  assert.equal(poolRoom({ capacityLeft: 5n }, { idle: 8n }), 5n);
  assert.equal(poolRoom({ capacityLeft: 5n }, undefined), 5n);
});

test("a wallet that pays its own network fee keeps 0.10 USDC back", () => {
  assert.equal(usdcNeeded(1_000_000n, true), 1_100_000n);
  assert.equal(usdcNeeded(1_000_000n, false), 1_000_000n);
  assert.equal(usdcSpendable(50_000n, true), 0n);
  assert.equal(usdcSpendable(1_100_000n, true), 1_000_000n);
  assert.equal(usdcSpendable(50_000n, false), 50_000n);
});
