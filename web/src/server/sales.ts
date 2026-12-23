import "server-only";
import { erc20Abi, type Address } from "viem";
import { wrapperAbi } from "@/lib/abi";
import { toSaleRow, type SaleRow } from "@/lib/salesRows";
import { arcPublic } from "@/server/arc";
import { contractLogs, logTime } from "@/server/logs";

const claims = new Map<bigint, Promise<{ symbol: string; settleAt: number }>>();

function wrapper(): Address {
  const v = process.env.NEXT_PUBLIC_CLAIM_WRAPPER;
  if (!v) throw new Error("NEXT_PUBLIC_CLAIM_WRAPPER is not set");
  return v as Address;
}
function claimInfo(id: bigint) {
  let p = claims.get(id);
  if (!p) {
    p = (async () => {
      const [fund, settleAt] = await Promise.all([
        arcPublic.readContract({ address: wrapper(), abi: wrapperAbi, functionName: "claimFund", args: [id] }),
        arcPublic.readContract({ address: wrapper(), abi: wrapperAbi, functionName: "claimSettleAt", args: [id] }),
      ]);
      const symbol = await arcPublic.readContract({ address: fund as Address, abi: erc20Abi, functionName: "symbol" });
      return { symbol, settleAt: Number(settleAt) };
    })();
    claims.set(id, p);
    // A failed read is not remembered: the next request tries again.
    p.catch(() => claims.delete(id));
  }
  return p;
}

/// Every sale paid to `receiver`, newest first, from the Vault's ClaimSold
/// logs on Arc.
export async function readSales(receiver: Address): Promise<SaleRow[]> {
  const { vault } = await contractLogs();
  const logs = vault.filter((l) => l.eventName === "ClaimSold").filter((l) => l.args.receiver.toLowerCase() === receiver.toLowerCase());
  const fees = vault.filter((l) => l.eventName === "SaleFeePaid");
  const now = Math.floor(Date.now() / 1000);
  const rows = await Promise.all(
    logs.map(async (l) => {
      const a = l.args;
      const [claim, blockTime] = await Promise.all([claimInfo(a.claimId), logTime(l)]);
      // The Earlyout sale fee paid in the same transaction, or 0.
      const fee = fees.filter((f) => f.transactionHash === l.transactionHash && f.args.claimId === a.claimId).reduce((sum, f) => sum + f.args.amount, 0n);
      const value = (a.amount * a.nav) / 10n ** 30n;
      const protocolBps = value === 0n ? 0 : Number((fee * 10_000n + value / 2n) / value);
      return toSaleRow(
        { claimId: a.claimId, amount: a.amount, usdcPaid: a.usdcPaid, baseBps: a.baseBps, utilBps: a.utilBps, timeBps: a.timeBps, creditBps: a.creditBps, staleBps: a.staleBps, protocolBps, txHash: l.transactionHash, blockTime },
        claim,
        now,
      );
    }),
  );
  return rows.sort((x, y) => y.soldAt - x.soldAt);
}
