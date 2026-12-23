// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {IssuerStub} from "../src/IssuerStub.sol";
import {FundRegistry} from "../src/FundRegistry.sol";

/// @dev A fund that pays a claim in rounds, seen from the issuer and the wrapper.
contract RoundsTest is Base {
    function _collect(uint256 id) internal returns (uint256 usdcIn) {
        toPayout(id, NAV_A);
        usdcIn = wrapper.collect(id);
    }

    function _redeem(address who, uint256 id) internal returns (uint256 paid, uint256 newId, uint256 rolled) {
        uint256 bal = claims.balanceOf(who, id);
        vm.prank(who);
        (paid, newId, rolled) = wrapper.redeem(id, bal);
    }

    function test_threeRoundsThenInFull() public {
        gate(address(fundA), 3333);
        uint256 id = depositA(9e18);
        uint256 left = 9e18;
        uint256 total;
        for (uint256 i; i < 3; ++i) {
            uint64 due = dueOf(id);
            total += _collect(id);
            (uint256 paid, uint256 next, uint256 rolled) = _redeem(holder, id);
            assertEq(paid, valueOf(left * 3333 / 10_000));
            left -= left * 3333 / 10_000;
            assertEq(rolled, left);
            assertEq(claims.balanceOf(holder, next), left);
            assertEq(dueOf(next), due + 90 days);
            id = next;
        }
        gate(address(fundA), 10_000);
        total += _collect(id);
        (, uint256 none, uint256 zero) = _redeem(holder, id);
        assertEq(none, 0);
        assertEq(zero, 0);
        assertEq(usdc.balanceOf(holder), total, "everything collected was paid out");
        assertApproxEqAbs(total, valueOf(9e18), 4);
        assertEq(usdc.balanceOf(address(wrapper)), 0);
    }

    function test_partPaymentReportsTheGate() public {
        gate(address(fundA), 3333);
        uint256 id = depositA(1e18);
        assertEq(registry.getTerms(address(fundA)).fillBps, 10_000);
        _collect(id);
        assertEq(registry.getTerms(address(fundA)).fillBps, 3333);
    }

    /// A share too small to roll is paid with the rest, and says nothing about the gate.
    function test_dustIsPaidInFullAndNotReported() public {
        gate(address(fundA), 5000);
        uint256 id = depositA(1e13); // worth 0.011 USDC, so half of it is dust
        assertEq(_collect(id), valueOf(1e13));
        (,, uint256 rolled) = _redeem(holder, id);
        assertEq(rolled, 0);
        assertEq(registry.getTerms(address(fundA)).fillBps, 10_000);
    }

    function test_roundThatPaysNothingIsNotASettlement() public {
        gate(address(fundA), 0);
        uint256 id = depositA(1e18);
        toPayout(id, NAV_A);
        assertFalse(wrapper.canCollect(id));
        vm.expectRevert(abi.encodeWithSelector(IssuerStub.PayoutsPaused.selector, address(fundA)));
        wrapper.collect(id);
        gate(address(fundA), 10_000);
        assertTrue(wrapper.canCollect(id));
        wrapper.collect(id);
    }

    function test_lateCollectionSkipsRoundsAlreadyPast() public {
        gate(address(fundA), 5000);
        uint256 id = depositA(1e18);
        uint64 due = dueOf(id);
        vm.warp(due + 200 days);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        wrapper.collect(id);
        (, uint256 next,) = _redeem(holder, id);
        assertEq(dueOf(next), due + 270 days);
        assertGt(dueOf(next), block.timestamp);
    }

    /// Two holders share a claim. One redeems each round on time, the other only
    /// after the next round was collected. Both end with the same money.
    function test_lateRedeemerKeepsTheirShare() public {
        gate(address(fundA), 5000);
        uint256 id = depositA(4e18);
        vm.prank(holder);
        claims.safeTransferFrom(holder, buyer, id, 2e18, "");
        uint256 buyerBefore = usdc.balanceOf(buyer);

        _collect(id);
        (, uint256 next,) = _redeem(holder, id);
        assertEq(wrapper.unmintedRolled(next), 1e18, "the buyer's half has not been taken");

        gate(address(fundA), 10_000);
        _collect(next);
        _redeem(holder, next);
        _redeem(buyer, id);
        _redeem(buyer, next);
        assertEq(usdc.balanceOf(holder), usdc.balanceOf(buyer) - buyerBefore);
        assertApproxEqAbs(usdc.balanceOf(holder), valueOf(2e18), 2);
        assertEq(wrapper.unmintedRolled(next), 0);
    }

    /// A rolled claim lands on the same payout date as a fresh one: one claim id, one price.
    function test_rolledPartJoinsAFreshClaimOnTheSameDate() public {
        gate(address(fundA), 5000);
        uint256 id = depositA(2e18);
        toPayout(id, NAV_A);
        wrapper.collect(id);
        uint256 fresh = depositA(3e18); // pays exactly one period after the first
        (, uint256 next, uint256 rolled) = _redeem(holder, id);
        assertEq(next, fresh);
        assertEq(claims.balanceOf(holder, fresh), 3e18 + rolled);
        gate(address(fundA), 10_000);
        assertEq(_collect(fresh), valueOf(4e18));
    }

    function test_canSettleNeedsTheCash() public {
        uint256 id = depositA(1e18);
        assertFalse(wrapper.canCollect(id), "not due");
        toPayout(id, NAV_A);
        assertTrue(wrapper.canCollect(id));
        uint256 bal = usdc.balanceOf(address(issuer));
        vm.prank(address(issuer));
        usdc.transfer(stranger, bal);
        assertFalse(wrapper.canCollect(id));
        assertFalse(wrapper.canCollect(42), "unknown claim");
    }

    function test_onlyOwnerGates() public {
        vm.prank(stranger);
        vm.expectRevert();
        issuer.setFill(address(fundA), 1);
        vm.expectRevert(abi.encodeWithSelector(IssuerStub.BadFill.selector, uint16(10_001)));
        issuer.setFill(address(fundA), 10_001);
    }

    /// Without the wrapper as reporter a part payment cannot be collected at all,
    /// rather than being collected with the price left unaware of the gate.
    function test_missingReporterFailsLoudly() public {
        registry.setReporter(address(0));
        gate(address(fundA), 5000);
        uint256 id = depositA(1e18);
        toPayout(id, NAV_A);
        vm.expectRevert(FundRegistry.OnlyReporter.selector);
        wrapper.collect(id);
        registry.setReporter(address(wrapper));
        wrapper.collect(id);
    }
}
