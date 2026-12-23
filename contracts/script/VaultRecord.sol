// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";

/// @dev Replaced vaults stay in the deployment record as VaultV1, VaultV2 and so
///      on, because their claims are still settled at those addresses.
abstract contract VaultRecord is Script {
    /// @dev The first VaultV<n> key the record does not use yet.
    function _freeVaultKey(string memory json) internal view returns (string memory key) {
        for (uint256 n = 1;; ++n) {
            key = _vaultKey(n);
            if (!vm.keyExistsJson(json, string.concat(".", key))) return key;
        }
    }

    function _vaultKey(uint256 n) internal pure returns (string memory) {
        return string.concat("VaultV", vm.toString(n));
    }
}
