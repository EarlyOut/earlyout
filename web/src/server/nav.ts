import "server-only";
import { createPublicClient, encodeAbiParameters, encodeFunctionData, http, parseAbi, type Address, type Hex } from "viem";
import { mainnet } from "viem/chains";
import { oracleAbi } from "@/lib/abi";
import { arcPublic, opsWallet } from "./arc";
import { publicError, serverEnv } from "./env";
import { PUSH_FLOOR } from "./judgeGrant";
import { nextReport, runEach, toNav18 } from "./navReport";

/// Reads a Chainlink NAV feed on Ethereum mainnet plus the issuer status API and
/// writes the report to NavOracle on Arc. The ops wallet is the oracle's forwarder.

const feedAbi = parseAbi([
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
]);

export type FeedMap = { fund: Address; feed: Address }[];

export function feedMap(): FeedMap {
  // FUND_FEEDS="0xfund:0xfeed,0xfund2:0xfeed2"
  const raw = process.env.FUND_FEEDS ?? "";
  return raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [fund, feed] = p.split(":");
      return { fund: fund as Address, feed: feed as Address };
    });
}

export const ethPublic = createPublicClient({ chain: mainnet, transport: http(process.env.ETH_RPC ?? "https://ethereum-rpc.publicnode.com") });

export async function readFeed(feed: Address) {
  const [round, decimals, description] = await Promise.all([
    ethPublic.readContract({ address: feed, abi: feedAbi, functionName: "latestRoundData" }),
    ethPublic.readContract({ address: feed, abi: feedAbi, functionName: "decimals" }),
    ethPublic.readContract({ address: feed, abi: feedAbi, functionName: "description" }),
  ]);
  if (round[1] <= 0n) throw new Error(`${description}: non-positive answer`);
  return { nav: round[1], decimals, updatedAt: round[3], description };
}

export function encodeReport(fund: Address, nav: bigint, navDecimals: number, updatedAt: bigint, status: number): Hex {
  return encodeAbiParameters(
    [{ type: "address" }, { type: "uint256" }, { type: "uint8" }, { type: "uint64" }, { type: "uint8" }],
    [fund, nav, navDecimals, updatedAt, status],
  );
}

export type PushResult =
  | { fund: Address; result: "updated" | "unchanged"; feed: string; nav: string; decimals: number; updatedAt: number; status: "OK" | "FAILED"; hash?: Hex }
  | { fund: Address; result: "failed"; error: string };

/// Brings every fund's NAV and issuer status up to date. One fund failing does not stop
/// the others: each gets its own result. Funds with nothing new cost no transaction.
export async function pushNav(issuerFailed: boolean) {
  const wallet = opsWallet();
  const oracle = process.env.NEXT_PUBLIC_NAV_ORACLE as Address | undefined;
  if (!wallet) throw new Error("OPS_PRIVATE_KEY is not set");
  if (!oracle) throw new Error("NEXT_PUBLIC_NAV_ORACLE is not set");
  const forwarder = await arcPublic.readContract({ address: oracle, abi: oracleAbi, functionName: "forwarder" });
  if (forwarder.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error(`Oracle forwarder is ${forwarder}, not the ops wallet. Another writer may own it.`);
  }
  const status = issuerFailed ? 1 : 0;
  const results = await runEach<FeedMap[number], PushResult>(
    feedMap(),
    async ({ fund, feed }) => {
      const [f, [nav, updatedAt, storedStatus]] = await Promise.all([
        readFeed(feed),
        arcPublic.readContract({ address: oracle, abi: oracleAbi, functionName: "getNav", args: [fund] }),
      ]);
      const report = nextReport({ nav, updatedAt, status: storedStatus }, { nav: toNav18(f.nav, f.decimals), updatedAt: f.updatedAt }, status);
      const now = report ?? { nav, updatedAt };
      const row = { fund, feed: f.description, nav: now.nav.toString(), decimals: 18, updatedAt: Number(now.updatedAt), status: issuerFailed ? ("FAILED" as const) : ("OK" as const) };
      if (!report) return { ...row, result: "unchanged" };
      const data = encodeFunctionData({ abi: oracleAbi, functionName: "onReport", args: ["0x", encodeReport(fund, report.nav, 18, report.updatedAt, report.status)] });
      return { ...row, result: "updated", hash: await wallet.send({ to: oracle, data }, { floor: PUSH_FLOOR }) };
    },
    ({ fund }, e) => ({ fund, result: "failed", error: publicError(e, "Could not push NAV") }),
  );
  return { mode: serverEnv.mode, results };
}
