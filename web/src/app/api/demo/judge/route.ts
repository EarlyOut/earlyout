import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { encodeFunctionData, erc20Abi, isAddress, zeroAddress, type Address } from "viem";
import { claimTokenAbi, fundTokenAbi } from "@/lib/abi";
import { addresses } from "@/lib/addresses";
import { isScheduled } from "@/lib/glossary";
import { readJson } from "@/server/body";
import { publicError, serverEnv } from "@/server/env";
import { GAS_GRANT, JUDGE_FLOOR, planGrant, TRANSFER_GAS, type GrantStep } from "@/server/judgeGrant";
import { allow } from "@/server/limit";
import { ReserveError, type OpsCall } from "@/server/opsSender";

const MAX_PER_HOUR = 20; // setups per server instance per hour
const ARC_TESTNET = 5042002;

// Up to ten transactions, one after another.
export const maxDuration = 300;

const recent: number[] = [];
function overRate() {
  const cutoff = Date.now() - 3_600_000;
  while (recent.length && recent[0] < cutoff) recent.shift();
  if (recent.length >= MAX_PER_HOUR) return true;
  recent.push(Date.now());
  return false;
}

/// Wallets being set up right now, so a double click does not mint twice.
const running = new Map<string, Promise<NextResponse>>();

/// POST {"address":"0x..."}: lets a visitor try the Sell flow with a wallet they control.
/// Allowlists them on ClaimToken and on each fund the vault buys, tops each fund up to
/// about 1.25 USDC, and sends gas. A wallet that needs nothing costs nothing.
/// Open by design so judges need no key, with three limits: Arc testnet only,
/// MAX_PER_HOUR setups per instance, and the ops wallet keeps JUDGE_FLOOR.
/// Set JUDGE_TOKEN to require a key; DEMO_TOKEN (the issuer switch) does not lock judges out.
export async function POST(req: Request) {
  if (!allow(req, 5)) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const judgeToken = process.env.JUDGE_TOKEN;
  if (judgeToken) {
    const a = Buffer.from(judgeToken);
    const b = Buffer.from(req.headers.get("x-demo-token") ?? "");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "Demo key required" }, { status: 401 });
  }
  const body = await readJson(req);
  if (!body) return NextResponse.json({ error: "Body must be a JSON object" }, { status: 400 });
  if (typeof body.address !== "string" || !isAddress(body.address) || body.address === zeroAddress) {
    return NextResponse.json({ error: "address must be an EVM address" }, { status: 400 });
  }
  if (serverEnv.mode === "mock") return NextResponse.json({ ok: true, mode: "mock" });

  const key = body.address.toLowerCase();
  let setup = running.get(key);
  if (!setup) {
    setup = setUp(body.address).finally(() => running.delete(key));
    running.set(key, setup);
  }
  return (await setup).clone();
}

async function setUp(visitor: Address): Promise<NextResponse> {
  const { opsWallet, arcPublic } = await import("@/server/arc");
  const { readState } = await import("@/server/state");
  const claims = addresses.claims;
  try {
    const wallet = opsWallet();
    if (!wallet || !claims) return NextResponse.json({ error: "Server has no ops wallet or addresses configured" }, { status: 503 });
    if ((await arcPublic.getChainId()) !== ARC_TESTNET) return NextResponse.json({ error: "Demo setup only runs on Arc testnet" }, { status: 403 });

    const sellable = (await readState()).funds.filter((f) => isScheduled(f.symbol));
    const [claimAllowed, code, gas, funds] = await Promise.all([
      arcPublic.readContract({ address: claims, abi: claimTokenAbi, functionName: "allowlisted", args: [visitor] }),
      arcPublic.getCode({ address: visitor }),
      arcPublic.getBalance({ address: visitor }),
      Promise.all(
        sellable.map(async ({ address, nav }) => {
          const [allowed, balance] = await Promise.all([
            arcPublic.readContract({ address, abi: fundTokenAbi, functionName: "allowlisted", args: [visitor] }),
            arcPublic.readContract({ address, abi: erc20Abi, functionName: "balanceOf", args: [visitor] }),
          ]);
          return { address, nav, allowed, balance };
        }),
      ),
    ]);
    const steps = planGrant({ claimAllowed, hasCode: !!code && code !== "0x", gas, funds });
    if (steps.length > 0 && overRate()) return NextResponse.json({ error: "Too many demo setups this hour. Try again later." }, { status: 429 });

    const toCall = (s: GrantStep): OpsCall => {
      switch (s.kind) {
        case "claim":
          return { to: claims, data: encodeFunctionData({ abi: claimTokenAbi, functionName: "setAllowlisted", args: [visitor, true] }) };
        case "gas":
          return { to: visitor, value: GAS_GRANT, gas: TRANSFER_GAS };
        case "allow":
          return { to: s.fund, data: encodeFunctionData({ abi: fundTokenAbi, functionName: "setAllowlisted", args: [visitor, true] }) };
        case "mint":
          return { to: s.fund, data: encodeFunctionData({ abi: fundTokenAbi, functionName: "mint", args: [visitor, s.units] }) };
      }
    };
    const transactions: string[] = [];
    for (const step of steps) transactions.push(await wallet.send(toCall(step), { floor: JUDGE_FLOOR }));
    return NextResponse.json({ ok: true, funds: funds.length, transactions });
  } catch (e) {
    if (e instanceof ReserveError) return NextResponse.json({ error: "Demo wallet is out of test USDC. Ask the team." }, { status: 503 });
    return NextResponse.json({ error: publicError(e) }, { status: 502 });
  }
}
