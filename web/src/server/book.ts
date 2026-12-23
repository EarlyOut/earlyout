import "server-only";
import { erc20Abi, parseAbiItem, type Address } from "viem";
import { addresses } from "@/lib/addresses";
import { claimBoughtEvent, claimSoldEvent, saleFeePaidEvent, vaultAbi, vaultRolledEvent, wrapperAbi } from "@/lib/abi";
import { replayBook, toBookClaims, type BookClaim, type BookEvent, type ClaimMeta } from "@/lib/book";
import { arcPublic } from "@/server/arc";
import { createScanner } from "@/server/logScan";
import { deployBlock, MAX_RANGE } from "@/server/logs";

const events = [parseAbiItem(claimSoldEvent), parseAbiItem(vaultRolledEvent), parseAbiItem(claimBoughtEvent), parseAbiItem(saleFeePaidEvent)] as const;
const getEntries = (address: Address, fromBlock: bigint, toBlock: bigint) => arcPublic.getLogs({ address, events, strict: true, fromBlock, toBlock });
type EntryLog = Awaited<ReturnType<typeof getEntries>>[number];
/// The claim whose units a log changed.
const claimOf = (l: EntryLog) => (l.eventName === "ClaimRolled" ? l.args.newClaimId : l.args.claimId);

/// Block times are filled in later, for the entries that are still held.
function toEvent(l: EntryLog): BookEvent {
  const at = { txHash: l.transactionHash, logIndex: l.logIndex, blockTime: 0 };
  switch (l.eventName) {
    case "ClaimSold":
      return { kind: "added", entry: { ...l.args, ...at } };
    case "ClaimRolled":
      return { kind: "added", entry: { claimId: l.args.newClaimId, amount: l.args.amount, usdcPaid: l.args.cost, nav: l.args.nav, ...at } };
    case "ClaimBought":
      return { kind: "bought", claimId: l.args.claimId, amount: l.args.amount };
    case "SaleFeePaid":
      return { kind: "fee", claimId: l.args.claimId, txHash: l.transactionHash, amount: l.args.amount };
  }
}

let entries: ReturnType<typeof createScanner<EntryLog>> | null = null;
/// One scanner per server instance over every sale, rolled part and buy: the first read starts
/// at the deploy block, later reads only the blocks since.
function entryScanner() {
  entries ??= createScanner<EntryLog>({ start: deployBlock(), step: MAX_RANGE, inFlight: 8, maxKeys: 1 });
  return entries;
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

/// Claims the Vault holds right now, read from Arc: one row per sale and one per
/// part payment that left something unpaid, less what buyers took, then
/// positions() for what it still holds.
export async function openClaims(): Promise<BookClaim[]> {
  const vault = addresses.vault as Address;
  const head = await arcPublic.getBlockNumber();
  const logs = await entryScanner()("all", head, (fromBlock, toBlock) => getEntries(vault, fromBlock, toBlock));
  const ids = [...new Set(logs.map(claimOf))];
  const [positions, metas] = await Promise.all([
    Promise.all(ids.map((id) => arcPublic.readContract({ address: vault, abi: vaultAbi, functionName: "positions", args: [id] }))),
    Promise.all(ids.map(claimMeta)),
  ]);
  const held = new Map(ids.map((id, i) => [id, (positions[i] as readonly bigint[])[0]]));
  const meta = new Map(ids.map((id, i) => [id, metas[i]]));
  const blocks = new Map(logs.map((l) => [`${l.transactionHash}:${l.logIndex}`, l.blockNumber]));
  const live = replayBook(logs.map(toEvent)).filter((e) => (held.get(e.claimId) ?? 0n) > 0n);
  const rows = await Promise.all(live.map(async (e) => ({ ...e, blockTime: await blockTime(blocks.get(`${e.txHash}:${e.logIndex}`)!) })));
  const now = Math.floor(Date.now() / 1000);
  return toBookClaims(rows, held, meta, vault, now);
}
