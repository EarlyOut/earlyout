// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {Vault} from "../src/Vault.sol";
import {QuoteTypes} from "../src/QuoteTypes.sol";
import {Vm} from "forge-std/Vm.sol";

contract VaultFeesTest is Base {
    address treasury = makeAddr("treasury");

    function _feesOn() internal {
        vault.setProtocolFee(50);
        vault.setPerformanceFee(1000);
        vault.setTreasury(treasury);
    }

    // ------------------------------------------------------------ settings

    function test_feesStartAtZero() public view {
        assertEq(vault.protocolBps(), 0);
        assertEq(vault.performanceBps(), 0);
        assertEq(vault.treasury(), address(this));
    }

    function test_setFeesWithinCaps() public {
        vault.setProtocolFee(200);
        vault.setPerformanceFee(3000);
        assertEq(vault.protocolBps(), 200);
        assertEq(vault.performanceBps(), 3000);
    }

    function test_feeCapsRevert() public {
        vm.expectRevert(abi.encodeWithSelector(Vault.FeeTooHigh.selector, uint16(201), uint16(200)));
        vault.setProtocolFee(201);
        vm.expectRevert(abi.encodeWithSelector(Vault.FeeTooHigh.selector, uint16(3001), uint16(3000)));
        vault.setPerformanceFee(3001);
    }

    function test_onlyOwnerSetsFees() public {
        vm.startPrank(stranger);
        vm.expectRevert();
        vault.setProtocolFee(50);
        vm.expectRevert();
        vault.setPerformanceFee(1000);
        vm.expectRevert();
        vault.setTreasury(stranger);
        vm.stopPrank();
    }

    function test_treasuryCannotBeZero() public {
        vm.expectRevert(abi.encodeWithSelector(Vault.BadTreasury.selector, address(0)));
        vault.setTreasury(address(0));
    }

    function test_treasuryCannotBeVault() public {
        vm.expectRevert(abi.encodeWithSelector(Vault.BadTreasury.selector, address(vault)));
        vault.setTreasury(address(vault));
    }

    // ------------------------------------------------------------ sale fee

    function _pos(uint256 id) internal view returns (uint256 cost, uint256 value0, uint256 target, uint256 grossTarget) {
        (, cost, value0, target,, grossTarget,,,,,,) = vault.positions(id);
    }

    function test_quoteShowsFifthTerm() public {
        _feesOn();
        uint256 id = depositA(10e18);
        QuoteTypes.Quote memory q = vault.quote(id, 10e18);
        uint256 value = valueOf(10e18);
        uint256 spread = uint256(q.baseBps) + q.utilBps + q.timeBps + q.creditBps + q.protocolBps;
        assertEq(q.protocolBps, 50);
        assertEq(q.saleFee, value * 50 / 10_000);
        assertEq(q.payout, value * (10_000 - spread) / 10_000);
    }

    function test_sellerPaysFeeOnTop() public {
        uint256 id = depositA(10e18);
        uint256 without = vault.quote(id, 10e18).payout;
        _feesOn();
        QuoteTypes.Quote memory q = vault.quote(id, 10e18);
        assertApproxEqAbs(without - q.payout, q.saleFee, 1, "the seller gets the fee less");
    }

    function test_sellPaysTreasuryAndBooksCost() public {
        _feesOn();
        uint256 id = depositA(10e18);
        QuoteTypes.Quote memory q = vault.quote(id, 10e18);
        vm.prank(holder);
        uint256 paid = vault.sell(id, 10e18, 0, holder);
        assertEq(paid, q.payout);
        assertEq(usdc.balanceOf(treasury), q.saleFee);
        (uint256 cost, uint256 value0, uint256 target, uint256 grossTarget) = _pos(id);
        assertEq(cost, q.payout + q.saleFee);
        assertEq(value0, q.payout + q.saleFee);
        assertEq(grossTarget, valueOf(10e18));
        assertEq(target, grossTarget - (grossTarget - cost) * 1000 / 10_000);
    }

    function test_sellDoesNotMoveSharePrice() public {
        _feesOn();
        uint256 before = vault.convertToAssets(1e6);
        sellA(10e18);
        assertApproxEqAbs(vault.convertToAssets(1e6), before, 1);
    }

    function test_noFeeEventWhenProtocolFeeZero() public {
        uint256 id = depositA(1e18);
        vm.recordLogs();
        vm.prank(holder);
        vault.sell(id, 1e18, 0, holder);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bytes32 topic = keccak256("SaleFeePaid(uint256,address,uint256)");
        for (uint256 i; i < logs.length; ++i) {
            assertTrue(logs[i].topics.length == 0 || logs[i].topics[0] != topic, "no fee event");
        }
        assertEq(usdc.balanceOf(vault.treasury()), 0);
    }

    function test_capCheckIncludesSaleFee() public {
        _feesOn();
        uint256 id = depositA(10e18);
        QuoteTypes.Quote memory q = vault.quote(id, 10e18);
        registry.setTerms(address(fundA), _terms("ACRED", 90 days, 1 days, 96 hours, q.payout + q.saleFee - 1));
        q = vault.quote(id, 10e18);
        assertEq(uint8(q.verdict), uint8(QuoteTypes.Verdict.REFUSE));
        assertEq(q.reason, "Over the fund cap");
    }

    function test_quoteRefusesWhenCashCoversPayoutButNotFee() public {
        _feesOn();
        uint256 id = depositA(10e18);
        // Leave less than the claim is worth, so usage is at its cap and the price stops moving with cash.
        vm.prank(lp);
        vault.withdraw(LP_DEPOSIT - valueOf(10e18), lp, lp);
        QuoteTypes.Quote memory q = vault.quote(id, 10e18);
        uint256 spare = vault.idleUsdc() - (q.payout + q.saleFee - 1);
        vm.prank(lp);
        vault.withdraw(spare, lp, lp);
        q = vault.quote(id, 10e18);
        assertEq(uint8(q.verdict), uint8(QuoteTypes.Verdict.REFUSE));
        assertEq(q.reason, "Vault short of USDC");
    }

    // ------------------------------------------------------------ performance fee

    function _settleAt(uint256 id) internal view returns (uint64 t) {
        (, t) = claims.meta(id);
    }

    function _toPayout(uint256 id, uint256 nav) internal {
        vm.warp(_settleAt(id));
        pushNav(address(fundA), nav, 8, uint64(block.timestamp), 0);
    }

    function test_settleAtFlatNavPaysTenPercentOfGain() public {
        _feesOn();
        (uint256 id,) = sellA(10e18);
        (uint256 cost,,,) = _pos(id);
        uint256 t0 = usdc.balanceOf(treasury);
        _toPayout(id, NAV_A);
        uint256 received = vault.settle(id);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, (received - cost) * 1000 / 10_000, 1);
    }

    function test_sharePriceHasNoJumpAtSettleWhenNavFlat() public {
        _feesOn();
        (uint256 id,) = sellA(10e18);
        _toPayout(id, NAV_A);
        uint256 before = vault.convertToAssets(1e6);
        vault.settle(id);
        assertApproxEqAbs(vault.convertToAssets(1e6), before, 1);
    }

    function test_settleWithNavUpSharesDrift9010() public {
        _feesOn();
        (uint256 id,) = sellA(10e18);
        (uint256 cost,, uint256 target, uint256 grossTarget) = _pos(id);
        _toPayout(id, NAV_A * 101 / 100);
        uint256 t0 = usdc.balanceOf(treasury);
        uint256 lpBefore = vault.totalAssets();
        uint256 received = vault.settle(id);
        uint256 fee = usdc.balanceOf(treasury) - t0;
        assertApproxEqAbs(fee, (received - cost) * 1000 / 10_000, 1);
        assertGt(received, grossTarget, "NAV rose");
        assertApproxEqAbs(vault.totalAssets() - lpBefore, (received - grossTarget) * 9000 / 10_000, 2);
        assertEq(target + (grossTarget - target), grossTarget);
    }

    function test_settleBelowCostChargesNoFee() public {
        _feesOn();
        (uint256 id,) = sellA(10e18);
        (uint256 cost,,,) = _pos(id);
        _toPayout(id, NAV_A * 80 / 100);
        uint256 t0 = usdc.balanceOf(treasury);
        uint256 received = vault.settle(id);
        assertLt(received, cost);
        assertEq(usdc.balanceOf(treasury), t0);
    }

    function test_impairedFundChargesNoPerformanceFee() public {
        _feesOn();
        (uint256 id,) = sellA(10e18);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 1);
        vault.markImpaired(address(fundA));
        _toPayout(id, NAV_A);
        uint256 t0 = usdc.balanceOf(treasury);
        vault.settle(id);
        assertTrue(vault.impaired(address(fundA)));
        assertEq(usdc.balanceOf(treasury), t0);
    }

    function test_rateChangeDoesNotTouchOpenPosition() public {
        _feesOn();
        (uint256 id,) = sellA(10e18);
        (uint256 cost,,,) = _pos(id);
        vault.setPerformanceFee(3000);
        _toPayout(id, NAV_A);
        uint256 t0 = usdc.balanceOf(treasury);
        uint256 received = vault.settle(id);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, (received - cost) * 1000 / 10_000, 1);
    }

    function test_mergedSalesBlendFeeRates() public {
        _feesOn();
        (uint256 id,) = sellA(5e18);
        vault.setPerformanceFee(2000);
        (uint256 id2,) = sellA(5e18);
        assertEq(id2, id, "same claim id within the window");
        (,, uint256 target, uint256 grossTarget) = _pos(id);
        _toPayout(id, NAV_A);
        uint256 t0 = usdc.balanceOf(treasury);
        vault.settle(id);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, grossTarget - target, 2);
    }

    function test_buyReducesGrossTargetProRata() public {
        _feesOn();
        (uint256 id,) = sellA(2e18);
        (,,, uint256 g0) = _pos(id);
        vm.warp(block.timestamp + 45 days);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        vm.prank(buyer);
        vault.buy(id, 1e18, type(uint256).max);
        (uint256 cost,,, uint256 g1) = _pos(id);
        assertApproxEqAbs(g1, g0 / 2, 1);
        _toPayout(id, NAV_A);
        uint256 t0 = usdc.balanceOf(treasury);
        uint256 received = vault.settle(id);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, vault.performanceFee(cost, received, 1000), 1);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, (received - cost) * 1000 / 10_000, 1);
    }
}
