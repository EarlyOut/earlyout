import { NextResponse } from "next/server";
import { publicError, serverEnv } from "@/server/env";
import { allow } from "@/server/limit";
import { mockBook } from "@/lib/source/mockBook";

type BookBody = { claims: unknown[] };
let cache: { at: number; value: Promise<BookBody> } | null = null;

async function readBook(): Promise<BookBody> {
  const { openClaims } = await import("@/server/book");
  return { claims: await openClaims() };
}

// The first read after a deploy goes through the whole log history, about two minutes on the public RPC.
export const maxDuration = 300;

/// GET /api/book: claims the Vault holds, read from Arc.
/// Cached five seconds per instance so every open tab shares one read.
export async function GET(req: Request) {
  if (!allow(req, 30)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  if (serverEnv.mode === "mock") return NextResponse.json(mockBook());
  try {
    if (!cache || Date.now() - cache.at > 5_000) {
      const value = readBook();
      cache = { at: Date.now(), value };
      value.catch(() => (cache = null));
    }
    return NextResponse.json(await cache.value);
  } catch (e) {
    return NextResponse.json({ error: publicError(e, "Could not read the book") }, { status: 502 });
  }
}
