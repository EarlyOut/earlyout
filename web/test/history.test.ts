import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory, createQueue, deployBlock } from "../src/server/history.ts";

/// A fake chain: one log per block, numbered by block.
function chain(opts: { start?: bigint; step?: bigint; settle?: bigint; inFlight?: number } = {}) {
  const finished: string[] = [];
  const recent: string[] = [];
  const bad = new Set<bigint>();
  const logs = (from: bigint, to: bigint) => Array.from({ length: Number(to - from) + 1 }, (_, i) => from + BigInt(i));
  const read = createHistory<bigint>({
    start: 10n, step: 5n, settle: 2n, inFlight: 1, ...opts,
    readFinished: async (from, to) => {
      finished.push(`${from}-${to}`);
      if (bad.has(from)) throw new Error("rate limited");
      return logs(from, to);
    },
    readRecent: async (from, to) => {
      recent.push(`${from}-${to}`);
      return logs(from, to);
    },
  });
  return { read, finished, recent, bad, logs };
}

test("reads every block once, in order, and only settled pieces count as finished", async () => {
  const c = chain();
  assert.deepEqual(await c.read(25n), c.logs(10n, 25n));
  assert.deepEqual(c.finished, ["10-14", "15-19"]);
  assert.deepEqual(c.recent, ["20-24", "25-25"], "20-24 is complete but too close to the head to keep");
});

test("a later read asks only for new pieces and the recent blocks", async () => {
  const c = chain();
  await c.read(25n);
  c.finished.length = c.recent.length = 0;
  assert.deepEqual(await c.read(26n), c.logs(10n, 26n));
  assert.deepEqual([c.finished, c.recent], [["20-24"], ["25-26"]]);
});

test("a failed read keeps the finished pieces and the next one goes on from there", async () => {
  const c = chain();
  c.bad.add(20n);
  await assert.rejects(c.read(40n), /rate limited/);
  assert.deepEqual(c.finished, ["10-14", "15-19", "20-24"], "stops at the failure");
  c.bad.clear();
  c.finished.length = 0;
  assert.deepEqual(await c.read(40n), c.logs(10n, 40n));
  assert.deepEqual(c.finished, ["20-24", "25-29", "30-34"]);
});

test("order holds when several pieces are read at once", async () => {
  const c = chain({ inFlight: 4 });
  assert.deepEqual(await c.read(60n), c.logs(10n, 60n));
});

test("a node that is behind does not lose what was already read", async () => {
  const c = chain();
  await c.read(30n);
  assert.deepEqual(await c.read(21n), c.logs(10n, 24n));
});

test("nothing to read before the start block, and calls made together share one read", async () => {
  const c = chain();
  assert.deepEqual(await c.read(5n), []);
  const [a, b] = await Promise.all([c.read(12n), c.read(12n)]);
  assert.equal(a, b);
  assert.deepEqual(c.recent, ["10-12"]);
});

test("the queue runs one task at a time, retries, and a failure does not block the next", async () => {
  const run = createQueue({ gapMs: 0, tries: 3, firstWaitMs: 1, maxWaitMs: 2 });
  let active = 0, most = 0, calls = 0;
  const task = (failures: number) => async () => {
    most = Math.max(most, ++active);
    await new Promise((r) => setTimeout(r, 1));
    active--;
    calls++;
    if (failures-- > 0) throw new Error("rate limited");
    return "ok";
  };
  const [a, b, c] = await Promise.allSettled([run(task(2)), run(task(9)), run(task(0))]);
  assert.deepEqual([a.status, b.status, c.status], ["fulfilled", "rejected", "fulfilled"]);
  assert.deepEqual([most, calls], [1, 7]);
});

test("the queue leaves the gap between tasks", async () => {
  const run = createQueue({ gapMs: 20, tries: 1, firstWaitMs: 1, maxWaitMs: 1 });
  const at: number[] = [];
  await Promise.all([1, 2, 3].map(() => run(async () => void at.push(Date.now()))));
  assert.ok(at[2] - at[0] >= 38, `took ${at[2] - at[0]} ms`);
});

test("the deploy block must be given as a number", () => {
  assert.equal(deployBlock(" 71057910 "), 71057910n);
  for (const bad of [undefined, "", "latest", "-1"]) assert.throws(() => deployBlock(bad), /ARC_DEPLOY_BLOCK/);
});
