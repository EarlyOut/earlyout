// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {Vault} from "../src/Vault.sol";
import {ClaimPricer} from "../src/ClaimPricer.sol";
import {QuoteTypes} from "../src/QuoteTypes.sol";
import {MockUSDC} from "./mocks/MockUSDC.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";

/// @dev Joins the pool, buys a claim, and leaves the pool from inside the claim's transfer.
contract LeavesWhileBuying is ERC1155Holder {
    Vault private _vault;
    bool private _early;

    constructor(Vault vault_, MockUSDC usdc) {
        _vault = vault_;
        usdc.approve(address(vault_), type(uint256).max);
    }

    function run(uint256 id, uint256 amount, uint256 assets, bool early) external {
        _vault.deposit(assets, address(this));
        _early = early;
        _vault.buy(id, amount, type(uint256).max);
        if (!early) _leave();
    }

    function _leave() private {
        _vault.redeem(_vault.balanceOf(address(this)), address(this), address(this));
    }

    function onERC1155Received(address a, address b, uint256 c, uint256 d, bytes memory e) public override returns (bytes4) {
        if (_early) _leave();
        return super.onERC1155Received(a, b, c, d, e);
    }
}

/// @dev Funds that pay in rounds, pay late, or not at all, seen from the vault.
contract VaultGatesTest is Base {
    address treasury = makeAddr("treasury");

    function setUp() public override {
        super.setUp();
        vault.setProtocolFee(50);
        vault.setPerformanceFee(1000);
        vault.setTreasury(treasury);
    }

    struct Pos {
        uint256 amount;
        uint256 cost;
        uint256 value0;
        uint256 target;
        uint256 rate;
        uint256 grossTarget;
        uint64 t0;
        uint64 settleAt;
        bool folded;
        uint16 feeShareBps;
        uint8 lateStage;
        uint64 markedAt;
    }

    function _pos(uint256 id) internal view returns (Pos memory p) {
        (bool ok, bytes memory data) = address(vault).staticcall(abi.encodeCall(vault.positions, (id)));
        require(ok);
        p = abi.decode(data, (Pos));
    }

    function _next(uint256 id) internal view returns (uint256) {
        return claims.claimId(wrapper.claimFund(id), wrapper.collected(id).nextSettleAt);
    }

    function _overdue(uint256 id) internal {
        vm.warp(dueOf(id) + 3 days + 1);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
    }

    // ------------------------------------------------------------ rounds

    function test_partPaymentReachesThePool() public {
        gate(address(fundA), 3333);
        (uint256 id,) = sellA(9e18);
        uint256 cost = _pos(id).cost;
        uint256 idle = vault.idleUsdc();
        toPayout(id, NAV_A);
        uint256 received = vault.settle(id);

        uint256 paidUnits = 9e18 * uint256(3333) / 10_000;
        assertEq(received, valueOf(paidUnits));
        uint256 id2 = _next(id);
        Pos memory p = _pos(id2);
        assertEq(p.amount, 9e18 - paidUnits);
        assertEq(claims.balanceOf(address(vault), id2), p.amount);
        assertApproxEqAbs(p.cost, cost * 6667 / 10_000, 1);
        assertEq(vault.fundCost(address(fundA)), p.cost);
        assertEq(vault.deployedUsdc(), p.cost);
        assertEq(_pos(id).amount, 0);
        uint256 fee = (received - (cost - p.cost)) / 10;
        assertApproxEqAbs(vault.idleUsdc(), idle + received - fee, 1);
    }

    function test_feesOverSeveralRoundsEqualTheFeeOnTheGain() public {
        gate(address(fundA), 3333);
        (uint256 id,) = sellA(9e18);
        uint256 cost = _pos(id).cost;
        uint256 t0 = usdc.balanceOf(treasury);
        uint256 received;
        for (uint256 i; i < 3; ++i) {
            toPayout(id, NAV_A);
            received += vault.settle(id);
            id = _next(id);
        }
        gate(address(fundA), 10_000);
        toPayout(id, NAV_A);
        received += vault.settle(id);
        assertApproxEqAbs(received, valueOf(9e18), 4);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, (received - cost) / 10, 4);
        assertEq(vault.deployedUsdc(), 0);
        assertEq(vault.totalAssets(), vault.idleUsdc());
    }

    function test_roundBelowCostPaysNoFee() public {
        gate(address(fundA), 5000);
        (uint256 id,) = sellA(9e18);
        uint256 t0 = usdc.balanceOf(treasury);
        toPayout(id, NAV_A * 80 / 100);
        vault.settle(id);
        assertEq(usdc.balanceOf(treasury), t0);
        Pos memory p = _pos(_next(id));
        assertLt(p.grossTarget, p.cost, "marked to the lower NAV");
        assertEq(p.target, p.grossTarget);
    }

    /// The case that broke the old fee maths: a part rolled at a loss merges
    /// with a fresh claim, NAV recovers, and the fee must stay a share of the gain.
    function test_lossRolledIntoAFreshClaimIsNotOvercharged() public {
        gate(address(fundA), 5000);
        (uint256 id,) = sellA(10e18);
        toPayout(id, NAV_A * 94 / 100);
        vault.settle(id);
        uint256 id2 = _next(id);
        (uint256 fresh,) = sellA(5e18); // same payout date, now at the gated price
        assertEq(fresh, id2);
        gate(address(fundA), 10_000);
        uint256 cost = _pos(id2).cost;
        uint256 t0 = usdc.balanceOf(treasury);
        toPayout(id2, NAV_A * 103 / 100);
        uint256 received = vault.settle(id2);
        assertGt(received, cost);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, (received - cost) / 10, 1);
    }

    function test_rolledClaimAccruesToItsTarget() public {
        gate(address(fundA), 5000);
        registry.setFill(address(fundA), 5000);
        (uint256 id,) = sellA(4e18);
        toPayout(id, NAV_A);
        vault.settle(id);
        uint256 id2 = _next(id);
        uint256 start = vault.positionValue(id2);
        assertLt(start, _pos(id2).target);
        vm.warp(block.timestamp + 45 days);
        assertGt(vault.positionValue(id2), start);
        vm.warp(dueOf(id2));
        assertEq(vault.positionValue(id2), _pos(id2).target);
    }

    /// Anyone can collect from the wrapper directly. If the vault only settles
    /// after the next date has passed, the rolled part is booked as matured.
    function test_settleLongAfterSomeoneElseCollected() public {
        gate(address(fundA), 5000);
        (uint256 id,) = sellA(4e18);
        toPayout(id, NAV_A);
        wrapper.collect(id);
        vm.warp(block.timestamp + 100 days);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        vault.settle(id);
        uint256 id2 = _next(id);
        assertTrue(_pos(id2).folded);
        assertEq(vault.positionValue(id2), _pos(id2).target);
        gate(address(fundA), 10_000);
        assertEq(vault.settle(id2), valueOf(2e18));
        assertEq(vault.totalAssets(), vault.idleUsdc());
        assertEq(vault.maturedValue(address(fundA)), 0);
    }

    /// The rolled part joins a claim already marked late: the mark stays, and totals match.
    function test_rollIntoALateClaim() public {
        gate(address(fundA), 5000);
        (uint256 id,) = sellA(4e18);
        toPayout(id, NAV_A);
        wrapper.collect(id);
        (uint256 id2,) = sellA(3e18); // the vault already holds the next date
        assertEq(id2, _next(id));
        gate(address(fundA), 0);
        _overdue(id2);
        vault.markOverdue(id2);
        assertEq(vault.lateCount(address(fundA)), 1);
        vault.settle(id);
        Pos memory p = _pos(id2);
        assertEq(p.amount, 5e18);
        assertEq(p.lateStage, 1);
        assertEq(vault.maturedValue(address(fundA)), p.value0);
        gate(address(fundA), 10_000);
        vault.settle(id2);
        assertEq(vault.lateCount(address(fundA)), 0);
        assertEq(vault.maturedValue(address(fundA)), 0);
        assertEq(vault.totalAssets(), vault.idleUsdc());
    }

    function test_impairmentAfterARoll() public {
        gate(address(fundA), 5000);
        (uint256 id,) = sellA(4e18);
        toPayout(id, NAV_A);
        vault.settle(id);
        uint256 cost = _pos(_next(id)).cost;
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 1);
        vault.markImpaired(address(fundA));
        assertEq(vault.totalAssets(), vault.idleUsdc() + cost * 4000 / 10_000);
    }

    // ------------------------------------------------------------ share price

    function _saleKeepsSharePrice(uint16 fill) internal {
        sellA(5e18); // something already held
        registry.setFill(address(fundA), fill);
        vm.warp(block.timestamp + 10 days);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        uint256 before = vault.totalAssets();
        (, uint256 payout) = sellA(5e18);
        assertGt(payout, 0);
        assertApproxEqAbs(vault.totalAssets(), before, 3);
    }

    function test_saleDuringAGateDoesNotMoveSharePrice() public {
        _saleKeepsSharePrice(3333);
    }

    function test_saleAtTheSmallestFillDoesNotMoveSharePrice() public {
        _saleKeepsSharePrice(500);
    }

    /// Once announced, a part payment barely moves the pool: the wait was already priced in.
    function test_announcedGateHasNoCliffAtThePayment() public {
        gate(address(fundA), 3333);
        (uint256 id,) = sellA(10e18);
        registry.setFill(address(fundA), 3333);
        toPayout(id, NAV_A);
        uint256 before = vault.totalAssets();
        vault.settle(id);
        assertApproxEqAbs(vault.totalAssets(), before, valueOf(10e18) * 5 / 10_000);
    }

    /// Nobody announced it: the pool learns of the longer wait and is marked down then.
    function test_unannouncedGateMarksThePoolDown() public {
        gate(address(fundA), 3333);
        (uint256 id,) = sellA(10e18);
        toPayout(id, NAV_A);
        uint256 before = vault.totalAssets();
        vault.settle(id);
        uint256 drop = before - vault.totalAssets();
        // 1.5% for the next quarter and 3.1% for the rounds after it, on the two thirds still owed
        assertApproxEqRel(drop, valueOf(10e18) * 303 / 10_000, 0.03e18);
    }

    function test_navDropBetweenRoundsIsTakenOnTheRest() public {
        gate(address(fundA), 5000);
        registry.setFill(address(fundA), 5000);
        (uint256 id,) = sellA(4e18);
        toPayout(id, NAV_A);
        vault.settle(id);
        uint256 id2 = _next(id);
        toPayout(id2, NAV_A * 90 / 100);
        vault.settle(id2);
        Pos memory p = _pos(_next(id2));
        assertEq(p.grossTarget, valueOf(1e18) * 90 / 100);
        assertLe(vault.positionValue(_next(id2)), p.grossTarget);
    }

    // ------------------------------------------------------------ the price reacts by itself

    function test_partPaymentWidensTheNextQuoteAndLowersTheCap() public {
        gate(address(fundA), 3333);
        (uint256 id,) = sellA(9e18);
        QuoteTypes.Quote memory q0 = vault.quoteFund(address(fundA), 1e18);
        toPayout(id, NAV_A);
        vault.settle(id);
        QuoteTypes.Quote memory q1 = vault.quoteFund(address(fundA), 1e18);
        assertGt(q1.timeBps, q0.timeBps + 300);
        assertEq(q1.capacityLeft, CAP_A / 2 - vault.fundCost(address(fundA)));
        assertEq(uint8(q1.verdict), uint8(QuoteTypes.Verdict.BUY), "still buying");
    }

    // ------------------------------------------------------------ late claims

    function test_unpaidClaimIsMarkedDownInTwoSteps() public {
        (uint256 id,) = sellA(10e18);
        Pos memory p = _pos(id);
        gate(address(fundA), 0);
        toPayout(id, NAV_A);
        vm.expectRevert(abi.encodeWithSelector(Vault.NotOverdue.selector, id));
        vault.markOverdue(id);

        _overdue(id);
        assertEq(vault.totalAssets(), vault.idleUsdc() + p.target);
        vm.prank(stranger);
        vault.markOverdue(id);
        assertEq(vault.totalAssets(), vault.idleUsdc() + p.cost);
        vm.expectRevert(abi.encodeWithSelector(Vault.NotOverdue.selector, id));
        vault.markOverdue(id);

        vm.warp(block.timestamp + 30 days + 1);
        vault.markOverdue(id);
        assertEq(vault.totalAssets(), vault.idleUsdc() + p.cost * 4000 / 10_000);
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert(abi.encodeWithSelector(Vault.NotOverdue.selector, id));
        vault.markOverdue(id);
    }

    function test_lateClaimPausesDepositsButNotWithdrawals() public {
        (uint256 id,) = sellA(10e18);
        gate(address(fundA), 0);
        _overdue(id);
        vault.markOverdue(id);
        assertEq(vault.maxDeposit(lp), 0);
        assertEq(vault.maxMint(lp), 0);
        assertGt(vault.maxWithdraw(lp), 0);
        vm.prank(lp);
        vault.withdraw(1_000e6, lp, lp);

        // It pays after all: full fee on the real gain, and deposits reopen.
        gate(address(fundA), 10_000);
        uint256 cost = _pos(id).cost;
        uint256 t0 = usdc.balanceOf(treasury);
        uint256 received = vault.settle(id);
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, (received - cost) / 10, 1);
        assertGt(vault.maxDeposit(lp), 0);
        assertEq(vault.lateCount(address(fundA)), 0);
    }

    function test_claimThatCanBePaidIsSettledInstead() public {
        (uint256 id,) = sellA(10e18);
        _overdue(id);
        vault.markOverdue(id);
        assertEq(_pos(id).amount, 0, "settled");
        assertEq(vault.lateCount(address(fundA)), 0);

        // the same when someone else already collected it
        (uint256 id2,) = sellA(1e18);
        _overdue(id2);
        wrapper.collect(id2);
        vault.markOverdue(id2);
        assertEq(_pos(id2).amount, 0);
    }

    /// Too little gas must fail the call, never leave a payable claim marked late.
    function test_lowGasCannotMarkAPayableClaim() public {
        (uint256 id,) = sellA(10e18);
        _overdue(id);
        uint256 snap = vm.snapshotState();
        for (uint256 g = 30_000; g < 700_000; g += 5_000) {
            (bool ok,) = address(vault).call{gas: g}(abi.encodeCall(vault.markOverdue, (id)));
            if (ok) assertEq(_pos(id).amount, 0, "settled, not marked");
            assertEq(vault.lateCount(address(fundA)), 0);
            vm.revertToState(snap);
        }
    }

    function test_writeOffReopensDepositsAndKeepsTheClaim() public {
        (uint256 id,) = sellA(10e18);
        gate(address(fundA), 0);
        _overdue(id);
        vault.markOverdue(id);
        vm.expectRevert(abi.encodeWithSelector(Vault.NotAtRecovery.selector, id));
        vault.writeOff(id);
        vm.warp(block.timestamp + 30 days + 1);
        vault.markOverdue(id);
        vm.prank(stranger);
        vm.expectRevert();
        vault.writeOff(id);
        uint256 before = vault.totalAssets();
        vault.writeOff(id);
        assertEq(vault.totalAssets(), before);
        assertGt(vault.maxDeposit(lp), 0);
        vm.expectRevert(abi.encodeWithSelector(Vault.NotAtRecovery.selector, id));
        vault.writeOff(id);

        gate(address(fundA), 10_000);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        vault.settle(id);
        assertEq(vault.lateCount(address(fundA)), 0);
        assertGt(vault.totalAssets(), before);
    }

    function test_impairedFundDoesNotHoldDepositsClosed() public {
        (uint256 id,) = sellA(10e18);
        gate(address(fundA), 0);
        _overdue(id);
        vault.markOverdue(id);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 1);
        vault.markImpaired(address(fundA));
        assertGt(vault.maxDeposit(lp), 0);
        vm.warp(block.timestamp + 31 days);
        vm.expectRevert(abi.encodeWithSelector(Vault.NotOverdue.selector, id));
        vault.markOverdue(id);
    }

    function test_markingLateCannotRaiseTheValue() public {
        gate(address(fundA), 5000);
        (uint256 id,) = sellA(10e18);
        toPayout(id, NAV_A * 80 / 100);
        vault.settle(id);
        uint256 id2 = _next(id);
        gate(address(fundA), 0);
        _overdue(id2);
        uint256 before = vault.totalAssets();
        vault.markOverdue(id2); // carried below cost already
        assertEq(vault.totalAssets(), before);
    }

    // ------------------------------------------------------------ selling a claim on

    /// One hour before payout a buyer used to pay less than the pool carried the
    /// claim at: 10,962 USDC for a claim worth 11,138, a loss of 109.
    function test_buyNearPayoutNoLongerCostsThePool() public {
        (uint256 id,) = sellA(10e18);
        vm.warp(dueOf(id) - 1 hours);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        uint256 before = vault.totalAssets();
        uint256 cost = _pos(id).cost;
        uint256 t0 = usdc.balanceOf(treasury);
        vm.prank(buyer);
        uint256 price = vault.buy(id, 10e18, type(uint256).max);
        assertGe(vault.totalAssets(), before);
        assertLe(price, valueOf(10e18));
        assertApproxEqAbs(usdc.balanceOf(treasury) - t0, (price - cost) / 10, 1, "the fee applies to an early sale too");
    }

    function test_buyAfterANavFallHoldsTheFloor() public {
        (uint256 id,) = sellA(10e18);
        vm.warp(block.timestamp + 60 days);
        pushNav(address(fundA), NAV_A * 90 / 100, 8, uint64(block.timestamp), 0);
        uint256 before = vault.totalAssets();
        vm.prank(buyer);
        vault.buy(id, 5e18, type(uint256).max);
        assertGe(vault.totalAssets(), before);
    }

    function testFuzz_buyNeverLowersThePool(uint256 units, uint256 part, uint256 wait, uint256 navPct, uint16 fill) public {
        units = bound(units, 1e15, 20e18);
        part = bound(part, 1e12, units);
        wait = bound(wait, 0, 89 days);
        navPct = bound(navPct, 50, 130);
        fill = uint16(bound(fill, 499, 10_000));
        (uint256 id,) = sellA(units);
        registry.setFill(address(fundA), fill == 499 ? 0 : fill);
        vm.warp(block.timestamp + wait);
        pushNav(address(fundA), NAV_A * navPct / 100, 8, uint64(block.timestamp), 0);
        uint256 before = vault.totalAssets();
        vm.prank(buyer);
        vault.buy(id, part, type(uint256).max);
        assertGe(vault.totalAssets() + 1, before);
    }

    // ------------------------------------------------------------ attacks from the security review

    /// Settling lifts the gate's markdown on what is paid, so money that joined
    /// just before would take it from the liquidity providers who carried it.
    function test_noDepositsWhileAHeldFundIsGated() public {
        assertGt(vault.maxDeposit(lp), 0);
        registry.setFill(address(fundA), 3333);
        assertGt(vault.maxDeposit(lp), 0, "nothing held in the fund");
        (uint256 id,) = sellA(10e18);
        assertEq(vault.maxDeposit(stranger), 0);
        assertEq(vault.maxMint(stranger), 0);
        assertGt(vault.maxWithdraw(lp), 0);
        usdc.mint(stranger, 5_000_000e6);
        vm.startPrank(stranger);
        usdc.approve(address(vault), type(uint256).max);
        vm.expectRevert();
        vault.deposit(5_000_000e6, stranger);
        vm.stopPrank();
        toPayout(id, NAV_A);
        vault.settle(id); // the fund paid in full after all
        assertGt(vault.maxDeposit(stranger), 0);
    }

    /// The buyer is called during the transfer. They must not be able to leave
    /// at a share price that still counts Earlyout's fee.
    function test_buyerCannotLeaveBeforeTheFeeIsPaid() public {
        (uint256 id,) = sellA(20e18);
        vm.warp(dueOf(id) - 1 hours);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        LeavesWhileBuying x = new LeavesWhileBuying(vault, usdc);
        claims.setAllowlisted(address(x), true);
        usdc.mint(address(x), 10_000_000e6);
        uint256 snap = vm.snapshotState();
        x.run(id, 20e18, 9_000_000e6, false);
        uint256 honest = usdc.balanceOf(address(x));
        vm.revertToState(snap);
        x.run(id, 20e18, 9_000_000e6, true);
        assertLe(usdc.balanceOf(address(x)), honest + 1);
    }

    function test_dustSalesCannotWearAwayTheFeeShare() public {
        (uint256 id,) = sellA(20e18);
        vault.setPerformanceFee(0);
        for (uint256 i; i < 50; ++i) {
            sellA(1e12);
        }
        assertEq(_pos(id).feeShareBps, 1000);
    }

    function test_partRolledIntoADeadClaimIsMarkedDownWithIt() public {
        gate(address(fundA), 5000);
        (uint256 id,) = sellA(20e18);
        toPayout(id, NAV_A);
        wrapper.collect(id);
        (uint256 id2,) = sellA(1e18);
        gate(address(fundA), 0);
        _overdue(id2);
        vault.markOverdue(id2);
        vm.warp(block.timestamp + 30 days + 1);
        vault.markOverdue(id2);
        vault.writeOff(id2);
        pushNav(address(fundA), NAV_A, 8, uint64(block.timestamp), 0);
        vault.settle(id);
        assertApproxEqAbs(vault.positionValue(id2), _pos(id2).cost * 4000 / 10_000, 1);
    }

    function test_noNewClaimsFromAFundThatIsLate() public {
        (uint256 id,) = sellA(5e18);
        gate(address(fundA), 0);
        _overdue(id);
        assertEq(uint8(vault.quoteFund(address(fundA), 1e18).verdict), uint8(QuoteTypes.Verdict.BUY));
        vault.markOverdue(id);
        QuoteTypes.Quote memory q = vault.quoteFund(address(fundA), 1e18);
        assertEq(uint8(q.verdict), uint8(QuoteTypes.Verdict.REFUSE));
        assertEq(q.reason, "Fund is late to pay");
        gate(address(fundA), 10_000);
        vault.settle(id);
        assertEq(uint8(vault.quoteFund(address(fundA), 1e18).verdict), uint8(QuoteTypes.Verdict.BUY));
    }

    // ------------------------------------------------------------ settings

    function test_pricerIsOwnerOnlyAndMustBeAContract() public {
        ClaimPricer p = new ClaimPricer(registry, oracle);
        vm.prank(stranger);
        vm.expectRevert();
        vault.setPricer(p);
        vm.expectRevert(Vault.BadPricer.selector);
        vault.setPricer(ClaimPricer(address(0)));
        vault.setPricer(p);
        assertEq(address(vault.pricer()), address(p));
    }
}
