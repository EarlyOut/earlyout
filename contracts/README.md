# Earlyout contracts

Foundry project. Drafted with Claude Code, then tested, security-reviewed, fixed and deployed in Arc Studio (prompts and the review report are in `../projectDocs/studio/`), pulled here with `arc-studio pull`.

```bash
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.7.0 --no-git
forge test
```

Deploy a new set to Arc testnet (the deployer needs test USDC, which is also gas):

```bash
NEW_OWNER=0x... DEMO_HOLDER=0x... EXPOSURE_CAP_USDC=20 VAULT_SEED_USDC=0 ISSUER_FUND_USDC=0 \
forge script script/Deploy.s.sol --rpc-url arc_testnet --broadcast --private-key $DEPLOYER_PRIVATE_KEY
```

Keep both amounts at 0: forge cannot simulate Arc's USDC. Fund the new IssuerStub and deposit into the new Vault after the script. The script refuses to run while `deployments/arc-testnet.json` exists, because that file is the only record of the live contracts and of older vaults that still hold claims. Rename it first if you really mean to start over.

Replace only the live Vault, with the owner's key:

```bash
forge script script/DeployVault.s.sol --rpc-url arc_testnet --sender <owner>   # dry run, sends and writes nothing
forge script script/DeployVault.s.sol --rpc-url arc_testnet --broadcast --private-key $OWNER_PRIVATE_KEY
```

It stops until the old vault has no open claims and the USYC sleeve is empty. It writes `deployments/arc-testnet.next.json`, with the replaced vault under the next free `VaultV<n>` key. Check the file, move it over `arc-testnet.json`, then deposit into the new vault.

The live testnet deployment was moved to this version on 23 December 2026 with `script/DeployGates.s.sol`; the steps are in `../projectDocs/09-deployment-and-operations.md`.

Addresses live in `deployments/arc-testnet.json`; `pnpm sync-addresses` in `../web` copies them into the app's env.

| Contract | Job |
|---|---|
| FundToken | Stand-in fund share, allowlisted transfers |
| FundRegistry | Listed funds, pricing terms and the share each fund is expected to pay per round, max 10 |
| NavOracle | NAV, timestamp and issuer status, written by the ops wallet from Chainlink feeds; optional sender pinning |
| IssuerStub | Stand-in issuer: queues redemptions, pays NAV after the delay in full or in parts, can be set to failed |
| ClaimToken | ERC-1155 claims, one id per fund and payout date |
| ClaimWrapper | deposit, depositAndSell, collect, redeem; moves an unpaid part to the next payout date |
| ClaimPricer | The price formula, buyer value and markdowns; replaceable by the owner |
| UsycSleeve | Holds the vault's idle USDC as USYC |
| Vault | ERC-4626 over USDC: quote, quoteFund, sell, buy, settle, markOverdue, writeOff, markImpaired, clearImpaired, writeOffFund |
