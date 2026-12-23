# 09. Deployment and operations

Everything runs on Arc testnet (chain 5042002). Ethereum mainnet is only a read source for the Chainlink NAV feeds.

## Wallets and roles

| Wallet | Address | Role | Key lives in |
|---|---|---|---|
| Ops wallet | `0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B` | `owner()` of FundRegistry, NavOracle, IssuerStub, ClaimToken, ClaimWrapper, Vault and every fund token; NavOracle forwarder; demo holder; signs `/api/nav/push`, `/api/issuer-status` POST and `/api/demo/judge` | `OPS_PRIVATE_KEY` on Vercel and in `web/.env.local` |
| Studio deployer | `0xC9007Afa7c9eCd6b0D9da62e3B820f69F730aFf3` | Circle developer-controlled wallet that Arc Studio created and deployed from; owns nothing after hand-over | Circle / Arc Studio |

The ops wallet is a single hot key with full control of the testnet deployment. Its native USDC balance pays gas for the demo routes; the routes refuse to spend it below 2 USDC.

## Web app on Vercel

- Vercel project `earlyout`, linked from `web/` (`web/.vercel/project.json`, git-ignored), production URL https://earlyout.app, deployed from `main`.
- `earlyout.app` is registered and has its DNS at Cloudflare: `@` and `www` are CNAMEs to the Vercel project. To put Cloudflare's proxy in front, deploy the version with `server/clientIp.ts` first, set SSL/TLS to "Full (strict)", leave `/api/*` uncached, then switch both records to Proxied. Check in the month before the certificate ends that Vercel has renewed it.
- After a deploy that changes the contracts or the log reader, open `/api/book` once and wait for it to answer, so no visitor waits for the first read.
- Environment variables as listed in [07-web-app.md](07-web-app.md#environment-variables). Set the public addresses, the server keys, `DEMO_TOKEN`, `CRON_SECRET`, `FUND_FEEDS`, `ETH_RPC` and `ARC_DEPLOY_BLOCK`. The values are not in the repository and could not be checked here.
- Cron jobs from `web/vercel.json`:

| Path | Schedule (UTC) | Effect |
|---|---|---|
| `/api/nav/push` | `0 0 * * *` (daily 00:00) | Pushes mainnet NAVs and the stub's status to NavOracle, signed by the ops wallet. Needs `CRON_SECRET` |

The daily NAV push is well inside the 96-hour `maxAge`, so funds do not halt on staleness while the cron runs. All rate limits and caches are in-memory per server instance; a cold start resets them.

## Contracts

### What is deployed

The live contracts were deployed on 6 November 2026 by Arc Studio (34 transactions, block 71057910) from the Studio deployer, using the same steps as `contracts/script/Deploy.s.sol` but one transaction at a time from `projectDocs/studio/deploy-earlyout.ts`, with:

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

Keep the USDC seed and issuer funding at 0 (Foundry cannot simulate Arc USDC; fund them with `cast send` afterwards). The script writes `contracts/deployments/arc-testnet.json`. Then update the Vercel environment (addresses, `ARC_DEPLOY_BLOCK`) and `FUND_FEEDS`.

### Rolling out gates and the new pricing

`script/DeployGates.s.sol` deploys a new FundRegistry, IssuerStub, ClaimToken, ClaimWrapper, ClaimPricer and Vault. It keeps NavOracle, the fund tokens and the USYC sleeve, and carries over every listed fund with converted terms ([04-pricing.md](04-pricing.md#parameters-per-fund)). **Run on 23 December 2026**; the steps stay here as the record and the way back.

The web app must be released together with the contracts, because each version reads different contract shapes.

1. On the old vault, settle every claim that is due, then withdraw the liquidity. The script stops if the sleeve still holds anything.
2. Dry run, from `contracts/`. It sends nothing and writes no deployment file:
   ```bash
   forge script script/DeployGates.s.sol --rpc-url arc_testnet --sender 0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B
   ```
3. Run it again with `--broadcast` and the owner's key. Optional settings: `PROTOCOL_BPS` (50), `PERFORMANCE_BPS` (1000), `TREASURY` (the signer), `EXPOSURE_CAP_USDC` (20).
4. Check `deployments/arc-testnet.next.json`. Its `block` must not be later than the first new transaction. Then move it over `arc-testnet.json`.
5. Approve the existing demo wallets on the new ClaimToken with `setAllowlisted(<wallet>, true)`. The script approves only the owner, the wrapper and the vault, and a wallet that is not approved cannot sell. Fund the new IssuerStub and seed the new vault. The script moves no USDC, because forge cannot simulate Arc's USDC. USDC left in the old IssuerStub stays there to pay old claims, since the stub has no withdraw function.
6. Run `pnpm sync-addresses` in `web/`, update the six `NEXT_PUBLIC_*` addresses and `ARC_DEPLOY_BLOCK` in Vercel, and deploy the web app.
7. Check a quote, a small ACREDd sale and its settlement 15 to 20 minutes later. Then update the addresses in these docs and the README.

Going back means restoring the old Vercel addresses and the previous web deployment, and calling `sleeve.setVault(0x76220DFf1528834388A72cF6293C5791E562803b)` as owner. The old contracts are not changed, apart from the sleeve. The app then shows only the contracts it points at, so sales made on the other set drop out of the Book and My sales. They can still be settled by address.

### Redeploying only the Vault (fees)

`script/DeployVault.s.sol` deploys a new Vault against the addresses in `deployments/arc-testnet.json`, which must include `ClaimPricer` (so only after the rollout above), sets the fees (`PROTOCOL_BPS`, default 50; `PERFORMANCE_BPS`, default 1000; `TREASURY`, default the signer), points the wrapper and the USYC sleeve at it, and allowlists it on ClaimToken. It refuses to run unless the signer owns the wrapper, ClaimToken and the sleeve, and the sleeve holds nothing (run `pullFromSleeve` on the old vault first). The old vault stays deployed; its claims can still be settled.

Arc's USDC uses a precompile that forge cannot emulate, so run it with `VAULT_SEED_USDC=0` and seed the new vault from the app or with `cast` afterwards. Then record the new `Vault` (and the old one as `VaultV2`) in `deployments/arc-testnet.json`, update `NEXT_PUBLIC_VAULT` and `ARC_DEPLOY_BLOCK` in Vercel, and redeploy the web app.

### Listing another fund

FundRegistry already holds its maximum of ten funds, so a new listing needs a new registry or a contract change. With room, the steps are: deploy a `FundToken`, allowlist `ClaimWrapper`, `IssuerStub` and any holders on it, call `FundRegistry.listFund(fund, terms)` as owner, post a first NAV report through the oracle, and add the fund to `FUND_FEEDS` and `CATALOG` in `web/src/lib/glossary.ts`.

## Keeper duties

Nothing in this repository settles claims automatically. After a claim's payout date someone must call:

```bash
cast send 0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA "settle(uint256)" <claimId> \
  --rpc-url https://rpc.testnet.arc.io --private-key $OPS_PRIVATE_KEY
```

A fund that is paying in parts turns one claim into another on the next payout date, so each round needs its own `settle`. The new claim id is in the Vault's `ClaimRolled` event.

Claims the oldest vault still in use (`0xa788e038e7E5B36b9BF0b0DeDd582F8C130727d0`) bought before 15 December 2026 are settled on that address the same way.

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

`CIRCLE_API_KEY` (server) and `NEXT_PUBLIC_CIRCLE_APP_ID` turn on "Circle wallet" in the connect menu. Email sign-in needs SMTP set up in the Circle Console; PIN sign-in works without it. Gas Station needs a policy for ARC-TESTNET in the console.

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

There is no alerting. Nobody is paged when a NAV goes stale or a claim passes its payout date.

## Runbooks

All write commands below are testnet transactions from the ops wallet. Get the owner's explicit yes before sending any of them.

### Simulate an issuer failure (demo)

1. On `/status`, enter the demo key, press Simulate issuer failure. This calls `POST /api/issuer-status {"failed": true}`, which calls `IssuerStub.setFailed(true)`.
2. Press Refresh NAV (or wait for the daily cron) so the FAILED status reaches NavOracle. Until then quotes still read the old status.
3. Quotes for every fund that received the report (every fund in `FUND_FEEDS`) now return HALT "Issuer reports failure". If the vault holds claims in a fund, LP deposits and withdrawals are paused (lock 2).
4. Write the exposed funds down: Mark impaired on `/status`, or `pnpm impair mark <fund> [fund…]` from `web/`. LP flows reopen with the lower share price.

### Recover from an issuer failure

1. `POST /api/issuer-status {"failed": false}` (Restore issuer on `/status`).
2. Push a NAV report with status OK (Refresh NAV). Quotes for unimpaired funds return to BUY.
3. For each impaired fund, `pnpm impair clear <fund> [fund…]` (owner only; reverts while the oracle still reports FAILED). Until this runs, deposits stay paused (lock 1) and quotes for those funds read HALT "Fund is impaired".

### A fund limits redemptions

Applies once the new contracts are deployed. The two fills are separate: FundRegistry holds what we expect, IssuerStub what the stand-in issuer pays.

1. As soon as the fund announces it, call `FundRegistry.setFill(fund, bps)`, for example 3333 for a third per round. Quotes widen, the cap halves, the vault's claims are marked down and deposits pause while the vault holds that fund.
2. If nobody announces it, the first part payment does the same through `reportFill`.
3. If the fund stops paying altogether, set 0. Quotes return REFUSE "Fund has paused payouts".
4. When it pays in full again, call `setFill(fund, 10000)`. Nothing lifts a gate automatically.

To rehearse it on testnet, call `IssuerStub.setFill(fund, 3333)` and settle an ACREDd claim.

### A payout is late

1. Try `Vault.settle(claimId)`. If it reverts, check the causes under [Settlement reverts](#settlement-reverts) first. A stale NAV or an empty IssuerStub is our problem, not the fund's.
2. More than 3 days after the payout date, anyone can call `Vault.markOverdue(claimId)`. The claim drops to cost, deposits pause and the vault stops buying from that fund. Calling it again more than 30 days later drops the claim to recovery value.
3. If the money arrives, `settle` brings it in and clears the late mark.
4. If it is not expected to arrive, the owner can call `writeOff(claimId)` at recovery value to reopen deposits.

### NAV is stale (HALT "NAV is stale")

1. Check `NavOracle.getNav(fund)`: `updatedAt` older than 96 hours, or NAV zero.
2. Check `NavOracle.forwarder()`. If it is not the ops wallet, the server pusher refuses to run; set the forwarder back to the ops wallet (`setForwarder`, owner).
3. Run Refresh NAV on `/status` or `POST /api/nav/push` with the demo key. A 503 means the ops wallet is under 2 USDC: top it up.
4. If the pusher succeeds but a fund stays stale, check that `FUND_FEEDS` includes it and that its mainnet feed itself has updated (the report carries the feed's own `updatedAt`).
5. A report older than the stored one reverts `StaleReport`; one more than 5 minutes in the future reverts `FutureReport`.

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

The judge route, NAV push and issuer switch all stop at 2 USDC of native balance. Top up from https://faucet.circle.com (Arc testnet USDC).

## Demo and judge routes

| Route | Who | Guard |
|---|---|---|
| `POST /api/demo/judge` | Any visitor ("Try as judge" on `/sell`) | Open by default; `JUDGE_TOKEN` locks it. Arc testnet only, 5 calls per minute per IP, 20 new wallets per hour per instance, 2 USDC reserve |
| `POST /api/issuer-status` | Operator | `DEMO_TOKEN` in `x-demo-token`, fails closed |
| `POST /api/nav/push` | Operator or Vercel cron | `DEMO_TOKEN` or `CRON_SECRET`, fails closed |

The demo video procedure is in `projectDocs/demo-script.md`.
