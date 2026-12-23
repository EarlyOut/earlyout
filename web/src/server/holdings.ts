import "server-only";
import { parseAbiItem, type Address } from "viem";
import { addresses } from "@/lib/addresses";
import { claimRolledEvent, wrapperAbi } from "@/lib/abi";
import { arcPublic } from "@/server/arc";
import { deployBlock, MAX_RANGE } from "@/server/logs";
import { createScanner } from "@/server/logScan";
import { readState } from "@/server/state";

const claimBought = parseAbiItem("event ClaimBought(uint256 indexed claimId, address indexed buyer, uint256 amount, uint256 usdcCost)");
const claimRolled = parseAbiItem(claimRolledEvent);
type BoughtLog = Awaited<ReturnType<typeof arcPublic.getLogs<typeof claimBought>>>[number];
type RolledLog = Awaited<ReturnType<typeof arcPublic.getLogs<typeof claimRolled>>>[number];

let bought: ReturnType<typeof createScanner<BoughtLog>> | null = null;
function boughtScanner() {
  bought ??= createScanner<BoughtLog>({ start: deployBlock(), step: MAX_RANGE, inFlight: 8, maxKeys: 500 });
  return bought;
}

let rolled: ReturnType<typeof createScanner<RolledLog>> | null = null;
function rolledScanner() {
  rolled ??= createScanner<RolledLog>({ start: deployBlock(), step: MAX_RANGE, inFlight: 8, maxKeys: 500 });
  return rolled;
}

export type KnownClaim = { claimId: string; fund: Address; symbol: string; settleAt: number; nav: string };

/// Every claim this wallet has bought from the Vault, plus the ones it got for the
/// unpaid part of a redemption, from Arc's ClaimBought and ClaimRolled logs.
export async function claimsKnownTo(wallet: Address): Promise<KnownClaim[]> {
  const head = await arcPublic.getBlockNumber();
  const key = wallet.toLowerCase();
  const [buys, rolls] = await Promise.all([
    boughtScanner()(key, head, (fromBlock, toBlock) =>
      arcPublic.getLogs({ address: addresses.vault, event: claimBought, args: { buyer: wallet }, fromBlock, toBlock }),
    ),
    rolledScanner()(key, head, (fromBlock, toBlock) =>
      arcPublic.getLogs({ address: addresses.wrapper, event: claimRolled, args: { holder: wallet }, fromBlock, toBlock }),
    ),
  ]);
  const ids = [...new Set([...buys.map((l) => l.args.claimId!), ...rolls.map((l) => l.args.newClaimId!)])];
  if (ids.length === 0) return [];
  const { funds } = await readState();
  const meta = await Promise.all(
    ids.map((id) =>
      Promise.all([
        arcPublic.readContract({ address: addresses.wrapper, abi: wrapperAbi, functionName: "claimFund", args: [id] }),
        arcPublic.readContract({ address: addresses.wrapper, abi: wrapperAbi, functionName: "claimSettleAt", args: [id] }),
      ]),
    ),
  );
  return ids.flatMap((id, i) => {
    const [fund, settleAt] = meta[i];
    const f = funds.find((x) => x.address.toLowerCase() === fund.toLowerCase());
    if (!f) return [];
    return [{ claimId: `0x${id.toString(16)}`, fund: f.address, symbol: f.symbol, settleAt: Number(settleAt), nav: f.nav.toString() }];
  });
}
