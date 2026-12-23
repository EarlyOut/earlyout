// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev The answer to "what will the vault pay for this claim", shared by the
///      Vault, which acts on it, and ClaimPricer, which works it out.
abstract contract QuoteTypes {
    enum Verdict {
        BUY,
        REFUSE,
        HALT
    }

    struct Quote {
        Verdict verdict;
        string reason;
        uint256 nav;
        uint64 navUpdatedAt;
        uint16 baseBps;
        uint16 utilBps;
        uint16 timeBps;
        uint16 creditBps;
        uint16 staleBps; // charge for the age of the NAV
        uint16 protocolBps; // Earlyout's sale fee, the last term the seller pays
        uint64 expectedWait; // seconds the money is expected to be out on average, gates included
        uint256 payout;
        uint256 saleFee; // protocolBps in USDC (6dp), sent to the treasury at sale
        uint256 capacityLeft;
    }
}
