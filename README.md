# Earlyout

Early exit for funds that redeem on a schedule.

Tokenized private credit funds let investors out once a quarter or once a month. Apollo's tokenized credit fund on Securitize (ACRED) repurchases at least 5% of the fund each quarter and pays once the underlying fund pays; it has no secondary market. An investor who needs cash before the next window has no way out.

Earlyout lets that investor sell their pending redemption today. The redemption becomes a claim token, the investor sells it to a USDC vault on Arc, and the vault collects from the fund when it pays. The price is the fund's real NAV, from Chainlink, minus a spread that names each of its reasons. Every quote shows a verdict first: BUY, REFUSE or HALT. Every sale is a public transaction on Arc.

Built at ETHGlobal Mumbai 2026, from scratch.

| | |
|---|---|
| Live app | https://earlyout.app (Arc testnet, chain 5042002) |
| Arc Studio project | https://studio.arc.io/app/b9396e35-441e-4180-9444-965d2ad5dc59 |
| Repository | https://github.com/EarlyOut/earlyout |
| ETHGlobal showcase and demo video (November 2026 version) | https://ethglobal.com/showcase/earlyout-sa4m0 |
| Vault contract | [`0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA`](https://explorer.testnet.arc.io/address/0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA) (since 23 December 2026) |
| Example transaction | The first sale on the live vault, made by us on 23 December 2026: 0.001 ACRED for 1.058651 USDC in one transaction, with a 0.005565 USDC sale fee sent to the treasury (`SaleFeePaid`). The claim pays out on 24 March 2027. A sale that has already paid out is under [Proof](#proof): [`0x5b867b…`](https://explorer.testnet.arc.io/tx/0x5b867b70b8d370c2868c07307a30cc21c61b5cc62541c88aba3b2cd7609e170b) |
| Builders | Satyam Sharma: GitHub [@SatyamDev803](https://github.com/SatyamDev803), X [@Satyam_S1603](https://x.com/Satyam_S1603) · Carol Franco De la Quintana (Dex): GitHub [@dexalien](https://github.com/dexalien), X [@dextroalien](https://x.com/dextroalien) · Shreyas Thakur: GitHub [@ShreyasThakur0809](https://github.com/ShreyasThakur0809), X [@Shreyas__Thakur](https://x.com/Shreyas__Thakur) |

Arc reviewers: every item Arc asks for is mapped in [Arc submission checklist](#arc-submission-checklist).

**Partner prizes we apply for**

| Partner | Prize | Section |
|---|---|---|
| Arc | Best Smart Contracts with Advanced Stablecoin Logic, in Arc Studio (also: Best DeFi / Onchain Finance App) | [Arc](#arc-usdc-settlement-built-in-arc-studio) |

## How it works

1. A holder deposits a fund token. ClaimWrapper files the redemption with the issuer and mints an ERC-1155 claim for that fund and payout date.
2. The holder sells the claim to the Vault and receives USDC in the same transaction.
3. The Vault holds the claim, its value accruing toward the payout date, or sells it to a buyer, and collects the full amount at settlement. Liquidity providers (LPs) fund the vault in USDC and earn the spread.
4. NAV and issuer status arrive through NavOracle. Our ops wallet reads each fund's Chainlink NAV feed on Ethereum and the issuer's status, and writes one report to Arc. A failed issuer halts trading, and `markImpaired` writes that fund down inside `totalAssets()`, so every LP's share price falls in one transaction.
5. The Book screen lists the claims the Vault holds, read live from the Vault's logs on Arc.

| Verdict | When |
|---|---|
| BUY | The vault buys at the shown price |
| REFUSE | Over the fund's exposure cap, the vault lacks idle USDC, the claim is already due, or the fund has paused payouts or is late to pay |
| HALT | The issuer reports failure, the NAV is stale, or the fund is impaired |

Spread = base + vault usage + waiting time + fund risk + price age + Earlyout fee. Every term is on screen before the seller signs. Waiting time and fund risk grow with the expected wait, and an old NAV costs more. The formulas are in [`projectDocs/04-pricing.md`](projectDocs/04-pricing.md).

**Funds that limit redemptions.** A fund can pay part of a claim and roll the rest to the next payout date. Prices then reflect the longer wait, and late claims are marked down in steps.

**How Earlyout earns.** Two fees, both on chain and both paid to the Earlyout treasury:

- **Sale fee, 0.5% of the claim's value.** The last spread term, paid by the seller, sent to the treasury in the same transaction as the sale (`SaleFeePaid`). Liquidity providers earn exactly what they would without it.
- **Performance fee, 10% of each claim's realised gain.** Paid at `settle` (`PerformanceFeePaid`). The vault accrues each claim toward its value net of this fee, so the LP share price never counts money owed to Earlyout. No fee on a loss or on an impaired fund.

Both rates are owner-set within caps fixed in code (200 bps and 30%). They are testnet settings and unaudited; the sale fee is not refunded if a fund is later impaired.

## Architecture

```mermaid
flowchart LR
  subgraph eth[Ethereum mainnet]
    feed[Chainlink NAV feeds, one per fund]
  end
  subgraph api[Earlyout backend, Next.js on Vercel]
    status["/api/issuer-status"]
    reads["/api/state, quote, account, receipt"]
    push["/api/nav/push, ops wallet"]
    book["/api/book, open claims"]
  end
  subgraph arc[Arc testnet, USDC]
    oracle[NavOracle]
    reg[FundRegistry]
    issuer[IssuerStub]
    wrapper[ClaimWrapper]
    claim[ClaimToken ERC-1155]
    vault[Vault ERC-4626 USDC]
  end
  feed --> push
  status --> push
  push -->|report via forwarder| oracle
  oracle --> vault
  reg --> vault
  wrapper --> issuer
  wrapper --> claim
  claim --> vault
  vault --> reads --> web[Sell, Vault, Risk screens]
  vault -->|ClaimSold logs, positions| book --> bookui[Book screen]
```

The browser never calls Arc's public RPC: reads, quotes, balances and transaction receipts go through our API, and the wallet only signs.

---

## Arc: USDC settlement built in Arc Studio

**Prize:** Best Smart Contracts with Advanced Stablecoin Logic, in Arc Studio. The same work also fits Best DeFi / Onchain Finance App (trading tokenized real-world assets, liquidity infrastructure).

### What the contracts do with USDC

Every balance in Earlyout is USDC on Arc (`0x3600...0000`, 6 decimals).

- **Multi-step settlement in one transaction.** `depositAndSell` takes the seller's fund tokens, files the redemption with the issuer, mints the claim, and has the Vault pay the seller USDC, all in one call. A `minPayout` guard reverts if the price moved.
- **Conditional flows on chain.** Every quote runs the same checks before any USDC moves: HALT if the issuer failed, the NAV is stale or the fund is impaired; REFUSE if the purchase would pass the fund's exposure cap or the vault's idle USDC, or if the claim is already due; otherwise BUY.
- **Stablecoin accounting in `totalAssets()`.** Each claim's value rises from its USDC cost toward its payout, net of Earlyout's fee, and is marked down when the fund is late or impaired. Idle USDC is tracked apart from USDC tied up in claims, and withdrawals are capped at idle USDC, so claims are never sold to pay an LP out.
- **One-transaction write-down.** When the oracle reports a failed issuer, `markImpaired` writes that fund's claims down to their recovery value for every LP at once, and LP deposits and withdrawals pause until it is marked.
- **Reusable by other builders.** Nothing is ACRED-specific: any fund that redeems on a schedule can be listed in FundRegistry with its own payout delay, window, volatility, credit spread and USDC cap. Ten funds are listed today, which is the registry's limit, so an eleventh needs a new registry.

### Sale and settlement

```mermaid
sequenceDiagram
  participant S as Seller wallet
  participant W as ClaimWrapper
  participant I as IssuerStub
  participant C as ClaimToken
  participant V as Vault (ERC-4626, USDC)
  participant O as NavOracle
  S->>W: depositAndSell(fund, amount, minPayout)
  W->>I: requestRedemption(fund, amount)
  I-->>W: payout date
  W->>C: mint claim (fund, payout date)
  W->>V: sell(claimId, amount, minPayout, seller)
  V->>O: getNav(fund): price, age, issuer status
  V->>V: HALT, REFUSE or BUY
  V-->>S: USDC payout, same transaction
  Note over V: claim value accrues to the payout date in totalAssets()
  V->>W: settle(claimId) at the payout date
  W->>I: collect: issuer pays full USDC
  W-->>V: USDC, the gain less the performance fee stays with LPs
```

### What Arc Studio did

This section is about the first version, from November 2026. The contracts live now were deployed from our ops wallet on 23 December 2026; NavOracle and the fund tokens are still the ones Studio deployed.

The project started in Arc Studio. At 18:55 IST on 6 November we pitched Earlyout to Studio's agent and planned the build and the prize scope with it (Thread 1 of the project). The contract code was then drafted with Claude Code and brought back into the same Studio project at 20:46 (Thread 2), which:

1. installed the dependencies, ran our 50-test Foundry suite and its security review, fixed five Medium findings and added 13 tests (63 pass) ([`projectDocs/studio/01-review-and-test.md`](projectDocs/studio/01-review-and-test.md), [`02-security-review.md`](projectDocs/studio/02-security-review.md));
2. created a Circle developer-controlled wallet in the workspace and deployed and configured all contracts from it, 34 transactions, then handed ownership to our ops wallet ([`03-deploy.md`](projectDocs/studio/03-deploy.md), [`04-deployment-transactions.md`](projectDocs/studio/04-deployment-transactions.md));
3. built a web app inside Studio against the deployed contracts ([`studio-app/`](studio-app), [`05-studio-web-app.md`](projectDocs/studio/05-studio-web-app.md));
4. deployed eight more fund stand-ins on 7 November ([`06-more-funds.md`](projectDocs/studio/06-more-funds.md)).

Circle tools used: USDC on Arc, Circle Wallets (the developer-controlled deployer), Arc Studio and its CLI (`arc-studio pull`).

### Code

| What | Where |
|---|---|
| The verdict: HALT and REFUSE checks | [`ClaimPricer.sol#L75`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/ClaimPricer.sol#L75) |
| Sell: USDC to the seller | [`Vault.sol#L214`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/Vault.sol#L214) |
| Settle: collect USDC from the issuer | [`Vault.sol#L336`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/Vault.sol#L336) |
| One-transaction write-down | [`Vault.sol#L445`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/Vault.sol#L445) |
| Idle USDC and `totalAssets()` | [`Vault.sol#L614`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/Vault.sol#L614), [`#L622`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/Vault.sol#L622) |
| `depositAndSell` | [`ClaimWrapper.sol#L75`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/ClaimWrapper.sol#L75) |
| Listing a fund (reuse) | [`FundRegistry.sol#L60`](https://github.com/EarlyOut/earlyout/blob/f325429/contracts/src/FundRegistry.sol#L60) |
| Tests, including end to end | [`contracts/test/`](https://github.com/EarlyOut/earlyout/tree/main/contracts/test) |
| Web app's sell, deposit and withdraw calls | [`web/src/lib/source/chain.ts`](https://github.com/EarlyOut/earlyout/blob/main/web/src/lib/source/chain.ts) |

### Proof

On the live vault, both on 23 December 2026 from our own demo wallet:

- 0.001 ACRED sold for 1.058651 USDC, due 24 March 2027: [`0x5b867b…`](https://explorer.testnet.arc.io/tx/0x5b867b70b8d370c2868c07307a30cc21c61b5cc62541c88aba3b2cd7609e170b)
- 0.001 ACREDd sold for 1.093268 USDC, with a 0.005565 USDC sale fee, due the same day at 11:15 UTC: [`0x3061e8…`](https://explorer.testnet.arc.io/tx/0x3061e854010c497b521951b5deb75ca417a2e216e2c186c94f656fbb8e532c9f)
- That claim settled at 11:16 UTC, 21 minutes after the sale: the vault collected 1.113081 USDC on a cost of 1.098833, paid Earlyout a performance fee of 0.001424 (10% of the gain), and kept the other 0.012824 for its liquidity providers: [`0x1030da…`](https://explorer.testnet.arc.io/tx/0x1030da178748529e855b52f0a0b564b23eab795b3f074d535005502df72fb257)

The rest are from November 2026, on the first vault (`0x7A40b36b012DC19b1f42dd68C13F4daE312e2319`) and the contracts around it, which have since been replaced.

- Studio's first deploy transaction: [`0xaee277…`](https://explorer.testnet.arc.io/tx/0xaee277c5d705aa62343818e0d7e3a1e8d41736d17cfc072e3f854620c2f5a1aa)
- A sale settled in USDC in one transaction: [`0x12aefa…`](https://explorer.testnet.arc.io/tx/0x12aefa9df1553daadc4c026566387f0fdde7cf9af6a0153a5eac5e141973a5ee)
- Settlement raising the LP share price to 1.011360: [`0x93ef49…`](https://explorer.testnet.arc.io/tx/0x93ef49119e451814a6a8fbc88035459404d375377b23af1583bf3fe990dcf008)
- A sale from a judge-style MetaMask wallet on 7 November: [`0x758bba…`](https://explorer.testnet.arc.io/tx/0x758bba8f26f7e66bba5478c40d8ecf8920e258bb5db4a18448ec6f37504e026a)

### Why Arc: what it enables that other chains would not

- **One currency end to end.** USDC is Arc's gas token, so the seller, the liquidity providers and the issuer only ever hold and spend USDC. A seller who has never held a native gas token can exit a fund position and pay the transaction fee from the same balance. On other chains every leg would need ETH or another token for gas, and the price shown would not be the cost paid.
- **Settlement users can rely on.** Arc has deterministic finality: once the sale transaction is in a block, the USDC payout is final. "USDC reaches you in the same transaction" is a promise we can make on screen, not "after enough confirmations".
- **Money that behaves like money.** Native USDC with Circle's issuance and redemption means the vault's asset is the same dollar an institution already uses, not a bridged copy. For a product sold to fund distributors, that removes a whole class of risk from the conversation.
- **Circle's stack around it.** Arc Studio took our contracts from review to deployment, and the deployer was a Circle developer-controlled wallet that handed ownership to us.
- **An institutional venue for a regulated asset.** Tokenized private credit only moves between approved wallets. A chain built for stablecoin finance, with a known validator set, is where distributors and issuers can plausibly run this.

### Arc submission checklist

Every item in Arc's judging email, and where to find it.

| Arc asks for | Where it is |
|---|---|
| Arc Studio as the starting point | Earlyout was pitched and planned in our Studio project on 6 November at 18:55 IST (Thread 1). The contracts then went into the same project (Thread 2, from 20:46), where Studio tested and reviewed them, fixed five Medium findings, added 13 tests, deployed all 34 transactions from a Circle developer-controlled wallet and built an app against them. See [What Arc Studio did](#what-arc-studio-did) |
| Arc Studio project URL | https://studio.arc.io/app/b9396e35-441e-4180-9444-965d2ad5dc59. Studio has no public share option, so the project opens for signed-in Studio users with access; every Thread 2 prompt and output is mirrored in [`projectDocs/studio/`](projectDocs/studio) |
| Live deployment | https://earlyout.app, on **Arc testnet** (chain 5042002). We have not deployed to Arc mainnet: the fund token and the issuer are stand-ins, the High finding from Studio's review was fixed on 20 November but no independent audit has been done yet, and Arc's own guidance is to finish independent review before putting real funds on mainnet. The contracts and the deploy script are chain-agnostic, so a mainnet deployment is the same script with a different RPC |
| Public repository | https://github.com/EarlyOut/earlyout (MIT) |
| What it does | The opening of this README and [How it works](#how-it-works) |
| How we used Arc Studio | [What Arc Studio did](#what-arc-studio-did) and [`projectDocs/studio/`](projectDocs/studio) |
| What Arc enables | [Why Arc](#why-arc-what-it-enables-that-other-chains-would-not), above |
| Video walkthrough | https://ethglobal.com/showcase/earlyout-sa4m0: a live sale on Arc, the verdicts, the vault, and Arc Studio |
| Public builder profiles | Satyam Sharma: GitHub [@SatyamDev803](https://github.com/SatyamDev803), X [@Satyam_S1603](https://x.com/Satyam_S1603). Carol Franco De la Quintana (Dex): GitHub [@dexalien](https://github.com/dexalien), X [@dextroalien](https://x.com/dextroalien). Shreyas Thakur: GitHub [@ShreyasThakur0809](https://github.com/ShreyasThakur0809), X [@Shreyas__Thakur](https://x.com/Shreyas__Thakur) |
| Contract addresses | [Contracts](#contracts-arc-testnet-chain-5042002), and `contracts/deployments/*.json` |
| Example transaction | A sale on the first vault (6 November 2026), paid in USDC in one transaction: [`0x12aefa…`](https://explorer.testnet.arc.io/tx/0x12aefa9df1553daadc4c026566387f0fdde7cf9af6a0153a5eac5e141973a5ee). More in [Proof](#proof) |

### Requirements

| Arc requirement | Where we meet it |
|---|---|
| Built in Arc Studio, shareable project URL | Studio project linked at the top. Studio has no public share option for projects, so the link opens for signed-in Studio users with access; every Thread 2 prompt and output is also mirrored in [`projectDocs/studio/`](projectDocs/studio) |
| Advanced stablecoin logic | Conditional verdicts, same-transaction multi-step settlement, USDC accounting and write-downs, above |
| Connected to a web app | [earlyout.app](https://earlyout.app) and the Studio-built app in [`studio-app/`](studio-app) |
| Working frontend and backend, architecture diagram | Live app, API routes in [`web/src/app/api/`](web/src/app/api), diagrams above |
| Video and documentation | Demo video at the top; this README and `projectDocs/` |

---

## Circle: USDC, USYC and Wallets

Earlyout runs on Arc only: every sale, deposit, withdrawal and settlement happens on Arc, in USDC. It also uses Circle Wallets with Gas Station, and has a USYC sleeve that is deployed but not active until Circle allowlists it.

| Product | What it does in Earlyout | Code |
|---|---|---|
| USDC | The vault's asset, every sale and every settlement, and gas on Arc | `contracts/src/Vault.sol` |
| USYC (not active yet) | Once Circle allowlists the sleeve, idle vault USDC can earn Treasury yield. It holds nothing today. `UsycSleeve` is the one address that touches the Teller; the vault counts its value in `totalAssets()` and pulls cash back when a sale or withdrawal needs it | `contracts/src/UsycSleeve.sol`, `Vault.setSleeve`, `sweepToSleeve`, `pullFromSleeve` |
| Wallets (user-controlled) and Gas Station | Sign in with a Circle wallet: no extension, a PIN in Circle's frame, a smart account on Arc whose gas Circle sponsors. Every app action routes through Circle challenges | `web/src/server/circle.ts`, `web/src/lib/circle/wallet.ts`, `web/src/app/api/circle/` |

Proof on Arc testnet:
- A sale on the live vault from a Circle user-controlled wallet (smart account, PIN approval), made by us on 23 December 2026: 0.001 ACREDd for 1.093156 USDC, [`0x272e…68a3`](https://explorer.testnet.arc.io/tx/0x272ee24d54ff8a986e7997e4dcead6f7542c3a509253c0d8aa3a2fe7998368a3). Circle Gas Station's paymaster `0x03df76c8c30a88f424cf3cbbc36a1ca02763103b` paid the network fee; the wallet paid none. The claim settled the same day: the vault collected 1.113081 USDC on a cost of 1.098721, [`0x30b1…234c`](https://explorer.testnet.arc.io/tx/0x30b17f2abc47662f95121428631499dfa12b88968c172905d16de290dd98234c).
- The first such sale, in November 2026: [`0x3e0e…906a`](https://explorer.testnet.arc.io/tx/0x3e0e4bc4f0bc4e0a290bfd2f65fea60ea7eb967cb21f192887ee45379a99906a). The same paymaster paid. The older vault bought this claim. It was settled on 23 December 2026, a month late, because the stand-in issuer had run out of test USDC: [`0xc77da6…`](https://explorer.testnet.arc.io/tx/0xc77da6c966541ead6d4cea7174a8a1be82a8ff90c41f7a6d69f1ba70ff93449d).
- USYC sleeve deployed and wired to the vault; subscribing waits for Circle to allowlist the sleeve.

## Contracts (Arc testnet, chain 5042002)

| Contract | Address | Job |
|---|---|---|
| FundRegistry | [`0x0839ad31271689Ed276A3Ce937BF09B88860332b`](https://explorer.testnet.arc.io/address/0x0839ad31271689Ed276A3Ce937BF09B88860332b) | Listed funds and their terms |
| NavOracle | [`0xCd55924a73771d508887905473d93B981ac4A08b`](https://explorer.testnet.arc.io/address/0xCd55924a73771d508887905473d93B981ac4A08b) | NAV, timestamp and issuer status, written by the ops wallet |
| IssuerStub | [`0x95678d06A78cd4A19e4C7e8A47924be4cEa497f3`](https://explorer.testnet.arc.io/address/0x95678d06A78cd4A19e4C7e8A47924be4cEa497f3) | Stand-in issuer: queues redemptions, pays NAV after the delay |
| ClaimToken | [`0x5bF07d43470Bf133691431cd66448a82B870b039`](https://explorer.testnet.arc.io/address/0x5bF07d43470Bf133691431cd66448a82B870b039) | ERC-1155 claims, allowlisted transfers |
| ClaimWrapper | [`0x43337BcBeeb178809Af1c019527e9aE7c6A9e866`](https://explorer.testnet.arc.io/address/0x43337BcBeeb178809Af1c019527e9aE7c6A9e866) | deposit, depositAndSell, collect, redeem |
| ClaimPricer | [`0xC3f02B115FB2d823E1a36e12b25f1ff1d639F871`](https://explorer.testnet.arc.io/address/0xC3f02B115FB2d823E1a36e12b25f1ff1d639F871) | Prices, buyer value and markdowns for late funds |
| UsycSleeve | [`0x1457a5baaB6103E75FAA09fe7f4fA788F86c0277`](https://explorer.testnet.arc.io/address/0x1457a5baaB6103E75FAA09fe7f4fA788F86c0277) | Built to hold idle vault USDC as USYC through Circle's Teller. Empty until Circle allowlists it |
| Vault | [`0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA`](https://explorer.testnet.arc.io/address/0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA) | quote, quoteFund, sell, buy, settle, markImpaired, fees |
| Vault (previous) | [`0x76220DFf1528834388A72cF6293C5791E562803b`](https://explorer.testnet.arc.io/address/0x76220DFf1528834388A72cF6293C5791E562803b) | Replaced on 23 December 2026 |
| Vault (older, no fees) | [`0xa788e038e7E5B36b9BF0b0DeDd582F8C130727d0`](https://explorer.testnet.arc.io/address/0xa788e038e7E5B36b9BF0b0DeDd582F8C130727d0) | Replaced on 15 December 2026. Still holds one claim, due 20 February 2027 |
| Vault (first) | [`0x7A40b36b012DC19b1f42dd68C13F4daE312e2319`](https://explorer.testnet.arc.io/address/0x7A40b36b012DC19b1f42dd68C13F4daE312e2319) | Replaced on 20 November 2026. Still holds one claim, due 6 February 2027 |
| ACRED (stand-in) | [`0xCd5DE841b0f781A866cA6E978A19d6d5431683E2`](https://explorer.testnet.arc.io/address/0xCd5DE841b0f781A866cA6E978A19d6d5431683E2) | 90-day payout, 1-day window |
| ACREDd (demo window) | [`0x8d9FF934E08DA9f8AEbF2280dAD218e8d176d06F`](https://explorer.testnet.arc.io/address/0x8d9FF934E08DA9f8AEbF2280dAD218e8d176d06F) | 15-minute payout, 5-minute window |
| JAAA (stand-in) | [`0x7ED73c4653aCf10830f2c5811349bc1d6bF012e1`](https://explorer.testnet.arc.io/address/0x7ED73c4653aCf10830f2c5811349bc1d6bF012e1) | 7-day payout; NAV from its Chainlink feed |
| JTRSY (stand-in) | [`0xAc28d2d4902a705f33C43816599BCaFD3bb194b3`](https://explorer.testnet.arc.io/address/0xAc28d2d4902a705f33C43816599BCaFD3bb194b3) | 1-day payout; NAV from its Chainlink feed |
| USTB (stand-in) | [`0x09367DC8779b7462f41d21ff2782c15D73f7B7D5`](https://explorer.testnet.arc.io/address/0x09367DC8779b7462f41d21ff2782c15D73f7B7D5) | 1-day payout; NAV from its Chainlink feed |
| USCC (stand-in) | [`0x3ff6d44727Cddd81271ca00A1e590818a24Ea3c9`](https://explorer.testnet.arc.io/address/0x3ff6d44727Cddd81271ca00A1e590818a24Ea3c9) | 3-day payout; NAV from its Chainlink feed |
| USTBL (stand-in) | [`0x577Ed63097665601609fC9381Ca229F15AeD30B6`](https://explorer.testnet.arc.io/address/0x577Ed63097665601609fC9381Ca229F15AeD30B6) | 1-day payout; NAV from its Chainlink feed |
| SAFO (stand-in) | [`0x5F10C72fF50fB94348d0F16234551f6872a857a2`](https://explorer.testnet.arc.io/address/0x5F10C72fF50fB94348d0F16234551f6872a857a2) | 1-day payout; NAV from its Chainlink feed |
| CASH+ (stand-in) | [`0x1869711fde2e7d089F3058228cF3AFF4C16a9658`](https://explorer.testnet.arc.io/address/0x1869711fde2e7d089F3058228cF3AFF4C16a9658) | 1-day payout; NAV from its Chainlink feed |
| Treasury+ (stand-in) | [`0xf767D26EE85e09389f410F28728f0Ddca37610e8`](https://explorer.testnet.arc.io/address/0xf767D26EE85e09389f410F28728f0Ddca37610e8) | 1-day payout; NAV from its Chainlink feed |

USDC on Arc: `0x3600000000000000000000000000000000000000`. NavOracle, ACRED and ACREDd were deployed by Arc Studio on 6 November 2026 (block 71057910) from `0xC9007Afa7c9eCd6b0D9da62e3B820f69F730aFf3`, a Circle developer-controlled wallet; Studio deployed the other eight fund tokens on 7 November. FundRegistry, IssuerStub, ClaimToken, ClaimWrapper, ClaimPricer and Vault were deployed from our ops wallet `0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B` on 23 December 2026 (from block 78822346), and UsycSleeve from the same wallet on 20 November. The ops wallet owns all of them. Addresses are also in [`contracts/deployments/`](contracts/deployments). Explorer: https://explorer.testnet.arc.io.

## What is real and what is a stand-in

| Real | Stand-in, and why |
|---|---|
| Fund NAV: Chainlink NAV feeds on Ethereum mainnet, one per fund: ACRED `0x35DDfB90011E686CCf837a6819562705076207EB` (8 decimals) and eight NAVLink feeds listed in `web/src/lib/glossary.ts` | Fund tokens: real ones only transfer between issuer-approved wallets |
| USDC on Arc and all Earlyout contracts | Issuer contract: same reason |
| NAV reports on Arc, written by our ops wallet from the Chainlink feeds | Issuer status API: in production this is the issuer's attestation |

## Built at the event, and what we reused

The hackathon version was written at ETHGlobal Mumbai, after hacking started on 5 November at 21:00 IST. Work since the event is in the git history: the redesign (13 November), the accrual fix, Circle Wallets and the USYC sleeve (20 November), fees (15 December), and gates and the new pricing (23 December). No project code, designs or assets existed before the event; the [build timeline](#build-timeline) ties each step to an on-chain or hosted timestamp.

We reused only public libraries, unchanged:

| Area | Libraries |
|---|---|
| Contracts | OpenZeppelin Contracts 5 (ERC-4626, ERC-1155, Ownable, ReentrancyGuard), forge-std |
| Chainlink | Chainlink NAV feeds on Ethereum, read with viem; `IReceiver` follows the receiver interface Chainlink publishes |
| Web | Next.js, React, wagmi, viem, TanStack Query, Tailwind CSS, Motion, lucide-react; the Inter Tight and Geist Mono fonts, through `next/font` |

## Repository layout

| Path | Contents |
|---|---|
| [`contracts/`](contracts) | Foundry project: `src`, `test`, `script/Deploy.s.sol`, `deployments/` |
| [`web/`](web) | Next.js app and API routes; Book reader in `src/server/book.ts`; NAV pusher in `src/server/nav.ts` |
| [`studio-app/`](studio-app) | The app Arc Studio built in its own workspace against the deployed contracts (pulled with `arc-studio pull`; it runs in the Studio preview) |
| [`projectDocs/`](projectDocs) | How the system works, page by page, plus `spec.md`, `build-plan.md`, `demo-script.md`, `ai-usage.md` and the Arc Studio prompts and outputs in `studio/` |
| [`scripts/check.sh`](scripts/check.sh) | Local CI gate: forge test, lint, typecheck, build |

## Run it

```bash
cd web && cp .env.example .env.local
pnpm install
pnpm sync-addresses   # contract addresses; or set NEXT_PUBLIC_MODE=mock for demo data instead
pnpm dev
```

Contracts: install the dependencies first (`cd contracts && forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.7.0 --no-git`, as CI does), then `forge test`. Note `Vault.sell(claimId, amount, minPayout, receiver)` takes a fourth argument, and `ClaimSold` emits `receiver`. To deploy a fresh set, follow [Deploying a fresh set with Foundry](projectDocs/09-deployment-and-operations.md#deploying-a-fresh-set-with-foundry): it keeps the USDC seed and issuer funding at 0, because forge cannot simulate Arc's USDC.

Try it: open the [Sell](https://earlyout.app/sell) screen, connect a wallet on Arc testnet, press **Get test tokens** to receive stand-in fund tokens and gas, sell 0.001 ACREDd (the demo fund, which pays out 15 to 20 minutes later), then open the [Book](https://earlyout.app/book). The first sale of a fund asks for two confirmations: one to approve the token, one to sell. ACRED works too, but the vault then waits about 90 days for that money.

## Honest limits

- **Fixed: LP gain sniping (High, found by Arc Studio's review).** Claims used to sit in the vault at cost, so the whole gain landed when `settle` ran and late capital could take a share of it. Each claim's value now accrues linearly to its payout date inside `totalAssets()`, and the proof of concept is a passing test (`test_snipingNoLongerPays`). Details in `projectDocs/10-security.md`.
- NAV delivery is centralised: our ops wallet is the oracle forwarder and writes every report from the Chainlink feeds. It could overwrite a status with a same-timestamp report. Moving to a decentralised forwarder is on the roadmap.
- Settlement needs a keeper to call `settle` at maturity. Nothing settles on its own, and nothing alerts us when a claim is due.
- Two claims bought by older vaults are still open: 0.0012 ACRED due 6 February 2027 and 0.0001 ACRED due 20 February 2027. Their stand-in issuer is a separate one that we fund by hand. It ran out once, and one ACREDd claim was paid a month late because of it. The sellers were paid when they sold.
- The live vault has two known gaps. Deposits stay open while a fund it holds is written down, and withdrawals stay open while a late claim has not been marked yet. Both are fixed in the source and go live with the next vault, after the live one's ACRED claim pays on 24 March 2027.
- The testnet vault is small, so a few larger sales use up its cash and later quotes return REFUSE until claims settle.
- The demo controls on the Oracle and risk screen act on the stand-in issuer, testnet only, and need a demo key.
- Ten listings fill FundRegistry's limit of ten. Earlyout buys from the funds with a wait before payout: ACRED (90 days, with ACREDd as its 15-minute demo), JAAA (7 days) and USCC (3 days). The other six already pay within a day, so the app shows them for comparison and does not offer to buy them; their payout terms on Arc are illustrative. The contract itself would still quote them if called directly.

## Build timeline

Arkiv and the Chainlink CRE workflow were part of the hackathon build, so they appear in this timeline. Both were removed on 15 December 2026; Chainlink's NAV feeds are still the price source.

We built and reviewed locally and committed in topic-sized batches, so most commits carry two timestamps on the evening of 6 November. The work itself is timestamped independently on Arc, Arkiv, Vercel and GitHub, and anyone can check it:

| Time (IST) | What happened | Proof |
|---|---|---|
| 5 Nov, 21:00 | Hacking starts at ETHGlobal Mumbai | event schedule |
| 6 Nov, 16:47 | Repository created: licence, README, build spec, Arkiv friction log | [first commits](https://github.com/EarlyOut/earlyout/commits/main) |
| 6 Nov, 18:55 | Idea pitched to Arc Studio's agent in our Studio project; build and prize scope planned with it | Studio project, Thread 1 |
| 6 Nov, 20:46 | Contracts sent into our Arc Studio project (Thread 2); Studio installs dependencies, runs the suite and its security review, fixes five Medium findings | `projectDocs/studio/01-review-and-test.md`, `02-security-review.md` |
| 6 Nov, about 21:00 | First deployment of the web app to Vercel | Vercel deployment list |
| 6 Nov, 21:42 | First deploy to Arc Testnet from our own wallet with forge (later superseded) | [tx](https://explorer.testnet.arc.io/tx/0x521ed165a9b18589b7ba634a2c3d64e94e96ba3ae5713cd3d4b5754c562d2fb5) |
| 6 Nov, 22:09 | Arc Studio deploys and configures all contracts from a Circle developer-controlled wallet: 34 transactions | [first tx](https://explorer.testnet.arc.io/tx/0xaee277c5d705aa62343818e0d7e3a1e8d41736d17cfc072e3f854620c2f5a1aa), `projectDocs/studio/04-deployment-transactions.md` |
| 6 Nov, 22:51 | First real sale through `depositAndSell` | [tx](https://explorer.testnet.arc.io/tx/0x12aefa9df1553daadc4c026566387f0fdde7cf9af6a0153a5eac5e141973a5ee) |
| 6 Nov, 22:58 | Deployed backend pushes the Chainlink ACRED NAV to the oracle | [tx](https://explorer.testnet.arc.io/tx/0x2487d33f9c961ad1065d47296f9de53314a5ce8ba622818391a7452c70948c3f) |
| 6 Nov, 23:11 | Settlement of the demo claim; LP share price rises to 1.011360 | [tx](https://explorer.testnet.arc.io/tx/0x93ef49119e451814a6a8fbc88035459404d375377b23af1583bf3fe990dcf008) |
| 6 Nov, 23:11 | First entities written to Arkiv | [tx](https://rabdi.explorer.arkiv.network/tx/0x30c138ad4af752e5e6b19eb49e0e730a3917aab532ee8274a5d5b952e95e615a) |
| 6 Nov, 23:14 to 23:16 | Three CRE broadcasts: issuer OK, FAILED, restored | [OK](https://explorer.testnet.arc.io/tx/0xbeb579c3af949e857109a542ee9a03374f853dd7399062f2f7cd9ab7dba5622f), [FAILED](https://explorer.testnet.arc.io/tx/0x4fd0f3d19eb5b105d84696f71fa9fae2b026a0df552e03dd827e31986b2c5df7), [restored](https://explorer.testnet.arc.io/tx/0xc2ba3ffbce7b1d6543bc80251919a17446fe9de133f3670cd44a5875a5b2540f) |
| 6 Nov, 23:18 and 23:33 | Reviewed work committed in topic-sized commits; CI passes | GitHub Actions runs |
| 7 Nov, 00:00 | Arc Studio builds an app in its own workspace against the deployed contracts | `studio-app/`, `projectDocs/studio/05-studio-web-app.md` |
| 7 Nov, about 02:00 | Arc Studio deploys eight more fund stand-ins, each priced from its own Chainlink NAV feed | [first tx](https://explorer.testnet.arc.io/tx/0x50ce522234e26b921cd7e8c42d48f682fced7e8ec2eefe750cda961ac919cd50), `projectDocs/studio/06-more-funds.md` |
| 7 Nov, about 02:10 | Ops wallet lists them in FundRegistry and reports their Chainlink NAVs | [first listing](https://explorer.testnet.arc.io/tx/0xf2a12e5d056e8790fffa0bb6d041b0f136a80c93c4ea4c593b3775afa4949918) |
| 7 Nov, 05:00 to 05:45 | End-to-end QA with a real MetaMask wallet; 17 fixes in nine commits, including recording each sale on Arkiv from its receipt | commits `71ae001` to `eff70b2` |

From 7 November on, work is committed in small topic commits, several at a time after each round of review.

## Submission text, as sent in November 2026

Kept as a record. It describes the hackathon version: the price has more terms now, there are more contracts and tests, and the live contracts were deployed from our ops wallet.

**Arc, Best Smart Contracts with Advanced Stablecoin Logic in Arc Studio.** Seven contracts implement a multi-step USDC settlement: a holder's redemption becomes an ERC-1155 claim, the ERC-4626 vault buys it in the same transaction at NAV minus a four-term spread, collects USDC from the issuer at the payout date, and writes a failed fund down for every LP in one transaction. Conditional logic is on chain: every quote returns BUY, REFUSE or HALT from exposure caps, idle USDC, NAV staleness and issuer status. The contracts were tested and security-reviewed in Arc Studio (63 tests, five Medium findings fixed), deployed from a Circle developer-controlled wallet that Studio created, and connected to the web app at earlyout.app and to a Studio-built app in the project. Circle tools used: USDC on Arc, Circle Wallets (developer-controlled deployer), Arc Studio and its CLI. Feedback: Studio's deploy action creates one contract at a time and cannot run a Foundry script with follow-up calls, and Arc's USDC calls a blocklist precompile that Foundry's local simulation cannot execute, so any script that moves USDC fails in simulation.



## How we used AI

See [`projectDocs/ai-usage.md`](projectDocs/ai-usage.md) for the file-by-file record. In short, for the hackathon version: Arc Studio's agent reviewed, tested and deployed the contracts; Claude Code (Fable 5.1, later Opus 5.5) wrote the contracts' first draft, the web app, the indexer, the CRE workflow and these documents under our direction; every design decision, prompt and check was ours. The spec and planning files we directed it with are [`projectDocs/spec.md`](projectDocs/spec.md) and [`projectDocs/build-plan.md`](projectDocs/build-plan.md); every Thread 2 prompt sent to Arc Studio is in [`projectDocs/studio/`](projectDocs/studio).

## Licence

MIT.
