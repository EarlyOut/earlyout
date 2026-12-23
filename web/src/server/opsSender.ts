// Sends the ops wallet's transactions one at a time. Relative imports only, so the unit
// tests can load it under plain Node.

type Hash = `0x${string}`;
export type OpsCall = { to: Hash; data?: Hash; value?: bigint; gas?: bigint };

export type OpsChain = {
  balance(): Promise<bigint>;
  pendingNonce(): Promise<number>; // counts transactions still waiting
  minedNonce(): Promise<number>;
  sign(call: OpsCall, nonce: number): Promise<{ raw: Hash; hash: Hash }>;
  broadcast(raw: Hash): Promise<unknown>;
  known(hash: Hash): Promise<boolean>; // the network has this transaction, mined or waiting
  receipt(hash: Hash): Promise<{ hash: Hash; ok: boolean } | null>;
};

/// The send would take the wallet below the floor its caller set.
export class ReserveError extends Error {
  constructor() {
    super("Ops wallet is below its reserve");
  }
}

/// Room for one transaction's gas, well above what our own calls cost.
export const FEE_ROOM = 20_000_000_000_000_000n; // 0.02 USDC

/// An error with every cause under it, as one text to match against.
function errorText(e: unknown): string {
  let text = "";
  for (let x = e as { name?: string; message?: string; details?: string; cause?: unknown } | undefined, i = 0; x && i < 10; x = x.cause as typeof x, i++) {
    text += ` ${x.name ?? ""} ${x.message ?? ""} ${x.details ?? ""}`;
  }
  return text;
}
const nonceTaken = (e: unknown) => /nonce too (low|high)|NonceToo(Low|High)Error|replacement transaction underpriced/i.test(errorText(e));
const alreadySent = (e: unknown) => /already known|already imported/i.test(errorText(e));

/// Returns `send`, which resolves with the hash once that exact transaction succeeded.
/// Sends made in this process queue up, so they never share a nonce. Another server
/// instance can still take the nonce first. The hash is known before sending, so a
/// transaction is only sent again when the first one can no longer land.
export function createOpsSender(chain: OpsChain, { tries = 4, pollMs = 1_000, timeoutMs = 45_000 } = {}) {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let last: Promise<unknown> = Promise.resolve();
  let next = 0; // the nonce after our last mined one: a node that lags may still offer the old one

  async function seen(hash: Hash): Promise<boolean> {
    for (let i = 0; i < 3; i++) {
      if (await chain.known(hash).catch(() => false)) return true;
      await sleep(pollMs);
    }
    return false;
  }

  /// True when the transaction reached the network, false when its nonce was taken.
  async function broadcast(raw: Hash, hash: Hash): Promise<boolean> {
    try {
      await chain.broadcast(raw);
      return true;
    } catch (e) {
      // A repeated request can fail although the first one got through.
      if (alreadySent(e) || (await seen(hash))) return true;
      if (nonceTaken(e)) return false;
      throw e;
    }
  }

  async function receiptOf(hash: Hash) {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const r = await chain.receipt(hash).catch(() => null); // a failed poll is retried
      if (r || Date.now() >= until) return r;
      await sleep(pollMs);
    }
  }

  /// One try. Null means another transaction took the nonce, so this one never ran.
  async function attempt(call: OpsCall, floor: bigint): Promise<Hash | null> {
    if (floor > 0n && (await chain.balance()) < floor + (call.value ?? 0n) + FEE_ROOM) throw new ReserveError();
    const nonce = Math.max(await chain.pendingNonce(), next);
    let signed: { raw: Hash; hash: Hash };
    try {
      signed = await chain.sign(call, nonce);
    } catch (e) {
      if (nonceTaken(e)) return null;
      throw e;
    }
    if (!(await broadcast(signed.raw, signed.hash))) return null;
    const r = await receiptOf(signed.hash);
    if (!r) {
      if ((await chain.minedNonce()) > nonce && !(await seen(signed.hash))) return null;
      throw new Error("Arc did not confirm the transaction in time");
    }
    if (r.hash.toLowerCase() !== signed.hash.toLowerCase()) throw new Error("Arc answered with a different transaction");
    next = nonce + 1;
    if (!r.ok) throw new Error(`Transaction ${signed.hash} reverted`);
    return signed.hash;
  }

  return function send(call: OpsCall, { floor = 0n }: { floor?: bigint } = {}): Promise<Hash> {
    const job = last.then(async () => {
      for (let i = 1; i <= tries; i++) {
        const hash = await attempt(call, floor);
        if (hash) return hash;
        await sleep(pollMs * i);
      }
      throw new Error("The ops wallet is busy. Try again in a minute.");
    });
    last = job.catch(() => {});
    return job;
  };
}
