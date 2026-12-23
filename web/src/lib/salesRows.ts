// One row of a seller's history, built from a ClaimSold log. Pure, relative
// imports only.

export type SaleRow = {
  claimId: string;
  symbol: string;
  amount: string;
  usdcPaid: string;
  spreadBps: number;
  settleAt: number;
  status: "waiting" | "due"; // from the payout date alone, not from what the fund has paid
  txHash: string;
  soldAt: number;
};

export type SoldFigures = {
  claimId: bigint;
  amount: bigint;
  usdcPaid: bigint;
  baseBps: number;
  utilBps: number;
  timeBps: number;
  creditBps: number;
  staleBps: number;
  protocolBps?: number; // Earlyout's sale fee as bps of value, from SaleFeePaid
  txHash: string;
  blockTime: number;
};

export function toSaleRow(log: SoldFigures, claim: { symbol: string; settleAt: number }, now: number): SaleRow {
  return {
    claimId: `0x${log.claimId.toString(16).padStart(64, "0")}`,
    symbol: claim.symbol,
    amount: log.amount.toString(),
    usdcPaid: log.usdcPaid.toString(),
    spreadBps: log.baseBps + log.utilBps + log.timeBps + log.creditBps + log.staleBps + (log.protocolBps ?? 0),
    settleAt: claim.settleAt,
    status: claim.settleAt <= now ? "due" : "waiting",
    txHash: log.txHash,
    soldAt: log.blockTime,
  };
}
