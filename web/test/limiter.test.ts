import { test } from "node:test";
import assert from "node:assert/strict";
import { createLimiter } from "../src/server/limiter.ts";

test("allows max calls per visitor and route in each window", () => {
  const allow = createLimiter({ windowMs: 100, capacity: 10 });
  assert.deepEqual([allow("/a", "x", 2, 0), allow("/a", "x", 2, 1), allow("/a", "x", 2, 2)], [true, true, false]);
  assert.equal(allow("/b", "x", 2, 2), true, "another route has its own count");
  assert.equal(allow("/a", "y", 2, 2), true, "so does another visitor");
  assert.equal(allow("/a", "x", 2, 101), true, "a new window starts");
});

test("a flood of addresses cannot reset a limit, and shares one count", () => {
  const allow = createLimiter({ windowMs: 100, capacity: 3 });
  for (let i = 0; i < 3; i++) allow("/a", "x", 2, 0);
  const flood = Array.from({ length: 50 }, (_, i) => allow("/a", `ip${i}`, 2, 1));
  assert.equal(flood.filter(Boolean).length, 4, "two with their own slot, two on the shared count");
  assert.equal(allow("/a", "x", 2, 2), false);
  assert.equal(allow("/a", "new", 2, 200), true, "finished windows make room again");
});
