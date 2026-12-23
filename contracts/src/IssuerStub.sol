// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {FundRegistry} from "./FundRegistry.sol";
import {NavOracle} from "./NavOracle.sol";

/// @notice Stand-in for a fund issuer's redemption desk. Queues redemptions and
///         pays NAV in USDC once the payout date passes. Owner pre-funds USDC.
///         The owner can gate a fund: each round then pays only a share of what
///         is owed, and files the rest for the next round.
contract IssuerStub is Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdc;
    FundRegistry public immutable registry;
    NavOracle public immutable oracle;

    /// @notice What one settlement paid and what it carried over.
    struct Settlement {
        uint256 usdcPaid;
        uint256 rolled; // fund units left unpaid, filed under nextSettleAt
        uint64 nextSettleAt;
        uint256 nav; // NAV the round paid at (18dp)
        uint16 fillBps; // share of the claim the fund paid this round
    }

    uint16 private constant BPS = 10_000;
    /// @dev An unpaid part worth less than this (6dp) is paid with the rest.
    uint256 private constant DUST_USDC = 10_000;

    bool public failed;
    /// @dev Share held back per fund, so an unset fund pays in full.
    mapping(address => uint16) private _heldBackBps;

    // requester => fund => settleAt => fund token amount queued
    mapping(address => mapping(address => mapping(uint64 => uint256))) public pending;

    event RedemptionRequested(address indexed requester, address indexed fund, uint64 settleAt, uint256 amount);
    event RedemptionSettled(address indexed requester, address indexed fund, uint64 settleAt, uint256 amount, uint256 usdcPaid);
    event RedemptionRolled(address indexed requester, address indexed fund, uint64 settleAt, uint64 nextSettleAt, uint256 amount);
    event FillSet(address indexed fund, uint16 fillBps);
    event FailedSet(bool failed);

    error NotListed(address fund);
    error NothingPending();
    error NotDue(uint64 settleAt);
    error IssuerFailed();
    error ZeroAmount();
    error NoNav(address fund);
    error NavStale(address fund, uint64 updatedAt, uint64 maxAge);
    error OracleReportsFailure(address fund);
    error PayoutsPaused(address fund);
    error BadFill(uint16 fillBps);

    constructor(IERC20 usdc_, FundRegistry registry_, NavOracle oracle_) Ownable(msg.sender) {
        usdc = usdc_;
        registry = registry_;
        oracle = oracle_;
    }

    function setFailed(bool failed_) external onlyOwner {
        failed = failed_;
        emit FailedSet(failed_);
    }

    /// @notice Set the share of each claim this fund pays per round. 10,000 pays in full, 0 pays nothing.
    function setFill(address fund, uint16 fillBps_) external onlyOwner {
        if (fillBps_ > BPS) revert BadFill(fillBps_);
        _heldBackBps[fund] = BPS - fillBps_;
        emit FillSet(fund, fillBps_);
    }

    function fillBps(address fund) public view returns (uint16) {
        return BPS - _heldBackBps[fund];
    }

    function requestRedemption(address fund, uint256 amount) external returns (uint64 settleAt) {
        FundRegistry.Terms memory t = registry.getTerms(fund);
        if (!t.listed) revert NotListed(fund);
        if (amount == 0) revert ZeroAmount();

        IERC20(fund).safeTransferFrom(msg.sender, address(this), amount);

        uint256 raw = block.timestamp + t.settlementDelay;
        settleAt = uint64(t.window == 0 ? raw : ((raw + t.window - 1) / t.window) * t.window);

        pending[msg.sender][fund][settleAt] += amount;
        emit RedemptionRequested(msg.sender, fund, settleAt, amount);
    }

    /// @notice Pay the caller what this round owes on `settleAt`, and file any
    ///         unpaid part under the next round.
    function settle(address fund, uint64 settleAt) external returns (Settlement memory s) {
        uint256 amount;
        bytes memory problem;
        (s, amount, problem) = _preview(msg.sender, fund, settleAt);
        // Collection is permissionless and final, so it never locks in a missing,
        // stale or failed NAV, or a round that pays nothing.
        if (problem.length != 0) {
            assembly ("memory-safe") {
                revert(add(problem, 0x20), mload(problem))
            }
        }

        delete pending[msg.sender][fund][settleAt];
        if (s.rolled > 0) {
            pending[msg.sender][fund][s.nextSettleAt] += s.rolled;
            emit RedemptionRolled(msg.sender, fund, settleAt, s.nextSettleAt, s.rolled);
        }
        emit RedemptionSettled(msg.sender, fund, settleAt, amount - s.rolled, s.usdcPaid);
        usdc.safeTransfer(msg.sender, s.usdcPaid);
    }

    /// @notice Whether settle would pay `requester` now.
    function canSettle(address requester, address fund, uint64 settleAt) external view returns (bool) {
        (Settlement memory s,, bytes memory problem) = _preview(requester, fund, settleAt);
        return problem.length == 0 && usdc.balanceOf(address(this)) >= s.usdcPaid;
    }

    /// @dev What a settlement now would do, or the error that stops it. One
    ///      function for both, so canSettle cannot drift from settle.
    function _preview(address requester, address fund, uint64 settleAt)
        private
        view
        returns (Settlement memory s, uint256 amount, bytes memory problem)
    {
        if (failed) return (s, 0, abi.encodeWithSelector(IssuerFailed.selector));
        if (block.timestamp < settleAt) return (s, 0, abi.encodeWithSelector(NotDue.selector, settleAt));
        amount = pending[requester][fund][settleAt];
        if (amount == 0) return (s, 0, abi.encodeWithSelector(NothingPending.selector));

        (uint256 nav, uint64 updatedAt, uint8 status) = oracle.getNav(fund);
        FundRegistry.Terms memory t = registry.getTerms(fund);
        if (status == oracle.STATUS_FAILED()) {
            return (s, amount, abi.encodeWithSelector(OracleReportsFailure.selector, fund));
        }
        if (nav == 0) return (s, amount, abi.encodeWithSelector(NoNav.selector, fund));
        if (block.timestamp > updatedAt && block.timestamp - updatedAt > t.maxAge) {
            return (s, amount, abi.encodeWithSelector(NavStale.selector, fund, updatedAt, t.maxAge));
        }
        s.nav = nav;
        s.fillBps = fillBps(fund);
        if (s.fillBps == 0) return (s, amount, abi.encodeWithSelector(PayoutsPaused.selector, fund));

        s.rolled = amount - amount * s.fillBps / BPS;
        if (s.rolled * nav / 1e30 < DUST_USDC) s.rolled = 0;
        if (s.rolled > 0) {
            uint256 rounds = (block.timestamp - settleAt) / t.rollPeriod + 1;
            s.nextSettleAt = uint64(settleAt + rounds * t.rollPeriod);
        }
        s.usdcPaid = (amount - s.rolled) * nav / 1e30;
    }
}
