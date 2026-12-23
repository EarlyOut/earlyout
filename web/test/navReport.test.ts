import { test } from "node:test";
import assert from "node:assert/strict";
import { nextReport, runEach, toNav18 } from "../src/server/navReport.ts";

const stored = { nav: 100n, updatedAt: 50n, status: 0 };

test("feed answers scale to 18 decimals", () => {
  assert.equal(toNav18(111_377_320_000n, 8), 1_113_773_200_000_000_000_000n);
  assert.equal(toNav18(123n, 20), 1n);
});

test("nothing new means no report", () => {
  assert.equal(nextReport(stored, { nav: 100n, updatedAt: 50n }, 0), null);
  assert.equal(nextReport(stored, { nav: 90n, updatedAt: 49n }, 0), null, "an older feed answer is not a failure");
});

test("a new price or a new status is sent", () => {
  assert.deepEqual(nextReport(stored, { nav: 101n, updatedAt: 60n }, 0), { nav: 101n, updatedAt: 60n, status: 0 });
  assert.deepEqual(nextReport(stored, { nav: 100n, updatedAt: 60n }, 0), { nav: 100n, updatedAt: 60n, status: 0 });
  assert.deepEqual(nextReport(stored, { nav: 100n, updatedAt: 50n }, 1), { nav: 100n, updatedAt: 50n, status: 1 });
});

test("a changed status goes out with the stored price when the feed is behind", () => {
  assert.deepEqual(nextReport(stored, { nav: 90n, updatedAt: 49n }, 1), { nav: 100n, updatedAt: 50n, status: 1 });
});

test("one failure does not stop the rest", async () => {
  const r = await runEach([1, 2, 3], async (n) => { if (n === 2) throw new Error("bad"); return `ok ${n}`; }, (n, e) => `${n}: ${(e as Error).message}`);
  assert.deepEqual(r, ["ok 1", "2: bad", "ok 3"]);
});
