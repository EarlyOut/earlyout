import { test } from "node:test";
import assert from "node:assert/strict";
import { replayBook, toBookClaims, type BookEntry, type BookEvent } from "../src/lib/book.ts";

const vault = "0x00000000000000000000000000000000000000ab";
const sale = (claimId: bigint, logIndex: number, over: Partial<BookEntry> = {}): BookEntry => ({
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

test("a claim past its payout date stays while the vault holds it, marked due", () => {
  const rows = toBookClaims([sale(1n, 1), sale(2n, 2)], new Map([[1n, 5n], [2n, 5n]]), meta, vault, 3000);
  assert.deepEqual(rows.map((r) => [r.settleAt, r.status]), [[3000, "due"], [5000, "open"]]);
});

const added = (entry: BookEntry): BookEvent => ({ kind: "added", entry });

test("units that were bought away do not come back when new ones join the claim", () => {
  const rolled: BookEntry = { claimId: 1n, amount: 2n, usdcPaid: 1n, nav: 1n, txHash: "0xb", logIndex: 9, blockTime: 1500 };
  const left = replayBook([added(sale(1n, 1)), { kind: "bought", claimId: 1n, amount: 10n ** 16n }, added(rolled)]);
  assert.deepEqual(left, [rolled]);
});

test("a part buy takes an equal share of every sale in the claim, and leaves other claims alone", () => {
  const left = replayBook([added(sale(1n, 1)), added(sale(1n, 2, { amount: 3n * 10n ** 16n })), added(sale(2n, 3)), { kind: "bought", claimId: 1n, amount: 10n ** 16n }]);
  assert.deepEqual(left.map((x) => x.amount), [75n * 10n ** 14n, 225n * 10n ** 14n, 10n ** 16n]);
  assert.equal(left[0].usdcPaid, 7_852_500n);
});

test("the sale fee is part of what the pool paid, for its own sale only", () => {
  const a = sale(1n, 1);
  const left = replayBook([{ kind: "fee", claimId: 1n, txHash: a.txHash, amount: 55n }, added(a), added(sale(1n, 2))]);
  assert.deepEqual(left.map((x) => x.usdcPaid), [10_470_055n, 10_470_000n]);
});

test("keeps one row per sale, soonest payout first", () => {
  const rows = toBookClaims([sale(1n, 1), sale(1n, 4), sale(2n, 2)], new Map([[1n, 5n], [2n, 5n]]), meta, vault, 2000);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].settleAt, 3000);
  assert.notEqual(rows[1].key, rows[2].key);
});

test("a sale shows its discount, the unpaid part of a claim has none and no seller", () => {
  const rolled: BookEntry = { claimId: 2n, amount: 5n, usdcPaid: 3n, nav: 1n, txHash: "0xb", logIndex: 9, blockTime: 1500 };
  const rows = toBookClaims([sale(1n, 1, { staleBps: 7 }), rolled], new Map([[1n, 5n], [2n, 5n]]), meta, vault, 2000);
  assert.deepEqual(rows.map((r) => [r.settleAt, r.discountBps, r.seller === null]), [[3000, null, true], [5000, 50 + 12 + 397 + 150 + 7, false]]);
  assert.equal(rows[0].usdcPaid, "3");
});
