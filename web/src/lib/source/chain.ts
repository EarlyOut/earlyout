import type { Abi, Address, Hex } from "viem";
import { createPublicClient, decodeEventLog, erc20Abi as viemErc20, http, maxUint256 } from "viem";
import { getAccount, switchChain, writeContract } from "wagmi/actions";
import { arcTestnet, USDC_ADDRESS, wagmiConfig } from "../chain";
import { circleAccount, circleWrite } from "../circle/wallet";
import { addresses } from "../addresses";
import { errorsAbi, vaultAbi, wrapperAbi } from "../abi";
import { pollUntil } from "../poll";
import { mayBeLag, revertOf, revertText, TxError, type Revert } from "../txError";
import type { Account, ClaimPosition, Fund, Holding, OnStep, Quote, Receipt, Source, VaultState } from "../types";
import { fromWire } from "../wire";

const cfg = wagmiConfig;

/// The claim id and payout from the Vault's ClaimSold event in a sale receipt.
function saleFromLogs(logs: readonly { address: Address; data: Hex; topics: readonly Hex[] }[]): { claimId?: bigint; payout?: bigint } {
  for (const log of logs) {
    if (log.address.toLowerCase() !== addresses.vault.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      if (ev.eventName === "ClaimSold") return { claimId: ev.args.claimId, payout: ev.args.usdcPaid };
    } catch {
      /* not ours */
    }
  }
  return {};
}
const chainId = arcTestnet.id;

type Call = { chainId: number; address: Address; abi: Abi; functionName: string; args: readonly unknown[] };

/// Every write goes through here: a signed-in Circle wallet sends it as a
/// Circle challenge, otherwise the browser wallet signs it.
function write(call: Call): Promise<Hex> {
  if (circleAccount()) return circleWrite(call);
  return writeContract(cfg, call as never); // the same typed call; wagmi's generics cannot follow it through this helper
}

function requireAccount(): Address {
  const circle = circleAccount();
  if (circle) return circle;
  const a = getAccount(cfg);
  if (!a.address) throw new Error("Connect a wallet first");
  return a.address;
}

async function ensureChain() {
  if (circleAccount()) return; // Circle wallets live on Arc already
  const a = getAccount(cfg);
  if (a.chainId !== chainId) await switchChain(cfg, { chainId });
}

type WireReceipt = { status: "pending" | "success" | "reverted"; logs: { address: Address; data: Hex; topics: [Hex, ...Hex[]] }[] };

/// Waits for a transaction through our API rather than Arc's public RPC, which
/// rate-limits each visitor's browser and made confirmations hang for minutes.
async function waitReceipt(hash: Hex): Promise<WireReceipt> {
  const receipt = await pollUntil(
    async () => {
      const r = await getJson<WireReceipt>(`/api/receipt?hash=${hash}`);
      return r.status === "pending" ? undefined : r;
    },
    { timeoutMs: 180_000, delay: (tries) => Math.min(800 + tries * 400, 2_500) },
  );
  if (receipt) return receipt;
  throw new TxError("Your transaction was sent, but Arc has not confirmed it yet. Check it before you try again.", { hash, pending: true });
}

// One short try, with no retries: the public RPC rate-limits browsers, and a
// check that cannot run must not hold up the transaction.
const checker = createPublicClient({ chain: arcTestnet, transport: http(undefined, { retryCount: 0, timeout: 3_000 }) });

/// The contract's own reason for turning `call` down, or null when it would pass
/// or the check could not run.
async function whyNot(call: Call): Promise<Revert | null> {
  try {
    await checker.simulateContract({ address: call.address, abi: [...call.abi, ...errorsAbi] as Abi, functionName: call.functionName, args: call.args, account: requireAccount() });
    return null;
  } catch (e) {
    const revert = revertOf(e);
    return revert && !mayBeLag(revert) ? revert : null;
  }
}

/// Stops a call the contract would turn down, before the wallet asks for it.
/// Asked twice, because the first node to answer can be a block behind.
async function check(call: Call) {
  if (!(await whyNot(call))) return;
  await new Promise((r) => setTimeout(r, 1_000));
  const revert = await whyNot(call);
  if (revert) throw new TxError(revertText(revert), { revert });
}

/// `checked` is false only for an approval, which has nothing to turn it down.
async function send(call: Call, onSent?: () => void, checked = true): Promise<{ hash: Hex; receipt: WireReceipt }> {
  await ensureChain();
  if (checked) await check(call);
  try {
    const hash = await write(call);
    onSent?.();
    const receipt = await waitReceipt(hash);
    if (receipt.status !== "success") {
      const revert = checked ? await whyNot(call) : null;
      throw new TxError(`Arc did not accept the transaction, so nothing was exchanged.${revert ? ` ${revertText(revert)}` : ""}`, { hash, revert: revert ?? undefined });
    }
    return { hash, receipt };
  } finally {
    refresh();
  }
}

/// Approves the spender first when the wallet has not yet, then sends `call`.
async function approveAndSend(token: Address, amount: bigint, call: Call, onStep?: OnStep) {
  await ensureChain();
  const { allowance } = await getJson<{ allowance: bigint }>(`/api/account?address=${requireAccount()}&token=${token}&spender=${call.address}`);
  const of = allowance < amount ? 2 : 1;
  if (of === 2) {
    onStep?.({ at: 1, of, sent: false });
    await send({ chainId, address: token, abi: viemErc20, functionName: "approve", args: [call.address, maxUint256] }, () => onStep?.({ at: 1, of, sent: true }), false);
  }
  onStep?.({ at: of, of, sent: false });
  return send(call, () => onStep?.({ at: of, of, sent: true }));
}

