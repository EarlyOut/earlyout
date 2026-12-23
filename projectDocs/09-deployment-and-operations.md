# 09. Deployment and operations

Everything runs on Arc testnet (chain 5042002). Ethereum mainnet is only a read source for the Chainlink NAV feeds.

## Wallets and roles

| Wallet | Address | Role | Key lives in |
|---|---|---|---|
| Ops wallet | `0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B` | `owner()` of FundRegistry, NavOracle, IssuerStub, ClaimToken, ClaimWrapper, Vault and every fund token; NavOracle forwarder; demo holder; signs `/api/nav/push`, `/api/issuer-status` POST and `/api/demo/judge` | `OPS_PRIVATE_KEY` on Vercel and in `web/.env.local` |
| Studio deployer | `0xC9007Afa7c9eCd6b0D9da62e3B820f69F730aFf3` | Circle developer-controlled wallet that Arc Studio created and deployed from; owns nothing after hand-over | Circle / Arc Studio |

The ops wallet is a single hot key with full control of the testnet deployment. Its native USDC balance pays gas for the demo routes; the test-token route stops at 3 USDC and the NAV push at 0.2 USDC, so prices keep updating after test tokens run out. The issuer switch has no such floor.

## Web app on Vercel

- Vercel project `earlyout`, linked from `web/` (`web/.vercel/project.json`, git-ignored), production URL https://earlyout.app, deployed from `main`.
- `earlyout.app` is registered and has its DNS at Cloudflare: `@` and `www` are CNAMEs to the Vercel project. To put Cloudflare's proxy in front, deploy the version with `server/clientIp.ts` first, set SSL/TLS to "Full (strict)", leave `/api/*` uncached, then switch both records to Proxied. Check in the month before the certificate ends that Vercel has renewed it.
- After a deploy that changes the contracts or the log reader, open `/api/book` once and wait for it to answer, so no visitor waits for the first read.
- Environment variables as listed in [07-web-app.md](07-web-app.md#environment-variables). Set the public addresses, the server keys, `DEMO_TOKEN`, `CRON_SECRET`, `FUND_FEEDS`, `ETH_RPC` and `ARC_DEPLOY_BLOCK`. The values are not in the repository. `CRON_SECRET` must be set in production: without it the daily NAV push is refused.
- Cron jobs from `web/vercel.json`:

| Path | Schedule (UTC) | Effect |
|---|---|---|
| `/api/nav/push` | `0 0 * * *` (daily 00:00) | Pushes mainnet NAVs and the stub's status to NavOracle, signed by the ops wallet. Needs `CRON_SECRET` |

The cron has written all ten funds every day from 7 November to 23 December 2026, at about 00:27 UTC (read from NavOracle's logs). A push carries Chainlink's own timestamp, so the 96-hour `maxAge` counts from when the feed last published, not from the push. The oldest NAV stored in that time was 51 hours old. See [NAV is stale](#nav-is-stale-halt-nav-is-stale) for quiet feeds. Rate limits and short read caches are in-memory per server instance, and a cold start resets them. Finished log ranges are kept in Next's data cache.

## Contracts

### What is deployed

Two deployments make up the live set. FundRegistry, IssuerStub, ClaimToken, ClaimWrapper, ClaimPricer and Vault were deployed from the ops wallet on 23 December 2026 with `DeployGates.s.sol` (from block 78822346, [below](#rolling-out-gates-and-the-new-pricing)), and UsycSleeve from the same wallet on 20 November. NavOracle and the fund tokens come from the first deployment.

That first deployment was made on 6 November 2026 by Arc Studio (34 transactions, block 71057910) from the Studio deployer, using the same steps as `contracts/script/Deploy.s.sol` but one transaction at a time from `projectDocs/studio/deploy-earlyout.ts`, with:

```
NEW_OWNER=0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B
DEMO_HOLDER=0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B
EXPOSURE_CAP_USDC=20
VAULT_SEED_USDC=0
ISSUER_FUND_USDC=0
INITIAL_NAV_8DP=111377320000
INITIAL_NAV_UPDATED_AT=1793916047
```

The vault and the issuer were then funded from the ops wallet. On 7 November Studio deployed eight more FundToken stand-ins (48 transactions, `projectDocs/studio/deploy-earlyout-funds.ts`, block 71084972) and the ops wallet listed them in FundRegistry and posted their first NAV reports. The full transaction lists are in `projectDocs/studio/04-deployment-transactions.md` and `projectDocs/studio/06-more-funds.md`. Addresses: [03-contracts.md](03-contracts.md#deployed-addresses-arc-testnet-chain-5042002).

### Deploying a fresh set with Foundry

```bash
cd contracts
NEW_OWNER=0x... DEMO_HOLDER=0x... EXPOSURE_CAP_USDC=20 VAULT_SEED_USDC=0 ISSUER_FUND_USDC=0 \
INITIAL_NAV_UPDATED_AT=<feed updatedAt> \
forge script script/Deploy.s.sol --rpc-url arc_testnet --broadcast --private-key $DEPLOYER_PRIVATE_KEY
cd ../web && pnpm sync-addresses
```

Keep the USDC seed and issuer funding at 0 (Foundry cannot simulate Arc USDC; fund them with `cast send` afterwards). The script refuses to run while `contracts/deployments/arc-testnet.json` exists, because that file is the only record of the live contracts and the older vaults. Rename it first if you really mean to start over, and keep it. The script deploys no USYC sleeve and lists two funds only. Then update the Vercel environment (addresses, `ARC_DEPLOY_BLOCK`) and `FUND_FEEDS`.

### Rolling out gates and the new pricing

`script/DeployGates.s.sol` deploys a new FundRegistry, IssuerStub, ClaimToken, ClaimWrapper, ClaimPricer and Vault. It keeps NavOracle, the fund tokens and the USYC sleeve, and carries over every listed fund with converted terms ([04-pricing.md](04-pricing.md#parameters-per-fund)). **Run on 23 December 2026.** The steps stay here as the record. The script cannot be run again as it is: it reads the old registry's shape, and `arc-testnet.json` now points at the new registry.

The web app must be released together with the contracts, because each version reads different contract shapes.

1. On the old vault, settle every claim that is due, then withdraw the liquidity. The script stops if the sleeve still holds anything.
2. Dry run, from `contracts/`. It sends nothing and writes no deployment file:
   ```bash
   forge script script/DeployGates.s.sol --rpc-url arc_testnet --sender 0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B
   ```
3. Run it again with `--broadcast` and the owner's key. Optional settings: `PROTOCOL_BPS` (50), `PERFORMANCE_BPS` (1000), `TREASURY` (the signer), `EXPOSURE_CAP_USDC` (20).
4. Check `deployments/arc-testnet.next.json`. Its `block` must not be later than the first new transaction. Then move it over `arc-testnet.json`.
5. Approve the existing demo wallets on the new ClaimToken with `setAllowlisted(<wallet>, true)`. The script approves only the owner, the wrapper and the vault, and a wallet that is not approved cannot sell. Fund the new IssuerStub and seed the new vault. The script moves no USDC, because forge cannot simulate Arc's USDC. USDC left in the old IssuerStub stays there to pay old claims, since the stub has no withdraw function. Check that it covers every claim the older vaults still hold, and top it up if not ([Claims in older vaults](#claims-in-older-vaults)). On 23 December this was missed. The script now stops if the old issuer holds less than the recorded vaults paid for the claims they still hold, and prints the least and the most it can owe. Claims held by other wallets lie in between and have to be looked up.
6. Run `pnpm sync-addresses` in `web/`, update the six `NEXT_PUBLIC_*` addresses and `ARC_DEPLOY_BLOCK` in Vercel, and deploy the web app. The contract list on the docs page is written by hand in `web/src/components/site/blocks.tsx`: update it before deploying.
7. Check a quote, a small ACREDd sale and its settlement 15 to 20 minutes later. Then update the addresses in these docs and the README, use the new sale as the example transaction there and on the docs page, and point the README's code links at the commit that was deployed.
8. Verify the source of each new contract on the explorer, so readers see code and not bytecode. None of the contracts checked on 23 December was verified. From `contracts/`, for example:
   ```bash
   forge verify-contract <address> src/Vault.sol:Vault --verifier blockscout \
     --verifier-url https://explorer.testnet.arc.io/api/ --rpc-url arc_testnet --guess-constructor-args
   ```
   Run it from the commit that was deployed, with the compiler settings in `foundry.toml`. Then check the contract's page on the explorer.

Going back takes these steps, all from the ops wallet:

1. Settle what is due on the new vault and withdraw the liquidity from it. If it uses the sleeve, run `pullFromSleeve` first.
2. Call `sleeve.setVault(0x76220DFf1528834388A72cF6293C5791E562803b)`.
3. Deposit the liquidity into that vault, which is empty, and fund its IssuerStub (`0x2b492aD36D8BB7BA6341a06AF76f1614A9516Ebe`), which held 5.09 USDC on 23 December, nearly all of it owed to older claims. Without this every quote is REFUSE and nothing can settle.
4. In Vercel, restore the old addresses and the old `ARC_DEPLOY_BLOCK`, and redeploy the previous web version.

The old contracts are not changed, apart from the sleeve. The app then shows only the contracts it points at, so sales made on the other set drop out of the Book and My sales. They can still be settled by address.

### Redeploying only the Vault (fees)

`script/DeployVault.s.sol` deploys a new Vault against the addresses in `deployments/arc-testnet.json`, using the same registry, oracle, pricer and sleeve as the vault it replaces, sets the fees (`PROTOCOL_BPS`, default 50; `PERFORMANCE_BPS`, default 1000; `TREASURY`, default the signer), points the wrapper and the USYC sleeve at it, and allowlists it on ClaimToken. It refuses to run unless the signer owns the wrapper, ClaimToken and the sleeve, and the sleeve holds nothing (run `pullFromSleeve` on the old vault first). It also refuses while the old vault holds any claim, because the app would stop showing it: settle or sell every claim first. On 23 December 2026 the live vault holds 0.001 ACRED due 24 March 2027, so the plan is to keep it until then. The fixes in the source ([03-contracts.md](03-contracts.md#changes-in-the-source-not-deployed-yet)) go live with the next vault. The old vault stays deployed, and liquidity providers can still withdraw from it.

Run it first without `--broadcast`: that sends nothing and writes no file.

Arc's USDC uses a precompile that forge cannot emulate, so leave `VAULT_SEED_USDC` at its default of 0 and seed the new vault from the app or with `cast` afterwards. The script writes `deployments/arc-testnet.next.json`, with the vault it replaces recorded as `VaultV4` (`VaultV1` to `VaultV3` are taken). Check that file, move it over `arc-testnet.json`, update `NEXT_PUBLIC_VAULT` and `ARC_DEPLOY_BLOCK` in Vercel, and redeploy the web app.

### Listing another fund

FundRegistry already holds its maximum of ten funds, so a new listing needs a new registry or a contract change. With room, the steps are: deploy a `FundToken`, allowlist `ClaimWrapper`, `IssuerStub` and any holders on it, call `FundRegistry.listFund(fund, terms)` as owner, post a first NAV report through the oracle, and add the fund to `FUND_FEEDS` and `CATALOG` in `web/src/lib/glossary.ts`.

## Keeper duties

Nothing in this repository settles claims automatically, and the app has no settle button. The NAV push is automatic. Settling is a person's job:

| Fund | Pays after a sale | Check |
|---|---|---|
| ACREDd | 15 to 20 minutes | Once a day, and after every demo |
| USCC | 3 to 4 days | Once a day |
| JAAA | 7 to 8 days | Once a day |
| ACRED | 90 to 91 days | On the payout date |

1. List the claims that are due. Nothing printed means nothing to do:
   ```bash
   curl -s https://earlyout.app/api/book | jq -r '.claims[] | select(.status == "due") | .claimId' | sort -u
   ```
2. Check that the issuer can pay. It needs `amount × NAV` for each claim:
   ```bash
   cast call 0x3600000000000000000000000000000000000000 "balanceOf(address)(uint256)" \
     0x95678d06A78cd4A19e4C7e8A47924be4cEa497f3 --rpc-url https://rpc.testnet.arc.io
   ```
3. Settle each id:
   ```bash
   cast send 0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA "settle(uint256)" <claimId> \
     --rpc-url https://rpc.testnet.arc.io --private-key $OPS_PRIVATE_KEY
   ```

Do not leave a claim for more than 3 days after its payout date. If the issuer cannot pay it by then, anyone can mark it late, which stops new sales of that fund and pauses deposits.

A fund that is paying in parts turns one claim into another on the next payout date, so each round needs its own `settle`. The new claim id is in the Vault's `ClaimRolled` event.

#### Claims in older vaults

`/api/book` shows only the current vault. Two claims sit in older ones, neither due yet. Each is settled on its own vault, against the old IssuerStub (`0x2b492aD36D8BB7BA6341a06AF76f1614A9516Ebe`):

| Vault | Claim id | Units | Due (UTC) | Needs, about |
|---|---|---|---|---|
| `0x7A40b36b012DC19b1f42dd68C13F4daE312e2319` | `0xce98cf6b9fe50b6809726b693d050677c85db7f328402bd29b4422c55f95ba27` | 0.0012 ACRED | 6 February 2027 | 1.34 USDC |
| `0xa788e038e7E5B36b9BF0b0DeDd582F8C130727d0` | `0x9580c8dc59fda8e22022a500a4af5ff5e3b9c776f9a6f754f28962afbe7dae11` | 0.0001 ACRED | 20 February 2027 | 0.11 USDC |

Other wallets hold claims on 0.003 ACRED against the same stub, so it owes about 4.79 USDC in total at the NAV of 23 December 2026. It holds 5.09 USDC, after a top-up that day. Whoever collects first is paid first, so check the balance again before February and top it up if the NAV has risen by more than about 6%.

Once due, settle each on its vault:

```bash
cast send <vault> "settle(uint256)" <claimId> \
  --rpc-url https://rpc.testnet.arc.io --private-key $OPS_PRIVATE_KEY
```

A third claim, 0.001 ACREDd due on 20 November 2026, was settled on 23 December for 1.113081 USDC ([`0xc77da6…`](https://explorer.testnet.arc.io/tx/0xc77da6c966541ead6d4cea7174a8a1be82a8ff90c41f7a6d69f1ba70ff93449d)). It was late because the old stub had run out of test USDC.

#### What settle needs

`settle` is permissionless. It reverts with `NotDue` before the payout date, `NotHeld` if the vault has no position, and (through IssuerStub) if the issuer is failed, the NAV is missing or stale, or the stub cannot pay. Claim ids come from the Book (`claimId` column), the `ClaimSold` events, or `ClaimToken.claimId(fund, settleAt)`.

The IssuerStub must hold enough USDC to pay `amount × NAV` for each claim it settles. The demo script notes that a 0.001 ACREDd sale needs about 1.11 USDC at settlement.

### USYC sweeps (owner)

Once Circle has allowlisted the sleeve (`0x1457a5baaB6103E75FAA09fe7f4fA788F86c0277`), keep a cash buffer idle and park the rest:

```bash
cast send $VAULT "sweepToSleeve(uint256)" 3000000 --private-key $OPS_PRIVATE_KEY --rpc-url https://rpc.testnet.arc.io   # 3 USDC into USYC
cast send $VAULT "pullFromSleeve(uint256)" 1000000 --private-key $OPS_PRIVATE_KEY --rpc-url https://rpc.testnet.arc.io  # at least 1 USDC back
cast call $VAULT "sleeveValue()(uint256)" --rpc-url https://rpc.testnet.arc.io
```

Sales and withdrawals pull from the sleeve on their own when idle USDC is short, so the buffer is about gas, not safety.

### Arc only

Every user action happens on Arc testnet. The earlier CCTP payout router (`0x9F6185C5291377d2D5e71bae604daF19068ec3b7`) is retired: it is off the ClaimToken and FundToken allowlists, so it can no longer sell, and the app no longer calls it.

### Circle Wallets

`CIRCLE_API_KEY` (server) and `NEXT_PUBLIC_CIRCLE_APP_ID` turn on "Circle wallet" in the connect menu. Sign-in is by PIN. Gas Station needs a policy for ARC-TESTNET in the console.

## Monitoring

| What | How |
|---|---|
| Fund health, NAV age, exposure, issuer status | `/status` in the app, or `GET /api/state` |
| A quote's verdict | `GET /api/quote?fund=&amount=` |
| Issuer flag | `GET /api/issuer-status` |
| Oracle forwarder and (unused) pins | `cast call <NavOracle> "forwarder()(address)"`, `expectedWorkflowOwner()`, `expectedWorkflowId()` |
| Vault | `cast call <Vault> "totalAssets()(uint256)"`, `deployedUsdc()`, `sharePrice()`, USDC `balanceOf(vault)` |
| Ops wallet gas | `cast balance 0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B --rpc-url https://rpc.testnet.arc.io` (18dp native USDC) |
| Open claims | `/book`, or `GET /api/book` |

There is no alerting. Nobody is paged when a NAV goes stale or a claim passes its payout date, so look at these once a day, and before showing the app to anyone:

| Check | Act when |
|---|---|
| NAV age, `navUpdatedAt` in `/api/state` | A fund's NAV is over 60 hours old: see the stale NAV runbook |
| Due claims, `status: "due"` in `/api/book` | Any: settle them |
| New IssuerStub's USDC | It holds less than the value of every claim the vault holds |
| Vault's idle USDC | Under about 2 USDC: small sales will soon be refused |
| Ops wallet balance | Under 5 USDC: top it up |

NAV ages in hours, oldest first:

```bash
curl -s https://earlyout.app/api/state | jq -r '.funds[] | "\((now - .navUpdatedAt) / 3600 | floor)h \(.symbol)"' | sort -rn
```

## Runbooks

All write commands below are testnet transactions from the ops wallet. Get the owner's explicit yes before sending any of them.

### Simulate an issuer failure (demo)

1. Open `/status?operator`, enter the demo key, press Simulate issuer failure. This calls `POST /api/issuer-status {"failed": true}`, which calls `IssuerStub.setFailed(true)`.
2. Press Push NAV (or wait for the daily cron) so the FAILED status reaches NavOracle. Until then quotes still read the old status.
3. Quotes for every fund that received the report (every fund in `FUND_FEEDS`) now return HALT "Issuer reports failure". If the vault holds claims in a fund, LP deposits and withdrawals are paused (lock 2).
4. Write the exposed funds down: Mark impaired on `/status`, or `pnpm impair mark <fund> [fund…]` from `web/`. LP flows reopen with the lower share price.

What LPs can do after step 4 depends on the vault:

- **Live vault:** deposits and withdrawals are both open while the fund is written down. A deposit then buys in at the low price and gains if the fund recovers. On testnet, do not leave a rehearsal in this state.
- **Next vault (in the source, not deployed):** withdrawals are open and deposits stay closed. If the fund is never expected to pay, the owner calls `writeOffFund(fund)` to open deposits. If it recovers, follow the next section.

### Recover from an issuer failure

1. `POST /api/issuer-status {"failed": false}` (Restore issuer on `/status`).
2. Push a NAV report with status OK (Push NAV). Quotes for unimpaired funds return to BUY.
3. For each impaired fund, `pnpm impair clear <fund> [fund…]` (owner only; reverts while the oracle still reports FAILED). Until this runs, deposits stay paused (lock 1) and quotes for those funds read HALT "Fund is impaired".

### A fund limits redemptions

The two fills are separate: FundRegistry holds what we expect, IssuerStub what the stand-in issuer pays.

1. As soon as the fund announces it, call `FundRegistry.setFill(fund, bps)`, for example 3333 for a third per round. Quotes widen, the cap halves, the vault's claims are marked down and deposits pause while the vault holds that fund.
2. If nobody announces it, the first part payment does the same through `reportFill`.
3. If the fund stops paying altogether, set 0. Quotes return REFUSE "Fund has paused payouts".
4. When it pays in full again, call `setFill(fund, 10000)`. Nothing lifts a gate automatically.

To rehearse it on testnet, call `IssuerStub.setFill(fund, 3333)` and settle an ACREDd claim. Afterwards set both fills back to 10,000, on IssuerStub and on FundRegistry.

### A payout is late

1. Try `Vault.settle(claimId)`. If it reverts, check the causes under [Settlement reverts](#settlement-reverts) first. A stale NAV or an empty IssuerStub is our problem, not the fund's.
2. More than 3 days after the payout date, anyone can call `Vault.markOverdue(claimId)`. The claim drops to cost, deposits pause and the vault stops buying from that fund. Calling it again more than 30 days later drops the claim to recovery value.
   On the live vault LPs can still withdraw before anyone makes that call, so make it as soon as the claim qualifies. The next vault (not deployed) closes deposits and withdrawals until someone calls `markOverdue` or `settle`.
3. If the money arrives, `settle` brings it in and clears the late mark.
4. If it is not expected to arrive, the owner can call `writeOff(claimId)` at recovery value to reopen deposits.

### NAV is stale (HALT "NAV is stale")

While a fund's NAV is stale nobody can sell it, `settle` reverts for its claims, and a claim more than 3 days past its payout date can be marked late. LPs can still withdraw idle cash. On the next vault (not deployed) that stops once a claim is more than 3 days late, until someone calls `markOverdue` or `settle`.

1. Check `NavOracle.getNav(fund)`: `updatedAt` older than 96 hours, or NAV zero.
2. Check `NavOracle.forwarder()`. If it is not the ops wallet, the server pusher refuses to run; set the forwarder back to the ops wallet (`setForwarder`, owner).
3. Press Push NAV on `/status?operator`, or `POST /api/nav/push` with the demo key. A 503 means the ops wallet is under 0.2 USDC: top it up. One feed failing does not stop the others: the answer is then a 502 that still lists the result for each fund.
4. If the pusher succeeds but a fund stays stale, check that `FUND_FEEDS` includes it and that its mainnet feed itself has updated (the report carries the feed's own `updatedAt`). If the feed has not updated, pushing again changes nothing: see the next section.
5. A report older than the stored one reverts `StaleReport`; one more than 5 minutes in the future reverts `FutureReport`.

### A feed is quiet over a holiday

Funds do not always publish a NAV on weekends and holidays. Over Thanksgiving 2026 ACRED's went 46 hours between updates. A longer break, such as a holiday next to a weekend, can pass 96 hours and halt a healthy fund, and no push can fix that.

1. In the days before and during the break, run the NAV age check in [Monitoring](#monitoring) once a day.
2. If a feed is quiet and its NAV is over 60 hours old, decide with the owner whether to accept an older price for a few days. If yes, raise that fund's `maxAge` with `FundRegistry.setTerms`. It takes the full struct, so read the live terms first and change only `maxAge`:
   ```bash
   REGISTRY=0x0839ad31271689Ed276A3Ce937BF09B88860332b
   RPC=https://rpc.testnet.arc.io
   TERMS="(bool,uint64,uint64,uint64,uint64,uint16,uint16,uint16,uint16,uint16,uint256,uint256,string)"
   cast call $REGISTRY "getTerms(address)($TERMS)" 0xCd5DE841b0f781A866cA6E978A19d6d5431683E2 --rpc-url $RPC
   # ACRED with maxAge at 7 days (604800) and everything else as on 23 December 2026
   cast send $REGISTRY "setTerms(address,$TERMS)" 0xCd5DE841b0f781A866cA6E978A19d6d5431683E2 \
     "(true,7776000,86400,604800,7776000,400,120,4000,10000,10,20000000,10000000,ACRED)" \
     --rpc-url $RPC --private-key $OPS_PRIVATE_KEY
   # ACREDd uses the same feed
   cast send $REGISTRY "setTerms(address,$TERMS)" 0x8d9FF934E08DA9f8AEbF2280dAD218e8d176d06F \
     "(true,900,300,604800,900,400,120,4000,10000,10,20000000,10000000,ACREDd)" \
     --rpc-url $RPC --private-key $OPS_PRIVATE_KEY
   ```
   The fields are, in order: listed, settlementDelay, window, maxAge, rollPeriod, volBps, creditBps, recoveryBps, fillBps, staleBpsPerDay, exposureCapUsdc, gatedCapUsdc, symbol. `setTerms` ignores the `fillBps` you pass and keeps the live one.
3. When the feed publishes again, send the same call with `maxAge` back at 345600.

### Vault short of USDC or over cap (REFUSE)

- "Vault short of USDC": idle USDC is below the payout. Deposit USDC as an LP, or wait for settlements.
- "Over the fund cap": `fundCost` plus the payout exceeds the fund's 20 USDC cap. Settle due claims, or raise the cap with `FundRegistry.setTerms` (owner; pass the full `Terms` struct).

### Settlement reverts

- `NotDue`: wait for `settleAt`.
- `IssuerFailed` or `OracleReportsFailure`: the issuer is failed; recover first.
- `NoNav` or `NavStale`: push a fresh NAV, then retry. Nothing was consumed.
- `PayoutsPaused`: the stand-in issuer's fill for this fund is 0.
- `OnlyReporter`: the registry's reporter is not the ClaimWrapper. The owner sets it with `FundRegistry.setReporter`, then retry.
- A USDC transfer failure from IssuerStub: top up the stub with USDC.

### Book is missing a sale

The Book reads Arc directly, so there is nothing to re-index. `/api/book` is cached for 5 seconds.

1. A sale drops off once the Vault no longer holds the claim (`vault.positions(id).amount` is 0, for example after `settle` or a buy). Past its payout date it stays, marked as not paid yet. That is expected.
2. Check that the sale's `ClaimSold` log is from the configured Vault and at or after `ARC_DEPLOY_BLOCK`. A wrong `ARC_DEPLOY_BLOCK` hides earlier sales.

### Ops wallet running low

The test-token route stops at 3 USDC of native balance, the NAV push at 0.2. The issuer switch has no floor. Top up from https://faucet.circle.com (Arc testnet USDC).

## Demo and judge routes

| Route | Who | Guard |
|---|---|---|
| `POST /api/demo/judge` | Any visitor ("Get test tokens" on `/sell` and `/buy`) | Open by default. `JUDGE_TOKEN` locks it, and the button then stops working, because the app does not send that key. Arc testnet only, 5 calls per minute per IP, 20 new wallets per hour per instance, 3 USDC reserve |
| `POST /api/issuer-status` | Operator | `DEMO_TOKEN` in `x-demo-token`, fails closed |
| `POST /api/nav/push` | Operator or Vercel cron | `DEMO_TOKEN` or `CRON_SECRET`, fails closed |

The demo video procedure is in `projectDocs/demo-script.md`.
