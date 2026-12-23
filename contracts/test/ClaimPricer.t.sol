// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {ClaimPricer} from "../src/ClaimPricer.sol";
import {QuoteTypes} from "../src/QuoteTypes.sol";
import {FundRegistry} from "../src/FundRegistry.sol";

/// @dev The pricing table in the design, at exactly 90 days and before Earlyout's fee.
contract ClaimPricerTest is Base {
    uint256 constant POOL = 100_000e6;

    function _pool(uint256 deployed) internal pure returns (ClaimPricer.PoolState memory) {
        return ClaimPricer.PoolState(POOL, deployed, 0, POOL, 0, false, false);
    }

    function _quote(uint256 deployed, uint256 amount) internal view returns (QuoteTypes.Quote memory) {
        return pricer.quote(_pool(deployed), address(fundA), uint64(block.timestamp + 90 days), amount);
    }

    function _spread(QuoteTypes.Quote memory q) internal pure returns (uint256) {
        return uint256(q.baseBps) + q.utilBps + q.timeBps + q.creditBps + q.staleBps + q.protocolBps;
    }

    function test_paysOnTime() public view {
        QuoteTypes.Quote memory q = _quote(POOL * 40 / 100, 1e15);
        assertEq(_spread(q), 522);
        assertEq(q.expectedWait, 90 days);
    }

    function test_gatedAtOneThird() public {
        registry.setFill(address(fundA), 3333);
        QuoteTypes.Quote memory q = _quote(POOL * 40 / 100, 1e15);
        assertApproxEqAbs(_spread(q), 973, 1);
        assertApproxEqAbs(q.expectedWait, 270 days, 1 hours);
    }

    function test_tinySaleEmptyPool() public view {
        assertEq(_spread(_quote(0, 1e15)), 402);
    }

    function test_saleOf45PercentOfPool() public view {
        assertEq(_spread(_quote(0, 40e18)), 469);
    }

    function test_navFourDaysOld() public {
        vm.warp(block.timestamp + 96 hours - 1 hours); // Base reports a NAV one hour old
        QuoteTypes.Quote memory q = _quote(POOL * 40 / 100, 1e15);
        assertEq(q.staleBps, 40);
        assertEq(_spread(q), 562);
    }

    function test_usageIsCappedAtTheWholePool() public view {
        assertEq(_quote(POOL * 2, 1e18).utilBps, 300);
        assertEq(_quote(0, 1000e18).utilBps, 150);
        assertEq(pricer.quote(ClaimPricer.PoolState(0, 0, 0, 0, 0, false, false), address(fundA), uint64(block.timestamp + 1), 1e18).utilBps, 0);
    }

    /// Splitting a sale into 200 pieces saves at most 5 bps of its value.
    function test_splittingASaleGainsAlmostNothing() public view {
        uint256 units = 40e18;
        uint256 whole = _quote(0, units).payout;
        uint256 pieces;
        for (uint256 i; i < 200; ++i) {
            pieces += _quote(pieces, units / 200).payout;
        }
        assertLe(pieces > whole ? pieces - whole : 0, valueOf(units) * 5 / 10_000);
    }

    function test_navStampedSlightlyAheadCostsNothing() public {
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp) + 2 minutes, 0);
        assertEq(_quote(0, 1e18).staleBps, 0);
    }

    function test_pausedFundIsRefused() public {
        registry.setFill(address(fundA), 0);
        QuoteTypes.Quote memory q = _quote(0, 1e18);
        assertEq(uint8(q.verdict), uint8(QuoteTypes.Verdict.REFUSE));
        assertEq(q.reason, "Fund has paused payouts");
        assertEq(q.expectedWait, 90 days + 19 * 90 days, "priced as the smallest fill");
    }

    function test_gatedCapApplies() public {
        assertEq(_quote(0, 1e18).capacityLeft, CAP_A);
        registry.setFill(address(fundA), 5000);
        assertEq(_quote(0, 1e18).capacityLeft, CAP_A / 2);
        assertEq(_quote(0, 30e18).reason, "Over the fund cap");
    }

    function test_haircutIsTheCostOfTheExtraRounds() public {
        assertEq(pricer.haircut(address(fundA)), 0);
        registry.setFill(address(fundA), 3333);
        // 6.2% a year over two more quarters
        assertApproxEqAbs(pricer.haircut(address(fundA)), 0.0306e18, 0.0001e18);
        registry.setFill(address(fundA), 500);
        uint256 smallest = pricer.haircut(address(fundA));
        assertApproxEqAbs(smallest, 0.2905e18, 0.0001e18);
        registry.setFill(address(fundA), 0);
        assertEq(pricer.haircut(address(fundA)), smallest);
    }

    function test_afterGateNeverBelowRecoveryNorAboveValue() public {
        FundRegistry.Terms memory t = _terms("ACRED", 90 days, 1 days, 96 hours, CAP_A);
        t.rollPeriod = 3650 days; // the markdown reaches 100%
        registry.setTerms(address(fundA), t);
        registry.setFill(address(fundA), 500);
        assertEq(pricer.haircut(address(fundA)), 1e18);
        assertEq(pricer.afterGate(address(fundA), 100e6, 90e6), 36e6, "40% of cost");
        assertEq(pricer.afterGate(address(fundA), 20e6, 90e6), 20e6, "already carried below that");
    }

    function test_buyValueLeavesOutNavAge() public {
        uint64 due = uint64(block.timestamp + 30 days);
        uint256 fresh = pricer.buyValue(address(fundA), due, 1e18);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        assertEq(pricer.buyValue(address(fundA), due, 1e18), fresh);
        registry.setFill(address(fundA), 0);
        assertLt(pricer.buyValue(address(fundA), due, 1e18), fresh, "a paused fund does not divide by zero");
    }
}
