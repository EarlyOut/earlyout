// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {FundRegistry} from "./FundRegistry.sol";
import {NavOracle} from "./NavOracle.sol";
import {QuoteTypes} from "./QuoteTypes.sol";

/// @notice Works out what a claim is worth to the vault: the price it pays, the
///         price it sells at, and how far a gate marks its claims down. Views
///         only, so the owner can replace it without moving the vault's money.
/// @dev Every term is built on the expected wait: the time to the payout date
///      plus the extra rounds a gated fund is expected to need. If a round pays
///      a share f of what is owed, the average unit waits (1/f - 1) more rounds.
contract ClaimPricer is QuoteTypes {
    /// @notice What the pricer needs to know about the vault for one quote.
    struct PoolState {
        uint256 assets; // totalAssets (6dp)
        uint256 deployed; // USDC in claims, at cost (6dp)
        uint256 fundCost; // of which in this fund (6dp)
        uint256 cash; // USDC the vault can pay out now (6dp)
        uint16 protocolBps;
        bool impaired;
        bool late; // the fund has not paid one of the vault's claims on time
    }

    uint256 private constant BPS = 10_000;
    uint256 private constant WAD = 1e18;
    uint256 private constant YEAR = 365 days;

    FundRegistry public immutable registry;
    NavOracle public immutable oracle;

    constructor(FundRegistry registry_, NavOracle oracle_) {
        registry = registry_;
        oracle = oracle_;
    }

    // ---------------------------------------------------------------- vault buys

    /// @notice The vault's price for `amount` of a claim paying out at `settleAt`.
    function quote(PoolState calldata pool, address fund, uint64 settleAt, uint256 amount)
        external
        view
        returns (Quote memory q)
    {
        FundRegistry.Terms memory t = registry.getTerms(fund);
        uint8 status;
        (q.nav, q.navUpdatedAt, status) = oracle.getNav(fund);
        uint256 value = amount * q.nav / 1e30;
        uint256 secs = settleAt > block.timestamp ? settleAt - block.timestamp : 0;
        // updatedAt may sit slightly ahead of block.timestamp (oracle clock-skew allowance), so never subtract blindly
        uint256 age = block.timestamp > q.navUpdatedAt ? block.timestamp - q.navUpdatedAt : 0;

        q.expectedWait = uint64(secs + _extraWait(t));
        q.baseBps = registry.baseBps();
        q.utilBps = _usageBps(pool.assets, pool.deployed, value);
        q.timeBps = _timeBps(t, q.expectedWait);
        q.creditBps = _toBps(Math.mulDiv(uint256(t.creditBps) * q.expectedWait, WAD, YEAR));
        q.staleBps = _toBps(Math.mulDiv(uint256(t.staleBpsPerDay) * age, WAD, 1 days));
        q.protocolBps = pool.protocolBps;

        uint256 spread =
            uint256(q.baseBps) + q.utilBps + q.timeBps + q.creditBps + q.staleBps + q.protocolBps;
        if (spread < BPS) {
            q.payout = value * (BPS - spread) / BPS;
            q.saleFee = value * q.protocolBps / BPS;
        }
        uint256 cap = t.fillBps < BPS ? t.gatedCapUsdc : t.exposureCapUsdc;
        q.capacityLeft = cap > pool.fundCost ? cap - pool.fundCost : 0;

        (q.verdict, q.reason) = _verdict(q, t, pool, status, age, secs, amount, spread);
    }

    function _verdict(
        Quote memory q,
        FundRegistry.Terms memory t,
        PoolState calldata pool,
        uint8 status,
        uint256 age,
        uint256 secs,
        uint256 amount,
        uint256 spread
    ) private view returns (Verdict, string memory) {
        if (status == oracle.STATUS_FAILED()) return (Verdict.HALT, "Issuer reports failure");
        if (q.nav == 0 || age > t.maxAge) return (Verdict.HALT, "NAV is stale");
        if (pool.impaired) return (Verdict.HALT, "Fund is impaired");
        if (!t.listed) return (Verdict.REFUSE, "Fund not listed");
        if (t.fillBps == 0) return (Verdict.REFUSE, "Fund has paused payouts");
        if (pool.late) return (Verdict.REFUSE, "Fund is late to pay");
        if (amount == 0) return (Verdict.REFUSE, "Amount is zero");
        if (q.payout == 0 && spread < BPS) return (Verdict.REFUSE, "Amount too small");
        if (secs == 0) return (Verdict.REFUSE, "Claim is already due");
        if (spread >= BPS) return (Verdict.REFUSE, "Spread too wide");
        uint256 paid = q.payout + q.saleFee;
        if (paid > q.capacityLeft) return (Verdict.REFUSE, "Over the fund cap");
        if (pool.cash < paid) return (Verdict.REFUSE, "Vault short of USDC");
        return (Verdict.BUY, "");
    }

    /// @notice When a redemption filed now would first pay, derived the way
    ///         IssuerStub derives it.
    function payoutDate(address fund) external view returns (uint64) {
        FundRegistry.Terms memory t = registry.getTerms(fund);
        uint256 raw = block.timestamp + t.settlementDelay;
        return uint64(t.window == 0 ? raw : ((raw + t.window - 1) / t.window) * t.window);
    }

    // ---------------------------------------------------------------- vault sells

    /// @notice What `amount` of a claim is worth to someone taking over the wait:
    ///         NAV minus the time and credit terms. NAV age is left out, since
    ///         here it would be a discount paid by liquidity providers.
    function buyValue(address fund, uint64 settleAt, uint256 amount) external view returns (uint256) {
        FundRegistry.Terms memory t = registry.getTerms(fund);
        (uint256 nav,,) = oracle.getNav(fund);
        uint256 wait = (settleAt > block.timestamp ? settleAt - block.timestamp : 0) + _extraWait(t);
        uint256 spread = uint256(_timeBps(t, wait)) + _toBps(Math.mulDiv(uint256(t.creditBps) * wait, WAD, YEAR));
        return spread >= BPS ? 0 : amount * nav / 1e30 * (BPS - spread) / BPS;
    }

    // ---------------------------------------------------------------- marking claims down

    /// @notice How far a gate marks the fund's unpaid claims down (1e18 = all of
    ///         it): the cost of the extra rounds. Zero when payouts are in full.
    function haircut(address fund) external view returns (uint256) {
        FundRegistry.Terms memory t = registry.getTerms(fund);
        return _discount(t, _extraWait(t));
    }

    /// @notice Carried value less the gate's markdown, but never below what the
    ///         same claims would be worth if the fund were impaired.
    function afterGate(address fund, uint256 value, uint256 cost) external view returns (uint256) {
        FundRegistry.Terms memory t = registry.getTerms(fund);
        uint256 cut = _discount(t, _extraWait(t));
        if (cut == 0) return value;
        return Math.max(value * (WAD - cut) / WAD, Math.min(value, cost * t.recoveryBps / BPS));
    }

    /// @notice What claims that cost `cost` are carried at once the fund is not expected to pay in full.
    function recoveryValue(address fund, uint256 cost) external view returns (uint256) {
        return cost * registry.getTerms(fund).recoveryBps / BPS;
    }

    /// @notice What units worth `value` that cost `cost` are carried at once their
    ///         claim is late: at most cost in stage 1, and recovery value after that.
    function lateValue(address fund, uint256 value, uint256 cost, uint8 stage) external view returns (uint256) {
        if (stage == 0) return value;
        return Math.min(value, stage == 1 ? cost : cost * registry.getTerms(fund).recoveryBps / BPS);
    }

    /// @notice What a claim bought for `paid` is carried at. A price set during a
    ///         gate already paid for the longer wait, so booking above cost cancels
    ///         the gate's markdown and a sale never moves the share price.
    function bookValue(address fund, uint256 paid, uint256 target) external view returns (uint256) {
        FundRegistry.Terms memory t = registry.getTerms(fund);
        uint256 kept = WAD - _discount(t, _extraWait(t));
        return kept == 0 ? target : Math.min(paid * WAD / kept, target);
    }

    /// @notice `value` due at `settleAt`, less the cost of waiting until then.
    function valueUntil(address fund, uint256 value, uint256 settleAt) external view returns (uint256) {
        if (settleAt <= block.timestamp) return value;
        return value * (WAD - _discount(registry.getTerms(fund), settleAt - block.timestamp)) / WAD;
    }

    function _discount(FundRegistry.Terms memory t, uint256 secs) private view returns (uint256) {
        uint256 yearly = uint256(registry.moneyBps()) + t.creditBps;
        return Math.min(WAD, Math.mulDiv(yearly * secs, WAD, YEAR * BPS));
    }

    // ---------------------------------------------------------------- terms

    /// @dev Extra seconds the average unit waits because rounds pay in part. A
    ///      fund that has paused payouts is treated as paying the smallest share
    ///      the registry accepts.
    function _extraWait(FundRegistry.Terms memory t) private view returns (uint256) {
        uint256 fill = t.fillBps == 0 ? registry.MIN_FILL_BPS() : t.fillBps;
        return (BPS - fill) * t.rollPeriod / fill;
    }

    /// @dev Pool usage averaged over before and after the sale, so size is
    ///      charged for and splitting a sale gains next to nothing.
    function _usageBps(uint256 assets, uint256 deployed, uint256 value) private view returns (uint16) {
        if (assets == 0) return 0;
        uint256 both = Math.min(deployed, assets) + Math.min(deployed + value, assets);
        return _toBps(Math.mulDiv(uint256(registry.utilSlopeBps()) * both, WAD, 2 * assets));
    }

    /// @dev Cost of money for the wait, plus how far NAV can move in it.
    function _timeBps(FundRegistry.Terms memory t, uint256 wait) private view returns (uint16) {
        uint256 money = Math.mulDiv(uint256(registry.moneyBps()) * wait, WAD, YEAR);
        return _toBps(money + uint256(t.volBps) * Math.sqrt(Math.mulDiv(wait, WAD * WAD, YEAR)));
    }

    /// @dev Bps held at 1e18, rounded to the nearest whole one.
    function _toBps(uint256 x) private pure returns (uint16) {
        uint256 r = (x + WAD / 2) / WAD;
        return r > type(uint16).max ? type(uint16).max : uint16(r);
    }
}
