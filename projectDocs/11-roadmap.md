# 11. Roadmap

## Shipped since the hackathon

| When | What |
|---|---|
| 13 November 2026 (on `main` since 20 November) | The redesigned site and sidebar app, with My sales, Positions, Buy a claim and API screens |
| 20 November 2026 | Claim value accrues to the payout date (the High finding's fix), Circle Wallets, and the USYC sleeve, which is empty until Circle allowlists it |
| 4 December 2026 | Every user action stays on Arc; the cross-chain payout router was retired. New type and layout |
| 15 December 2026 | Sale and performance fees. The Book moved from Arkiv to Arc logs, and the Chainlink CRE workflow was removed |
| 23 December 2026 | Redemption gates, part payments, late claims, risk-based pricing, and new contracts for them |

## Other planned or open work

| Item | Source |
|---|---|
| Calibrate the pricing terms on real fund history | [10-security.md](10-security.md) |
| Move NAV delivery from the ops wallet to a decentralised oracle forwarder | [05-oracle.md](05-oracle.md) |
| A keeper that settles claims at maturity | README "Honest limits" |
| Alerts for stale prices, due claims and low balances | [09-deployment-and-operations.md](09-deployment-and-operations.md#monitoring) |
| Settle the two claims left in older vaults, due in February 2027 | [09-deployment-and-operations.md](09-deployment-and-operations.md#claims-in-older-vaults) |
| Deploy the next vault, which closes two gaps in the live one, after its last ACRED claim pays on 24 March 2027 | [03-contracts.md](03-contracts.md#changes-in-the-source-not-deployed-yet) |
| Circle's allowlisting of the USYC sleeve | [03-contracts.md](03-contracts.md#usycsleeve) |
| Platform API keys and sign-in | Not started |
| Permission to use issuer logos | [10-security.md](10-security.md#before-mainnet) |

## Mainnet requirements

The full checklist is in [10-security.md](10-security.md#before-mainnet). In short: get an independent audit, replace the stand-in issuer, fund tokens and status API with real ones, move NAV delivery from the ops wallet to a decentralised oracle forwarder, put ownership behind a multisig and timelock, automate settlement and alerting, and remove the testnet demo routes. The contracts and deploy script are chain-agnostic; a mainnet deployment is the same script against a different RPC once those are done.
