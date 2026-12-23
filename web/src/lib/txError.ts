// Turns a failed transaction or read into one plain sentence. Pure, relative
// imports only.
import type { Hex } from "viem";

/// A transaction that went wrong. `hash` is set once it was sent. `pending`:
/// sent, but nobody knows yet how it went, so it must not be called failed.
export class TxError extends Error {
  hash?: Hex;
  pending: boolean;
  revert?: Revert;
  constructor(message: string, o: { hash?: Hex; pending?: boolean; revert?: Revert } = {}) {
    super(message);
    this.name = "TxError";
    this.hash = o.hash;
    this.pending = o.pending ?? false;
    this.revert = o.revert;
  }
}

export type Revert = { name: string; args: readonly unknown[] };

/// The contract error inside a failed simulation, or null. Only decoded revert
/// data counts: viem also words some node faults (a rate limit, say) as a
/// revert, and those carry no data.
export function revertOf(e: unknown): Revert | null {
  for (let x = e as { name?: string; data?: { errorName?: string; args?: readonly unknown[] }; cause?: unknown } | undefined, i = 0; x && typeof x === "object" && i < 10; x = x.cause as typeof x, i++) {
    if (x.name === "ContractFunctionRevertedError") return x.data?.errorName ? { name: x.data.errorName, args: x.data.args ?? [] } : null;
  }
  return null;
}

/// True for what the step just before (an approval, a collect) has settled. A
/// node one block behind still reports these, so they never stop a transaction.
export function mayBeLag(r: Revert): boolean {
  return r.name === "ERC20InsufficientAllowance" || r.name === "NotCollected" || (r.name === "Error" && /allowance/i.test(String(r.args[0])));
}

const POOL_SAYS: Record<string, string> = {
  "Over the fund cap": "The pool has no room left for this much of the fund. Try a smaller amount.",
  "Vault short of USDC": "The pool doesn't have enough spare cash for this. Try a smaller amount.",
  "Amount too small": "This amount is too small to pay out anything. Try a larger amount.",
  "NAV is stale": "The fund's price is out of date, so selling is paused until it updates.",
};

const SAYS: Record<string, string> = {
  BelowMinPayout: "The price fell below your minimum, so nothing was sold. Check the new price and try again.",
  AboveMaxCost: "The price went up past the most you agreed to pay. Check the new price and try again.",
  ZeroAmount: "This amount is too small. Try a larger amount.",
  UnknownClaim: "This claim is no longer in the pool. Pick another one.",
  NotHeld: "The pool no longer holds this much of the claim. Pick another one.",
  NotDue: "It is not payout day yet.",
  AlreadyDue: "Payout day has passed for this claim, so it can't be bought any more.",
  IssuerNotFailed: "The fund is not reporting a problem, so it can't be marked down.",
  IssuerStillFailed: "The fund is still reporting a problem.",
  FundNotListed: "This fund is not listed on Earlyout.",
  NotListed: "This fund is not listed on Earlyout.",
  AlreadyCollected: "The fund's payout was already collected. Refresh and try again.",
  NotCollected: "The fund has not paid this claim yet. Try again later.",
  NothingPending: "The fund has nothing waiting to be paid for this claim.",
  IssuerFailed: "The fund is reporting a problem and is not paying right now.",
  OracleReportsFailure: "The fund is reporting a problem and is not paying right now.",
  PayoutsPaused: "The fund has paused its payouts for now. Try again later.",
  NavStale: "The fund's price is out of date, so it can't pay until the price updates.",
  NoNav: "The fund has no price yet.",
  NotAllowlisted: "This wallet is not on the fund's approved list yet. Get test tokens first.",
  SleeveShort: "The pool doesn't have enough spare cash for this. Try a smaller amount.",
  ERC4626ExceededMaxDeposit: "Deposits are paused right now, or this is more than the pool can take.",
  ERC4626ExceededMaxWithdraw: "That is more than you can take out right now.",
  ERC20InsufficientBalance: "Your wallet doesn't hold enough for this.",
  ERC20InsufficientAllowance: "Your wallet has not approved this amount yet. Try again and approve it first.",
  ERC1155InsufficientBalance: "Your wallet doesn't hold this much of the claim.",
};

export function revertText(r: Revert): string {
  if (r.name === "NotBuyable") {
    const why = String(r.args[1] ?? "");
    return POOL_SAYS[why] ?? (why ? `The pool can't do this right now: ${why}.` : "The pool can't do this right now.");
  }
  if (r.name === "Error") {
    const why = String(r.args[0] ?? "");
    if (/exceeds balance|insufficient balance/i.test(why)) return SAYS.ERC20InsufficientBalance;
    if (/allowance/i.test(why)) return SAYS.ERC20InsufficientAllowance;
    return `Arc turned this down: ${why}.`;
  }
  return SAYS[r.name] ?? `The contract turned this down (${r.name}).`;
}

/// One plain sentence for any error a screen can meet.
export function errorText(e: unknown): string {
  if (!e) return "";
  if (e instanceof TxError) return e.message;
  const revert = revertOf(e);
  if (revert) return revertText(revert);
  const msg = e instanceof Error ? e.message : String(e);
  if (/user rejected|user denied|rejected the request/i.test(msg)) return "You cancelled the transaction";
  if (/insufficient funds|exceeds the balance of the account/i.test(msg)) return "Your wallet needs a little USDC for the network fee.";
  // Chrome, Safari and Firefox each word a lost connection differently.
  if (/failed to fetch|^load failed|networkerror when/i.test(msg)) return "Could not connect. Check your internet and try again.";
  if (/^too many requests$|^HTTP 429/i.test(msg)) return "Too many requests. Wait a minute, then try again.";
  if (/^HTTP 5\d\d/.test(msg)) return "Earlyout did not answer. Try again in a moment.";
  const m = msg.match(/reason:\s*([^\n]+)/i);
  if (m) return m[1].trim();
  return msg.split("\n")[0].slice(0, 160);
}
