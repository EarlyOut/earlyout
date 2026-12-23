# 07. Web app

`web/` is a Next.js 16.5.3 app (App Router, React 19.3, Tailwind CSS v4, wagmi 3 and viem 2, TanStack Query 5, `motion`, `lucide-react`). It holds three things:

- the marketing site, route group `src/app/(site)`;
- the app screens, route group `src/app/(app)`;
- the backend: API routes under `src/app/api` and server-only modules under `src/server`.

`web/AGENTS.md` warns that this Next.js version has breaking changes; read the guides in `node_modules/next/dist/docs/` before writing route, layout, redirect or font code. Package manager: pnpm (`packageManager: pnpm@12.4.2`).

## Routes

`main` is what https://earlyout.app serves.

### Site pages

| Route | Content |
|---|---|
| `/` | Landing page with a live quote card |
| `/holders` | How a sale works, the price terms, safety rules, FAQ |
| `/liquidity` | How liquidity providers earn, and the risks |
| `/platforms` | Offer for distributors and issuers |
| `/docs` | Contracts, HTTP API, report encoding, proofs, how to run |
| `/security` | Review findings and trust assumptions |
| `/company` | Team and story |
| `/legal` | Testnet notice, what is real and what stands in |

`next.config.ts` redirects `/how-it-works`, `/distributors`, `/developers` and `/about` permanently to `/holders`, `/platforms`, `/docs` and `/company`. `sitemap.ts` and `robots.ts` build from `PUBLIC_ROUTES` in `web/src/lib/site.ts`; `robots` disallows `/api/`.

### App screens

| Route | Title | What it does | Hooks |
|---|---|---|---|
| `/sell` | Sell a redemption | Fund table, amount input, live quote card (verdict, price terms, payout, minimum received, payout date), sell button, receipt. "Get test tokens" sets up a visitor's wallet | `useFunds`, `useVault`, `useAccountState`, `useQuote`, `useSell`, `useGetTestTokens`, `useWallet` |
| `/sales` | My sales | The connected wallet's sales, from Arc logs | `useSales`, `useWallet` |
| `/vault` | Vault | Share price, total assets, idle and deployed USDC, deposit and withdraw, per-fund exposure | `useVault`, `useFunds`, `useAccountState`, `useDeposit`, `useWithdraw` |
| `/positions` | Positions | The claims the vault holds: cost, value at payout, payout date | `useBook` |
| `/book` | Open claims | Open and due claims read from Arc, with links to each transaction | `useBook` |
| `/buy` | Buy a claim | Buy a whole claim from the vault, see the claims a wallet holds, redeem after payout | `useBook`, `useClaimPositions`, `useBuy`, `useHoldings`, `useRedeem` |
| `/status` | Oracle and risk | Per-fund health (NAV age, exposure, issuer status, impairment) and Mark impaired. Open `/status?operator` and enter the demo key for the demo controls: simulate an issuer failure or restore, Push NAV | `useFunds`, `useIssuerFailed`, `useMarkImpaired`, `useSetIssuerFailed`, `usePushNav` |
| `/api-access` | API and keys | Endpoint list, an example, and a "Request access" email link. No keys are issued | (none) |

The app layout wraps every screen in `AppShell`: a sidebar grouped by audience (`components/app/nav.ts`), which becomes a sheet on phones, and a top bar with the market strip and wallet button. `ConfigNotice` shows an error banner when chain mode is missing contract addresses.

## Data layer

```mermaid
flowchart LR
  page[Screen] --> hooks[hooks/useEarlyout.ts, useBook.ts]
  hooks --> src{source}
  src -->|NEXT_PUBLIC_MODE=mock| mock[lib/source/mock.ts in-memory]
  src -->|default| chain[lib/source/chain.ts]
  chain -->|reads| api[/api/state, quote, account, claim, holdings, issuer-status/]
  chain -->|writes| wallet[Injected wallet, or Circle wallet through /api/circle]
  wallet --> arc[(Arc testnet)]
  chain -->|poll| receipt[/api/receipt/]
  api --> server[server/state.ts multicall] --> arc
  hooks -->|useBook| book[/api/book/] --> bookserver[server/book.ts ClaimSold logs] --> arc
```

### The `Source` interface

Defined in `web/src/lib/types.ts`; `web/src/lib/source/index.ts` picks the implementation once from `MODE`.

