// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {FundRegistry} from "../src/FundRegistry.sol";

contract FundRegistryTest is Base {
    function test_listsAndReads() public view {
        assertEq(registry.fundCount(), 2);
        assertEq(registry.fundAt(0), address(fundA));
        assertTrue(registry.isListed(address(fundA)));
        assertFalse(registry.isListed(stranger));
        assertEq(registry.getTerms(address(fundA)).settlementDelay, 90 days);
    }

    function test_maxTenFunds() public {
        for (uint256 i = 2; i < 10; i++) {
            registry.listFund(address(uint160(1000 + i)), _terms("X", 1 days, 0, 1 days, 1));
        }
        vm.expectRevert(FundRegistry.TooManyFunds.selector);
        registry.listFund(address(uint160(2000)), _terms("X", 1 days, 0, 1 days, 1));
    }

    function test_relistDoesNotDuplicate() public {
        registry.listFund(address(fundA), _terms("ACRED", 30 days, 1 days, 96 hours, 1));
        assertEq(registry.fundCount(), 2);
        assertEq(registry.getTerms(address(fundA)).settlementDelay, 30 days);
    }

    function test_badTermsRejected() public {
        FundRegistry.Terms memory t = _terms("X", 1 days, 0, 1 days, 1);
        t.recoveryBps = 10_001;
        vm.expectRevert(FundRegistry.BadTerms.selector);
        registry.listFund(stranger, t);
    }

    function test_onlyOwner() public {
        vm.prank(stranger);
        vm.expectRevert();
        registry.setGlobals(1, 1, 1);
    }

    function test_fillIsSetByOwnerOnly() public {
        registry.setFill(address(fundA), 3333);
        assertEq(registry.getTerms(address(fundA)).fillBps, 3333);
        registry.setFill(address(fundA), 0);
        registry.setFill(address(fundA), 10_000);
        vm.prank(stranger);
        vm.expectRevert();
        registry.setFill(address(fundA), 5000);
        vm.prank(stranger);
        vm.expectRevert();
        registry.setReporter(stranger);
    }

    function test_badFillRejected() public {
        uint16[3] memory bad = [uint16(1), 499, 10_001];
        for (uint256 i; i < 3; ++i) {
            vm.expectRevert(abi.encodeWithSelector(FundRegistry.BadFill.selector, bad[i]));
            registry.setFill(address(fundA), bad[i]);
        }
        vm.expectRevert(abi.encodeWithSelector(FundRegistry.NotListed.selector, stranger));
        registry.setFill(stranger, 5000);
    }

    function test_reportOnlyLowersTheFill() public {
        vm.prank(stranger);
        vm.expectRevert(FundRegistry.OnlyReporter.selector);
        registry.reportFill(address(fundA), 5000);

        vm.startPrank(address(wrapper));
        registry.reportFill(address(fundA), 5000);
        assertEq(registry.getTerms(address(fundA)).fillBps, 5000);
        registry.reportFill(address(fundA), 8000);
        assertEq(registry.getTerms(address(fundA)).fillBps, 5000, "a report cannot lift a gate");
        registry.reportFill(address(fundA), 499);
        assertEq(registry.getTerms(address(fundA)).fillBps, 0, "too small to count as paying");
        vm.stopPrank();
    }

    function test_editingTermsKeepsTheLiveFill() public {
        registry.setFill(address(fundA), 3333);
        registry.setTerms(address(fundA), _terms("ACRED", 90 days, 1 days, 96 hours, 1e6));
        assertEq(registry.getTerms(address(fundA)).fillBps, 3333);
        registry.listFund(address(fundA), _terms("ACRED", 90 days, 1 days, 96 hours, 1e6));
        assertEq(registry.getTerms(address(fundA)).fillBps, 3333);
    }

    function test_badGateTermsRejected() public {
        FundRegistry.Terms memory t = _terms("X", 1 days, 1 days, 1 days, 100);
        t.rollPeriod = 0;
        _expectBad(t);
        t.rollPeriod = 1 days + 1; // payout dates would leave the window grid
        _expectBad(t);
        t.rollPeriod = 3651 days;
        _expectBad(t);
        t.rollPeriod = 1 days;
        t.gatedCapUsdc = 101;
        _expectBad(t);
        t.gatedCapUsdc = 100;
        registry.listFund(stranger, t);
    }

    function _expectBad(FundRegistry.Terms memory t) internal {
        vm.expectRevert(FundRegistry.BadTerms.selector);
        registry.listFund(stranger, t);
    }
}
