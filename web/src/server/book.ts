import "server-only";
import { erc20Abi, parseAbiItem, type Address } from "viem";
import { addresses } from "@/lib/addresses";
import { vaultAbi, wrapperAbi } from "@/lib/abi";
import { toBookClaims, type BookClaim, type ClaimMeta, type SoldEntry } from "@/lib/book";
import { arcPublic } from "@/server/arc";
import { createScanner } from "@/server/logScan";
import { deployBlock, MAX_RANGE } from "@/server/logs";

const claimSold = parseAbiItem(
  "event ClaimSold(uint256 indexed claimId, address indexed receiver, uint256 amount, uint256 usdcPaid, uint256 nav, uint16 baseBps, uint16 utilBps, uint16 timeBps, uint16 creditBps)",
);
type SoldLog = Awaited<ReturnType<typeof arcPublic.getLogs<typeof claimSold>>>[number];

let sold: ReturnType<typeof createScanner<SoldLog>> | null = null;
/// One scanner per server instance over every sale: the first read starts at
/// the deploy block, later reads only the blocks since.
function soldScanner() {
  sold ??= createScanner<SoldLog>({ start: deployBlock(), step: MAX_RANGE, inFlight: 8, maxKeys: 1 });
  return sold;
}

const metaCache = new Map<bigint, Promise<ClaimMeta>>();
const timeCache = new Map<bigint, Promise<number>>();

function claimMeta(id: bigint): Promise<ClaimMeta> {
  let p = metaCache.get(id);
  if (!p) {
    p = (async () => {
      const [fund, settleAt] = await Promise.all([
        arcPublic.readContract({ address: addresses.wrapper, abi: wrapperAbi, functionName: "claimFund", args: [id] }),
        arcPublic.readContract({ address: addresses.wrapper, abi: wrapperAbi, functionName: "claimSettleAt", args: [id] }),
      ]);
      const symbol = await arcPublic.readContract({ address: fund as Address, abi: erc20Abi, functionName: "symbol" });
      return { fund, symbol, settleAt: Number(settleAt) };
    })();
    metaCache.set(id, p);
    p.catch(() => metaCache.delete(id));
  }
  return p;
}

function blockTime(block: bigint): Promise<number> {
  let p = timeCache.get(block);
  if (!p) {
    p = arcPublic.getBlock({ blockNumber: block }).then((b) => Number(b.timestamp));
    if (timeCache.size > 2000) timeCache.clear();
    timeCache.set(block, p);
    p.catch(() => timeCache.delete(block));
  }
  return p;
}

/// Claims the Vault holds right now, one row per sale, read from Arc: the
/// Vault's ClaimSold logs, then positions() for what it still holds.
export async function openClaims(): Promise<BookClaim[]> {
  const vault = addresses.vault as Address;
  const head = await arcPublic.getBlockNumber();
  const logs = await soldScanner()("all", head, (fromBlock, toBlock) =>
    arcPublic.getLogs({ address: vault, event: claimSold, fromBlock, toBlock }),
  );
  const ids = [...new Set(logs.map((l) => l.args.claimId!))];
  const [positions, metas] = await Promise.all([
    Promise.all(ids.map((id) => arcPublic.readContract({ address: vault, abi: vaultAbi, functionName: "positions", args: [id] }))),
    Promise.all(ids.map(claimMeta)),
  ]);
  const held = new Map(ids.map((id, i) => [id, (positions[i] as readonly bigint[])[0]]));
  const meta = new Map(ids.map((id, i) => [id, metas[i]]));
  const now = Math.floor(Date.now() / 1000);
  const live = logs.filter((l) => (held.get(l.args.claimId!) ?? 0n) > 0n && (meta.get(l.args.claimId!)?.settleAt ?? 0) > now);
  const sales: SoldEntry[] = await Promise.all(
    live.map(async (l) => ({
      claimId: l.args.claimId!,
      receiver: l.args.receiver!,
      amount: l.args.amount!,
      usdcPaid: l.args.usdcPaid!,
      nav: l.args.nav!,
      baseBps: l.args.baseBps!,
      utilBps: l.args.utilBps!,
      timeBps: l.args.timeBps!,
      creditBps: l.args.creditBps!,
      txHash: l.transactionHash,
      logIndex: l.logIndex,
      blockTime: await blockTime(l.blockNumber),
    })),
  );
  return toBookClaims(sales, held, meta, vault, now);
}
