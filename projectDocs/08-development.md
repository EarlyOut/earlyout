# 08. Development

## Prerequisites

| Tool | Used for | Notes |
|---|---|---|
| Node.js 22 | Web app, scripts | CI uses Node 22. Scripts use `--experimental-strip-types` |
| pnpm | Web app | `packageManager` pins pnpm 12.4.2; CI installs pnpm 10 |
| Foundry | Contracts | Installs to `~/.foundry/bin`; add it to `PATH` or call it by full path |

## Machine etiquette

This is developed on a personal laptop. Run the narrowest check that can fail while iterating: one test file, one Playwright spec on one device project, `pnpm typecheck` alone. Full suites (`forge test` with no filter, all Playwright projects, `scripts/check.sh`) run once, right before an approved push. Never start a second heavy job while one is running. Development servers are started by the owner, not by tools or agents.

## Web app in mock mode

No chain, wallet or keys needed.

```bash
cd web
pnpm install
cp .env.example .env.local      # then set NEXT_PUBLIC_MODE=mock
pnpm dev
```

Mock mode gives two funds (ACRED and ACREDd), a connected fake wallet with 250 USDC and 2 units of each fund, an in-memory vault, a sample Book, and demo switches that work without a key. See [07-web-app.md](07-web-app.md#mock-and-chain-mode).

## Web app against Arc testnet

```bash
cd web
cp .env.example .env.local
pnpm sync-addresses             # contract addresses and ARC_DEPLOY_BLOCK from ../contracts/deployments/arc-testnet.json
pnpm dev
```

Reads work with only the public addresses. Selling needs a wallet allowlisted on the fund token and on ClaimToken, holding fund tokens and some USDC for gas (the "Get test tokens" button does this through the server's ops wallet, which needs `OPS_PRIVATE_KEY`). The Book reads the Vault's logs from `ARC_DEPLOY_BLOCK`, which `pnpm sync-addresses` fills in. Remember that every testnet transaction spends from the shared vault, and every sale shows on the public Book the live site reads.

## Contracts

```bash
cd contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.7.0 --no-git   # once; contracts/lib is not committed
forge build
```

Run one test file or one test at a time:

```bash
forge test --match-path test/Vault.t.sol
forge test --match-contract ReviewFixesTest -vv
forge test --match-test test_quoteIsBuyWithEveryTerm -vvv
```

Check the contract names with `grep -n '^contract' test/*.t.sol` before using `--match-contract`.

After a contract change that touches the ABI the app uses:

```bash
forge build && cd ../web && pnpm check:abi
```

Read-only calls against the live deployment are safe, for example:

```bash
cast call 0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA "totalAssets()(uint256)" --rpc-url https://rpc.testnet.arc.io
cast call 0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA \
  "quoteFund(address,uint256)((uint8,string,uint256,uint64,uint16,uint16,uint16,uint16,uint16,uint16,uint64,uint256,uint256,uint256))" \
  0x8d9FF934E08DA9f8AEbF2280dAD218e8d176d06F 1000000000000000 --rpc-url https://rpc.testnet.arc.io
```

`forge script` simulation of anything that moves USDC fails locally: Arc's USDC calls a blocklist precompile that Foundry cannot execute. Deploy with the seed and issuer funding set to 0 and fund them afterwards.

## Web checks

```bash
cd web
pnpm typecheck
pnpm lint
pnpm test:unit                  # node --test over test/**/*.test.ts
```

Unit tests (`web/test/`) cover pure helpers and server logic that needs no network: pricing, formatting, metrics, the Book replay, sales rows, positions, log history, and client IPs. Modules under test must use relative imports (no `@/` alias) so Node can load them.

### Playwright

`web/playwright.config.ts`: test dir `e2e`, five device projects (`small` Chrome at 360×740, `phone` iPhone 14, `tablet` iPad gen 7, `laptop` Chrome at 1280×800, `desktop` Desktop Safari at 1440×900), 2 workers, 45 s timeout. Without `E2E_BASE_URL` it builds and starts the app on port 3100 in mock mode; with it, it tests a server you already run.

Run one spec on one project:

```bash
cd web
pnpm exec playwright test e2e/flows.spec.ts --project=desktop
pnpm exec playwright test e2e/flows.spec.ts -g "Sell" --project=desktop
E2E_BASE_URL=http://localhost:3200 pnpm exec playwright test e2e/chrome.spec.ts --project=phone
```

With a dev server, use `localhost` rather than `127.0.0.1`: Next 16 dev blocks cross-origin dev resources from `127.0.0.1`, so pages never hydrate.

| Spec | Covers |
|---|---|
| `e2e/flows.spec.ts` | Sell (verdict before anything moves, refuse above cap, more than held), Vault deposit and withdraw, Status (issuer failure halts quotes, writedown), Book, site pages, responsive overflow and navigation |
| `e2e/chrome.spec.ts` | Testnet strip, old-link redirects, site menu closes on Escape and navigation |
| `e2e/theme.spec.ts` | Dark preference on first paint, light canvas |
| `e2e/home.spec.ts` | Home page: the hero quote, sections and reduced motion |
| `e2e/responsive.spec.ts` | Site and app pages at every size |
| `e2e/screens.spec.ts` | The app screens |
| `e2e/seo.spec.ts` | Titles, descriptions, canonical addresses, sitemap, redirects between our domains |

All Playwright runs use mock mode; none sends a testnet transaction.

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on every pull request.

| Job | Steps |
|---|---|
| `contracts` | Install Foundry, `forge install` forge-std and OpenZeppelin v5.7.0, `forge build --sizes`, `forge test -vv`, then `pnpm check:abi` in `web` |
| `web` | pnpm 10, Node 22 with pnpm cache, `pnpm install --frozen-lockfile`, `pnpm check` (lint and typecheck), `pnpm test:unit`, `pnpm build` with `NEXT_PUBLIC_MODE=mock` |

CI does not run Playwright.

### Local gate

`scripts/check.sh` mirrors CI: `forge build`, the full `forge test` and `pnpm check:abi`, then `pnpm check`, `pnpm test:unit` and a mock-mode `pnpm build`. It is heavy; run it once, in the foreground, right before pushing.

## Conventions

- Commits: one logical change each, a single conventional subject line (`type: short summary`), no body. PRs merge with merge commits.
- Filenames: PascalCase for components, camelCase for lib, hooks and server files.
- User-facing text never uses an em dash or an en dash as a dash. Rewrite the sentence by hand; never with a global replace. Repo docs and code comments are exempt.
- Never print or commit a private key; `.env` and `.env.*` (except `.env.example`) are git-ignored.
