import { test } from "node:test";
import assert from "node:assert/strict";
import { gainAfterFee, positionsSummary } from "../src/lib/positions.ts";

const nav = (1113_7732n * 10n ** 14n).toString();
const claims = [
  { amount: (5n * 10n ** 15n).toString(), usdcPaid: "5558000", nav },
  { amount: (10n ** 16n).toString(), usdcPaid: "10470000", nav },
  { amount: (2n * 10n ** 16n).toString(), usdcPaid: "20930000", nav },
];

test("positions add up cost, value at payout and profit", () => {
  const s = positionsSummary(claims);
  assert.equal(s.cost, 36_958_000n);
  assert.equal(s.expected, 5_568_866n + 11_137_732n + 22_275_464n);
  assert.equal(s.profit, s.expected - s.cost);
});

test("no positions is all zero", () => {
  assert.deepEqual(positionsSummary([]), { cost: 0n, expected: 0n, profit: 0n });
});

test("gainAfterFee takes the fee from gains only", () => {
  const nav = (10n ** 18n).toString(); // 1 USDC a unit
  const unit = (10n ** 18n).toString();
  const gain = { amount: unit, usdcPaid: "900000", nav }; // gains 0.10
  const loss = { amount: unit, usdcPaid: "1050000", nav }; // loses 0.05
  assert.equal(gainAfterFee([gain], 1000), 90_000n);
  assert.equal(gainAfterFee([gain, loss], 1000), 40_000n);
});
