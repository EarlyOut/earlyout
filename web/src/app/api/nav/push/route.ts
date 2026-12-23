import { NextResponse } from "next/server";
import { issuerAbi } from "@/lib/abi";
import { cronAuthorized, demoAuthorized, publicError, serverEnv } from "@/server/env";
import { PUSH_FLOOR } from "@/server/judgeGrant";
import { allow } from "@/server/limit";

// Up to one transaction per fund, one after another.
export const maxDuration = 300;

/// POST or GET /api/nav/push: carry the mainnet NAV feed and issuer status to NavOracle on Arc.
/// Writes NAV and issuer status to Arc; refuses to run if the ops wallet is not the forwarder.
/// Every fund is tried; the answer is 502 with each fund's result when any of them failed.
/// It signs on chain, so it fails closed: the Vercel cron bearer or the demo key, nothing else.
async function run(req: Request) {
  if (!allow(req, 6)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  if (serverEnv.mode === "mock") return NextResponse.json({ mode: "mock", results: [] });
  if (!cronAuthorized(req) && !demoAuthorized(req)) {
    return NextResponse.json({ error: "Demo key required" }, { status: 401 });
  }
  try {
    const { arcPublic, opsWallet } = await import("@/server/arc");
    const { pushNav } = await import("@/server/nav");
    if (!serverEnv.issuer) throw new Error("NEXT_PUBLIC_ISSUER_STUB is not set");
    const wallet = opsWallet();
    if (wallet && (await arcPublic.getBalance({ address: wallet.address })) < PUSH_FLOOR) {
      return NextResponse.json({ error: "Ops wallet is below its reserve" }, { status: 503 });
    }
    const failed = await arcPublic.readContract({ address: serverEnv.issuer, abi: issuerAbi, functionName: "failed" });
    const pushed = await pushNav(failed);
    const bad = pushed.results.filter((r) => r.result === "failed");
    if (bad.length === 0) return NextResponse.json(pushed);
    return NextResponse.json({ ...pushed, error: `${bad.length} of ${pushed.results.length} funds did not update. ${bad[0].error}` }, { status: 502 });
  } catch (e) {
    return NextResponse.json({ error: publicError(e, "Could not push NAV") }, { status: 502 });
  }
}

export const GET = run;
export const POST = run;
