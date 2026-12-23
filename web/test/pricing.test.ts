import { test } from "node:test";
import assert from "node:assert/strict";
import { exampleTerms, expectedWait, indicativeBid, spreadTerms, usageBps } from "../src/lib/pricing.ts";

const DAY = 86_400;
const fund = {
  address: "0x000000000000000000000000000000000000a11a",
  symbol: "ACRED",
  name: "ACRED",
  nav: 1113_7732n * 10n ** 14n,
  navUpdatedAt: 0,
  status: 0,
  impaired: false,
  settlementDelay: 90 * DAY,
  window: DAY,
  maxAge: 0,
  capUsdc: 0n,
  deployedUsdc: 0n,
  volBps: 400,
  creditBps: 120,
  staleBpsPerDay: 10,
  rollPeriod: 90 * DAY,
  fillBps: 10_000,
  lateClaims: 0,
} as const;
const POOL = 100_000_000_000n;
const market = (deployed: bigint, value = 0n) => ({ baseBps: 50, moneyBps: 500, utilBps: usageBps(300, POOL, deployed, value) });
const used40 = market((POOL * 40n) / 100n);

// The same table as contracts/test/ClaimPricer.t.sol. If one side changes, the other must.
test("matches the contract's price table", () => {
  assert.equal(spreadTerms(fund, used40, 90 * DAY, 0).totalBps, 522);
  assert.ok(Math.abs(spreadTerms({ ...fund, fillBps: 3333 }, used40, 90 * DAY, 0).totalBps - 973) <= 1);
  assert.equal(spreadTerms(fund, market(0n), 90 * DAY, 0).totalBps, 402);
  assert.equal(spreadTerms(fund, market(0n, 44_550_928_000n), 90 * DAY, 0).totalBps, 469);
  assert.equal(spreadTerms(fund, used40, 90 * DAY, 4 * DAY).totalBps, 562);
});

test("a paused fund waits as long as one paying the smallest share", () => {
  assert.equal(expectedWait({ ...fund, fillBps: 0 }, 0), expectedWait({ ...fund, fillBps: 500 }, 0));
  assert.equal(expectedWait(fund, 90 * DAY), 90 * DAY);
});

test("usage is capped at the whole pool, and zero for an empty one", () => {
  assert.equal(usageBps(300, POOL, POOL * 2n), 300);
  assert.equal(usageBps(300, 0n, 0n, 5n), 0);
});

test("a NAV stamped slightly ahead costs nothing", () => {
  assert.equal(spreadTerms(fund, used40, DAY, -120).staleBps, 0);
});

test("the site's example adds up", () => {
  const t = exampleTerms(90);
  assert.deepEqual([t.baseBps, t.utilBps, t.timeBps, t.creditBps, t.staleBps, t.protocolBps, t.totalBps], [50, 0, 322, 30, 0, 50, 452]);
});

test("the Earlyout fee adds to the indicative spread", () => {
  const base = indicativeBid(fund, 0, used40);
  const fee = indicativeBid(fund, 0, { ...used40, protocolBps: 50 });
  assert.equal(fee.spreadBps - base.spreadBps, 50);
  assert.ok(fee.perUnit < base.perUnit);
});
