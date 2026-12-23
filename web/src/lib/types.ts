import type { Address, Hex } from "viem";

export type Verdict = "BUY" | "REFUSE" | "HALT";

export type Fund = {
  address: Address;
  symbol: string;
  name: string;
  nav: bigint; // 18dp
  navUpdatedAt: number;
  status: 0 | 1;
  impaired: boolean;
  settlementDelay: number;
  window: number;
  maxAge: number;
  capUsdc: bigint; // the limit in force: the lower one while the fund pays in parts
  deployedUsdc: bigint;
  volBps: number;
  creditBps: number; // a year
  staleBpsPerDay: number;
  rollPeriod: number; // seconds between payout rounds after the first
  fillBps: number; // share of a claim each round is expected to pay; 10,000 is all of it, 0 is paused
  lateClaims: number; // claims the fund has not paid on time; deposits pause while there are any
};

export type Quote = {
  verdict: Verdict;
  reason: string;
  nav: bigint;
  navUpdatedAt: number;
  baseBps: number;
  utilBps: number;
  timeBps: number;
  creditBps: number;
  staleBps: number; // for the age of the NAV
  protocolBps: number; // Earlyout's sale fee, paid by the seller on top
  payout: bigint;
  saleFee: bigint; // that fee in USDC, 6dp
  capacityLeft: bigint;
  settleAt: number; // the first payout
  expectedWait: number; // seconds the money is expected to be out on average, later rounds included
  value: bigint; // amount at NAV, 6dp
};

export type VaultState = {
  totalAssets: bigint;
  idle: bigint;
  deployed: bigint;
  sharePrice: bigint; // USDC per whole share, 6dp
  totalSupply: bigint;
  shareDecimals: number;
  baseBps: number; // FundRegistry globals: the vault-wide spread terms
  utilSlopeBps: number;
  moneyBps: number; // yearly cost of money
  protocolBps: number; // Earlyout's sale fee, set on the Vault
  performanceBps: number; // Earlyout's share of each claim's gain, set on the Vault
};

export type Account = {
  address: Address;
  usdc: bigint;
  fundBalances: Record<string, bigint>;
  shares: bigint;
  sharesValue: bigint;
  maxWithdraw: bigint;
  maxDeposit: bigint;
  claimAllowlisted: boolean; // may turn fund tokens into a claim and sell it, or buy one from the vault
};

/// `rolled`: units a redemption did not pay yet, now a claim on the next payout date.
export type Receipt = { hash: Hex; claimId?: bigint; payout?: bigint; rolled?: bigint };

/// What the vault holds in one claim id, priced for a buyer: NAV minus the time
/// and credit terms for the time left, and never below what the pool carries it at.
export type ClaimPosition = {
  claimId: bigint;
  fund: Address;
  symbol: string;
  settleAt: number;
  held: bigint; // claim units the vault holds (18dp)
  cost: bigint; // USDC the vault paid for them (6dp)
  nav: bigint; // 18dp
  timeBps: number;
  creditBps: number;
  expectedWait: number; // seconds until a buyer is paid on average, later rounds included
  fillBps: number; // the fund's, as in Fund
  amount: bigint; // units priced (18dp)
  price: bigint; // USDC a buyer pays for `amount` (6dp)
  value: bigint; // `amount` at NAV (6dp), what the issuer owes for it
  verdict: Verdict; // HALT blocks buying too
  reason: string;
};

/// A claim a wallet holds after buying it from the vault.
export type Holding = {
  claimId: bigint;
  fund: Address;
  symbol: string;
  settleAt: number;
  amount: bigint; // units held (18dp)
  nav: bigint; // 18dp
  collected: boolean; // issuer already paid the wrapper for this claim
  canCollect: boolean; // payout day has come and the fund would pay it now
  value: bigint; // amount at NAV (6dp)
};

/// Where a write is: its wallet step, out of one or two, and whether that step was sent.
export type TxStep = { at: 1 | 2; of: 1 | 2; sent: boolean };
export type OnStep = (s: TxStep) => void;

export interface Source {
  readonly mode: "mock" | "chain";
  /// The next reads skip every cache: something changed outside this source.
  refresh(): void;
  funds(): Promise<Fund[]>;
  quote(fund: Address, amount: bigint): Promise<Quote>;
  vault(): Promise<VaultState>;
  account(address: Address): Promise<Account>;
  issuerFailed(): Promise<boolean>;
  sell(fund: Address, amount: bigint, minPayout: bigint, onStep?: OnStep): Promise<Receipt>;
  deposit(amount: bigint, onStep?: OnStep): Promise<Receipt>;
  withdraw(amount: bigint): Promise<Receipt>;
  markImpaired(fund: Address): Promise<Receipt>;
  claimPosition(claimId: bigint, amount?: bigint): Promise<ClaimPosition>;
  buy(claimId: bigint, amount: bigint, maxCost: bigint, onStep?: OnStep): Promise<Receipt>;
  holdings(address: Address): Promise<Holding[]>;
  redeem(claimId: bigint, amount: bigint): Promise<Receipt>;
}

export function roundUpToWindow(t: number, window: number) {
  return window === 0 ? t : Math.ceil(t / window) * window;
}

type QuoteTerms = Pick<Quote, "baseBps" | "utilBps" | "timeBps" | "creditBps" | "staleBps">;

/// The parts of the discount in the order of TERM_LABELS, without the Earlyout fee.
export function termList(q: QuoteTerms): [number, number, number, number, number] {
  return [q.baseBps, q.utilBps, q.timeBps, q.creditBps, q.staleBps];
}

export function bpsSum(q: QuoteTerms & { protocolBps?: number }) {
  return termList(q).reduce((a, b) => a + b, q.protocolBps ?? 0);
}
