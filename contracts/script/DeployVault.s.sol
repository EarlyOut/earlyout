// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ClaimToken} from "../src/ClaimToken.sol";
import {ClaimWrapper} from "../src/ClaimWrapper.sol";
import {UsycSleeve} from "../src/UsycSleeve.sol";
import {Vault} from "../src/Vault.sol";
import {VaultRecord} from "./VaultRecord.sol";

/// Replaces only the Vault in deployments/arc-testnet.json: the new one uses the
/// same contracts, gets Earlyout's fees, and takes over the wrapper and the USYC
/// sleeve. Run it with the owner's key: every setter here is owner-only.
///
/// It stops while the old vault holds claims or USYC. Settle or sell every claim
/// first: the app shows only the new vault, so they would drop out of sight. The
/// old vault stays deployed, so liquidity providers can withdraw from it at any time.
/// The new addresses go to deployments/arc-testnet.next.json for review.
/// Env: PROTOCOL_BPS (50), PERFORMANCE_BPS (1000), TREASURY (the signer),
///      VAULT_SEED_USDC (whole USDC, 0). Keep the seed at 0 on Arc, where forge
///      cannot simulate USDC, and deposit after the script.
contract DeployVault is VaultRecord {
    struct Settings {
        uint16 protocolBps;
        uint16 performanceBps;
        address treasury;
        uint256 seed; // 6dp
    }

    function run() external returns (Vault vault) {
        string memory json = vm.readFile("./deployments/arc-testnet.json");
        Vault old = Vault(vm.parseJsonAddress(json, ".Vault"));
        Settings memory s = Settings({
            protocolBps: uint16(vm.envOr("PROTOCOL_BPS", uint256(50))),
            performanceBps: uint16(vm.envOr("PERFORMANCE_BPS", uint256(1000))),
            treasury: vm.envOr("TREASURY", msg.sender),
            seed: vm.envOr("VAULT_SEED_USDC", uint256(0)) * 1e6
        });
        _check(old, msg.sender);

        vm.startBroadcast();
        vault = _replace(old, s, msg.sender);
        vm.stopBroadcast();
        if (old.totalSupply() > 0) console.log("The old vault still has liquidity providers: %s", address(old));
        // A dry run only predicts the address, so it leaves no file behind.
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            console.log("Dry run complete. Nothing was sent or written.");
            return vault;
        }
        vm.writeJson(_record(json, address(vault)), "./deployments/arc-testnet.next.json");
        console.log("Wrote deployments/arc-testnet.next.json. Check it, then move it over arc-testnet.json.");
    }

    function _check(Vault old, address signer) internal view {
        UsycSleeve sleeve = old.sleeve();
        require(old.wrapper().owner() == signer, "signer must own ClaimWrapper");
        require(old.claims().owner() == signer, "signer must own ClaimToken");
        require(old.deployedUsdc() == 0, "old vault holds claims: settle or sell them first");
        if (address(sleeve) == address(0)) return;
        require(sleeve.owner() == signer, "signer must own UsycSleeve");
        require(sleeve.value() == 0, "sleeve not empty: run pullFromSleeve on the old vault first");
    }

    function _replace(Vault old, Settings memory s, address signer) internal returns (Vault vault) {
        IERC20 usdc = old.usdc();
        ClaimToken claims = old.claims();
        ClaimWrapper wrapper = old.wrapper();
        UsycSleeve sleeve = old.sleeve();

        vault = new Vault(usdc, old.registry(), old.oracle(), claims, wrapper, old.pricer());
        vault.setProtocolFee(s.protocolBps);
        vault.setPerformanceFee(s.performanceBps);
        vault.setTreasury(s.treasury);
        wrapper.setVault(address(vault));
        claims.setAllowlisted(address(vault), true);
        if (address(sleeve) != address(0)) {
            sleeve.setVault(address(vault));
            vault.setSleeve(address(sleeve));
        }
        if (s.seed > 0) {
            usdc.approve(address(vault), s.seed);
            vault.deposit(s.seed, signer);
        }
    }

    /// @dev The old deployment record with the new vault, and the replaced one under the next free key.
    function _record(string memory old, address vault) internal returns (string memory) {
        string memory o = "next";
        vm.serializeJson(o, old);
        vm.serializeUint(o, "block", block.number);
        vm.serializeAddress(o, _freeVaultKey(old), vm.parseJsonAddress(old, ".Vault"));
        return vm.serializeAddress(o, "Vault", vault);
    }
}
