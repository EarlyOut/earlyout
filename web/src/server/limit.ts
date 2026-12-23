import "server-only";
import { clientIp, limitKey } from "@/server/clientIp";
import { createLimiter } from "@/server/limiter";

/// Small in-memory guards for the public read routes. Per server instance,
/// which is enough to stop one client from turning our API into an RPC hose.
const count = createLimiter({ windowMs: 60_000, capacity: 20_000 });

/// At most `max` requests a minute per visitor, counted per route: a visitor
/// browsing the app must not use up the budget of the sync after a sale.
export function allow(req: Request, max = 60): boolean {
  let route = "";
  try {
    route = new URL(req.url).pathname;
  } catch {}
  return count(route, limitKey(clientIp(req.headers)), max);
}