// Reads come from our own API (one cached multicall shared by every visitor),
// so the browser does not call Arc's public RPC for them. After a write the next
// read skips the caches so the result shows at once. Each cached read has its own
// flag: one read must not use up the other's.
let bustState = false;
let bustAccount = false;
function refresh() {
  bustState = true;
  bustAccount = true;
}
let inflight: { at: number; p: Promise<{ funds: Fund[]; vault: VaultState }> } | null = null;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const text = await res.text();
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      msg = (JSON.parse(text) as { error?: string }).error ?? msg;
    } catch {}
    throw new Error(msg);
  }
  return fromWire<T>(text);
}

function loadState() {
  if (inflight && Date.now() - inflight.at < 2000 && !bustState) return inflight.p;
  const url = bustState ? `/api/state?fresh=${Date.now()}` : "/api/state";
  bustState = false;
  const p = getJson<{ funds: Fund[]; vault: VaultState }>(url);
  inflight = { at: Date.now(), p };
  p.catch(() => {
    if (inflight?.p === p) inflight = null;
  });
  return p;
}

async function loadFunds(): Promise<Fund[]> {
  return (await loadState()).funds;
}

export const chainSource: Source = {
  mode: "chain",
  refresh,
  funds: loadFunds,

  async quote(fund, amount): Promise<Quote> {
    return getJson<Quote>(`/api/quote?fund=${fund}&amount=${amount}`);
  },

  async vault(): Promise<VaultState> {
    return (await loadState()).vault;
  },

  async account(address): Promise<Account> {
    const fresh = bustAccount ? `&fresh=${Date.now()}` : "";
    bustAccount = false;
    return getJson<Account>(`/api/account?address=${address}${fresh}`);
  },

  async issuerFailed() {
    const r = await getJson<{ status: string }>("/api/issuer-status");
    return r.status === "FAILED";
  },

  async sell(fund, amount, minPayout, onStep): Promise<Receipt> {
    const { hash, receipt } = await approveAndSend(fund, amount, { chainId, address: addresses.wrapper, abi: wrapperAbi, functionName: "depositAndSell", args: [fund, amount, minPayout] }, onStep);
    return { hash, ...saleFromLogs(receipt.logs) };
  },

  async deposit(amount, onStep): Promise<Receipt> {
    const me = requireAccount();
    const { hash } = await approveAndSend(USDC_ADDRESS, amount, { chainId, address: addresses.vault, abi: vaultAbi, functionName: "deposit", args: [amount, me] }, onStep);
    return { hash };
  },

  async withdraw(amount): Promise<Receipt> {
    const me = requireAccount();
    const { hash } = await send({ chainId, address: addresses.vault, abi: vaultAbi, functionName: "withdraw", args: [amount, me, me] });
    return { hash };
  },

  async markImpaired(fund): Promise<Receipt> {
    requireAccount();
    const { hash } = await send({ chainId, address: addresses.vault, abi: vaultAbi, functionName: "markImpaired", args: [fund] });
    return { hash };
  },

  async claimPosition(claimId, amount): Promise<ClaimPosition> {
    const a = amount !== undefined ? `&amount=${amount}` : "";
    return getJson<ClaimPosition>(`/api/claim?id=0x${claimId.toString(16)}${a}`);
  },

  /// Buy part of a claim the vault holds: USDC to the vault, the claim to the buyer.
  async buy(claimId, amount, maxCost, onStep): Promise<Receipt> {
    const { hash, receipt } = await approveAndSend(USDC_ADDRESS, maxCost, { chainId, address: addresses.vault, abi: vaultAbi, functionName: "buy", args: [claimId, amount, maxCost] }, onStep);
    let payout: bigint | undefined;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== addresses.vault.toLowerCase()) continue;
      try {
        const ev = decodeEventLog({ abi: vaultAbi, data: log.data, topics: log.topics });
        if (ev.eventName === "ClaimBought") payout = ev.args.usdcCost;
      } catch {
        /* not ours */
      }
    }
    return { hash, claimId, payout };
  },

  async holdings(address): Promise<Holding[]> {
    return getJson<Holding[]>(`/api/holdings?address=${address}`);
  },

  /// At the payout date: collect from the issuer if nobody has yet, then burn the
  /// claim units for their share of the USDC. When the fund paid only part, the rest
  /// comes back as a claim on its next payout date.
  async redeem(claimId, amount): Promise<Receipt> {
    const holdings = await getJson<Holding[]>(`/api/holdings?address=${requireAccount()}`);
    const h = holdings.find((x) => x.claimId === claimId);
    if (h && !h.collected) {
      try {
        await send({ chainId, address: addresses.wrapper, abi: wrapperAbi, functionName: "collect", args: [claimId] });
      } catch (e) {
        // Someone else collected it first, which is just as good.
        if (!(e instanceof TxError) || e.revert?.name !== "AlreadyCollected") throw e;
      }
    }
    const { hash, receipt } = await send({ chainId, address: addresses.wrapper, abi: wrapperAbi, functionName: "redeem", args: [claimId, amount] });
    let payout: bigint | undefined;
    let rolled: bigint | undefined;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== addresses.wrapper.toLowerCase()) continue;
      try {
        const ev = decodeEventLog({ abi: wrapperAbi, data: log.data, topics: log.topics });
        if (ev.eventName === "ClaimRedeemed") payout = ev.args.usdcPaid;
        if (ev.eventName === "ClaimRolled") rolled = ev.args.amount;
      } catch {
        /* not ours */
      }
    }
    return { hash, claimId, payout, rolled };
  },
};
