import { test } from "node:test";
import assert from "node:assert/strict";
import { indicativeBid } from "../src/lib/pricing.ts";

const fund = {
  address: "0x000000000000000000000000000000000000a11a",
  symbol: "ACRED",
  name: "ACRED",
  nav: 1113_7732n * 10n ** 14n,
  navUpdatedAt: 0,
  status: 0,
  impaired: false,
  settlementDelay: 90 * 86400,
  window: 86400,
  maxAge: 0,
  capUsdc: 0n,
  deployedUsdc: 0n,
  volBps: 800,
  creditBps: 150,
} as const;

test("the Earlyout fee adds to the indicative spread", () => {
  const base = indicativeBid(fund, 0, { baseBps: 50, utilBps: 0 });
  const fee = indicativeBid(fund, 0, { baseBps: 50, utilBps: 0, protocolBps: 50 });
  assert.equal(fee.spreadBps - base.spreadBps, 50);
  assert.ok(fee.perUnit < base.perUnit);
});
