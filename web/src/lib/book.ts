// The Book: claims the Vault holds and anyone allowlisted can buy, built from
// the Vault's ClaimSold logs on Arc. Pure, relative imports only, so the unit
// tests load it under plain Node.

export type BookClaim = {
  key: string; // `${txHash}:${logIndex}`, one row per sale
  claimId: string;
  fund: string;
  symbol: string;
  settleAt: number;
  status: "open";
  amount: string;
  usdcPaid: string;
  nav: string;
  baseBps: number;
  utilBps: number;
  timeBps: number;
  creditBps: number;
  seller: string;
  holder: string;
  txHash: string;
  soldAt: number;
};

export type SoldEntry = {
  claimId: bigint;
  receiver: string;
  amount: bigint;
  usdcPaid: bigint;
  nav: bigint;
  baseBps: number;
  utilBps: number;
  timeBps: number;
  creditBps: number;
  txHash: string;
  logIndex: number;
  blockTime: number;
};

export type ClaimMeta = { fund: string; symbol: string; settleAt: number };

const idHex = (id: bigint) => "0x" + id.toString(16).padStart(64, "0");

/// One row per sale whose claim the Vault still holds and whose payout date
/// has not passed, soonest payout first. `held` maps claim id to the units the
/// Vault holds now; `meta` maps claim id to its fund and payout date.
export function toBookClaims(
  sales: SoldEntry[],
  held: Map<bigint, bigint>,
  meta: Map<bigint, ClaimMeta>,
  vault: string,
  now: number,
): BookClaim[] {
  const rows: BookClaim[] = [];
  for (const s of sales) {
    const m = meta.get(s.claimId);
    if (!m || (held.get(s.claimId) ?? 0n) === 0n || m.settleAt <= now) continue;
    rows.push({
      key: `${s.txHash}:${s.logIndex}`,
      claimId: idHex(s.claimId),
      fund: m.fund,
      symbol: m.symbol,
      settleAt: m.settleAt,
      status: "open",
      amount: s.amount.toString(),
      usdcPaid: s.usdcPaid.toString(),
      nav: s.nav.toString(),
      baseBps: s.baseBps,
      utilBps: s.utilBps,
      timeBps: s.timeBps,
      creditBps: s.creditBps,
      seller: s.receiver,
      holder: vault,
      txHash: s.txHash,
      soldAt: s.blockTime,
    });
  }
  return rows.sort((a, b) => a.settleAt - b.settleAt || b.soldAt - a.soldAt);
}
