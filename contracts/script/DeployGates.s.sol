// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console} from "forge-std/Script.sol";
import {VmSafe} from "forge-std/Vm.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FundToken} from "../src/FundToken.sol";
import {FundRegistry} from "../src/FundRegistry.sol";
import {NavOracle} from "../src/NavOracle.sol";
import {IssuerStub} from "../src/IssuerStub.sol";
import {ClaimToken} from "../src/ClaimToken.sol";
import {ClaimWrapper} from "../src/ClaimWrapper.sol";
import {ClaimPricer} from "../src/ClaimPricer.sol";
import {UsycSleeve} from "../src/UsycSleeve.sol";
import {Vault} from "../src/Vault.sol";
import {VaultRecord} from "./VaultRecord.sol";

/// @dev FundRegistry as deployed before gates: the shape its terms are read in.
interface IRegistryBeforeGates {
    struct Terms {
        bool listed;
        uint64 settlementDelay;
        uint64 window;
        uint64 maxAge;
        uint16 volBps;
        uint16 creditBps;
        uint16 recoveryBps;
        uint256 exposureCapUsdc;
        string symbol;
    }

    function funds() external view returns (address[] memory);
    function getTerms(address fund) external view returns (Terms memory);
}

/// Deploys the contracts that let a fund pay in rounds: FundRegistry, IssuerStub,
/// ClaimToken, ClaimWrapper, ClaimPricer and Vault. NavOracle, the fund tokens
/// and the USYC sleeve in deployments/arc-testnet.json are kept. Every listed
/// fund is carried over with its terms converted to the new pricing.
///
/// Run it with the owner's key. It moves no USDC, because forge cannot simulate
/// Arc's USDC: withdraw from the old vault before it, fund the new vault and
/// issuer after it. The old contracts stay deployed and still settle old claims,
/// so it stops if the old issuer holds less USDC than the vaults paid for theirs.
/// The new addresses go to deployments/arc-testnet.next.json for review.
/// Env: PROTOCOL_BPS (50), PERFORMANCE_BPS (1000), TREASURY (the signer),
///      EXPOSURE_CAP_USDC (whole USDC per fund, 20).
contract DeployGates is VaultRecord {
    struct Kept {
        IERC20 usdc;
        IRegistryBeforeGates registry;
        NavOracle oracle;
        UsycSleeve sleeve;
    }

    struct Settings {
        uint16 protocolBps;
        uint16 performanceBps;
        address treasury;
        uint256 capUsdc; // 6dp
    }

    struct Deployed {
        FundRegistry registry;
        IssuerStub issuer;
        ClaimToken claims;
        ClaimWrapper wrapper;
        ClaimPricer pricer;
        Vault vault;
    }

    error OutOfRange(string name, uint256 value);

    function run() external returns (Deployed memory d) {
        string memory json = vm.readFile("./deployments/arc-testnet.json");
        Kept memory k = Kept({
            usdc: IERC20(0x3600000000000000000000000000000000000000),
            registry: IRegistryBeforeGates(vm.parseJsonAddress(json, ".FundRegistry")),
            oracle: NavOracle(vm.parseJsonAddress(json, ".NavOracle")),
            sleeve: UsycSleeve(vm.parseJsonAddress(json, ".UsycSleeve"))
        });
        Settings memory s = Settings({
            protocolBps: _bpsEnv("PROTOCOL_BPS", 50),
            performanceBps: _bpsEnv("PERFORMANCE_BPS", 1000),
            treasury: vm.envOr("TREASURY", msg.sender),
            capUsdc: vm.envOr("EXPOSURE_CAP_USDC", uint256(20)) * 1e6
        });

        require(k.sleeve.owner() == msg.sender, "signer must own UsycSleeve");
        require(k.sleeve.value() == 0, "sleeve not empty: run pullFromSleeve on the old vault first");
        address[] memory funds = k.registry.funds();
        for (uint256 i; i < funds.length; ++i) {
            require(FundToken(funds[i]).owner() == msg.sender, "signer must own every fund token");
        }
        _checkOldIssuer(json, k, funds);

        vm.startBroadcast();
        d = _deploy(k, s, msg.sender);
        vm.stopBroadcast();
        // A dry run only predicts addresses, so it leaves no file behind.
        if (!vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)) {
            console.log("Dry run complete. Nothing was sent or written.");
            return d;
        }
        vm.writeJson(_record(json, d), "./deployments/arc-testnet.next.json");
        console.log("Wrote deployments/arc-testnet.next.json. Check it, then move it over arc-testnet.json.");
    }

    /// @dev The old issuer has no list of what it owes, so this checks the least it
    ///      can be, what the recorded vaults paid for claims they still hold, and
    ///      reports the most: every unit ever redeemed, at NAV. Claims held by
    ///      others lie in between and have to be looked up.
    function _checkOldIssuer(string memory json, Kept memory k, address[] memory funds) internal view {
        uint256 least = Vault(vm.parseJsonAddress(json, ".Vault")).deployedUsdc();
        for (uint256 n = 1; vm.keyExistsJson(json, string.concat(".", _vaultKey(n))); ++n) {
            least += Vault(vm.parseJsonAddress(json, string.concat(".", _vaultKey(n)))).deployedUsdc();
        }
        address issuer = vm.parseJsonAddress(json, ".IssuerStub");
        uint256 most;
        for (uint256 i; i < funds.length; ++i) {
            (uint256 nav,,) = k.oracle.getNav(funds[i]);
            most += FundToken(funds[i]).balanceOf(issuer) * nav / 1e30;
        }
        uint256 held = k.usdc.balanceOf(issuer);
        console.log("Old issuer, USDC (6dp): holds %s, owes at least %s, at most %s", held, least, most);
        require(held >= least, "old issuer cannot pay the claims the old vaults hold: fund it first");
    }

    function _deploy(Kept memory k, Settings memory s, address operator) internal returns (Deployed memory d) {
        d.registry = new FundRegistry(50, 300, 500);
        d.issuer = new IssuerStub(k.usdc, d.registry, k.oracle);
        d.claims = new ClaimToken();
        d.wrapper = new ClaimWrapper(k.usdc, d.registry, d.issuer, d.claims);
        d.pricer = new ClaimPricer(d.registry, k.oracle);
        d.vault = new Vault(k.usdc, d.registry, k.oracle, d.claims, d.wrapper, d.pricer);

        d.claims.setWrapper(address(d.wrapper));
        d.wrapper.setVault(address(d.vault));
        d.registry.setReporter(address(d.wrapper)); // without it, no part payment can be collected
        d.claims.setAllowlisted(address(d.wrapper), true);
        d.claims.setAllowlisted(address(d.vault), true);
        d.claims.setAllowlisted(operator, true);
        d.vault.setProtocolFee(s.protocolBps);
        d.vault.setPerformanceFee(s.performanceBps);
        d.vault.setTreasury(s.treasury);

        address[] memory funds = k.registry.funds();
        for (uint256 i; i < funds.length; ++i) {
            d.registry.listFund(funds[i], _convert(k.registry.getTerms(funds[i]), s.capUsdc));
            FundToken(funds[i]).setAllowlisted(address(d.wrapper), true);
            FundToken(funds[i]).setAllowlisted(address(d.issuer), true);
        }

        k.sleeve.setVault(address(d.vault));
        d.vault.setSleeve(address(k.sleeve));
    }

    /// @dev The old volatility term also covered the cost of money, now charged
    ///      on its own, and the old credit term was flat, now yearly. Halving one
    ///      and taking 80% of the other gives the testnet values chosen for ACRED
    ///      (800 to 400, 150 to 120) and keeps the funds in proportion.
    function _convert(IRegistryBeforeGates.Terms memory t, uint256 cap) internal pure returns (FundRegistry.Terms memory) {
        return FundRegistry.Terms({
            listed: true,
            settlementDelay: t.settlementDelay,
            window: t.window,
            maxAge: t.maxAge,
            rollPeriod: t.settlementDelay,
            volBps: t.volBps / 2,
            creditBps: uint16(uint256(t.creditBps) * 8 / 10),
            recoveryBps: t.recoveryBps,
            fillBps: 10_000,
            staleBpsPerDay: 10,
            exposureCapUsdc: cap,
            gatedCapUsdc: cap / 2,
            symbol: t.symbol
        });
    }

    function _bpsEnv(string memory name, uint256 fallback_) private view returns (uint16) {
        uint256 v = vm.envOr(name, fallback_);
        if (v > 10_000) revert OutOfRange(name, v);
        return uint16(v);
    }

    /// @dev The old deployment record with the new addresses, and the replaced ones under a version suffix.
    function _record(string memory old, Deployed memory d) internal returns (string memory) {
        string memory o = "next";
        vm.serializeJson(o, old);
        vm.serializeUint(o, "block", block.number);
        vm.serializeAddress(o, "VaultV3", vm.parseJsonAddress(old, ".Vault"));
        vm.serializeAddress(o, "FundRegistryV1", vm.parseJsonAddress(old, ".FundRegistry"));
        vm.serializeAddress(o, "IssuerStubV1", vm.parseJsonAddress(old, ".IssuerStub"));
        vm.serializeAddress(o, "ClaimTokenV1", vm.parseJsonAddress(old, ".ClaimToken"));
        vm.serializeAddress(o, "ClaimWrapperV1", vm.parseJsonAddress(old, ".ClaimWrapper"));
        vm.serializeAddress(o, "FundRegistry", address(d.registry));
        vm.serializeAddress(o, "IssuerStub", address(d.issuer));
        vm.serializeAddress(o, "ClaimToken", address(d.claims));
        vm.serializeAddress(o, "ClaimWrapper", address(d.wrapper));
        vm.serializeAddress(o, "ClaimPricer", address(d.pricer));
        return vm.serializeAddress(o, "Vault", address(d.vault));
    }
}
