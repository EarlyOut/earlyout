# 10. Security

Earlyout is a testnet deployment. It has had one automated review (Arc Studio, 6 November 2026, recorded in `projectDocs/studio/02-security-review.md`) and no independent audit. Its one High finding (LP gain sniping) was fixed on 20 November 2026. Gates, part payments, late claims and the new pricing were deployed on 23 December 2026; that review does not cover them ([below](#gates-and-late-claims-december-2026)). Nothing here is ready for real money; the checklist at the end lists what is missing.

## Assets and actors

| Asset | Held by |
|---|---|
| LP USDC | Vault (idle) and claims at their accrued value |
| Sellers' fund tokens | IssuerStub (queued redemptions) |
| Redemption USDC | IssuerStub until settlement, then ClaimWrapper until redeemed |
| Price and halt signals | NavOracle |
| Operational keys | Ops wallet, demo and cron tokens on the server |

| Actor | Can |
|---|---|
| Anyone | Quote; call `settle`, `collect`, `markImpaired` (when FAILED), `markOverdue` (when a claim is late enough), read routes, `/api/demo/judge` (open by default) |
| Allowlisted holder | `deposit`, `depositAndSell`, receive claim transfers, `buy` |
| LP | ERC-4626 `deposit`, `mint`, `withdraw`, `redeem` (subject to the LP lock and the idle cap) |
| Oracle forwarder (ops wallet today) | Write any NAV and status |
| Owner (ops wallet) | Set terms, globals, fills, the pricing contract, allowlists, forwarder, workflow pins, issuer failure, `clearImpaired`; mint fund tokens; transfer or renounce ownership |
| Server holding `DEMO_TOKEN` or `CRON_SECRET` | Flip the stub issuer, push NAV |

## Threats and mitigations

| Threat | Mitigation in code | Residual risk |
|---|---|---|
| Wrong or manipulated NAV | Forwarder-only writes; older reports rejected; reports more than 5 minutes ahead rejected; optional workflow owner and id pinning; vault halts on NAV older than `maxAge` or zero | The forwarder is a single hot key today and can write any value |
| Another sender on a shared forwarder writing our funds | `setExpectedWorkflowOwner` / `setExpectedWorkflowId` | Pinning is off and unused while the ops wallet is the forwarder; it must be set before any move to a shared forwarder |
| Selling into a failed fund | HALT on FAILED status; `markImpaired` writes down for every LP at once | Gap between the issuer failing and the report landing |
| LP exiting before a writedown, or entering before a recovery | LP lock states 1 and 2 (`maxDeposit`, `maxMint`, `maxWithdraw`, `maxRedeem`) | None known |
| LP gain sniping at settlement | Claim value accrues linearly to the payout date inside `totalAssets()` (fixed High, below) | NAV drift between purchase and payout still lands at settlement |
| Depositing just before a gated or late claim pays, to capture the markdown | Deposits pause while the vault holds a gated or late fund | A tiny sale in a gated fund is enough to keep deposits closed until it is paid |
| A fund paying in parts, or not at all | Longer expected wait in the price, half the cap, a markdown, then stepped write-downs for late claims | Expected fills are an estimate; real recovery may be lower |
| Wrongly marking a claim late | `markOverdue` settles the claim if it can be collected | A NAV outage of ours over 96 hours makes claims uncollectable; settling reverses the mark |
| Bank run on the vault | Withdrawals capped at idle USDC; claims never sold to pay LPs | LPs may wait for settlements |
| Over-concentration | Per-fund exposure cap; idle-USDC check | Caps are owner-set |
| Reentrancy | `nonReentrant` on `sell`, `buy`, `settle`, `markOverdue`; claim moves before USDC in `sell`; the performance fee is paid before the claim leaves in `buy` | ERC-4626 entry points are unguarded but make no external call mid-update |
| Share inflation (donation) attack | Decimals offset 6 | Deployer's seed shares are withdrawable |
| Settling on a bad NAV | IssuerStub reverts on FAILED, zero or stale NAV before consuming the redemption | `collect` is permissionless: the first caller after the payout date fixes the NAV used |
| Ineligible holders | Allowlists on FundToken and ClaimToken for every non-mint, non-burn transfer; ClaimWrapper requires the caller to be on the claim allowlist | `redeem` skips the allowlist on purpose so a removed holder can still exit |
| Forged Book entries | The Book is built only from the configured Vault's `ClaimSold` logs and its on-chain `positions` | None known |
| API abuse | Per-route, per-IP rate limits; `readAllowance` only for known tokens and spenders; quote amounts clamped; errors trimmed with RPC URLs removed | Limits are in-memory per instance |
| Draining the ops wallet | The test-token route gives about 1.25 USDC of each sellable fund and 0.1 USDC of gas, stops at 3 USDC, and does at most 20 setups per hour per instance on Arc testnet only; the NAV push stops at 0.2 USDC | `/api/demo/judge` is open unless `JUDGE_TOKEN` is set |
| Leaving the demo halted | Issuer switch and NAV push fail closed without `DEMO_TOKEN` (or `CRON_SECRET` for the push); constant-time comparisons | Token holders can halt the demo |

## Arc Studio review

Scope: FundRegistry, NavOracle, IssuerStub, ClaimToken, ClaimWrapper, FundToken, Vault and IReceiver. Two independent source reviews, Slither, and Foundry runs before and after. 50 of 50 tests passed on the code as received; after the fixes 63 of 63 pass (13 new tests in `contracts/test/ReviewFixes.t.sol`). Two existing tests were edited to push a fresh NAV after warping 90 days.

### Fixed: High, LP gain sniping

Found by the review: claims sat in `totalAssets()` at cost and the whole gain appeared in one step when `settle` ran, while `deposit` and `redeem` are always open. Capital that arrived just before a settlement took a pro-rata share of a gain earlier LPs funded. The proof of concept (`projectDocs/studio/poc/LpGainSniping.t.sol.txt`): an attacker who deposited 1,000,000 USDC, called `settle` and redeemed kept 606.50 USDC of a 667.15 USDC gain.

Fix (20 November 2026, review option 1): each position carries a value that rises on a straight line from purchase to its payout date, toward its value at the purchase NAV (`Vault.positionValue`). Each fund keeps the sum of its claims' lines as two running totals plus a payout-date queue, so `totalAssets()` does not loop over open claims and there is no limit on how many a fund can have; claims that reach their payout date are folded out of the totals by `fold` (permissionless, and automatic on sales, buys, settlements, deposits and withdrawals). `sell`, `buy` and `settle` checkpoint the line, so several sales into one claim stay exact. Sales that would pay nothing get REFUSE "Amount too small". What remains at settlement is NAV drift since purchase, which can span the full settlement delay (90 days for ACRED); a buy from the vault can also move `totalAssets` by a few basis points, since the buy price leaves out the base and usage terms. The proof of concept is now `test_snipingNoLongerPays` in `contracts/test/VaultAccrual.t.sol`: the attacker makes at most 1 USDC and the LP keeps at least 99% of the gain. The Vault was redeployed alone (`contracts/script/DeployVault.s.sol`) and the wrapper repointed; the old vault (`VaultV1` in `deployments/arc-testnet.json`) holds one claim, due 6 February 2027 and unpaid until the old IssuerStub is funded.

### Fixed: five Medium findings

| Id | Finding | Fix |
|---|---|---|
| M1 | LPs could exit between a FAILED report and `markImpaired`, or enter between a recovery report and `clearImpaired` | LP lock via the four `max*` functions |
| M2 | A future-dated NAV report froze a fund and underflowed the staleness check | `MAX_FUTURE_DRIFT` (5 minutes) in NavOracle; vault never subtracts blindly |
| M3 | NavOracle trusted the forwarder address alone, though a shared forwarder can carry reports from many senders | Optional workflow owner and id pinning from forwarder metadata |
| M4 | Settlement could lock in a missing, stale or FAILED NAV irreversibly | IssuerStub `settle` reverts first (`NoNav`, `NavStale`, `OracleReportsFailure`) and stays retryable |
| M5 | `depositAndSell` skipped the claim allowlist; `deposit` could mint an untransferable claim | `_deposit` requires the caller on the ClaimToken allowlist |

### Left as is: Low and informational

- Single-step `Ownable` with `renounceOwnership` on every contract. Recommend `Ownable2Step` and disabled renounce at mainnet.
- Owner can change any fund's terms instantly, including `recoveryBps`, which re-prices impaired positions. Recommend a timelock or multisig owner and snapshotting `recoveryBps` at impairment.
- `ClaimWrapper.redeem` does not check the allowlist (deliberate; a compliance freeze belongs at the issuer or fund-token level).
- `collect` is permissionless, so the first caller after the payout date picks the stored NAV used.
- `ClaimWrapper.setVault` never revokes the old vault's approval.
- Rounding: `redeem`, `quote` and `costShare` round down. `buyPrice` used to round down in the buyer's favour; it now rounds up, plus two units.
- No check that fund tokens have 18 decimals; the `amount × nav / 1e30` maths assumes it.
- The deploy seed shares belong to the deployer and can be withdrawn (the live deployment used a seed of 0).
- Two writers posting an equal `updatedAt` can overwrite each other's status.
- FundRegistry does not validate `window` against `settlementDelay` (it does check `rollPeriod` against `window`).
- `markImpaired` is idempotent and re-emits `FundImpaired`.
- In `depositAndSell`, `ClaimMinted.owner` is the wrapper, not the seller.
- Slither: no actionable High or Medium.

## Gates and late claims (December 2026)

Deployed to Arc testnet on 23 December 2026. A separate AI review agent read the contracts looking for ways to take money from liquidity providers. It is not an independent audit, and it did not cover the deploy scripts. It found five problems. Each is fixed and has a test in `contracts/test/VaultGates.t.sol`:

| Severity | Finding | Fix |
|---|---|---|
| Medium | A deposit just before a gated claim settled bought its markdown cheaply | Deposits pause while the vault holds a gated fund |
| Medium | A buyer called back during `buy` could trade on a share price that still counted Earlyout's fee | The fee is paid before the claim moves |
| Low | After a fee cut, many dust sales could wear down the fee share of older claims | The blended share rounds to the nearest bp |
| Low | A part rolled into a claim already marked late was carried at full value | It is marked down to the same stage on joining |
| Low | The vault kept buying from a fund that was late to pay it | REFUSE "Fund is late to pay" |

We then broke the contracts on purpose in 20 places. The tests caught every one. `VaultRandom.t.sol` also runs random sequences of actions and checks the accounting after each.

Known limits:

- The owner sets expected fills and can replace the pricing contract, so the owner controls the price and the markdowns. This belongs behind the mainnet timelock.
- The rates, caps and grace periods are judgement calls, not calibrated on fund data.
- Avoid listing a fund with `window = 0` or a `rollPeriod` shorter than its delay.
- NAV drift since purchase still lands at settlement.
- In the live vault, deposits stay open while a held fund is impaired, and withdrawals stay open while a claim is late but not yet marked, so a depositor or a leaving LP can gain at the others' expense. The source closes both gaps, but the live vault stays until its 0.001 ACRED claim pays on 24 March 2027, and the fixes go live with the next vault ([03-contracts.md](03-contracts.md#changes-in-the-source-not-deployed-yet)).

## Trust assumptions today

1. The ops wallet is honest and its key is safe. It owns every contract and is the oracle forwarder, so it can set any price, halt or un-halt any fund, change terms and allowlists, and mint stand-in fund tokens.
2. The stand-in issuer holds enough USDC to pay redemptions.
3. Someone calls `settle` after each payout date.
4. The Next.js server keeps `OPS_PRIVATE_KEY`, `DEMO_TOKEN` and `CRON_SECRET` secret.
5. Chainlink's mainnet NAV feeds are correct, and the server reads them from an honest Ethereum RPC.

Added for the Circle integrations: the ops wallet can point the USYC sleeve at any vault (`setVault`), so it is trusted with the sleeve's USYC as it is with the rest. A vault counts the sleeve only while the sleeve points back at it, so a repointed sleeve is never counted twice. If a redemption pays less than asked (a Teller fee), the vault pulls again, up to four times, and reverts with `SleeveShort` rather than underpay. The Teller's deposit price is about 0.01% below its redemption price, so each sweep costs that much once; the vault values USYC at the Teller's price, which steps once a day by about a day of Treasury yield. The Circle API key stays on the server; the execute route only builds calls to Earlyout's own contracts, USDC and listed fund tokens, and every call still needs the user's PIN.

## Fees

- Both fee rates are owner-set within caps fixed in code (sale fee at most 200 bps, performance fee at most 30%). A change applies only to later sales.
- The treasury can never be the vault itself, so paying a fee can never inflate the share price.
- The vault accrues each claim net of the performance fee, so the share price never counts Earlyout's share. `test_snipingNoLongerPaysWithFees` repeats the High finding's attack with fees on: the attacker still makes at most 1 USDC.
- The sale fee is not refunded if a fund is later impaired; liquidity providers carry that loss, as they do the claim's cost.
- The fee values are testnet settings. The fee code is unaudited.

## Before mainnet

From the review, the README and the code:

- [x] Fix LP gain sniping with linear accrual of claim value inside `totalAssets()` (review option 1). Done 20 November 2026.
- [ ] Independent audit of the contracts.
- [ ] Replace `IssuerStub` with the real issuer's redemption path, and `FundToken` with real fund tokens; confirm their decimals (the maths assumes 18).
- [ ] Replace the issuer status API with the issuer's own attestation.
- [ ] Move NAV delivery from the ops wallet to a decentralised oracle forwarder. If that forwarder is shared, set `expectedWorkflowOwner` and `expectedWorkflowId` first. Retire the server pusher.
- [ ] Move ownership to a multisig behind a timelock; switch to `Ownable2Step` and disable renounce.
- [ ] Snapshot `recoveryBps` at impairment time.
- [ ] Calibrate volatility, credit, recovery and gate settings against real fund history.
- [ ] Seed the vault with shares sent to a dead address.
- [ ] Automate settlement with a keeper, and add alerting for stale NAV, failed issuers and overdue claims.
- [ ] Decide the allowlist policy for `redeem` and for removed holders.
- [ ] Remove or lock the demo routes (`/api/demo/judge`, issuer switch, NAV push) and the testnet strip (`NEXT_PUBLIC_TESTNET=false`).
- [ ] Raise or remove FundRegistry's ten-fund limit if more funds are needed (it bounds the `totalAssets` loop).
- [ ] Legal and compliance review of buying redemption claims, and permission to use issuer logos (the site shows them at the owner's risk).
