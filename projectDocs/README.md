# Earlyout project documentation

Earlyout lets a holder of a tokenized fund that redeems on a schedule (for example Apollo's ACRED on Securitize) sell a pending redemption for USDC today. The redemption becomes an ERC-1155 claim, a USDC vault on Arc testnet buys it in the same transaction, and the vault collects from the issuer on the payout date. The price is the fund's Chainlink NAV minus a spread made of named terms (base, vault usage, waiting time, fund risk, price age, and Earlyout's fee), and every quote leads with a verdict: BUY, REFUSE or HALT. Liquidity providers deposit USDC into the vault and earn the spread. The ops wallet reads the Chainlink NAV feeds and the issuer status and writes them to a NavOracle on Arc, and every open claim is listed on a public Book read straight from Arc. Earlyout was built at ETHGlobal Mumbai in November 2026, where it won Arc's "Best DeFi / Onchain Finance App" prize. It runs on Arc testnet (chain 5042002) at https://earlyout.vercel.app; the Vault is `0x76220DFf1528834388A72cF6293C5791E562803b`.

**Code ahead of the live site (23 December 2026).** Payout gates, part payments, late claims and the new pricing are in this repository but not deployed. Pages 03, 04, 07 and 10 describe the new version and say so.

This folder is the reference for how the whole system works. The code is the source of truth: every address, parameter and function name here was taken from the code, the deployment files, the planning documents and Arc Studio record in this folder, or a read-only call to Arc testnet on 13 November 2026. Where an older document and the code disagree, these pages follow the code.

## Contents

| Page | What it covers |
|---|---|
| [01-overview.md](01-overview.md) | The problem, who uses Earlyout, a sale end to end, current status, what is real and what is a stand-in |
| [02-architecture.md](02-architecture.md) | Components, data flows and trust boundaries, with diagrams |
| [03-contracts.md](03-contracts.md) | Every contract: purpose, functions, events, errors, roles, invariants, deployed addresses and live configuration |
| [04-pricing.md](04-pricing.md) | The spread formula term by term, per-fund parameters, decimals, a worked example |
| [05-oracle.md](05-oracle.md) | Feeds, report encoding, NavOracle checks, the server NAV pusher, staleness and HALT rules |
| [07-web-app.md](07-web-app.md) | Routes, data layer, hooks, server reads, API endpoints, environment variables |
| [08-development.md](08-development.md) | Local setup, mock mode, contract and web checks, CI |
| [09-deployment-and-operations.md](09-deployment-and-operations.md) | Vercel, contract deployment, wallets and roles, keeper duties, monitoring, runbooks |
| [10-security.md](10-security.md) | Threat model, trust assumptions, review findings (fixed and open), mainnet checklist |
| [11-roadmap.md](11-roadmap.md) | The redesign in progress, the parked Buy feature, what mainnet needs |
| [glossary.md](glossary.md) | Terms and abbreviations |
| [ai-usage.md](ai-usage.md) | How AI was used, file by file |
| [spec.md](spec.md), [build-plan.md](build-plan.md) | The original build spec and phased plan, as written on 6 November |
| [demo-script.md](demo-script.md) | The demo video script |
| [studio/](studio) | Every prompt sent to Arc Studio and its outputs: review, security report, deploy scripts and transactions, extra funds |

## How to navigate

- New to the project: read 01, then 02.
- Changing contracts: 03 and 04, then 10 before you ship anything.
- Working on prices or the oracle: 04 and 05.
- Working on the web app: 07 and 08. The app has a mock mode that needs no chain.
- Running the live testnet deployment: 09.
- Planning what comes next: 11.

## Repository map

| Path | Contents |
|---|---|
| `contracts/` | Foundry project: `src/` (9 contracts, `QuoteTypes` and `IReceiver`), `test/` (180 tests), `script/` (`Deploy`, `DeployVault`, `DeployGates`), `deployments/*.json` |
| `web/` | Next.js 16 app (site, app screens, API routes), the Book and Arc log reads (`src/server/book.ts`, `logs.ts`, `sales.ts`, `holdings.ts`), the NAV pusher (`src/server/nav.ts`), Playwright and unit tests |
| `scripts/check.sh` | Local CI gate (contracts build and test, web lint, typecheck and build) |
| `studio-app/` | The small app Arc Studio built against the deployed contracts |
| `projectDocs/` | This reference, plus the original spec and build plan, the demo script, the AI usage record and the Arc Studio prompts and outputs (`studio/`) |
| `docs/` | Local notes, plans and drafts. Git-ignored, never committed |
| `README.md` | The submission README, with sponsor sections and proofs |