```ts
interface Source {
  readonly mode: "mock" | "chain";
  funds(): Promise<Fund[]>;
  quote(fund: Address, amount: bigint): Promise<Quote>;
  vault(): Promise<VaultState>;
  account(address: Address): Promise<Account>;
  issuerFailed(): Promise<boolean>;
  sell(fund: Address, amount: bigint, minPayout: bigint): Promise<Receipt>;
  deposit(amount: bigint): Promise<Receipt>;
  withdraw(amount: bigint): Promise<Receipt>;
  markImpaired(fund: Address): Promise<Receipt>;
  claimPosition(claimId: bigint, amount?: bigint): Promise<ClaimPosition>;
  buy(claimId: bigint, amount: bigint, maxCost: bigint): Promise<Receipt>;
  holdings(address: Address): Promise<Holding[]>;
  redeem(claimId: bigint, amount: bigint): Promise<Receipt>;
}
```

Key types: `Fund` (address, symbol, name, `nav` 18dp, `navUpdatedAt`, `status` 0 or 1, `impaired`, `settlementDelay`, `window`, `maxAge`, `capUsdc`, `deployedUsdc`, `volBps`, `creditBps`, `staleBpsPerDay`, `rollPeriod`, `fillBps`, `lateClaims`; `capUsdc` is the cap in force, so the lower one during a gate), `Quote` (the contract's quote plus `settleAt` and `value` at NAV, 6dp), `VaultState` (`totalAssets`, `idle`, `deployed`, `sharePrice`, `totalSupply`, `shareDecimals`, `baseBps`, `utilSlopeBps`, `moneyBps`), `Account` (`usdc`, `fundBalances`, `shares`, `sharesValue`, `maxWithdraw`, `maxDeposit`), `Receipt` (`hash`, optional `claimId`, `payout` and, after a part payment, `rolled` units).

### Mock and chain mode

| | Chain mode (default) | Mock mode |
|---|---|---|
| Set by | `NEXT_PUBLIC_MODE` unset or anything but `mock` | `NEXT_PUBLIC_MODE=mock` |
| Funds | All listed funds from FundRegistry | ACRED and ACREDd with fake addresses, NAV 1113.7732 |
| Quotes | `Vault.quoteFund` through `/api/quote` | Same formula in memory (`lib/pricing.ts`), shorter verdict list |
| Wallet | Injected wallet via wagmi, or a Circle wallet when it is configured, on Arc testnet | Fixed fake account, always connected, 250 USDC and 2 units of each fund |
| Writes | Real transactions | In-memory state change after a short delay, fake hash |
| Book | Arc logs via `/api/book` | `mockBook()` sample |
| Demo switches | Need `DEMO_TOKEN` | Work without a key |

Add `?gated` to any mock-mode URL to see every fund paying a third per round. It does nothing in chain mode.

Mock mode is opt-in only and never a fallback: if chain mode is missing addresses, the app shows `ConfigNotice` rather than switching. Mock state is per server or browser process and resets on reload.

### Chain-mode writes (`lib/source/chain.ts`)

1. `ensureChain` switches the wallet to Arc testnet (5042002) if needed.
2. `ensureAllowance` reads the allowance through `/api/account?address=&token=&spender=` and, if short, sends `approve(spender, maxUint256)`.
3. The write is sent with wagmi `writeContract`:
   - sell: `ClaimWrapper.depositAndSell(fund, amount, minPayout)`, with `minPayout = payout × 995 / 1000` set by the Sell screen;
   - deposit: `Vault.deposit(amount, me)` after approving USDC to the vault;
   - withdraw: `Vault.withdraw(amount, me, me)`;
   - mark impaired: `Vault.markImpaired(fund)`;
   - buy: `Vault.buy(claimId, amount, maxCost)` after approving USDC to the vault;
   - redeem: `ClaimWrapper.collect(claimId)` if nobody has collected yet, then `ClaimWrapper.redeem(claimId, amount)`.
4. `waitReceipt` polls `/api/receipt?hash=` (800 ms rising to 2.5 s, up to 3 minutes). A reverted receipt throws.
5. After a sale, the `ClaimSold` log is decoded to return `claimId` and `payout`.
6. The next state read adds `fresh` so the result shows at once.

## Hooks

| Hook | File | Query key, refresh |
|---|---|---|
| `useWallet` | `hooks/useEarlyout.ts` | wagmi account; fixed mock account in mock mode |
| `useFunds` | same | `["funds"]`, every 60 s |
| `useQuote(fund, amount)` | same | `["quote", fund, amount]`, every 30 s, keeps the previous value while loading |
| `useVault` | same | `["vault"]`, every 60 s |
| `useAccountState` | same | `["account", address]`, every 30 s |
| `useIssuerFailed` | same | `["issuerFailed"]`, every 20 s |
| `useClaimPosition(id, amount)`, `useClaimPositions(ids)` | same | `["claim", id, amount]`, every 30 s |
| `useHoldings` | same | `["holdings", address]`, every 30 s |
| `useSell`, `useDeposit`, `useWithdraw`, `useBuy`, `useRedeem`, `useMarkImpaired` | same | Mutations; invalidate every query when settled |
| `useSetIssuerFailed`, `usePushNav` | same | Call the demo routes with the `x-demo-token` header from `sessionStorage` key `earlyout-demo-key` |
| `useGetTestTokens` | same | `POST /api/demo/judge`, without a key |
| `useBook` | `hooks/useBook.ts` | `["book"]`, every 10 s |
| `useSales` | `hooks/useSales.ts` | `["sales", address]`, every 60 s |
| `useNow` | `hooks/useNow.ts` | Unix seconds, ticking every 30 s by default |

The QueryClient (`components/Providers.tsx`) uses `staleTime` 10 s, 4 retries with exponential backoff up to 8 s, and no refetch on window focus.

## Addresses, links and search

`lib/site.ts` holds the site address (`https://earlyout.app`) and every outside link used more than once. `www.earlyout.app` and `earlyout.vercel.app` forward every page to it (`next.config.ts`); `/api/*` answers on all three.

Each page sets its title, description, canonical address and share card through `pageMeta` (`lib/pageMeta.ts`). Screens that are client components do it in a small `layout.tsx` beside them. A new page goes in `PUBLIC_ROUTES`, which feeds the sitemap; one that should stay out of search (a wallet's own page, or a screen of live figures) also goes in `NOINDEX_ROUTES`. `e2e/seo.spec.ts` checks all of this.

## Server modules

All are `server-only`.

| Module | Job |
|---|---|
| `server/env.ts` | Validates server env (`serverEnv`); `cronAuthorized` (Bearer `CRON_SECRET`), `demoAuthorized` (`x-demo-token` vs `DEMO_TOKEN`), both constant-time and failing closed; `publicError` trims errors to one line and strips RPC URLs |
| `server/arc.ts` | Arc public client and the ops wallet client (from `OPS_PRIVATE_KEY`) |
| `server/state.ts` | `readState` (funds and vault, 10 s cache, 5 min last-good fallback), `readQuote` (10 s per fund and amount, amount must be 1 to 1e30), `readAccount` (4 s per wallet), `readAllowance` (only USDC and listed fund tokens, only the vault or wrapper as spender), `readReceipt`, `readIssuerFailed` (5 s cache) |
| `server/limit.ts` | In-memory rate limit per route and client IP, per server instance. `server/clientIp.ts` finds the IP: the address that connected to Vercel, or Cloudflare's `cf-connecting-ip` when that address is one of Cloudflare's published ranges. Tested in `test/clientIp.test.ts` |
| `server/nav.ts` | NAV pusher (see [05-oracle.md](05-oracle.md)) |
| `server/logs.ts` | `contractLogs`: every Vault and ClaimWrapper log the app shows, since `ARC_DEPLOY_BLOCK`, shared by the Book, sales and holdings. Reads 10,000 blocks at a time (Arc's limit), one call at a time with retries, and keeps finished pieces in Next's data cache for good, so each is read from Arc once. The very first read of a long history takes about two minutes on the public RPC. |
| `server/history.ts` | The piece-by-piece reader and the retry queue behind it, tested in `test/history.test.ts` |
| `server/book.ts` | The Book: takes the Vault's `ClaimSold`, `SaleFeePaid`, `ClaimRolled` and `ClaimBought` logs from `contractLogs` and replays them (`replayBook` in `lib/book.ts`), so bought units leave and what the pool paid includes the sale fee. Keeps claims the Vault still holds (`vault.positions(id).amount > 0`), marked `open`, or `due` once the payout date has passed. A rolled part has no seller or discount, so both are null. Tested in `test/book.test.ts`; cached 5 s |
| `server/sales.ts` | Sales history from Arc logs |
| `server/holdings.ts` | Holdings from Arc logs |

## API endpoints

Routes marked "wire" return JSON where every bigint is a string ending in `n` (`"1039735n"`); `lib/wire.ts` (`toWire`, `fromWire`) converts both ways. All `/api/*` responses carry `Cache-Control: no-store` from `next.config.ts` unless the route sets its own.

| Method and path | Limit per IP per min | Auth | Request | Response |
|---|---|---|---|---|
| `GET /api/state` | 60 | none | optional `?fresh` (honoured at most every 5 s) | wire `{ funds: Fund[], vault: VaultState, readAt }`, where `readAt` is when Arc answered, in Unix seconds; edge cache of 10 s unless fresh |
| `GET /api/quote` | 60 | none | `?fund=<address>&amount=<integer, 18dp, up to 40 digits>` | wire `Quote`; 400 for a bad input, an unlisted fund or an amount out of range; edge cache 10 s |
| `GET /api/account` | 120 | none | `?address=` [`&fresh`] | wire `Account` |
| `GET /api/account` | 120 | none | `?address=&token=&spender=` | wire `{ allowance }`; 400 for an unsupported token or spender |
| `GET /api/receipt` | 240 | none | `?hash=<0x + 64 hex>` | `{ status: "pending"|"success"|"reverted", logs: [{ address, data, topics }] }` |
| `GET /api/book` | 30 | none | | `{ claims }`, cached 5 s (see `server/book.ts` above) |
| `GET /api/claim` | 120 | none | `?id=<claim id, hex>` [`&amount=<integer, 18dp>`] | wire `ClaimPosition`: what the vault holds in the claim and what a buyer pays for `amount`, or for all of it. 404 for an unlisted fund |
| `GET /api/holdings` | 60 | none | `?address=` | wire `Holding[]`: the claims a wallet holds, each with `canCollect` (its money is in, or can be collected now) |
| `GET /api/sales` | 20 | none | `?address=` | `{ sales: SaleRow[] }`: every sale paid to that wallet |
| `GET /api/issuer-status` | 60 | none | optional `?fund=` (echoed) | `{ status: "OK"|"FAILED", fund, source, at }` |
| `POST /api/issuer-status` | 10 | `x-demo-token` (not needed in mock mode) | `{ "failed": boolean }` | `{ status, hash }` after `IssuerStub.setFailed` confirms |
| `GET` or `POST /api/nav/push` | 6 | Bearer `CRON_SECRET` or `x-demo-token` | | `{ mode, results }`, one result per fund, see [05-oracle.md](05-oracle.md#the-server-nav-pusher); 502 with the same results if any fund failed; 503 if the ops wallet is under 0.2 USDC |
| `POST /api/demo/judge` | 5, plus 20 setups per hour per instance | none, or `x-demo-token` equal to `JUDGE_TOKEN` when that is set | `{ "address": "0x…" }` | `{ ok, funds, transactions }`; 403 off Arc testnet, 503 if the ops wallet is low |
| `POST /api/circle/session` | 20 | none | `{ "userId": "<uuid v4>" }` | `{ userToken, encryptionKey }` with `wallet`, or `challengeId` to create one |
| `POST /api/circle/execute` | 30 | `userToken` in the body | `{ userToken, walletId, contractAddress, abiFunctionSignature, abiParameters }` | `{ challengeId, refId }`, to confirm with the PIN; 403 for a contract that is not ours, USDC or a listed fund token |
| `POST /api/circle/tx` | 120 | `userToken` in the body | `{ userToken, walletId, refId }` | `{ tx }`, or `null` until Circle has created it |

Errors are `{ "error": "<one line>" }` with 400, 401, 403, 404, 429, 502 or 503. The Circle routes answer 503 when Circle wallets are not configured.

`/api/demo/judge` allowlists the visitor on ClaimToken and on the four funds offered for sale, tops each fund up to about 1.25 USDC worth (about 0.0011 ACRED, enough for a 0.001 sale) when the wallet holds less than a quarter of that, and sends 0.1 USDC of gas if its native balance is under 0.05. It never takes the ops wallet below 3 USDC. A wallet that needs nothing costs nothing.

A plain quote from the command line:

```bash
curl "https://earlyout.app/api/quote?fund=0xCd5DE841b0f781A866cA6E978A19d6d5431683E2&amount=1000000000000000"
```

## Environment variables

Names only. Copy `web/.env.example` to `web/.env.local`; `pnpm sync-addresses` fills in the contract addresses and `ARC_DEPLOY_BLOCK` from `contracts/deployments/arc-testnet.json`.

| Variable | Scope | Required | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_MODE` | public | no | `mock` for in-memory demo data; anything else is chain mode |
| `NEXT_PUBLIC_ARC_RPC` | public | no | Arc RPC for wagmi (default `https://rpc.testnet.arc.io`) |
| `NEXT_PUBLIC_FUND_REGISTRY`, `NEXT_PUBLIC_NAV_ORACLE`, `NEXT_PUBLIC_ISSUER_STUB`, `NEXT_PUBLIC_CLAIM_TOKEN`, `NEXT_PUBLIC_CLAIM_WRAPPER`, `NEXT_PUBLIC_VAULT` | public | chain mode | Contract addresses |
| `NEXT_PUBLIC_TESTNET` | public | no | `false` hides the testnet strip and test-token helpers. Not in `.env.example` |
| `ARC_RPC` | server | no | Server-side Arc RPC (defaults to `NEXT_PUBLIC_ARC_RPC`) |
| `OPS_PRIVATE_KEY` | server secret | for demo routes and NAV push | Ops wallet: owner of every contract and the oracle forwarder |
| `DEMO_TOKEN` | server secret | for demo switches | Required in `x-demo-token` for the issuer switch and NAV push |
| `JUDGE_TOKEN` | server secret | no | If set, `/api/demo/judge` requires it. This breaks the "Get test tokens" button, which does not send a key |
| `CRON_SECRET` | server secret | in production | Bearer token Vercel cron sends to `/api/nav/push`. Without it the daily push gets a 401, and every fund halts once its NAV is 96 hours old |
| `CIRCLE_API_KEY` | server secret | for Circle wallets | Calls Circle's Wallets API. Without it the Circle routes answer 503 |
| `NEXT_PUBLIC_CIRCLE_APP_ID` | public | for Circle wallets | Shows "Circle wallet" in the connect menu |
| `FUND_FEEDS` | server | for NAV push | `fund:feed` pairs, comma separated. All ten funds must be listed: a fund left out is never updated and halts after 96 hours |
| `ETH_RPC` | server | no | Ethereum mainnet RPC for the pusher |
| `ARC_DEPLOY_BLOCK` | server | for Book, sales and holdings | First block the Arc log scans start from |

Playwright reads `E2E_BASE_URL` and `CI`. The deploy script reads the variables listed in [03-contracts.md](03-contracts.md#deploy-script).

## Scripts (`web/package.json`)

| Script | What it does |
|---|---|
| `pnpm dev`, `pnpm build`, `pnpm start` | Next.js |
| `pnpm lint`, `pnpm typecheck`, `pnpm check` | ESLint, `tsc --noEmit`, both |
| `pnpm test:unit` | `node --experimental-strip-types --test "test/**/*.test.ts"` |
| `pnpm test:e2e` | Playwright |
| `pnpm sync-addresses` | Copy deployed addresses into `.env.local` |
| `pnpm check:abi` | Check every signature in `src/lib/abi.ts` exists in `contracts/out` (run `forge build` first) |
| `pnpm impair mark|clear <fund> [fund…]` | Owner tool: `markImpaired` or `clearImpaired` with the ops key from `.env.local` |

## Security headers

`next.config.ts` sets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, a `Permissions-Policy` that disables camera, microphone, geolocation and payment, and `Cross-Origin-Opener-Policy: same-origin-allow-popups`. A `Content-Security-Policy` (`server/csp.ts`) blocks other sites from framing ours, plugins, a changed base address and forms sent elsewhere. The wider rules on where scripts and data may come from are report-only for now, and no address collects the reports. `poweredByHeader` is off.

## Theme

`themeScript` in `components/ThemeToggle.tsx` runs before first paint and applies the `dark` class from `localStorage.theme` or the system preference. The fonts are Inter Tight and Geist Mono, through `next/font/google`.
