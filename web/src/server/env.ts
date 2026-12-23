import "server-only";
import { ARC_RPC } from "@/lib/site";
import { timingSafeEqual } from "node:crypto";
import { isAddress, isHex } from "viem";

/// Server-side configuration, validated once. Secrets never reach the client.
function optionalAddress(name: string) {
  const v = process.env[name];
  if (v && !isAddress(v)) throw new Error(`${name} is not an address`);
  return v as `0x${string}` | undefined;
}

function optionalKey(name: string) {
  const v = process.env[name];
  if (v && !(isHex(v) && v.length === 66)) throw new Error(`${name} must be a 32-byte hex private key`);
  return v as `0x${string}` | undefined;
}

export const serverEnv = {
  mode: process.env.NEXT_PUBLIC_MODE === "mock" ? ("mock" as const) : ("chain" as const),
  arcRpc: process.env.ARC_RPC ?? process.env.NEXT_PUBLIC_ARC_RPC ?? ARC_RPC,
  issuer: optionalAddress("NEXT_PUBLIC_ISSUER_STUB"),
  opsKey: optionalKey("OPS_PRIVATE_KEY"),
  demoToken: process.env.DEMO_TOKEN,
};

/// Vercel cron sends "Authorization: Bearer <CRON_SECRET>". Compared in constant time;
/// no secret configured means no bearer access.
export function cronAuthorized(req: Request): boolean {
  const expected = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  if (!expected || !header.startsWith("Bearer ")) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(header.slice(7));
  return a.length === b.length && timingSafeEqual(a, b);
}

/// Error text safe to send to a browser: viem errors embed RPC URLs and request
/// bodies, so only their short message goes out, trimmed.
export function publicError(e: unknown, fallback = "Request failed"): string {
  const msg = (e as { shortMessage?: string })?.shortMessage ?? (e instanceof Error ? e.message : fallback);
  return String(msg).split("\n")[0].replace(/https?:\/\/\S+/g, "[rpc]").slice(0, 160);
}

/// Demo switches that sign on chain fail closed: no DEMO_TOKEN configured means no access.
export function demoAuthorized(req: Request): boolean {
  const expected = serverEnv.demoToken;
  const given = req.headers.get("x-demo-token");
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
