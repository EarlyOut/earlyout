# 02. Architecture

## Components

| Component | Where it runs | Code | Job |
|---|---|---|---|
| Chainlink NAV feeds | Ethereum mainnet | external | One `latestRoundData()` feed per fund; the source of every price |
| NAV pusher | Next.js server on Vercel | `web/src/server/nav.ts`, `/api/nav/push` | Reads each feed and the issuer status API, writes one report per fund to NavOracle, signed by the ops wallet (the oracle's forwarder) |
| NavOracle | Arc testnet | `contracts/src/NavOracle.sol` | Stores NAV (18dp), timestamp and issuer status per fund; accepts reports only from the forwarder |
| FundRegistry | Arc testnet | `contracts/src/FundRegistry.sol` | Listed funds (max 10) and their pricing terms; global base and usage slope |
| FundToken | Arc testnet | `contracts/src/FundToken.sol` | Stand-in fund share with allowlisted transfers |
| IssuerStub | Arc testnet | `contracts/src/IssuerStub.sol` | Stand-in issuer: queues redemptions, pays NAV in USDC after the payout date, can be set to failed |
| ClaimToken | Arc testnet | `contracts/src/ClaimToken.sol` | ERC-1155 claims, one id per (fund, payout date), allowlisted transfers |
| ClaimWrapper | Arc testnet | `contracts/src/ClaimWrapper.sol` | Turns fund tokens into a claim; `depositAndSell` in one call; collects from the issuer and redeems claims pro rata |
| ClaimPricer | Arc testnet | `contracts/src/ClaimPricer.sol` | Works out prices, buyer value and gate markdowns for the Vault |
| Vault | Arc testnet | `contracts/src/Vault.sol` | ERC-4626 over USDC: quotes, buys claims, sells them to buyers, settles, writes down impaired funds |
| Issuer status API | Next.js server | `/api/issuer-status` | The issuer status the NAV pusher reads: `{"status":"OK"|"FAILED"}` from `IssuerStub.failed()` |
| Read API | Next.js server | `/api/state`, `/api/quote`, `/api/account`, `/api/receipt` | Serves all chain reads to the browser so it never calls Arc's public RPC |
| Book API | Next.js server | `/api/book`, `web/src/server/book.ts` | Open claims: scans the Vault's `ClaimSold` logs on Arc and keeps claims the Vault still holds, marked `due` once the payout date has passed |
| Web app | Browser | `web/src/app` | Site pages and app screens; the wallet only signs |

## System diagram

```mermaid
flowchart LR
  subgraph eth[Ethereum mainnet]
    feed[Chainlink NAV feeds]
  end
  subgraph srv[Next.js on Vercel]
    status[/api/issuer-status/]
    push[/api/nav/push/]
    reads[/api/state, quote, account, receipt/]
    bookapi[/api/book/]
    judge[/api/demo/judge/]
  end
  subgraph arc[Arc testnet, USDC]
    oracle[NavOracle]
    reg[FundRegistry]
    issuer[IssuerStub]
    wrapper[ClaimWrapper]
    claim[ClaimToken ERC-1155]
    vault[Vault ERC-4626]
    fund[FundToken stand-ins]
  end
  browser[Browser and wallet]

  issuer -->|failed| status
  feed --> push
  status --> push
  push -->|ops wallet as forwarder| oracle
  oracle --> vault
  reg --> vault
  wrapper --> issuer
  wrapper --> claim
  fund --> wrapper
  claim --> vault
  vault --> reads
  reads --> browser
  browser -->|signs depositAndSell, deposit, withdraw| wrapper
  vault -->|ClaimSold logs, positions| bookapi
  bookapi --> browser
  judge -.->|ops wallet: allowlist, mint, gas| fund
```

## Contract dependencies

```mermaid
flowchart TD
  Vault --> FundRegistry
  Vault --> NavOracle
  Vault --> ClaimToken
  Vault --> ClaimWrapper
  ClaimWrapper --> FundRegistry
  ClaimWrapper --> IssuerStub
  ClaimWrapper --> ClaimToken
  ClaimWrapper -->|IVaultSell.sell| Vault
  IssuerStub --> FundRegistry
  IssuerStub --> NavOracle
  ClaimToken -->|mint and burn only from| ClaimWrapper
```

All references are immutable constructor arguments except two one-time links set after deploy: `ClaimToken.setWrapper` (can be set once) and `ClaimWrapper.setVault` (owner, can be changed). `setVault` also grants the vault `setApprovalForAll` over the wrapper's claims.

## Sale and settlement

```mermaid
sequenceDiagram
  participant S as Seller wallet
  participant A as App and API
  participant W as ClaimWrapper
  participant I as IssuerStub
  participant C as ClaimToken
  participant V as Vault
  participant O as NavOracle
  S->>A: pick fund and amount
  A->>V: quoteFund(fund, amount) via /api/quote
  V->>O: getNav(fund)
  V-->>A: verdict, reason, price terms, payout
  S->>W: depositAndSell(fund, amount, minPayout)
  W->>I: requestRedemption(fund, amount)
  I-->>W: settleAt rounded up to the window
  W->>C: mint(wrapper, fund, settleAt, amount)
  W->>V: sell(claimId, amount, minPayout, seller)
  V->>V: quote again, revert unless BUY and payout >= minPayout
  C->>V: claim moves to the vault
  V-->>S: USDC payout, same transaction
  A->>A: poll /api/receipt until mined
  Note over V: claim value accrues to payout date in totalAssets()
  V->>W: settle(claimId) after settleAt, anyone may call
  W->>I: settle(fund, settleAt): pays amount x NAV in USDC
  W-->>V: redeem: pro-rata USDC for the vault's claims
  Note over V: gain realised, LP share price rises
```

## NAV and issuer status

```mermaid
flowchart LR
  cron[Vercel cron, daily] --> read[Read latestRoundData on mainnet]
  cron --> st[GET /api/issuer-status]
  read --> enc["abi.encode(fund, nav, navDecimals, updatedAt, status)"]
  st --> enc
  enc --> fw[Forwarder: the ops wallet]
  fw --> onr[NavOracle.onReport]
  onr --> chk{sender, workflow pin, status, decimals, timestamp}
  chk -->|ok| store[Store NAV normalised to 18dp, emit NavUpdated]
  store --> q[Vault quote: price, or HALT if stale or FAILED]
  store --> imp[markImpaired allowed when FAILED]
```

Details in [05-oracle.md](05-oracle.md).

## Read path

The browser never calls Arc's public RPC for reads. Arc rate-limits per visitor IP, and early QA showed confirmations hanging for minutes. Instead:

- `/api/state` reads every listed fund (terms, NAV, impairment, cost, name, symbol) and the vault (total assets, deployed, supply, decimals, idle USDC, globals, share price) in one batched multicall, cached 10 seconds in memory and at the edge, with a last-good fallback of up to 5 minutes if Arc rate-limits.
- `/api/quote` calls `Vault.quoteFund` and caches each (fund, amount) for 10 seconds.
- `/api/account` reads a wallet's balances and vault position, cached 4 seconds.
- `/api/receipt` is polled by the browser after it sends a transaction.

The wallet (injected connector through wagmi) only signs. See [07-web-app.md](07-web-app.md).

## Trust boundaries

| Boundary | Who is trusted | For what |
|---|---|---|
| NavOracle forwarder | The ops wallet | Every NAV and every issuer status |
| Contract owner | The ops wallet `0xbc832e4FC6a9CBd9c35884Bc744e6499cBFf537B` | Listing funds and setting terms, fees (within fixed caps), the pricing contract, fills, allowlists, minting stand-in fund tokens, forwarder, workflow pins, issuer failure switch, `clearImpaired` |
| IssuerStub | The stand-in issuer must hold enough USDC to pay redemptions | Settlement |
| Next.js server | Holds the ops key and the demo tokens | Demo controls, NAV pushes |

Full threat model in [10-security.md](10-security.md).

## Decimals at a glance

| Value | Decimals |
|---|---|
| USDC (ERC-20 balance, all accounting) | 6 |
| Arc native gas balance (also USDC) | 18, never used for accounting |
| Fund token and claim amounts | 18 |
| NAV stored in NavOracle | 18 (normalised from the feed's own decimals) |
| Vault shares (`eoUSDC`) | 12 (USDC's 6 plus a decimals offset of 6) |
| Spread terms | basis points (1 bp = 0.01%) |
