// What a visitor's wallet still needs to try the app, and what the ops wallet keeps back.
// No imports, so the unit tests can load it under plain Node.

type Address = `0x${string}`;
const ONE = 10n ** 18n;

/// Visitors can never take the ops wallet below JUDGE_FLOOR, and price updates run until
/// PUSH_FLOOR. The gap between the two is what keeps prices fresh when visitors use up theirs.
export const JUDGE_FLOOR = 3n * ONE;
export const PUSH_FLOOR = ONE / 5n;
export const GAS_GRANT = ONE / 10n; // Arc's native USDC has 18 decimals
export const TRANSFER_GAS = 21_000n; // a plain transfer, so a contract cannot burn our gas

/// What each fund grant is worth, in USDC at 18dp: enough for the 0.001 ACREDd sale our
/// guide suggests, and small next to the vault's cash.
const GRANT_VALUE = (ONE * 5n) / 4n;

/// Units of a fund worth about 1.25 USDC at `nav` (18dp).
export function grantUnits(nav: bigint): bigint {
  return nav > 0n ? (GRANT_VALUE * ONE) / nav : 0n;
}

export type VisitorState = {
  claimAllowed: boolean;
  hasCode: boolean;
  gas: bigint;
  funds: { address: Address; nav: bigint; allowed: boolean; balance: bigint }[];
};
export type GrantStep = { kind: "claim" } | { kind: "gas" } | { kind: "allow"; fund: Address } | { kind: "mint"; fund: Address; units: bigint };

/// The transactions this wallet needs, most important first. Empty when it is ready.
export function planGrant(v: VisitorState): GrantStep[] {
  const steps: GrantStep[] = [];
  if (!v.claimAllowed) steps.push({ kind: "claim" });
  if (!v.hasCode && v.gas < GAS_GRANT / 2n) steps.push({ kind: "gas" });
  for (const f of v.funds) {
    const units = grantUnits(f.nav);
    if (!f.allowed) steps.push({ kind: "allow", fund: f.address });
    if (f.balance < units / 4n) steps.push({ kind: "mint", fund: f.address, units: units - f.balance });
  }
  return steps;
}
