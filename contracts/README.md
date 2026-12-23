# Earlyout contracts

Foundry project. Drafted with Claude Code, then tested, security-reviewed, fixed and deployed in Arc Studio (prompts and the review report are in `../projectDocs/studio/`), pulled here with `arc-studio pull`.

```bash
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.7.0 --no-git
forge test
```

Deploy to Arc testnet (the deployer needs test USDC, which is also gas):

```bash
NEW_OWNER=0x... DEMO_HOLDER=0x... EXPOSURE_CAP_USDC=20 VAULT_SEED_USDC=5 ISSUER_FUND_USDC=10 \
forge script script/Deploy.s.sol --rpc-url arc_testnet --broadcast --private-key $DEPLOYER_PRIVATE_KEY
```

To move the live testnet deployment to this version, use `script/DeployGates.s.sol`. It has not been run yet; the steps are in `../projectDocs/09-deployment-and-operations.md`.

Addresses are written to `deployments/arc-testnet.json`; `pnpm sync-addresses` in `../web` copies them into the app's env.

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
| Vault | ERC-4626 over USDC: quote, quoteFund, sell, buy, settle, markOverdue, writeOff, markImpaired, clearImpaired |
