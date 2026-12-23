import { NextResponse } from "next/server";
import { encodeFunctionData } from "viem";
import { issuerAbi } from "@/lib/abi";
import { readJson } from "@/server/body";
import { demoAuthorized, publicError, serverEnv } from "@/server/env";
import { allow } from "@/server/limit";
import { mockIssuerFailed, setMockIssuerFailed } from "@/lib/source/mock";


/// GET /api/issuer-status?fund=0x...  ->  {"status":"OK"} | {"status":"FAILED"}
/// The issuer status the NAV push reads. In chain mode it
/// reflects IssuerStub.failed() on Arc, so the stand-in issuer has one source of truth.
export async function GET(req: Request) {
  if (!allow(req, 60)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const fund = new URL(req.url).searchParams.get("fund") ?? undefined;
  try {
    const failed = await readFailed();
    return NextResponse.json({ status: failed ? "FAILED" : "OK", fund, source: serverEnv.mode === "mock" ? "mock" : "IssuerStub on Arc testnet", at: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ error: publicError(e) }, { status: 502 });
  }
}

/// POST {"failed": true|false}: demo switch. Requires the DEMO_TOKEN in an x-demo-token header
/// (fails closed when DEMO_TOKEN is unset), so nobody can leave the live demo halted.
export async function POST(req: Request) {
  if (!allow(req, 10)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  if (serverEnv.mode !== "mock" && !demoAuthorized(req)) {
    return NextResponse.json({ error: "Demo key required" }, { status: 401 });
  }
  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Body must be a JSON object" }, { status: 400 });
  if (typeof body.failed !== "boolean") return NextResponse.json({ error: "failed must be a boolean" }, { status: 400 });

  if (serverEnv.mode === "mock") {
    setMockIssuerFailed(body.failed);
    return NextResponse.json({ status: body.failed ? "FAILED" : "OK" });
  }
  const { opsWallet } = await import("@/server/arc");
  const wallet = opsWallet();
  if (!wallet || !serverEnv.issuer) return NextResponse.json({ error: "Server has no ops wallet configured" }, { status: 503 });
  try {
    const hash = await wallet.send({ to: serverEnv.issuer, data: encodeFunctionData({ abi: issuerAbi, functionName: "setFailed", args: [body.failed] }) });
    const { readIssuerFailed } = await import("@/server/state");
    void readIssuerFailed(true).catch(() => undefined);
    return NextResponse.json({ status: body.failed ? "FAILED" : "OK", hash });
  } catch (e) {
    return NextResponse.json({ error: publicError(e) }, { status: 502 });
  }
}

async function readFailed(): Promise<boolean> {
  if (serverEnv.mode === "mock") return mockIssuerFailed();
  const { readIssuerFailed } = await import("@/server/state");
  return readIssuerFailed();
}
