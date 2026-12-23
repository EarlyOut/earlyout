// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";

/// @dev Random sequences of sales, buys, NAV moves, gates, late marks and
///      settlements. After every step the vault's running totals must equal a
///      count of its claims one by one, and the wrapper must be able to pay
///      everyone it owes. Exits must be closed exactly while some claim can be
///      marked down and has not been.
contract VaultRandomTest is Base {
    uint256[] ids;
    mapping(uint256 => bool) known;
    uint256 nav = NAV_A;

    function setUp() public override {
        super.setUp();
        vault.setProtocolFee(50);
        vault.setPerformanceFee(1000);
        vault.setTreasury(makeAddr("treasury"));
        fundA.mint(holder, 10_000e18);
        usdc.mint(address(issuer), 100_000_000e6);
    }

    function _track(uint256 id) internal {
        if (id == 0 || known[id]) return;
        known[id] = true;
        ids.push(id);
    }

    function _amount(uint256 id) internal view returns (uint256 a) {
        (a,,,,,,,,,,,) = vault.positions(id);
    }

    function _push() internal {
        pushNav(address(fundA), nav, 8, uint64(block.timestamp), 0);
    }

    function _step(uint256 r) internal {
        uint256 op = r % 9;
        uint256 x = r >> 8;
        if (op <= 1) {
            uint256 units = bound(x, 1e14, 8e18);
            uint256 id = depositA(units);
            _track(id);
            if (uint8(vault.quote(id, units).verdict) != 0) return; // the holder keeps it
            uint256 before = vault.totalAssets();
            vm.prank(holder);
            vault.sell(id, units, 0, holder);
            assertApproxEqAbs(vault.totalAssets(), before, 5, "a sale moved the pool");
        } else if (op == 2) {
            vm.warp(block.timestamp + bound(x, 1 hours, 50 days));
            _push();
        } else if (op == 3) {
            nav = nav * bound(x, 95, 104) / 100;
            _push();
        } else if (op == 4) {
            uint16[5] memory fills = [uint16(0), 700, 3333, 8000, 10_000];
            issuer.setFill(address(fundA), fills[x % 5]);
            if ((x >> 8) % 2 == 0) registry.setFill(address(fundA), fills[x % 5]);
        } else if (ids.length > 0) {
            uint256 id = ids[x % ids.length];
            if (op <= 6) {
                if (_amount(id) == 0 || !wrapper.canCollect(id)) return;
                vault.settle(id);
                if (wrapper.collected(id).nextSettleAt != 0) {
                    _track(claims.claimId(address(fundA), wrapper.collected(id).nextSettleAt));
                }
            } else if (op == 7) {
                uint256 held = _amount(id);
                if (held == 0 || block.timestamp >= dueOf(id)) return;
                uint256 before = vault.totalAssets();
                uint256 units = bound(x >> 16, 1, held);
                vm.prank(buyer);
                vault.buy(id, units, type(uint256).max);
                assertGe(vault.totalAssets() + 3, before, "a buy lowered the pool");
            } else {
                vm.prank(stranger);
                try vault.markOverdue(id) {} catch {}
                if (wrapper.collected(id).nextSettleAt != 0) {
                    _track(claims.claimId(address(fundA), wrapper.collected(id).nextSettleAt));
                }
                uint256 mine = claims.balanceOf(holder, id);
                if (mine > 0 && wrapper.isCollected(id)) {
                    vm.prank(holder);
                    wrapper.redeem(id, mine);
                }
            }
        }
    }

    function _check() internal view {
        uint256 value;
        uint256 cost;
        uint256 late;
        uint256 owed;
        bool unmarked;
        for (uint256 i; i < ids.length; ++i) {
            uint256 id = ids[i];
            (uint256 a, uint256 c,,,,,,,,, uint8 stage, uint64 markedAt) = vault.positions(id);
            assertEq(claims.balanceOf(address(vault), id), a, "claims held");
            value += vault.positionValue(id);
            cost += c;
            if (stage == 1 || stage == 2) ++late;
            if (a > 0 && stage == 0 && block.timestamp > dueOf(id) + 3 days) unmarked = true;
            if (stage == 1 && block.timestamp > markedAt + 30 days) unmarked = true;
            uint256 supply = claims.totalSupply(id) + wrapper.unmintedRolled(id);
            if (wrapper.isCollected(id)) {
                owed += wrapper.collected(id).usdc * claims.totalSupply(id) / wrapper.collected(id).supplyAtCollect;
            } else {
                assertEq(issuer.pending(address(wrapper), address(fundA), dueOf(id)), supply, "issuer owes the holders");
            }
        }
        assertEq(vault.fundCost(address(fundA)), cost, "cost");
        assertEq(vault.deployedUsdc(), cost, "deployed");
        assertEq(vault.lateCount(address(fundA)), late, "late");
        assertEq(vault.maxWithdraw(lp) == 0, unmarked, "exits are closed exactly while a claim can be marked");
        assertGe(usdc.balanceOf(address(wrapper)), owed, "wrapper can pay");
        uint256 expected = cost == 0 ? 0 : pricer.afterGate(address(fundA), value, cost);
        assertApproxEqAbs(vault.totalAssets(), vault.idleUsdc() + expected, 2 + ids.length, "assets");
    }

    /// forge-config: default.fuzz.runs = 300
    function testFuzz_totalsAlwaysMatchTheClaims(uint256 seed) public {
        for (uint256 i; i < 60; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            _step(seed);
            _check();
        }
    }
}
