// Decides what to write to NavOracle. No imports, so the unit tests can load it under plain Node.

export type NavData = { nav: bigint; updatedAt: bigint; status: number };

/// A feed answer at 18 decimals, rounded the way NavOracle does it.
export function toNav18(answer: bigint, decimals: number): bigint {
  return decimals <= 18 ? answer * 10n ** BigInt(18 - decimals) : answer / 10n ** BigInt(decimals - 18);
}

/// The report to send, or null when NavOracle already says the same. The oracle refuses
/// anything older than what it holds, so when the feed is behind, a changed issuer status
/// goes out with the price already stored.
export function nextReport(stored: NavData, feed: { nav: bigint; updatedAt: bigint }, status: 0 | 1): NavData | null {
  const price = feed.updatedAt < stored.updatedAt ? stored : feed;
  const same = price.nav === stored.nav && price.updatedAt === stored.updatedAt && status === stored.status;
  return same ? null : { nav: price.nav, updatedAt: price.updatedAt, status };
}

/// Runs `one` for each item in turn. A failure is recorded and the rest still run.
export async function runEach<T, R>(items: T[], one: (item: T) => Promise<R>, onError: (item: T, e: unknown) => R): Promise<R[]> {
  const results: R[] = [];
  for (const item of items) {
    try {
      results.push(await one(item));
    } catch (e) {
      results.push(onError(item, e));
    }
  }
  return results;
}
