import "server-only";
import type { Address } from "viem";
import { addresses } from "@/lib/addresses";
import { wrapperAbi } from "@/lib/abi";
import { arcPublic } from "@/server/arc";
import { contractLogs } from "@/server/logs";
import { readState } from "@/server/state";

export type KnownClaim = { claimId: string; fund: Address; symbol: string; settleAt: number; nav: string };

/// Every claim this wallet has bought from the Vault, plus the ones it got for the
/// unpaid part of a redemption, from Arc's ClaimBought and ClaimRolled logs.
export async function claimsKnownTo(wallet: Address): Promise<KnownClaim[]> {
  const { vault, wrapper } = await contractLogs();
  const own = (holder: string) => holder.toLowerCase() === wallet.toLowerCase();
  const bought = vault.filter((l) => l.eventName === "ClaimBought").filter((l) => own(l.args.buyer));
  const rolled = wrapper.filter((l) => own(l.args.holder));
  const ids = [...new Set([...bought.map((l) => l.args.claimId), ...rolled.map((l) => l.args.newClaimId)])];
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
