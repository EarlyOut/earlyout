// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {Deploy} from "../script/Deploy.s.sol";
import {DeployVault} from "../script/DeployVault.s.sol";
import {UsycSleeve} from "../src/UsycSleeve.sol";
import {Vault} from "../src/Vault.sol";
import {MockUsyc, MockTeller} from "./mocks/UsycMocks.sol";

/// @dev Replacing the live vault: what stops the script, what it wires up, and what it records.
contract DeployVaultTest is Base, DeployVault {
    UsycSleeve sleeve;
    MockUsyc usyc;

    function setUp() public override {
        super.setUp();
        usyc = new MockUsyc();
        sleeve = new UsycSleeve(usdc, usyc, address(new MockTeller(usdc, usyc)));
        sleeve.setVault(address(vault));
        vault.setSleeve(address(sleeve));
    }

    function check(address signer) external view {
        _check(vault, signer);
    }

    function test_stopsWhileTheOldVaultHoldsAClaim() public {
        (uint256 id,) = sellA(1e18);
        vm.expectRevert("old vault holds claims: settle or sell them first");
        this.check(address(this));
        toPayout(id, NAV_A);
        vault.settle(id);
        this.check(address(this));
    }

    function test_stopsWhileTheSleeveHoldsUsyc() public {
        vault.sweepToSleeve(1_000e6);
        vm.expectRevert("sleeve not empty: run pullFromSleeve on the old vault first");
        this.check(address(this));
    }

    function test_stopsForAnotherSigner() public {
        vm.expectRevert("signer must own ClaimWrapper");
        this.check(stranger);
        wrapper.transferOwnership(stranger);
        vm.expectRevert("signer must own ClaimToken");
        this.check(stranger);
        claims.transferOwnership(stranger);
        vm.expectRevert("signer must own UsycSleeve");
        this.check(stranger);
    }

    function test_newVaultTakesOverAndTheOldOnePaysItsProviders() public {
        Vault next = _replace(vault, Settings(50, 1000, stranger, 0), address(this));
        assertEq(address(wrapper.vault()), address(next));
        assertEq(sleeve.vault(), address(next));
        assertEq(address(next.sleeve()), address(sleeve));
        assertEq(address(next.pricer()), address(pricer));
        assertEq(next.treasury(), stranger);
        assertEq(next.protocolBps(), 50);
        assertEq(next.performanceBps(), 1000);
        assertEq(next.owner(), address(this));

        vm.startPrank(lp);
        vault.redeem(vault.balanceOf(lp), lp, lp);
        usdc.approve(address(next), LP_DEPOSIT);
        next.deposit(LP_DEPOSIT, lp);
        vm.stopPrank();
        vm.prank(holder);
        (uint256 id,) = wrapper.depositAndSell(address(fundB), 1e18, 0);
        toPayout(id, NAV_A);
        next.settle(id);
        assertGt(next.totalAssets(), LP_DEPOSIT);
    }

    function test_worksWithoutASleeve() public {
        vault.setSleeve(address(0));
        _check(vault, address(this));
        Vault next = _replace(vault, Settings(50, 1000, stranger, 0), address(this));
        assertEq(address(next.sleeve()), address(0));
        assertEq(address(wrapper.vault()), address(next));
    }

    function test_recordKeepsEveryOlderVault() public {
        address v1 = makeAddr("v1");
        address v2 = makeAddr("v2");
        string memory old = string.concat(
            '{"chainId":5042002,"block":1,"UsycSleeve":"', vm.toString(address(sleeve)), '","VaultV1":"', vm.toString(v1),
            '","VaultV2":"', vm.toString(v2), '","Vault":"', vm.toString(address(vault)), '"}'
        );
        string memory next = _record(old, stranger);
        assertEq(vm.parseJsonAddress(next, ".Vault"), stranger);
        assertEq(vm.parseJsonAddress(next, ".VaultV1"), v1);
        assertEq(vm.parseJsonAddress(next, ".VaultV2"), v2);
        assertEq(vm.parseJsonAddress(next, ".VaultV3"), address(vault));
        assertEq(vm.parseJsonAddress(next, ".UsycSleeve"), address(sleeve));
        assertEq(vm.parseJsonUint(next, ".chainId"), 5042002);
        assertEq(vm.parseJsonUint(next, ".block"), block.number);
    }
}

/// @dev A full deployment must never replace the record of the live one.
contract DeployTest is Base, Deploy {
    function requireNoRecord(string memory path) external view {
        _requireNoRecord(path);
    }

    function test_refusesToOverwriteARecord() public {
        vm.expectRevert("./deployments/arc-testnet.json records a deployment: rename it first");
        this.requireNoRecord(RECORD);
        this.requireNoRecord("./deployments/none.json");
    }
}
