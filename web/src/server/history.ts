// Reads a contract's whole log history in fixed pieces and remembers the finished ones.
// Relative imports only, so the unit tests can load it under plain Node.

type Range<T> = (fromBlock: bigint, toBlock: bigint) => Promise<T[]>;

type Options<T> = {
  start: bigint; // first block worth reading
  step: bigint; // blocks per piece
  settle: bigint; // how far behind the head a piece must end before it counts as finished
  inFlight: number; // finished pieces asked for at once
  readFinished: Range<T>; // may answer from a permanent cache
  readRecent: Range<T>; // always asks the chain
};

/// Returns a function that gives every log from `start` to `head`, in chain order.
/// Pieces always begin at the same blocks, so a permanent cache can hold them.
/// A node can lag the head and answer "no logs" for blocks it has not seen, so
/// pieces near the head are read again each time and never remembered. If a
/// read fails, the pieces that did finish are kept and the next call goes on
/// from there. Calls made while one is running share it.
export function createHistory<T>({ start, step, settle, inFlight, readFinished, readRecent }: Options<T>) {
  const pieces: (T[] | undefined)[] = [];
  let running: Promise<T[]> | null = null;

  async function read(head: bigint): Promise<T[]> {
    const past = head - settle - start + 1n;
    const count = Math.max(past > 0n ? Number(past / step) : 0, pieces.length);
    const missing = Array.from({ length: count }, (_, i) => i).filter((i) => !pieces[i]);
    let failed = false;
    const worker = async () => {
      for (let i = missing.shift(); i !== undefined && !failed; i = missing.shift()) {
        const from = start + BigInt(i) * step;
        try {
          pieces[i] = await readFinished(from, from + step - 1n);
        } catch (e) {
          failed = true;
          throw e;
        }
      }
    };
    // Wait for every worker, so a retry never overlaps reads from this call.
    const results = await Promise.allSettled(Array.from({ length: inFlight }, worker));
    for (const r of results) if (r.status === "rejected") throw r.reason;

    const recent: T[] = [];
    for (let from = start + BigInt(count) * step; from <= head; from += step) {
      const to = from + step - 1n;
      recent.push(...(await readRecent(from, to < head ? to : head)));
    }
    return [...pieces.slice(0, count).flatMap((p) => p ?? []), ...recent];
  }

  return (head: bigint): Promise<T[]> => (running ??= read(head).finally(() => (running = null)));
}

/// ARC_DEPLOY_BLOCK as a number. Without it a scan would start at block 0 and read tens
/// of millions of blocks, so a missing or bad value is an error.
export function deployBlock(value: string | undefined): bigint {
  if (!value || !/^\d+$/.test(value.trim())) throw new Error("ARC_DEPLOY_BLOCK is not set to a block number");
  return BigInt(value.trim());
}

/// Runs `task` one at a time, at least `gapMs` apart, waiting longer after each
/// failure: Arc's public RPC takes about two log reads a second and refuses bursts.
export function createQueue({ gapMs, tries, firstWaitMs, maxWaitMs }: { gapMs: number; tries: number; firstWaitMs: number; maxWaitMs: number }) {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  let last: Promise<unknown> = Promise.resolve();
  let started = -Infinity;
  return function run<T>(task: () => Promise<T>): Promise<T> {
    const job = last.then(async () => {
      for (let attempt = 1; ; attempt++) {
        await sleep(Math.max(0, started + gapMs - Date.now()));
        started = Date.now();
        try {
          return await task();
        } catch (e) {
          if (attempt >= tries) throw e;
          await sleep(Math.min(firstWaitMs * 2 ** (attempt - 1), maxWaitMs));
        }
      }
    });
    last = job.catch(() => {});
    return job;
  };
}
