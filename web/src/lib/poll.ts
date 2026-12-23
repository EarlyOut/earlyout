/// Reads until `read` returns something, or null once `timeoutMs` is up. A failed
/// read never ends the wait: what is being waited for was already sent, so a
/// network error says nothing about how it went. `onError` can repair the next read.
export async function pollUntil<T>(
  read: () => Promise<T | undefined>,
  o: { timeoutMs: number; delay: (tries: number) => number; onError?: (e: unknown) => Promise<void>; sleep?: (ms: number) => Promise<void>; now?: () => number },
): Promise<T | null> {
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const started = now();
  for (let tries = 0; now() - started < o.timeoutMs; tries++) {
    await sleep(o.delay(tries));
    try {
      const got = await read();
      if (got !== undefined) return got;
    } catch (e) {
      await o.onError?.(e).catch(() => undefined);
    }
  }
  return null;
}
