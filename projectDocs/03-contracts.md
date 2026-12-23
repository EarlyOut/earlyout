# 03. Contracts

Foundry project in `contracts/`. Solidity 0.8.28 (`solc_version` in `foundry.toml`, sources declare `^0.8.24`), EVM version cancun, optimizer on with 200 runs. Libraries: OpenZeppelin Contracts v5.7.0 and forge-std, installed into `contracts/lib/` (not committed).

| Contract | Lines | Inherits |
|---|---|---|
| `FundRegistry` | 142 | `Ownable` |
| `NavOracle` | 123 | `IReceiver` (ERC-165), `Ownable` |
| `FundToken` | 34 | `ERC20`, `Ownable` |
| `IssuerStub` | 156 | `Ownable` |
| `ClaimToken` | 71 | `ERC1155Supply`, `Ownable` |
| `ClaimWrapper` | 166 | `ERC1155Holder`, `Ownable` |
| `ClaimPricer` | 201 | `QuoteTypes`; views only, replaceable |
| `Vault` | 712 | `ERC4626`, `ERC1155Holder`, `Ownable`, `ReentrancyGuard`, `QuoteTypes` |
| `UsycSleeve` | 75 | See [UsycSleeve](#usycsleeve) |
| `QuoteTypes` | 29 | The `Quote` struct and `Verdict` enum shared by the Vault and ClaimPricer |
| `interfaces/IReceiver` | 9 | `IERC165`; Chainlink's report receiver interface (`onReport`) |

Every `Ownable` contract uses OpenZeppelin's single-step `Ownable`, so `transferOwnership` and `renounceOwnership` are available to the owner (see [10-security.md](10-security.md)).

## FundRegistry

Listed funds and their pricing terms. Capped at `MAX_FUNDS = 10` so the vault can loop over funds in bounded gas.

**Terms struct**

| Field | Type | Meaning |
|---|---|---|
| `listed` | bool | Always forced to `true` when terms are set |
| `settlementDelay` | uint64 | Seconds from redemption request to payout. Must be non-zero |
| `window` | uint64 | Payout dates are rounded up to a multiple of this many seconds (0 = no rounding) |
| `maxAge` | uint64 | NAV older than this halts trading (seconds) |
| `rollPeriod` | uint64 | Seconds between payout rounds once a claim is paid in part. Non-zero, at most 3,650 days, a multiple of `window` |
| `volBps` | uint16 | NAV movement term, scaled by the square root of years of expected wait |
| `creditBps` | uint16 | Issuer credit term, per year of expected wait |
| `recoveryBps` | uint16 | Value of claims after impairment, in bps of cost. Must be at most 10,000 |
| `fillBps` | uint16 | Share of a claim each round is expected to pay: 10,000 no gate, 500 to 9,999 gated, 0 paused |
| `staleBpsPerDay` | uint16 | Charge per day of NAV age |
| `exposureCapUsdc` | uint256 | Max USDC (6dp) the vault may have deployed in this fund, at cost |
| `gatedCapUsdc` | uint256 | The same cap while the fund is gated. At most `exposureCapUsdc` |
| `symbol` | string | Display symbol |

**Globals:** `baseBps`, `utilSlopeBps` and `moneyBps` (yearly cost of money), uint16, set in the constructor and by `setGlobals`. `reporter` is the ClaimWrapper.

| Function | Access | Notes |
|---|---|---|
| `listFund(fund, terms)` | owner | Adds the fund if new (reverts `TooManyFunds` at 10), then sets terms. Re-listing does not duplicate |
| `setTerms(fund, terms)` | owner | Reverts `NotListed` for an unknown fund. Keeps the live `fillBps` and ignores the one passed, so editing a cap cannot lift a gate |
| `setFill(fund, fillBps)` | owner | Announce a gate, a pause (0) or its end (10,000) |
| `reportFill(fund, fillBps)` | reporter | Called when a round pays in part. Can only lower the fill; under 500 counts as 0 |
| `setReporter(address)` | owner | Must be the ClaimWrapper, or a part payment cannot be collected |
| `setGlobals(baseBps, utilSlopeBps, moneyBps)` | owner | |
| `isListed`, `getTerms`, `fundCount`, `fundAt(i)`, `funds()` | view | |

Events: `FundListed(fund, symbol)`, `TermsUpdated(fund)`, `GlobalsUpdated(baseBps, utilSlopeBps, moneyBps)`, `FillUpdated(fund, fillBps, reported)`, `ReporterSet(reporter)`. Errors: `TooManyFunds`, `NotListed(fund)`, `BadTerms` (a limit above is broken), `BadFill(fillBps)`, `OnlyReporter`.

There is no function to delist a fund.

## NavOracle

Receives NAV and issuer status reports. Covered in depth in [05-oracle.md](05-oracle.md).

| Item | Value |
|---|---|
| Storage per fund | `nav` (18dp), `updatedAt` (uint64), `status` (0 OK, 1 FAILED) |
| Constants | `STATUS_OK = 0`, `STATUS_FAILED = 1`, `MAX_FUTURE_DRIFT = 5 minutes` |
| Roles | `forwarder` (only sender `onReport` accepts), optional `expectedWorkflowOwner` and `expectedWorkflowId` (zero = off) |

| Function | Access | Notes |
|---|---|---|
| `onReport(metadata, report)` | forwarder | Decodes `(address fund, uint256 nav, uint8 navDecimals, uint64 updatedAt, uint8 status)`; checks and stores |
| `setForwarder(address)` | owner | |
| `setExpectedWorkflowOwner(address)` | owner | Pins reports to a workflow owner read from the metadata (unused today) |
| `setExpectedWorkflowId(bytes32)` | owner | Pins reports to one workflow id (unused today) |
| `getNav(fund)` | view | `(nav, updatedAt, status)`; all zero for an unknown fund |
| `supportsInterface` | pure | `IReceiver` and `IERC165` |

Events: `ForwarderUpdated`, `ExpectedWorkflowOwnerUpdated`, `ExpectedWorkflowIdUpdated`, `NavUpdated(fund, nav, updatedAt, status)`. Errors: `InvalidSender`, `StaleReport`, `BadStatus`, `BadDecimals`, `FutureReport`, `BadMetadata`, `InvalidWorkflowOwner`, `InvalidWorkflowId`.

## FundToken

Stand-in fund share. ERC-20, 18 decimals (OpenZeppelin default). Every transfer that is not a mint or burn requires both `from` and `to` to be allowlisted.

| Function | Access |
|---|---|
| `setAllowlisted(account, allowed)` | owner |
| `mint(to, amount)` | owner |

Event: `Allowlisted(account, allowed)`. Error: `NotAllowlisted(account)`.

For a sale to work, the seller, `ClaimWrapper` and `IssuerStub` must all be allowlisted on the fund token.

## IssuerStub

Stand-in for a fund issuer's redemption desk. The owner pre-funds it with USDC.

| Function | Access | Notes |
|---|---|---|
| `requestRedemption(fund, amount)` | anyone | Pulls fund tokens, computes `settleAt = roundUp(block.timestamp + settlementDelay, window)`, records `pending[requester][fund][settleAt] += amount`, returns `settleAt` |
| `settle(fund, settleAt)` | the requester (reads `pending[msg.sender]`) | Pays the fund's share of what is owed at NAV, and files the rest under the next round (`settleAt` plus whole `rollPeriod`s, always in the future). An unpaid part worth under 0.01 USDC is paid with the rest. Returns `Settlement{usdcPaid, rolled, nextSettleAt, nav, fillBps}` |
| `canSettle(requester, fund, settleAt)` | view | Whether `settle` would pay now, cash included |
| `setFill(fund, fillBps)` | owner | What the stand-in issuer pays per round. Separate from the registry's expected fill |
| `setFailed(bool)` | owner | Demo switch for issuer failure; `/api/issuer-status` reports this flag |

`settle` reverts, in order: `IssuerFailed` (stub flag set), `NotDue`, `NothingPending`, `OracleReportsFailure` (oracle status FAILED), `NoNav` (NAV zero), `NavStale` (older than the fund's `maxAge`), `PayoutsPaused` (fill is 0). All checks run before the pending amount is deleted, so a failed settlement can be retried later (review fix M4).

Events: `RedemptionRequested`, `RedemptionSettled`, `RedemptionRolled`, `FillSet`, `FailedSet`. Other errors: `NotListed`, `ZeroAmount`, `BadFill`.

## ClaimToken

ERC-1155 claims. One token id per (fund, payout date): `claimId(fund, settleAt) = uint256(keccak256(abi.encode(fund, settleAt)))`. Sales in the same fund and payout window share an id. Metadata (`fund`, `settleAt`) is stored on first mint and read with `meta(id)`; an unknown id returns `address(0)`.

| Function | Access | Notes |
|---|---|---|
| `setWrapper(address)` | owner, once | Reverts `WrapperAlreadySet` on a second call |
| `setAllowlisted(account, allowed)` | owner | |
| `mint(to, fund, settleAt, amount)` | wrapper only | Returns the id |
| `burn(from, id, amount)` | wrapper only | |
| `claimId`, `meta`, `allowlisted`, `totalSupply(id)` | view | |

Transfers other than mint and burn require both ends to be allowlisted (batch transfers included). Events: `WrapperSet`, `Allowlisted`. Errors: `OnlyWrapper`, `WrapperAlreadySet`, `NotAllowlisted`.

## ClaimWrapper

Turns a redemption into a claim, and pays claim holders once the issuer has settled. When the issuer pays part, the rest becomes a claim on the next payout date.

| Function | Access | Notes |
|---|---|---|
| `deposit(fund, amount)` | allowlisted caller | Files the redemption and mints the claim to the caller |
| `depositAndSell(fund, amount, minPayout)` | allowlisted caller | Mints the claim to the wrapper and calls `vault.sell(claimId, amount, minPayout, msg.sender)`. Returns `(claimId, payout)` |
| `collect(claimId)` | anyone, after `settleAt` | Calls `issuer.settle(fund, settleAt)` once and records the USDC, the NAV, the units left unpaid and the supply they are shared between. On a part payment it also reports the fill to FundRegistry |
| `canCollect(claimId)` | view | Whether the money is here or can be collected now |
| `redeem(claimId, amount)` | claim holder, after collect | Burns claims, pays `collected * amount / supplyAtCollect`, and mints the same share of the unpaid units as a claim on the next payout date. Returns `(usdcPaid, newClaimId, rolled)` |
| `setVault(address)` | owner | Also grants the vault `setApprovalForAll` on the wrapper's claims |
| `claimFund`, `claimSettleAt`, `isCollected`, `collected` | view | |
| `unmintedRolled(claimId)` | view | Rolled units whose holders have not redeemed yet. They count toward that claim's supply at its next round |

`_deposit` checks, in order: fund listed (`NotListed`), non-zero amount (`ZeroAmount`), caller on the ClaimToken allowlist (`NotAllowlisted`, review fix M5). Then it pulls the fund tokens, approves the issuer, requests the redemption and mints.

Events: `ClaimMinted(claimId, fund, settleAt, owner, amount)` (on `depositAndSell` the `owner` is the wrapper, not the seller), `ClaimCollected`, `ClaimRedeemed`, `ClaimRolled(claimId, newClaimId, holder, amount)`, `VaultSet`. Errors: `NotListed`, `NotDue`, `AlreadyCollected`, `NotCollected`, `VaultNotSet`, `ZeroAmount`, `NotAllowlisted`.

`redeem` does not check the claim allowlist on purpose: a holder removed from the list can still exit.

## Vault

ERC-4626 vault over USDC, name "Earlyout USDC Vault", symbol `eoUSDC`. Decimals offset 6 (`_decimalsOffset`), so shares have 12 decimals and a donation attack costs about 10^6 times what it could win.

**State:** `positions[claimId] = {amount (18dp), cost, value0, target (6dp), rate, grossTarget (6dp), t0, settleAt, folded, feeShareBps, lateStage, markedAt}`. The carried value runs in a straight line from `value0` at `t0` until the payout date, then holds at `target`, the value at the booked NAV net of the performance fee (`positionValue`). Per fund, `accBase` and `accRate` hold the sum of unmatured lines and `maturedValue` the total of claims past their payout date. A payout-date queue (`queueHead`) lets `fold(fund, maxSteps)` move matured claims out of the running totals; sales, buys, settlements, deposits and withdrawals fold up to 32 entries each. `fundCost[fund]` is USDC deployed at cost, `deployedUsdc` their sum, `impaired[fund]` a flag, `lateCount[fund]` the number of claims marked late and neither paid nor written off.

### Quote struct

In order: `verdict` (0 BUY, 1 REFUSE, 2 HALT), `reason`, `nav`, `navUpdatedAt`, `baseBps`, `utilBps`, `timeBps`, `creditBps`, `staleBps`, `protocolBps`, `expectedWait` (seconds, gates included), `payout`, `saleFee`, `capacityLeft` (6dp).

`web/scripts/check-abi.ts` compares the web app's copy of this struct with the compiled contracts field by field.

### Functions

| Function | Access | Notes |
|---|---|---|
| `quote(claimId, amount)` | view | Reverts `UnknownClaim` for an id with no metadata |
| `quoteFund(fund, amount)` | view | Prices a sale before the claim exists, deriving `settleAt` exactly as IssuerStub does (`ClaimPricer.payoutDate`). Reverts `FundNotListed` |
| `sell(claimId, amount, minPayout, receiver)` | anyone holding the claim | Requires verdict BUY and `payout >= minPayout`; pulls the claim first, updates accounting, then pays `receiver` |
| `buyPrice(claimId, amount)` | view | Price a buyer pays the vault: NAV minus the time and credit terms, and never below the claim's carried value plus Earlyout's share of the gain. See [04-pricing.md](04-pricing.md#buyer-price) |
| `buy(claimId, amount, maxCost)` | allowlisted buyer | Buys a claim the vault holds; reverts `ZeroAmount`, `NotHeld`, `AlreadyDue`, `NotBuyable` (only on HALT), `AboveMaxCost`. Removes a pro-rata share of cost and value, and pays the performance fee before the claim moves |
| `settle(claimId)` | anyone, after `settleAt` | Collects through the wrapper if not yet collected, redeems the vault's whole position and pays the performance fee on the paid part. Any unpaid part is booked under the next payout date with its share of the cost |
| `markOverdue(claimId)` | anyone | Marks an unpaid claim down in two steps, or settles it if the money is there. See [below](#gates-part-payments-and-late-claims) |
| `writeOff(claimId)` | owner | For a claim already at recovery value: stops it holding deposits closed. A later payment still reaches the pool |
| `setPricer(pricer)` | owner | Replaces the pricing contract. Markdowns follow the new one at once |
| `markImpaired(fund)` | anyone, while the oracle reports FAILED | Sets `impaired[fund]`; idempotent, re-emits on repeat |
| `clearImpaired(fund)` | owner, once the oracle no longer reports FAILED | |
| `idleUsdc()` | view | The vault's USDC balance |
| `totalAssets()` | view | Cash, sleeve included, plus each fund's carried value less any gate markdown, or cost times `recoveryBps / 10,000` if impaired |
| `sharePrice()` | view | `convertToAssets(10 ** decimals())`, USDC per whole share |
| `maxDeposit`, `maxMint`, `maxWithdraw`, `maxRedeem` | view | Overridden for the LP lock and the idle-USDC cap below |

Events: `ClaimSold(claimId, receiver, amount, usdcPaid, nav, baseBps, utilBps, timeBps, creditBps, staleBps)`, `ClaimBought(claimId, buyer, amount, usdcCost)`, `ClaimSettled(claimId, usdcCollected)`, `ClaimRolled(claimId, newClaimId, amount, cost, nav)`, `ClaimMarkedLate(claimId, stage, value)`, `ClaimWrittenOff(claimId)`, `PricerSet(pricer)`, `FundImpaired(fund)`, `FundRecovered(fund)`, plus the standard ERC-4626 events.

Errors: `NotBuyable(verdict, reason)`, `BelowMinPayout`, `AboveMaxCost`, `ZeroAmount`, `UnknownClaim`, `NotHeld`, `NotDue`, `AlreadyDue`, `IssuerNotFailed`, `IssuerStillFailed`, `NotImpaired`, `FundNotListed`, `NotOverdue`, `NotAtRecovery`, `BadPricer`, `FeeTooHigh`, `BadTreasury`, `SleeveNotEmpty`, `SleeveShort`.

`sell`, `buy`, `settle` and `markOverdue` are `nonReentrant`.

The live Vault compiles to 24,076 bytes, 500 under the EVM limit. That is why pricing is a separate contract, and why new Vault code needs room made for it first.

### Fees

| Item | What it does |
|---|---|
| `protocolBps`, `setProtocolFee(uint16)` | Sale fee in bps of claim value, the last term the seller pays; owner-only, capped at `MAX_PROTOCOL_BPS = 200` |
| `performanceBps`, `setPerformanceFee(uint16)` | Earlyout's share of each claim's realised gain; owner-only, capped at `MAX_PERFORMANCE_BPS = 3000` |
| `treasury`, `setTreasury(address)` | Where both fees go; never zero, never the vault. Starts as the deployer |
| `performanceFee(cost, received, feeShareBps)` | Pure: the fee on a realised gain, zero on a loss |
| `SaleFeePaid(claimId, treasury, amount)` | Emitted in `sell` when the sale fee is above zero |
| `PerformanceFeePaid(claimId, treasury, amount)` | Emitted in `settle` and `buy` when the performance fee is above zero |

Tests: `test/VaultFees.t.sol`, plus `test_snipingNoLongerPaysWithFees` in `test/VaultAccrual.t.sol`.

### Verdict order

`ClaimPricer.quote` fills in the price fields first, then returns the first verdict that matches:

| # | Condition | Verdict | Reason string |
|---|---|---|---|
| 1 | Oracle status is FAILED | HALT | `Issuer reports failure` |
| 2 | NAV is zero, or older than `maxAge` | HALT | `NAV is stale` |
| 3 | `impaired[fund]` | HALT | `Fund is impaired` |
| 4 | Fund not listed | REFUSE | `Fund not listed` |
| 5 | `fillBps == 0` | REFUSE | `Fund has paused payouts` |
| 6 | `lateCount[fund] > 0` | REFUSE | `Fund is late to pay` |
| 7 | `amount == 0` | REFUSE | `Amount is zero` |
| 8 | The payout rounds to zero | REFUSE | `Amount too small` |
| 9 | Seconds to payout is zero | REFUSE | `Claim is already due` |
| 10 | Total spread at or above 10,000 bps | REFUSE | `Spread too wide` |
| 11 | `payout + saleFee > capacityLeft` | REFUSE | `Over the fund cap` |
| 12 | Cash, sleeve included, is below `payout + saleFee` | REFUSE | `Vault short of USDC` |
| 13 | otherwise | BUY | empty |

HALT outranks REFUSE, so a failed issuer always reads HALT whatever the amount. `quoteFund` reverts for an unlisted fund before reaching check 4; check 4 is reachable through `quote(claimId, …)` for a claim whose fund was later unlisted, which the registry cannot currently do.

### Settlement

```mermaid
sequenceDiagram
  participant K as Anyone (keeper)
  participant V as Vault
  participant W as ClaimWrapper
  participant I as IssuerStub
  participant O as NavOracle
  K->>V: settle(claimId)
  V->>V: require position held and now >= settleAt
  alt not yet collected
    V->>W: collect(claimId)
    W->>I: settle(fund, settleAt)
    I->>O: getNav(fund), revert if FAILED, zero or stale
    I-->>W: amount x NAV / 1e30 USDC
  end
  V->>W: redeem(claimId, position.amount)
  W-->>V: pro-rata USDC
  V->>V: fundCost and deployedUsdc minus cost, delete position
```

The issuer pays at the NAV stored at collection time, not the NAV at sale. Whoever calls `collect` first fixes that price for every holder of the claim id.

### Impairment and the LP lock

When the oracle reports FAILED, quotes halt at once, but `totalAssets()` only drops when someone calls `markImpaired`. A gate or a late claim also marks value down that may come back when the fund pays. This is what the live vault does; the next one adds two cases ([below](#changes-in-the-source-not-deployed-yet)). To stop LPs trading against a share price that is about to move, `_lpLock()` checks every fund the vault has money in:

| Lock | Condition (for any fund with `fundCost > 0`) | Effect |
|---|---|---|
| 0 | Oracle and impairment flags agree, no gate, no late claim | Deposits and withdrawals open |
| 1 | Oracle says OK but the fund is still marked impaired; or the fund is gated or paused; or it has a claim marked late | `maxDeposit` and `maxMint` return 0; exits stay open |
| 2 | Oracle says FAILED but `markImpaired` has not run | All four `max*` functions return 0 |

`markImpaired` is permissionless, so lock 2 ends with one call. Lock 1 ends when the owner calls `clearImpaired`, when the fill returns to 10,000, or when the late claim is paid or written off.

### Gates, part payments and late claims

**A gate starts** when the owner calls `FundRegistry.setFill`, or when a round pays in part and `collect` reports the share. In the same transaction new quotes use the longer expected wait and the lower cap, and the vault's claims in that fund are marked down by the cost of the extra wait: `(moneyBps + creditBps) × extraWait`. The markdown never goes below the value the claims would have if the fund were impaired. Only the owner can lift a gate.

**A part payment** (`settle`) pays the vault for the filled share and books the rest as a claim one `rollPeriod` later, at the NAV the round paid, less the cost of waiting until then. Cost is split by units. Rounds repeat until the claim is paid.

**A sale during a gate** is booked above its cost by exactly the gate's markdown, so the sale itself does not move the share price.

**A late claim** is marked down by anyone calling `markOverdue`:

| Stage | When | Carried at |
|---|---|---|
| 1 | More than 3 days after the payout date (`LATE_GRACE`) | At most its cost |
| 2 | More than 30 days after stage 1 (`LATE_RECOVERY`) | At most `recoveryBps` of cost |
| 3 | The owner calls `writeOff` | Unchanged; no longer blocks deposits or purchases |

If the money can be collected, `markOverdue` settles the claim instead. It asks `canCollect` first rather than catching a failed settle, so a caller cannot force a markdown by sending too little gas. It reverts for an impaired fund, which is already written down. While a claim is at stage 1 or 2 the vault buys nothing more from that fund. A stale NAV also makes a claim uncollectable, so if our NAV pushes stop for more than 96 hours, a healthy unpaid claim past its grace period can be marked late. Settling it brings the full amount in.

### Withdrawals

`maxWithdraw` and `maxRedeem` are capped at cash (idle USDC plus the sleeve), so the vault never has to sell claims to pay an LP. An LP whose share value exceeds that waits for settlements.

### Invariants

- `deployedUsdc == sum(fundCost[f])` over listed funds, and each `fundCost[f]` equals the sum of `positions[id].cost` for that fund's claims. Every subtraction mirrors an earlier addition; `buy` removes `cost * amount / held` (rounded down).
- A claim moves to the vault before USDC leaves it (`sell`), and USDC arrives before a claim leaves (`buy`).
- `totalAssets()` is idle USDC plus each open claim's carried value (or cost times `recoveryBps` for an impaired fund). Both are after any gate markdown. It changes when USDC moves in or out, as time passes (carried values accrue toward the payout date), when a fill or a pricer setting changes, when a claim is marked late, on a buy above the carried value, at settlement (carried value replaced by collected USDC, so only NAV drift moves it), and on impairment marking or clearing. A sale is neutral: idle falls and carried value rises by the same amount.
- The `totalAssets` loop is bounded by `MAX_FUNDS = 10`.
- Only listed fund tokens enter the wrapper; only the wrapper mints or burns claims; only allowlisted addresses hold transferred claims.

## Changes in the source, not deployed yet

The contracts described on this page are the ones live on Arc testnet, at commit `f325429`. `contracts/src/Vault.sol` has changed since. The live vault does **not** have these changes. It stays for now, because it holds a claim on 0.001 ACRED until 24 March 2027, and `DeployVault` does not replace a vault that holds claims. The fixes go live with the next vault.

What the next vault does differently:

| Case, for a fund the vault has money in | Live vault | Next vault |
|---|---|---|
| The fund is impaired and the oracle still says FAILED | Deposits and withdrawals open | Deposits closed until the owner calls `writeOffFund(fund)`, or the fund recovers and the owner calls `clearImpaired`. Withdrawals open |
| A claim can be marked late, or marked down again, and nobody has done it | No effect on deposits or withdrawals by itself | Deposits and withdrawals closed until someone calls `settle` or `markOverdue`. Anyone can |

Without the first, a depositor can buy in at the written-down price before a recovery. Without the second, an LP can leave before the markdown and pass the loss to the others. The other rows of the [lock table](#impairment-and-the-lp-lock) stay the same.

New in the source: `writeOffFund(fund)` (owner, impaired funds only), `writtenOff(fund)` and the event `FundWrittenOff(fund)`. `clearImpaired` also ends the write-off. This Vault compiles to 23,689 bytes, 887 under the EVM limit.

## Tests

194 tests in `contracts/test/`, of which 180 were there at commit `f325429`, the source of the live contracts, sharing setup in `Base.t.sol` (a `MockUSDC` with 6 decimals in `test/mocks/`).

| File | Tests | Covers |
|---|---|---|
| `ClaimPricer.t.sol` | 13 | The price table, each term, gates, verdicts, markdown bounds |
| `ClaimToken.t.sol` | 5 | Id derivation, wrapper-only mint, allowlist, one-time wrapper |
| `ClaimWrapper.t.sol` | 5 | Deposit, unlisted fund, depositAndSell, collect and pro-rata redeem, early collect |
| `DeployGates.t.sol` | 3 | The rollout script end to end, including a part payment on what it deploys, and its check of the old issuer |
| `DeployVault.t.sol` | 7 | Replacing the vault, what the script refuses, and the deployment record |
| `EndToEnd.t.sol` | 2 | Sell, wait, settle; issuer fails after a sale |
| `FundRegistry.t.sol` | 10 | Listing, 10-fund cap, term limits, fills, reporter, owner-only |
| `FundToken.t.sol` | 3 | Allowlist and owner-only mint |
| `IssuerStub.t.sol` | 5 | Window rounding, NAV payout, early and failed settle, unlisted fund |
| `NavOracle.t.sol` | 7 | Forwarder check, decimal normalisation, timestamp rules, status, ERC-165 |
| `ReviewFixes.t.sol` | 13 | The five Medium fixes from the Arc Studio review |
| `Rounds.t.sol` | 10 | Part payments through issuer and wrapper: rolling, shared supply, dust, pauses |
| `UsycSleeve.t.sol` | 6 | Subscribe, redeem, access |
| `Vault.t.sol` | 18 | Quotes, sell, cap and cash refusals, halts, impairment, buy, settle, `quoteFund` parity |
| `VaultAccrual.t.sol` | 19 | Linear accrual, folding, the sniping proof of concept |
| `VaultFees.t.sol` | 21 | Both fees, caps, blending |
| `VaultGates.t.sol` | 36 | Gates, rolled claims, late claims, write-offs, deposit pauses, and the attacks found in the December review |
| `VaultRandom.t.sol` | 1 | 300 runs of 60 random actions, checking the accounting after each |
| `VaultSleeve.t.sol` | 10 | Sleeve accounting and shortfalls |

How to run them without running the whole suite is in [08-development.md](08-development.md).

## Deploy script

`contracts/script/Deploy.s.sol` deploys and wires everything, lists two funds, allowlists the demo holder, wrapper, issuer and vault, mints 1 unit of each fund to the demo holder, posts an initial NAV report, optionally seeds the vault and the issuer with USDC, hands every contract and the forwarder role to `NEW_OWNER`, and writes `deployments/arc-testnet.json`.

| Env var | Default | Meaning |
|---|---|---|
| `NEW_OWNER` | deployer | Takes ownership and the forwarder role |
| `DEMO_HOLDER` | `NEW_OWNER` | Receives demo fund tokens |
| `EXPOSURE_CAP_USDC` | 20 | Whole USDC per fund |
| `VAULT_SEED_USDC` | 0 | Whole USDC deposited into the vault by the deployer |
| `ISSUER_FUND_USDC` | 0 | Whole USDC sent to IssuerStub |
| `INITIAL_NAV_8DP` | 111377320000 | First NAV report (8 decimals, 1113.7732) |
| `INITIAL_NAV_UPDATED_AT` | `block.timestamp` | Use the feed's own timestamp so later real reports are not rejected as older |

Script terms for both funds: `maxAge` 96 hours, `volBps` 400, `creditBps` 120, `recoveryBps` 4000, `rollPeriod` equal to the delay, no gate. ACRED: 90-day delay, 1-day window. ACREDd: 15-minute delay, 5-minute window. Globals: `baseBps` 50, `utilSlopeBps` 300, `moneyBps` 500.

The first live deployment was not made with `forge script`. Arc Studio deployed the same steps one transaction at a time from a TypeScript script (`projectDocs/studio/deploy-earlyout.ts`), with `VAULT_SEED_USDC=0` and `ISSUER_FUND_USDC=0` because Foundry's local simulation cannot execute Arc USDC's blocklist precompile; the vault and issuer were funded from the ops wallet afterwards. See [09-deployment-and-operations.md](09-deployment-and-operations.md).

## Deployed addresses (Arc testnet, chain 5042002)

The older vaults still hold two claims, due in February 2027, see [09-deployment-and-operations.md](09-deployment-and-operations.md#claims-in-older-vaults).

From `contracts/deployments/arc-testnet.json` (new contracts deployed 23 December 2026 from block 78822346; NavOracle and the fund tokens are from November) and `contracts/deployments/arc-testnet-funds.json` (block 71084972). Explorer: https://explorer.testnet.arc.io.

| Contract | Address |
|---|---|
| FundRegistry | `0x0839ad31271689Ed276A3Ce937BF09B88860332b` |
| NavOracle | `0xCd55924a73771d508887905473d93B981ac4A08b` |
| IssuerStub | `0x95678d06A78cd4A19e4C7e8A47924be4cEa497f3` |
| ClaimToken | `0x5bF07d43470Bf133691431cd66448a82B870b039` |
| ClaimWrapper | `0x43337BcBeeb178809Af1c019527e9aE7c6A9e866` |
| Vault | `0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA` |
| ClaimPricer | `0xC3f02B115FB2d823E1a36e12b25f1ff1d639F871` |
| Vault (previous, with fees; replaced 23 December 2026) | `0x76220DFf1528834388A72cF6293C5791E562803b` |
| Vault (older, no fees; one claim, due 20 February 2027) | `0xa788e038e7E5B36b9BF0b0DeDd582F8C130727d0` |
| Vault (first; one claim, due 6 February 2027) | `0x7A40b36b012DC19b1f42dd68C13F4daE312e2319` |
| IssuerStub (previous; owes the older vaults' claims) | `0x2b492aD36D8BB7BA6341a06AF76f1614A9516Ebe` |
| USDC | `0x3600000000000000000000000000000000000000` |

| Fund token | Address |
|---|---|
| ACRED | `0xCd5DE841b0f781A866cA6E978A19d6d5431683E2` |
| ACREDd | `0x8d9FF934E08DA9f8AEbF2280dAD218e8d176d06F` |
| JAAA | `0x7ED73c4653aCf10830f2c5811349bc1d6bF012e1` |
| JTRSY | `0xAc28d2d4902a705f33C43816599BCaFD3bb194b3` |
| USTB | `0x09367DC8779b7462f41d21ff2782c15D73f7B7D5` |
| USCC | `0x3ff6d44727Cddd81271ca00A1e590818a24Ea3c9` |
| USTBL | `0x577Ed63097665601609fC9381Ca229F15AeD30B6` |
| SAFO | `0x5F10C72fF50fB94348d0F16234551f6872a857a2` |
| CASH+ | `0x1869711fde2e7d089F3058228cF3AFF4C16a9658` |
| Treasury+ | `0xf767D26EE85e09389f410F28728f0Ddca37610e8` |

`contracts/deployments/arc-testnet.superseded-forge.json` records an earlier forge deployment from 6 November that was replaced by the Studio deployment; nothing uses it.

## Live roles and configuration

Owners of the new contracts and the pricing globals were read from Arc testnet on 23 December 2026; the NavOracle rows on 13 November 2026.

| Item | Value |
|---|---|
| `owner()` of FundRegistry, NavOracle, IssuerStub, ClaimToken, ClaimWrapper, Vault | `0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B` (ops wallet) |
| `NavOracle.forwarder()` | `0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B` (ops wallet) |
| `expectedWorkflowOwner`, `expectedWorkflowId` | zero (pinning off) |
| `FundRegistry.baseBps`, `utilSlopeBps`, `moneyBps` | 50, 300, 500 |
| Vault `protocolBps`, `performanceBps` | 50, 1000, paid to the ops wallet |
| `IssuerStub.failed()` | false |
| Vault `decimals()` | 12 |
| Original deployer, of NavOracle and the fund tokens (owns nothing) | `0xC9007Afa7c9eCd6b0D9da62e3B820f69F730aFf3`, a Circle developer-controlled wallet created by Arc Studio |

Per-fund terms are in [04-pricing.md](04-pricing.md#parameters-per-fund).

## UsycSleeve

`0x1457a5baaB6103E75FAA09fe7f4fA788F86c0277`. Holds the vault's idle USDC as USYC through Circle's Teller (`0x9fdF14c5B14173D74C08Af27AebFf39240dC105A` on Arc testnet). It is the only address that touches the Teller, so it is the one address Circle allowlists, and it stays when the vault is redeployed (`setVault`, owner). Only the vault can `subscribe(amount)` or `withdrawUsdc(amount)` (redeems at least `amount`, or everything if worth less, and sends USDC to the vault). `value()` is USYC held at the Teller's `previewRedeem`.

In the Vault: `setSleeve` (owner; the old sleeve must be empty), `sweepToSleeve` and `pullFromSleeve` (owner), `sleeveValue()`. `totalAssets()`, the "Vault short of USDC" check, `maxWithdraw` and `maxRedeem` count idle USDC plus the sleeve's value, and a sale or LP withdrawal pulls any shortfall from the sleeve before paying (repeating up to four times to cover a redemption fee, then `SleeveShort`). All of this counts the sleeve only while `sleeve.vault()` is this vault.
