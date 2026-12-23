# 04. Pricing

> **Not deployed yet (23 December 2026).** This page describes the contracts in this repository, which add payout gates, part payments, late claims and risk-based pricing. The contracts live on Arc testnet are the previous version. [09-deployment-and-operations.md](09-deployment-and-operations.md#rolling-out-gates-and-the-new-pricing) has the rollout steps.

The seller receives the claim's value at NAV, minus a spread made of five named terms and Earlyout's fee. The contract returns every term, and the app shows them before the seller signs.

```
value  = amount × NAV                                             (USDC, 6dp)
spread = base + usage + time + credit + stale + Earlyout fee      (bps)
payout = value × (10,000 − spread) / 10,000
```

The formula lives in `ClaimPricer.quote` (`contracts/src/ClaimPricer.sol`), which the Vault calls. The sell screen shows `Vault.quoteFund` through `/api/quote`, and `sell` runs the quote again on chain in the same transaction.

## Expected wait

Every time-based term uses the expected wait, not just the time to the first payout date. A gated fund pays part of each claim per round, so the average unit waits longer.

```
extraWait    = (10,000 − fillBps) × rollPeriod / fillBps
expectedWait = seconds to the payout date + extraWait
```

`fillBps` is the share of a claim each round is expected to pay. At 10,000 there is no gate and the extra wait is zero. At 3,333 with 90-day rounds it is about 180 days. A paused fund (0) is treated as paying 500, the smallest share the registry accepts. This is an average: the last unit takes longer.

## The terms

| Term | Field | Formula | Set by |
|---|---|---|---|
| Base | `baseBps` | `registry.baseBps()` | Global |
| Vault usage | `utilBps` | `utilSlopeBps` × the average of usage before and after the sale, each capped at 100% | Global slope, vault state |
| Waiting time | `timeBps` | `moneyBps × wait + volBps × √wait`, wait in years | Global `moneyBps`, per-fund `volBps` |
| Fund risk | `creditBps` | `terms.creditBps × wait`, wait in years | Per fund |
| Price age | `staleBps` | `staleBpsPerDay × NAV age in days` | Per fund |
| Earlyout fee | `protocolBps` | `Vault.protocolBps` | Vault owner |

Why each one has this shape:

- **Usage counts the sale itself**, so a large sale pays for the room it takes and splitting it gains next to nothing.
- **Time has two parts.** Money tied up costs the same each day, so that part is linear. NAV can drift either way, and drift grows with the square root of time.
- **Fund risk grows with the wait.** A fund has more time to fail in 90 days than in 7. It used to be a flat charge.
- **Price age** charges for a NAV that may have moved since it was published. Past `maxAge` the quote is HALT.

Each term is worked out at 1e18 precision and rounded to the nearest basis point. If the total reaches 10,000 bps the payout is zero and the verdict is REFUSE ("Spread too wide").

`settleAt = roundUp(block.timestamp + settlementDelay, window)`, so with a 1-day window a 90-day fund pays between 90 and 91 days out.

## Earlyout's fees

- **Sale fee (`protocolBps`, 50 on testnet).** The seller pays it on top: `saleFee = value × protocolBps / 10,000`, sent to `treasury` in the sale transaction. The claim's cost is `payout + saleFee`, because both leave the pool's cash. The cap and cash checks cover both.
- **Performance fee (`performanceBps`, 1000 on testnet).** Earlyout's share of each claim's realised gain: `(received − cost) × feeShare / 10,000`, zero on a loss or while the fund is impaired. It is paid when a claim settles, on each part payment, and when the vault sells a claim on. A claim keeps the rate it was bought under; sales at different rates blend by cost.
- Caps fixed in code: `MAX_PROTOCOL_BPS = 200`, `MAX_PERFORMANCE_BPS = 3000`.

## Decimals

| Quantity | Decimals | Notes |
|---|---|---|
| Fund and claim amounts | 18 | The contracts assume every listed fund token has 18 decimals; nothing checks it |
| NAV in NavOracle | 18 | Normalised on write from the feed's decimals (6, 8 or 18 for the current feeds) |
| USDC (`payout`, `capacityLeft`, caps, costs) | 6 | |
| Arc native gas balance | 18 | Also USDC; never used for accounting |

So `value = amount × nav / 1e30`: 18 + 18 − 30 = 6 decimals. The same expression prices the issuer's payout in `IssuerStub.settle`.

## Parameters per fund

Globals: `baseBps = 50`, `utilSlopeBps = 300`, `moneyBps = 500`. `DeployGates.s.sol` reads each fund's live terms and converts them: `volBps` halves, because the cost of money is now its own term, and `creditBps` is multiplied by 0.8 and becomes yearly. For every fund `rollPeriod` equals the delay, `staleBpsPerDay` is 10, `fillBps` starts at 10,000, the cap is 20 USDC and the cap while gated is 10 USDC.

| Fund | Delay | Window | maxAge | volBps | creditBps (yearly) | recoveryBps | Offered in app |
|---|---|---|---|---|---|---|---|
| ACRED | 90 days | 1 day | 96 h | 400 | 120 | 4000 | Yes |
| ACREDd | 15 min | 5 min | 96 h | 400 | 120 | 4000 | Yes |
| JAAA | 7 days | 1 day | 96 h | 150 | 80 | 8000 | Yes |
| USCC | 3 days | 1 day | 96 h | 400 | 80 | 7000 | Yes |
| JTRSY, USTB, USTBL, SAFO | 1 day | 1 h | 96 h | 25 | 20 | 9500 | No |
| CASH+, Treasury+ | 1 day | 1 h | 96 h | 25 | 40 | 9000 | No |

These are testnet settings chosen by us. They have not been calibrated against real fund history.

The live contracts still use the old terms (ACRED: `volBps` 800, flat `creditBps` 150) and the old formula, `base + usage + volBps × √years + credit + fee`.

The 96-hour `maxAge` comes from the original spec: the feeds have 24 to 27 hour heartbeats and may skip weekends, so a tighter limit would halt every Monday.

## Worked example

A small ACRED sale exactly 90 days before payout, with 40% of the pool in use and a NAV published just now. All figures in bps, before the Earlyout fee.

| Term | No gate | Paying a third per round |
|---|---|---|
| Expected wait | 90 days | 270 days |
| Base | 50 | 50 |
| Usage: 300 × 40% | 120 | 120 |
| Time: 500 × wait + 400 × √wait | 123.3 + 198.6 = 322 | 369.9 + 344.1 = 714 |
| Fund risk: 120 × wait | 30 | 89 |
| Price age | 0 | 0 |
| **Spread** | **522** | **973** |

With the 50 bps fee the seller gets 94.28% of NAV in the first case and 89.77% in the second. An idle pool gives 402 before the fee, and a NAV four days old adds 40.

`contracts/test/ClaimPricer.t.sol` and `web/test/pricing.test.ts` check the same table, so the contract and the web app cannot drift apart unnoticed.

A whole ACRED unit is worth more than the testnet vault can buy, so the site's hero quotes 0.001 units and scales the figures (`HERO_PROBE` and `perUnitQuote` in `web/src/lib/perUnit.ts`). The verdict shown is the real one for 0.001 units.

## Capacity

`capacityLeft = cap − fundCost[fund]`, or 0. The cap is `exposureCapUsdc`, or `gatedCapUsdc` while `fillBps` is below 10,000. A sale whose payout plus fee passes it returns REFUSE "Over the fund cap". The same sum must also fit in the vault's cash, or REFUSE "Vault short of USDC".

## Buyer price

A buyer who takes a claim the vault holds (`Vault.buy`) pays `buyPrice`, the higher of:

- NAV less the time and fund risk terms for the wait that is left, gates included;
- the value the vault carries the claim at, plus Earlyout's share of that gain. A buy can therefore never lower the share price.

Base, usage and price age are not charged. Price age would be a discount paid by liquidity providers. Buying reverts only on HALT, so a paused fund's claims can still be bought. The buyer redeems through `ClaimWrapper.redeem` from the payout date, and if the fund pays part, receives a new claim on the rest.

## Where the web app computes prices itself

`spreadTerms` in `web/src/lib/pricing.ts` follows the contract's formula in floating point. It fills the funds table and the site's examples, and prices mock mode. It can differ from the contract by a basis point. A real sale always uses the contract's quote.

Derived figures in `web/src/lib/metrics.ts` (redesign branch, unit tested):

| Helper | Meaning |
|---|---|
| `daysSkipped(settleAt, now)` | How long the seller avoids waiting, in days, else hours, else minutes |
| `annualisedBps(spreadBps, secondsToPayout)` | Spread × (one year ÷ time to payout); `null` under 7 days |
| `expectedReturn(cost, valueAtPayout, secondsToPayout)` | Profit in USDC, bps and annualised, for LPs and buyers |

## Where liquidity providers earn

The vault pays `payout` plus the sale fee, and collects NAV when the fund pays. The difference, less the performance fee, belongs to liquidity providers. It accrues in a straight line inside `totalAssets()` from the sale to the payout date. NAV drift since purchase lands at settlement. How gates, part payments and late claims change the carried value is in [03-contracts.md](03-contracts.md#gates-part-payments-and-late-claims).
