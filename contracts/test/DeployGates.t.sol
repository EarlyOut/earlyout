// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {DeployGates, IRegistryBeforeGates} from "../script/DeployGates.s.sol";
import {FundRegistry} from "../src/FundRegistry.sol";
import {FundToken} from "../src/FundToken.sol";
import {UsycSleeve} from "../src/UsycSleeve.sol";
import {Vault} from "../src/Vault.sol";
import {MockUsyc, MockTeller} from "./mocks/UsycMocks.sol";

/// @dev Stands in for the registry on Arc before gates: the old terms, for two funds.
contract RegistryBeforeGates is IRegistryBeforeGates {
    address[] private _funds;
    mapping(address => Terms) private _terms;

    function add(address fund, uint64 delay, uint64 window, uint16 vol, uint16 credit, string memory symbol) external {
        _funds.push(fund);
        _terms[fund] = Terms(true, delay, window, 96 hours, vol, credit, 4000, 20e6, symbol);
    }

    function funds() external view returns (address[] memory) {
        return _funds;
    }

    function getTerms(address fund) external view returns (Terms memory) {
        return _terms[fund];
    }
}

/// @dev The upgrade script's own steps, then a gated claim sold and paid in rounds on what it deployed.
contract DeployGatesTest is Base, DeployGates {
    function test_recordKeepsTheReplacedAddresses() public {
        string memory old = vm.readFile("./deployments/arc-testnet.json");
        Deployed memory d = Deployed(registry, issuer, claims, wrapper, pricer, vault);
        string memory next = _record(old, d);
        assertEq(vm.parseJsonAddress(next, ".Vault"), address(vault));
        assertEq(vm.parseJsonAddress(next, ".ClaimPricer"), address(pricer));
        assertEq(vm.parseJsonAddress(next, ".ClaimWrapper"), address(wrapper));
        assertEq(vm.parseJsonAddress(next, ".NavOracle"), vm.parseJsonAddress(old, ".NavOracle"));
        assertEq(vm.parseJsonUint(next, ".chainId"), 5042002);
        assertEq(vm.parseJsonUint(next, ".block"), block.number);
    }

    function checkOldIssuer(string memory json, Kept memory k) external view {
        _checkOldIssuer(json, k, k.registry.funds());
    }

    /// The first rollout left claims behind that the old issuer had no money for.
    function test_stopsWhenTheOldIssuerCannotPayTheOldVaults() public {
        RegistryBeforeGates old = new RegistryBeforeGates();
        old.add(address(fundA), 90 days, 1 days, 800, 150, "ACRED");
        Kept memory k = Kept(usdc, old, oracle, UsycSleeve(address(0)));
        Vault empty = new Vault(usdc, registry, oracle, claims, wrapper, pricer);
        string memory json = string.concat(
            '{"IssuerStub":"', vm.toString(address(issuer)), '","VaultV1":"', vm.toString(address(vault)),
            '","Vault":"', vm.toString(address(empty)), '"}'
        );
        sellA(1e18); // held by the older vault, not the current one
        uint256 cost = vault.deployedUsdc();
        deal(address(usdc), address(issuer), cost - 1);
        vm.expectRevert("old issuer cannot pay the claims the old vaults hold: fund it first");
        this.checkOldIssuer(json, k);
        deal(address(usdc), address(issuer), cost);
        this.checkOldIssuer(json, k);
    }

    function test_upgradeThenAGatedClaimPaysInRounds() public {
        RegistryBeforeGates old = new RegistryBeforeGates();
        old.add(address(fundA), 90 days, 1 days, 800, 150, "ACRED");
        old.add(address(fundB), 15 minutes, 5 minutes, 800, 150, "ACREDd");
        MockUsyc usyc = new MockUsyc();
        UsycSleeve sleeve = new UsycSleeve(usdc, usyc, address(new MockTeller(usdc, usyc)));
        sleeve.setVault(address(vault));

        Deployed memory d = _deploy(
            Kept(usdc, old, oracle, sleeve), Settings(50, 1000, stranger, 20e6), address(this)
        );

        FundRegistry.Terms memory t = d.registry.getTerms(address(fundA));
        assertEq(d.registry.fundCount(), 2);
        assertEq(t.volBps, 400);
        assertEq(t.creditBps, 120);
        assertEq(t.rollPeriod, 90 days);
        assertEq(t.exposureCapUsdc, 20e6);
        assertEq(t.gatedCapUsdc, 10e6);
        assertEq(t.symbol, "ACRED");
        assertEq(d.registry.reporter(), address(d.wrapper));
        assertEq(sleeve.vault(), address(d.vault));
        assertEq(address(d.vault.sleeve()), address(sleeve));
        assertEq(d.vault.treasury(), stranger);
        assertEq(d.vault.owner(), address(this));

        usdc.mint(address(d.issuer), 10e6);
        usdc.mint(lp, 20e6);
        vm.startPrank(lp);
        usdc.approve(address(d.vault), 20e6);
        d.vault.deposit(20e6, lp);
        vm.stopPrank();
        d.claims.setAllowlisted(holder, true);
        vm.startPrank(holder);
        FundToken(address(fundB)).approve(address(d.wrapper), 1e18);
        (uint256 id,) = d.wrapper.depositAndSell(address(fundB), 2e15, 0);
        vm.stopPrank();

        d.issuer.setFill(address(fundB), 5000);
        (, uint64 due) = d.claims.meta(id);
        vm.warp(due);
        assertApproxEqAbs(d.vault.settle(id), valueOf(1e15), 1);
        assertEq(d.registry.getTerms(address(fundB)).fillBps, 5000);
        uint256 id2 = d.claims.claimId(address(fundB), due + 15 minutes);
        d.issuer.setFill(address(fundB), 10_000);
        vm.warp(due + 15 minutes);
        assertApproxEqAbs(d.vault.settle(id2), valueOf(1e15), 1);
        assertEq(d.vault.deployedUsdc(), 0);
        assertGt(d.vault.totalAssets(), 20e6);
    }
}
