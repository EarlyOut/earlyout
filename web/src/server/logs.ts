import "server-only";
import { unstable_cache } from "next/cache";
import { formatLog, numberToHex, parseAbi, parseEventLogs, toEventSelector, type RpcLog } from "viem";
import { claimBoughtEvent, claimRolledEvent, claimSoldEvent, saleFeePaidEvent, vaultRolledEvent } from "@/lib/abi";
import { addresses } from "@/lib/addresses";
import { arcPublic } from "@/server/arc";
import { createHistory, createQueue, deployBlock } from "@/server/history";

/// Every Vault and ClaimWrapper log the app shows, shared by the Book, sales and holdings.
const vaultEvents = parseAbi([claimSoldEvent, saleFeePaidEvent, claimBoughtEvent, vaultRolledEvent]);
const wrapperEvents = parseAbi([claimRolledEvent]);
const topics = [...vaultEvents, ...wrapperEvents].map((e) => toEventSelector(e));

/// The public RPC refuses everything for up to half a minute after a few dozen reads, so wait that out.
const queue = createQueue({ gapMs: 400, tries: 10, firstWaitMs: 1_000, maxWaitMs: 10_000 });

async function readLogs(fromBlock: bigint, toBlock: bigint): Promise<RpcLog[]> {
  return queue(() =>
    arcPublic.request(
      { method: "eth_getLogs", params: [{ address: [addresses.vault, addresses.wrapper], topics: [topics], fromBlock: numberToHex(fromBlock), toBlock: numberToHex(toBlock) }] },
      { retryCount: 0 },
    ),
  );
}

/// Finished blocks never change, so each piece is read from Arc once and then kept in
/// Next's data cache, which every server instance shares.
const readFinished = unstable_cache(
  (fromBlock: string, toBlock: string) => readLogs(BigInt(fromBlock), BigInt(toBlock)),
  ["arc-logs", addresses.vault, addresses.wrapper, ...topics].map(String),
  { revalidate: false },
);

let history: ReturnType<typeof createHistory<RpcLog>> | null = null;

/// Made on first use, so a build without the setting still works and a server without it says so.
const logHistory = () =>
  (history ??= createHistory<RpcLog>({
    start: deployBlock(process.env.ARC_DEPLOY_BLOCK),
    step: 10_000n, // the most Arc's public RPC allows in one call
    settle: 5_000n, // about 40 minutes: a node further behind than that would leave a gap we keep forever
    inFlight: 8,
    readFinished: (from, to) => readFinished(from.toString(), to.toString()),
    readRecent: readLogs,
  }));

/// Those logs since the contracts were deployed, decoded and in chain order.
export async function contractLogs() {
  const raw = await logHistory()(await arcPublic.getBlockNumber({ cacheTime: 0 }));
  const from = (address: string) => raw.filter((l) => l.address.toLowerCase() === address.toLowerCase()).map((l) => formatLog(l));
  return {
    vault: parseEventLogs({ abi: vaultEvents, logs: from(addresses.vault) }),
    wrapper: parseEventLogs({ abi: wrapperEvents, logs: from(addresses.wrapper) }),
  };
}

export type VaultLog = Awaited<ReturnType<typeof contractLogs>>["vault"][number];

const blockTimes = new Map<bigint, Promise<number>>();

/// When a log's block was made. Arc puts it in the log; other RPCs may not.
export function logTime(l: { blockNumber: bigint | null; blockTimestamp?: bigint | null }): Promise<number> {
  if (l.blockTimestamp) return Promise.resolve(Number(l.blockTimestamp));
  const block = l.blockNumber!;
  let p = blockTimes.get(block);
  if (!p) {
    p = arcPublic.getBlock({ blockNumber: block }).then((b) => Number(b.timestamp));
    if (blockTimes.size > 2000) blockTimes.clear();
    blockTimes.set(block, p);
    p.catch(() => blockTimes.delete(block));
  }
  return p;
}
