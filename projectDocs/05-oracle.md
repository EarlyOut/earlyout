# 05. Oracle

Every price and every HALT in Earlyout comes from one record per fund in `NavOracle`: NAV, timestamp, issuer status. One writer produces that record today:

| Writer | Code | Signs as | When |
|---|---|---|---|
| Server NAV pusher | `web/src/server/nav.ts`, `/api/nav/push` | The ops wallet, which is NavOracle's forwarder | Daily by Vercel cron, and on demand from the Oracle and risk screen |

The prices come from Chainlink NAV feeds on Ethereum mainnet. The issuer status comes from `/api/issuer-status`. NAV delivery is centralised: the ops wallet is the only address that can write. Moving it to a decentralised oracle forwarder is on the roadmap ([11-roadmap.md](11-roadmap.md)).

## Feeds (Ethereum mainnet)

| Fund | Chainlink feed | Decimals |
|---|---|---|
| ACRED, ACREDd | `0x35DDfB90011E686CCf837a6819562705076207EB` | 8 |
| JAAA | `0x3BbccB2301759D2e4A5692bA72DAb4b75dC43B1a` | 6 |
| JTRSY | `0x0C2e4Df738e99e8db80012f5bb2a303f3f48Ca74` | 6 |
| USTB | `0x289B5036cd942e619E1Ee48670F98d214E745AAC` | 6 |
| USCC | `0xAfFd8F5578E8590665de561bdE9E7BAdb99300d9` | 6 |
| USTBL | `0x477e363c51Ab0C4D13B22CD6B57D56d4a3Cb7Abe` | 6 |
| SAFO | `0xC1E5FA6d48ba11cA163b03f2aBf843471eB7B2fB` | 6 |
| CASH+ | `0x66C0dB1A21047f0c156d2F39b33B1A47E9fE4583` | 18 |
| Treasury+ | `0x0c829741d2D2e2536FA1D59E283c8771516fE0cd` | 18 |

The same list, with issuer names, is `CATALOG` in `web/src/lib/glossary.ts`.

## Report encoding

```solidity
report = abi.encode(address fund, uint256 nav, uint8 navDecimals, uint64 updatedAt, uint8 status)
```

| Field | Meaning |
|---|---|
| `fund` | The fund token address on Arc |
| `nav` | The feed's `answer`, in the feed's own decimals |
| `navDecimals` | The feed's decimals (6, 8 or 18 for the current feeds); at most 36 |
| `updatedAt` | The feed's `updatedAt` (unix seconds), not the time of the write |
| `status` | 0 OK, 1 FAILED |

`onReport` also takes a `metadata` argument. It is only read when workflow pinning is on (see below). The server pusher sends empty metadata (`0x`).

## NavOracle checks

`onReport` runs these in order and reverts on the first failure:

| # | Check | Error |
|---|---|---|
| 1 | `msg.sender == forwarder` | `InvalidSender(sender)` |
| 2 | If `expectedWorkflowOwner` or `expectedWorkflowId` is set: metadata is at least 62 bytes, `metadata[0:32]` equals the expected id, `metadata[42:62]` equals the expected owner | `BadMetadata`, `InvalidWorkflowId`, `InvalidWorkflowOwner` |
| 3 | `status` is 0 or 1 | `BadStatus` |
| 4 | `navDecimals <= 36` | `BadDecimals` |
| 5 | `updatedAt >= stored updatedAt` (equal is accepted, so a status change can land between NAV updates) | `StaleReport` |
| 6 | `updatedAt <= block.timestamp + MAX_FUTURE_DRIFT` (5 minutes) | `FutureReport` |

Then NAV is normalised to 18 decimals (`nav × 10^(18 − d)` or `nav / 10^(d − 18)`), stored with `updatedAt` and `status`, and `NavUpdated(fund, nav, updatedAt, status)` is emitted.

Why each rule exists:

