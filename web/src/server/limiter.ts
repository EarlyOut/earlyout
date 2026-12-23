// Request counting for the public routes. No imports, so the unit tests can load it under plain Node.

/// At most `max` calls per key in each window. Holds up to `capacity` keys and drops only
/// finished windows. When every slot is in use, new keys share one count per `group`, so
/// a flood of addresses cannot reset anyone's limit or use up memory.
export function createLimiter({ windowMs, capacity }: { windowMs: number; capacity: number }) {
  // Every window is the same length and a new one goes to the end, so the oldest come first.
  const hits = new Map<string, { start: number; count: number }>();

  return function allow(group: string, visitor: string, max: number, now = Date.now()): boolean {
    for (const [k, h] of hits) {
      if (now - h.start <= windowMs) break;
      hits.delete(k);
    }
    let key = `${group}|${visitor}`;
    if (!hits.has(key) && hits.size >= capacity) key = `${group}|*`;
    const h = hits.get(key);
    if (!h) {
      hits.set(key, { start: now, count: 1 });
      return true;
    }
    h.count += 1;
    return h.count <= max;
  };
}
