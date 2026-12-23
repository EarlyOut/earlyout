import { test } from "node:test";
import assert from "node:assert/strict";
import { toSaleRow } from "../src/lib/salesRows.ts";

const log = { claimId: 7n, amount: 10n ** 16n, usdcPaid: 10_470_000n, baseBps: 50, utilBps: 58, timeBps: 397, creditBps: 150, staleBps: 5, txHash: "0xabc", blockTime: 1000 };

test("a sale row sums the price terms and reads due or waiting", () => {
  const paid = toSaleRow(log, { symbol: "ACRED", settleAt: 100 }, 200);
  assert.equal(paid.spreadBps, 660);
  assert.equal(paid.status, "due");
  assert.equal(paid.claimId, "0x" + (7).toString(16).padStart(64, "0"));
  assert.equal(paid.amount, (10n ** 16n).toString());
  assert.equal(paid.soldAt, 1000);
  assert.equal(toSaleRow(log, { symbol: "ACRED", settleAt: 100 }, 50).status, "waiting");
});

test("a sale row adds the Earlyout fee to the spread", () => {
  const withFee = toSaleRow({ ...log, protocolBps: 50 }, { symbol: "ACRED", settleAt: 100 }, 50);
  assert.equal(withFee.spreadBps, 710);
  const noFee = toSaleRow({ ...log, protocolBps: 0 }, { symbol: "ACRED", settleAt: 100 }, 50);
  assert.equal(noFee.spreadBps, 660);
});