- **Forwarder only.** One address may write.
- **Workflow pinning** (review fix M3). A shared forwarder used by many senders cannot say whose report it is, so the contract can also pin reports to an expected workflow owner and id read from the metadata. Pinning is off (both values zero) and unused today, because the ops wallet is the forwarder and sends no metadata.
- **Older reports rejected.** A delayed report cannot roll the NAV back.
- **Future-dated reports rejected** (review fix M2). A report stamped far ahead (for example milliseconds sent as seconds) would otherwise become the stored lower bound and block every later correction.

## How the vault uses the record

- `nav == 0` or older than the fund's `maxAge` (96 hours for every fund today): HALT "NAV is stale".
- `status == FAILED`: HALT "Issuer reports failure", and `markImpaired(fund)` becomes callable.
- `updatedAt` may sit up to 5 minutes ahead of `block.timestamp`; the vault never subtracts blindly.
- `IssuerStub.settle` refuses to pay on a missing, stale or FAILED NAV, so a settlement can be retried once a fresh report lands (review fix M4).

## The server NAV pusher

`web/src/server/nav.ts`, exposed as `GET` or `POST /api/nav/push`.

1. Refuses unless authorised: `Authorization: Bearer <CRON_SECRET>` (Vercel cron) or `x-demo-token: <DEMO_TOKEN>` (the Push NAV button on `/status?operator`). Both compare in constant time and fail closed when unset. In mock mode it returns `{"mode":"mock","results":[]}`.
2. Refuses if the ops wallet's native balance is below 0.2 USDC (`PUSH_FLOOR`). The test-token route stops at 3 USDC, so visitors cannot use up what the price updates need.
3. Reads `IssuerStub.failed()` for the status.
4. Checks that `NavOracle.forwarder()` is the ops wallet; otherwise it throws.
5. For each `fund:feed` pair in `FUND_FEEDS`, one after another, reads `latestRoundData`, `decimals` and `description` on mainnet (`ETH_RPC`, default `https://ethereum-rpc.publicnode.com`, latest block) and the report NavOracle holds. If nothing changed it sends nothing. Otherwise it encodes the report and calls `onReport("0x", report)`, waiting for the receipt. If the feed is older than what the oracle holds, a changed issuer status goes out with the stored price.
6. One fund failing does not stop the rest. If any failed, the answer is a 502 that still lists every fund's result.

Response:

```json
{
  "mode": "chain",
  "results": [
    { "fund": "0x…", "result": "updated", "feed": "<feed description>", "nav": "1112612770000000000000", "decimals": 18, "updatedAt": 1794526535, "status": "OK", "hash": "0x…" }
  ]
}
```

`result` is `updated`, `unchanged` (no `hash`) or `failed` (with an `error` in place of the price fields).

It covers whichever funds `FUND_FEEDS` lists. NavOracle's logs show all ten funds written every day from 7 November to 23 December 2026, at about 00:27 UTC.

## The issuer status API

`GET /api/issuer-status?fund=0x…` returns

```json
{ "status": "OK", "fund": "0x…", "source": "IssuerStub on Arc testnet", "at": "2026-11-13T00:00:00.000Z" }
```

It reflects `IssuerStub.failed()` (cached 5 seconds, last good value for up to 5 minutes if Arc rate-limits). The `fund` parameter is echoed; one status covers every fund because there is one stand-in issuer. `POST {"failed": true|false}` with `x-demo-token` flips the stub (owner call from the ops wallet). Flipping the stub does not change the oracle by itself: the new status reaches NavOracle on the next NAV push.

## Known weaknesses

- The ops wallet is the forwarder, so it can write any NAV or status, including a same-timestamp report that overwrites a status (equal `updatedAt` is accepted).
- If the ops wallet stops pushing, every fund's NAV ages and the vault halts it after `maxAge`. That is the safe failure, but it stops trading. The same happens when a feed itself is quiet for more than 96 hours, for example over a long holiday: `maxAge` counts from the feed's own timestamp. See [the runbook](09-deployment-and-operations.md#a-feed-is-quiet-over-a-holiday).
- If the forwarder is ever moved to a shared forwarder, call `setExpectedWorkflowOwner` (and ideally `setExpectedWorkflowId`) first.
