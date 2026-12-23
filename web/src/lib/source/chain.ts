import type { Abi, Address, Hex } from "viem";
import { decodeEventLog, erc20Abi as viemErc20, maxUint256 } from "viem";
import { getAccount, switchChain, writeContract } from "wagmi/actions";
import { arcTestnet, USDC_ADDRESS, wagmiConfig } from "../chain";
import { circleAccount, circleWrite } from "../circle/wallet";
import { addresses } from "../addresses";
import { vaultAbi, wrapperAbi } from "../abi";
import type { Account, ClaimPosition, Fund, Holding, Quote, Receipt, Source, VaultState } from "../types";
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


/// Every write goes through here: a signed-in Circle wallet sends it as a
/// Circle challenge, otherwise the browser wallet signs it.
function write(call: { chainId: number; address: Address; abi: Abi; functionName: string; args: readonly unknown[] }): Promise<Hex> {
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
  const started = Date.now();
  let delay = 800;
  while (Date.now() - started < 180_000) {
    await new Promise((r) => setTimeout(r, delay));
    try {
      const r = await getJson<WireReceipt>(`/api/receipt?hash=${hash}`);
      if (r.status !== "pending") return r;
    } catch {
      // A failed poll is retried; the transaction is already sent.
    }
    delay = Math.min(delay + 400, 2_500);
  }
  throw new Error("Still waiting for Arc to confirm. Check the explorer, then refresh.");
}

async function send(write: () => Promise<Hex>): Promise<{ hash: Hex; receipt: WireReceipt }> {
  await ensureChain();
  const hash = await write();
  const receipt = await waitReceipt(hash);
  if (receipt.status !== "success") throw new Error("Transaction reverted");
  bustNext = true;
  return { hash, receipt };
}

async function ensureAllowance(token: Address, owner: Address, spender: Address, amount: bigint) {
  const { allowance } = await getJson<{ allowance: bigint }>(`/api/account?address=${owner}&token=${token}&spender=${spender}`);
  if (allowance < amount) {
    await send(() => write({ chainId, address: token, abi: viemErc20, functionName: "approve", args: [spender, maxUint256] }));
  }
}


// Reads come from our own API (one cached multicall shared by every visitor),
// so the browser does not call Arc's public RPC for them. After a write the next
// read skips the caches so the result shows at once.
let bustNext = false;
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
  if (inflight && Date.now() - inflight.at < 2000 && !bustNext) return inflight.p;
  const url = bustNext ? `/api/state?fresh=${Date.now()}` : "/api/state";
  bustNext = false;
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
  funds: loadFunds,

  async quote(fund, amount): Promise<Quote> {
    return getJson<Quote>(`/api/quote?fund=${fund}&amount=${amount}`);
  },

  async vault(): Promise<VaultState> {
    return (await loadState()).vault;
  },

  async account(address): Promise<Account> {
    const fresh = bustNext ? `&fresh=${Date.now()}` : "";
    return getJson<Account>(`/api/account?address=${address}${fresh}`);
  },

  async issuerFailed() {
    const r = await getJson<{ status: string }>("/api/issuer-status");
    return r.status === "FAILED";
  },

  async sell(fund, amount, minPayout): Promise<Receipt> {
    const me = requireAccount();
    await ensureChain();
    await ensureAllowance(fund, me, addresses.wrapper, amount);
    const { hash, receipt } = await send(() => write({ chainId,  address: addresses.wrapper, abi: wrapperAbi, functionName: "depositAndSell", args: [fund, amount, minPayout] }));
    return { hash, ...saleFromLogs(receipt.logs) };
  },


  async deposit(amount): Promise<Receipt> {
    const me = requireAccount();
    await ensureChain();
    await ensureAllowance(USDC_ADDRESS, me, addresses.vault, amount);
    const { hash } = await send(() => write({ chainId,  address: addresses.vault, abi: vaultAbi, functionName: "deposit", args: [amount, me] }));
    return { hash };
  },

  async withdraw(amount): Promise<Receipt> {
    const me = requireAccount();
    const { hash } = await send(() => write({ chainId,  address: addresses.vault, abi: vaultAbi, functionName: "withdraw", args: [amount, me, me] }));
    return { hash };
  },

  async markImpaired(fund): Promise<Receipt> {
    requireAccount();
    const { hash } = await send(() => write({ chainId,  address: addresses.vault, abi: vaultAbi, functionName: "markImpaired", args: [fund] }));
    return { hash };
  },

  async claimPosition(claimId, amount): Promise<ClaimPosition> {
    const a = amount !== undefined ? `&amount=${amount}` : "";
    return getJson<ClaimPosition>(`/api/claim?id=0x${claimId.toString(16)}${a}`);
  },

  /// Buy part of a claim the vault holds: USDC to the vault, the claim to the buyer.
  async buy(claimId, amount, maxCost): Promise<Receipt> {
    const me = requireAccount();
    await ensureChain();
    await ensureAllowance(USDC_ADDRESS, me, addresses.vault, maxCost);
    const { hash, receipt } = await send(() => write({ chainId, address: addresses.vault, abi: vaultAbi, functionName: "buy", args: [claimId, amount, maxCost] }));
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
    requireAccount();
    await ensureChain();
    const holdings = await getJson<Holding[]>(`/api/holdings?address=${requireAccount()}`);
    const h = holdings.find((x) => x.claimId === claimId);
    if (h && !h.collected) await send(() => write({ chainId, address: addresses.wrapper, abi: wrapperAbi, functionName: "collect", args: [claimId] }));
    const { hash, receipt } = await send(() => write({ chainId, address: addresses.wrapper, abi: wrapperAbi, functionName: "redeem", args: [claimId, amount] }));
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
