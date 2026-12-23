import { test } from "node:test";
import assert from "node:assert/strict";
import { createOpsSender, FEE_ROOM, ReserveError, type OpsChain } from "../src/server/opsSender.ts";

type Hash = `0x${string}`;
const to = "0xaa" as const;

/// A fake chain that mines at once. Override any part to make it misbehave.
function fake(over: Partial<OpsChain> = {}) {
  const mined = new Set<string>();
  const nonces: number[] = [];
  const sent: string[] = [];
  let count = 0;
  const chain: OpsChain = {
    balance: async () => 10n ** 19n,
    pendingNonce: async () => count,
    minedNonce: async () => count,
    sign: async (_c, nonce) => {
      nonces.push(nonce);
      const hash = `0x${nonces.length}` as Hash;
      return { raw: hash, hash };
    },
    broadcast: async (raw) => {
      sent.push(raw);
      mined.add(raw);
      count++;
    },
    known: async (h) => mined.has(h),
    receipt: async (h) => (mined.has(h) ? { hash: h, ok: true } : null),
    ...over,
  };
  const send = createOpsSender(chain, { tries: 3, pollMs: 1, timeoutMs: 10 });
  return { send, nonces, sent, mined, take: () => count++ };
}

test("sends made together go one at a time, each with its own nonce", async () => {
  const f = fake();
  await Promise.all([1, 2, 3].map(() => f.send({ to })));
  assert.deepEqual(f.nonces, [0, 1, 2]);
});

test("a node that lags does not hand out a used nonce", async () => {
  const f = fake({ pendingNonce: async () => 0 });
  await f.send({ to });
  await f.send({ to });
  assert.deepEqual(f.nonces, [0, 1]);
});

test("a taken nonce is tried again with a fresh one", async () => {
  let first = true;
  const f: ReturnType<typeof fake> = fake({
    broadcast: async (raw) => {
      f.take();
      if (first) {
        first = false;
        throw new Error("rpc", { cause: new Error("nonce too low") });
      }
      f.mined.add(raw);
    },
  });
  assert.equal(await f.send({ to }), "0x2");
  assert.deepEqual(f.nonces, [0, 1]);
});

test("a send that got through despite an error is not repeated", async () => {
  for (const message of ["nonce too low", "timeout", "already known"]) {
    const f: ReturnType<typeof fake> = fake({
      broadcast: async (raw) => {
        f.mined.add(raw);
        throw new Error(message);
      },
    });
    assert.equal(await f.send({ to }), "0x1", message);
    assert.equal(f.nonces.length, 1, message);
  }
});

test("a transaction pushed out by another at the same nonce is sent again", async () => {
  let first = true;
  const f: ReturnType<typeof fake> = fake({
    broadcast: async (raw) => {
      f.take();
      if (!first) f.mined.add(raw);
      first = false;
    },
  });
  assert.equal(await f.send({ to }), "0x2");
});

test("an unconfirmed transaction is an error, not a second send", async () => {
  const f = fake({ receipt: async () => null, minedNonce: async () => 0 });
  await assert.rejects(f.send({ to }), /in time/);
  assert.equal(f.sent.length, 1);
});

test("someone else's receipt and a revert are errors, and the queue goes on", async () => {
  const other = fake({ receipt: async () => ({ hash: "0xff", ok: true }) });
  await assert.rejects(other.send({ to }), /different transaction/);

  let ok = false;
  const f = fake({ receipt: async (hash) => ({ hash, ok }) });
  await assert.rejects(f.send({ to }), /reverted/);
  ok = true;
  assert.equal(await f.send({ to }), "0x2");
});

test("the floor is checked right before each send and counts the value sent", async () => {
  const f = fake({ balance: async () => 100n + FEE_ROOM });
  await assert.rejects(f.send({ to, value: 1n }, { floor: 100n }), ReserveError);
  assert.equal(f.nonces.length, 0);
  await f.send({ to }, { floor: 100n });
  await f.send({ to, value: 1n });
});

test("gives up after its tries", async () => {
  const f = fake({ broadcast: async () => { throw new Error("nonce too low"); } });
  await assert.rejects(f.send({ to }), /busy/);
  assert.equal(f.nonces.length, 3);
});
