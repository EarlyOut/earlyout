import { test } from "node:test";
import assert from "node:assert/strict";
import { toBookClaims, type SoldEntry } from "../src/lib/book.ts";

const vault = "0x00000000000000000000000000000000000000ab";
const sale = (claimId: bigint, logIndex: number, over: Partial<SoldEntry> = {}): SoldEntry => ({
  claimId,
  receiver: "0x000000000000000000000000000000000000d3b0",
  amount: 10n ** 16n,
  usdcPaid: 10_470_000n,
  nav: 1113_7732n * 10n ** 14n,
  baseBps: 50,
  utilBps: 12,
  timeBps: 397,
  creditBps: 150,
  txHash: `0x${logIndex.toString(16).padStart(64, "0")}`,
  logIndex,
  blockTime: 1000 + logIndex,
  ...over,
});
const meta = new Map([
  [1n, { fund: "0xa", symbol: "ACRED", settleAt: 5000 }],
  [2n, { fund: "0xa", symbol: "ACRED", settleAt: 3000 }],
]);

test("drops ids the vault no longer holds", () => {
  const rows = toBookClaims([sale(1n, 1), sale(2n, 2)], new Map([[1n, 5n], [2n, 0n]]), meta, vault, 2000);
  assert.deepEqual(rows.map((r) => r.claimId), ["0x" + (1).toString(16).padStart(64, "0")]);
  assert.equal(rows[0].holder, vault);
  assert.equal(rows[0].status, "open");
});

test("drops claims past settleAt", () => {
  const rows = toBookClaims([sale(1n, 1), sale(2n, 2)], new Map([[1n, 5n], [2n, 5n]]), meta, vault, 3000);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].settleAt, 5000);
});

test("keeps one row per sale, soonest payout first", () => {
  const rows = toBookClaims([sale(1n, 1), sale(1n, 4), sale(2n, 2)], new Map([[1n, 5n], [2n, 5n]]), meta, vault, 2000);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].settleAt, 3000);
  assert.notEqual(rows[1].key, rows[2].key);
});
