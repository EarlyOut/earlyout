// The Book: claims the Vault holds, built by replaying the Vault's logs on Arc. Pure, relative imports only, so the unit
// tests load it under plain Node.

export type BookClaim = {
  key: string; // `${txHash}:${logIndex}`, one row per sale or rolled part
  claimId: string;
  fund: string;
  symbol: string;
  settleAt: number;
  status: "open" | "due"; // due: the payout date has passed and the fund has not paid yet
  amount: string;
  usdcPaid: string; // what the pool paid for it, the Earlyout sale fee included
  nav: string;
  discountBps: number | null; // null for the unpaid part of an earlier claim: it was not sold again
  seller: string | null; // null for the same reason
  holder: string;
  txHash: string;
  soldAt: number;
};

/// A sale carries the seller and the price terms. A rolled part has neither: its
/// `usdcPaid` is the share of the first claim's cost that is still out.
export type BookEntry = {
  claimId: bigint;
  receiver?: string;
  amount: bigint;
  usdcPaid: bigint;
  nav: bigint;
  baseBps?: number;
  utilBps?: number;
  timeBps?: number;
  creditBps?: number;
  staleBps?: number;
  txHash: string;
  logIndex: number;
  blockTime: number;
};

/// What a Vault log did to a claim. `fee` is the sale fee logged just before its sale.
export type BookEvent =
  | { kind: "added"; entry: BookEntry }
  | { kind: "fee"; claimId: bigint; txHash: string; amount: bigint }
  | { kind: "bought"; claimId: bigint; amount: bigint };

/// The entries still on the Vault's books after `events`, which must be in chain
/// order. A buyer takes an equal share of every entry in the claim, the way the
/// Vault takes it from the position, so a claim that is bought and later gets
/// new units does not bring the old ones back.
export function replayBook(events: BookEvent[]): BookEntry[] {
  let entries: BookEntry[] = [];
  let fee: Extract<BookEvent, { kind: "fee" }> | null = null;
  for (const e of events) {
    if (e.kind === "fee") {
      fee = e;
    } else if (e.kind === "added") {
      const own: bigint = fee && fee.claimId === e.entry.claimId && fee.txHash === e.entry.txHash ? fee.amount : 0n;
      entries.push({ ...e.entry, usdcPaid: e.entry.usdcPaid + own });
      fee = null;
    } else {
      const units = entries.reduce((a, x) => (x.claimId === e.claimId ? a + x.amount : a), 0n);
      const left = units > e.amount ? units - e.amount : 0n;
      entries = entries
        .map((x) => (x.claimId === e.claimId && units > 0n ? { ...x, amount: (x.amount * left) / units, usdcPaid: (x.usdcPaid * left) / units } : x))
        .filter((x) => x.amount > 0n);
    }
  }
  return entries;
}

export type ClaimMeta = { fund: string; symbol: string; settleAt: number };

const idHex = (id: bigint) => "0x" + id.toString(16).padStart(64, "0");

/// One row per sale or rolled part whose claim the Vault still holds, soonest
/// payout first. One the fund has not paid by its payout date stays, as "due". `held` maps claim id to the units the
/// Vault holds now; `meta` maps claim id to its fund and payout date.
export function toBookClaims(
  entries: BookEntry[],
  held: Map<bigint, bigint>,
  meta: Map<bigint, ClaimMeta>,
  vault: string,
  now: number,
): BookClaim[] {
  const rows: BookClaim[] = [];
  for (const s of entries) {
    const m = meta.get(s.claimId);
    if (!m || (held.get(s.claimId) ?? 0n) === 0n) continue;
    rows.push({
      key: `${s.txHash}:${s.logIndex}`,
      claimId: idHex(s.claimId),
      fund: m.fund,
      symbol: m.symbol,
      settleAt: m.settleAt,
      status: m.settleAt > now ? "open" : "due",
      amount: s.amount.toString(),
      usdcPaid: s.usdcPaid.toString(),
      nav: s.nav.toString(),
      discountBps: s.receiver === undefined ? null : (s.baseBps ?? 0) + (s.utilBps ?? 0) + (s.timeBps ?? 0) + (s.creditBps ?? 0) + (s.staleBps ?? 0),
      seller: s.receiver ?? null,
      holder: vault,
      txHash: s.txHash,
      soldAt: s.blockTime,
    });
  }
  return rows.sort((a, b) => a.settleAt - b.settleAt || b.soldAt - a.soldAt);
}
