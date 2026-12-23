import { test } from "node:test";
import assert from "node:assert/strict";
import { pollUntil } from "../src/lib/poll.ts";

/// A clock that moves only when the poll sleeps.
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

test("a failed read does not end the wait", async () => {
  let n = 0;
  const errors: unknown[] = [];
  const got = await pollUntil(
    async () => {
      n++;
      if (n < 3) throw new Error("HTTP 502");
      return n < 5 ? undefined : "done";
    },
    { timeoutMs: 60_000, delay: () => 1_000, onError: async (e) => void errors.push(e), ...clock() },
  );
  assert.equal(got, "done");
  assert.equal(errors.length, 2);
});

test("a repair that fails does not end the wait either", async () => {
  let n = 0;
  const got = await pollUntil(async () => (++n === 1 ? Promise.reject(new Error("token expired")) : "done"), {
    timeoutMs: 60_000,
    delay: () => 1_000,
    onError: () => Promise.reject(new Error("offline")),
    ...clock(),
  });
  assert.equal(got, "done");
});

test("gives null when time is up, not an error", async () => {
  assert.equal(await pollUntil(async () => Promise.reject(new Error("offline")), { timeoutMs: 5_000, delay: () => 1_000, ...clock() }), null);
});
