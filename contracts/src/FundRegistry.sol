// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Listed funds and their pricing terms. Max 10 funds so the vault
///         can sum exposure in a bounded loop.
contract FundRegistry is Ownable {
    struct Terms {
        bool listed;
        uint64 settlementDelay; // seconds from request to payout
        uint64 window; // payout dates are rounded up to this step (seconds)
        uint64 maxAge; // NAV older than this halts trading (seconds)
        uint64 rollPeriod; // time between payout rounds once a claim is paid in part (seconds)
        uint16 volBps; // NAV movement term, scaled by sqrt(years of expected wait)
        uint16 creditBps; // issuer credit term, per year of expected wait
        uint16 recoveryBps; // value of claims after impairment, in bps of cost
        uint16 fillBps; // share of a claim each round is expected to pay; 10,000 = no gate, 0 = payouts paused
        uint16 staleBpsPerDay; // charge per day of NAV age
        uint256 exposureCapUsdc; // max USDC the vault may deploy into this fund (6dp)
        uint256 gatedCapUsdc; // the same cap while fillBps is below 10,000 (6dp)
        string symbol;
    }

    uint256 public constant MAX_FUNDS = 10;
    /// @notice Smallest share a round can be expected to pay. Anything lower counts as paused (0).
    uint16 public constant MIN_FILL_BPS = 500;
    uint64 public constant MAX_ROLL_PERIOD = 3650 days;
    uint16 private constant BPS = 10_000;

    uint16 public baseBps;
    uint16 public utilSlopeBps;
    /// @notice Yearly cost of the money tied up in a claim.
    uint16 public moneyBps;
    /// @notice ClaimWrapper: reports the share each part-paid round really paid.
    address public reporter;

    address[] private _funds;
    mapping(address => Terms) private _terms;

    event FundListed(address indexed fund, string symbol);
    event TermsUpdated(address indexed fund);
    event GlobalsUpdated(uint16 baseBps, uint16 utilSlopeBps, uint16 moneyBps);
    event FillUpdated(address indexed fund, uint16 fillBps, bool reported);
    event ReporterSet(address indexed reporter);

    error TooManyFunds();
    error NotListed(address fund);
    error BadTerms();
    error BadFill(uint16 fillBps);
    error OnlyReporter();

    constructor(uint16 baseBps_, uint16 utilSlopeBps_, uint16 moneyBps_) Ownable(msg.sender) {
        baseBps = baseBps_;
        utilSlopeBps = utilSlopeBps_;
        moneyBps = moneyBps_;
    }

    /// @notice List a fund, or update one already listed. See setTerms for fillBps.
    function listFund(address fund, Terms calldata t) external onlyOwner {
        if (!_terms[fund].listed) {
            if (_funds.length >= MAX_FUNDS) revert TooManyFunds();
            _funds.push(fund);
            emit FundListed(fund, t.symbol);
        }
        _setTerms(fund, t);
    }

    /// @notice Update a fund's terms. The live fillBps is kept and the one in `t`
    ///         ignored, so editing a cap can never lift a gate by accident.
    function setTerms(address fund, Terms calldata t) external onlyOwner {
        if (!_terms[fund].listed) revert NotListed(fund);
        _setTerms(fund, t);
    }

    function setGlobals(uint16 baseBps_, uint16 utilSlopeBps_, uint16 moneyBps_) external onlyOwner {
        baseBps = baseBps_;
        utilSlopeBps = utilSlopeBps_;
        moneyBps = moneyBps_;
        emit GlobalsUpdated(baseBps_, utilSlopeBps_, moneyBps_);
    }

    /// @notice Announce a gate (below 10,000), a pause (0), or its end (10,000).
    function setFill(address fund, uint16 fillBps) external onlyOwner {
        if (!_terms[fund].listed) revert NotListed(fund);
        _checkFill(fillBps);
        _terms[fund].fillBps = fillBps;
        emit FillUpdated(fund, fillBps, false);
    }

    function setReporter(address reporter_) external onlyOwner {
        reporter = reporter_;
        emit ReporterSet(reporter_);
    }

    /// @notice Record what a part-paid round really paid, so prices react before
    ///         the owner does. Can only lower the expected fill.
    function reportFill(address fund, uint16 fillBps) external {
        if (msg.sender != reporter) revert OnlyReporter();
        if (fillBps < MIN_FILL_BPS) fillBps = 0;
        if (fillBps >= _terms[fund].fillBps) return;
        _terms[fund].fillBps = fillBps;
        emit FillUpdated(fund, fillBps, true);
    }

    function _setTerms(address fund, Terms calldata t) private {
        if (t.recoveryBps > BPS || t.settlementDelay == 0 || t.gatedCapUsdc > t.exposureCapUsdc) revert BadTerms();
        if (t.rollPeriod == 0 || t.rollPeriod > MAX_ROLL_PERIOD) revert BadTerms();
        if (t.window != 0 && t.rollPeriod % t.window != 0) revert BadTerms();
        Terms storage live = _terms[fund];
        uint16 fillBps = live.listed ? live.fillBps : t.fillBps;
        _checkFill(fillBps);
        _terms[fund] = t;
        live.fillBps = fillBps;
        live.listed = true;
        emit TermsUpdated(fund);
    }

    function _checkFill(uint16 fillBps) private pure {
        if (fillBps > BPS || (fillBps != 0 && fillBps < MIN_FILL_BPS)) revert BadFill(fillBps);
    }

    function isListed(address fund) external view returns (bool) {
        return _terms[fund].listed;
    }

    function getTerms(address fund) external view returns (Terms memory) {
        return _terms[fund];
    }

    function fundCount() external view returns (uint256) {
        return _funds.length;
    }

    function fundAt(uint256 i) external view returns (address) {
        return _funds[i];
    }

    function funds() external view returns (address[] memory) {
        return _funds;
    }
}
