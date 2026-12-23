// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FundRegistry} from "../src/FundRegistry.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {ClaimToken} from "../src/ClaimToken.sol";
import {ClaimWrapper} from "../src/ClaimWrapper.sol";
import {UsycSleeve} from "../src/UsycSleeve.sol";
import {ClaimPricer} from "../src/ClaimPricer.sol";
import {Vault} from "../src/Vault.sol";

/// Redeploys only the Vault against the contracts in deployments/arc-testnet.json,
/// sets Earlyout's fees, and points the wrapper and the USYC sleeve at it. Run it
/// with the owner's key: every setter here is owner-only. The old vault stays in
/// place; its claims can still be settled, since ClaimWrapper.redeem is open to
/// any holder. The sleeve must be empty first, so no USYC moves between vaults.
/// Env: VAULT_SEED_USDC (whole USDC, default 5), PROTOCOL_BPS (default 50),
///      PERFORMANCE_BPS (default 1000), TREASURY (default: the signer).
contract DeployVault is Script {
    address constant USDC = 0x3600000000000000000000000000000000000000;

    function run() external returns (Vault vault) {
        string memory json = vm.readFile("./deployments/arc-testnet.json");
        FundRegistry registry = FundRegistry(vm.parseJsonAddress(json, ".FundRegistry"));
        NavOracle oracle = NavOracle(vm.parseJsonAddress(json, ".NavOracle"));
        ClaimToken claims = ClaimToken(vm.parseJsonAddress(json, ".ClaimToken"));
        ClaimWrapper wrapper = ClaimWrapper(vm.parseJsonAddress(json, ".ClaimWrapper"));
        UsycSleeve sleeve = UsycSleeve(vm.parseJsonAddress(json, ".UsycSleeve"));
        ClaimPricer pricer = ClaimPricer(vm.parseJsonAddress(json, ".ClaimPricer"));
        address oldVault = vm.parseJsonAddress(json, ".Vault");
        uint256 seed = vm.envOr("VAULT_SEED_USDC", uint256(5)) * 1e6;
        uint16 protocolBps = uint16(vm.envOr("PROTOCOL_BPS", uint256(50)));
        uint16 performanceBps = uint16(vm.envOr("PERFORMANCE_BPS", uint256(1000)));
        address treasury = vm.envOr("TREASURY", msg.sender);

        require(wrapper.owner() == msg.sender, "signer must own ClaimWrapper");
        require(claims.owner() == msg.sender, "signer must own ClaimToken");
        require(sleeve.owner() == msg.sender, "signer must own UsycSleeve");
        require(sleeve.value() == 0, "sleeve not empty: run pullFromSleeve on the old vault first");

        vm.startBroadcast();
        vault = new Vault(IERC20(USDC), registry, oracle, claims, wrapper, pricer);
        vault.setProtocolFee(protocolBps);
        vault.setPerformanceFee(performanceBps);
        vault.setTreasury(treasury);
        wrapper.setVault(address(vault));
        claims.setAllowlisted(address(vault), true);
        sleeve.setVault(address(vault));
        vault.setSleeve(address(sleeve));
        if (seed > 0) {
            IERC20(USDC).approve(address(vault), seed);
            vault.deposit(seed, msg.sender);
        }
        vm.stopBroadcast();

        console.log("VAULT=%s", address(vault));
        console.log("VAULT_V2=%s", oldVault);
    }
}
