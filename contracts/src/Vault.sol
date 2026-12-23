// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {FundRegistry} from "./FundRegistry.sol";
import {NavOracle} from "./NavOracle.sol";
import {ClaimToken} from "./ClaimToken.sol";
import {ClaimWrapper} from "./ClaimWrapper.sol";
import {UsycSleeve} from "./UsycSleeve.sol";
import {ClaimPricer} from "./ClaimPricer.sol";
import {QuoteTypes} from "./QuoteTypes.sol";

/// @notice USDC vault that buys redemption claims at NAV minus a spread that
///         names its reasons, and collects from the fund at payout. A fund may
///         pay a claim in several rounds; each payment arrives when it is made,
///         and the rest is carried as a claim on the next payout date.
contract Vault is ERC4626, ERC1155Holder, Ownable, ReentrancyGuard, QuoteTypes {
    using SafeERC20 for IERC20;

    /// @dev Carried value runs on a straight line from (t0, value0) at `rate`
    ///      until settleAt, then holds at target. Each fund keeps the sum of its
    ///      unmatured lines as two running totals, so totalAssets never loops
    ///      over open claims. Once folded, a position carries value0 and no line.
    struct Position {
        uint256 amount; // claim units held (18dp)
        uint256 cost; // USDC paid for them (6dp)
        uint256 value0; // carried value at t0 (6dp)
        uint256 target; // USDC expected at payout, net of the performance fee (6dp)
        uint256 rate; // (target - value0) * 1e18 / (settleAt - t0)
        uint256 grossTarget; // the same before the performance fee, at the NAV it was booked at (6dp)
        uint64 t0; // last checkpoint
        uint64 settleAt; // payout date, cached from ClaimToken
        bool folded; // matured and moved into maturedValue
        uint16 feeShareBps; // Earlyout's share of this position's gain
        uint8 lateStage; // LATE_*: how far an unpaid claim has been marked down
        uint64 markedAt; // when it last was
    }

    uint256 private constant BPS = 10_000;
    uint256 private constant YEAR = 365 days;
    uint256 private constant WAD = 1e18;
    /// @dev Matured queue entries folded automatically per fund on each sale,
    ///      buy, settlement, deposit or withdrawal. fold() clears any backlog.
    uint256 private constant AUTO_FOLD = 32;

    uint8 private constant LATE_AT_COST = 1;
    uint8 private constant LATE_AT_RECOVERY = 2;
    uint8 private constant LATE_WRITTEN_OFF = 3;
    /// @notice How long after its payout date an unpaid claim can be marked down to cost.
    uint64 public constant LATE_GRACE = 3 days;
    /// @notice How long after that it can be marked down to its recovery value.
    uint64 public constant LATE_RECOVERY = 30 days;

    IERC20 public immutable usdc;
    FundRegistry public immutable registry;
    NavOracle public immutable oracle;
    ClaimToken public immutable claims;
    ClaimWrapper public immutable wrapper;

    mapping(uint256 => Position) public positions;
    mapping(address => uint256) public fundCost; // USDC deployed per fund, at cost
    mapping(address => bool) public impaired;
    /// @notice Impaired funds the owner no longer expects to pay, so they do not hold deposits closed.
    mapping(address => bool) public writtenOff;
    /// @dev Per fund: unmatured value at time t is (accBase + accRate * t) / 1e18.
    mapping(address => int256) public accBase;
    mapping(address => uint256) public accRate;
    /// @notice Per fund: carried value of positions that reached their payout date and were folded.
    mapping(address => uint256) public maturedValue;
    /// @dev Per fund: claim ids in payout-date order; entries before queueHead are folded.
    mapping(address => uint256[]) private _queue;
    mapping(address => uint256) public queueHead;
    mapping(uint256 => bool) private _queued;
    mapping(uint256 => uint64) private _due;
    /// @dev Per fund: claims dropped to cost, in the order they were.
    mapping(address => uint256[]) private _marks;
    /// @dev Per fund: entries before these in _queue and _marks can no longer be marked down.
    mapping(address => uint256) private _queueSeen;
    mapping(address => uint256) private _marksSeen;
    /// @notice Per fund: claims marked late and neither paid nor written off. Deposits pause above zero.
    mapping(address => uint256) public lateCount;
    uint256 public deployedUsdc;
    /// @notice Works out prices and gate markdowns.
    ClaimPricer public pricer;
    /// @notice Where idle USDC earns Treasury yield as USYC. Zero when unused.
    UsycSleeve public sleeve;

    /// @notice Hard caps on Earlyout's fees, fixed in code.
    uint16 public constant MAX_PROTOCOL_BPS = 200;
    uint16 public constant MAX_PERFORMANCE_BPS = 3000;
    /// @notice Sale fee: a fifth spread term the seller pays, sent to the treasury at sale.
    uint16 public protocolBps;
    /// @notice Performance fee: Earlyout's share of each claim's realised gain, paid when it settles or is sold on.
    uint16 public performanceBps;
    /// @notice Where both fees go.
    address public treasury;

    event ClaimSold(
        uint256 indexed claimId,
        address indexed receiver,
        uint256 amount,
        uint256 usdcPaid,
        uint256 nav,
        uint16 baseBps,
        uint16 utilBps,
        uint16 timeBps,
        uint16 creditBps,
        uint16 staleBps
    );
    event ClaimBought(uint256 indexed claimId, address indexed buyer, uint256 amount, uint256 usdcCost);
    event ClaimSettled(uint256 indexed claimId, uint256 usdcCollected);
    event ClaimRolled(uint256 indexed claimId, uint256 indexed newClaimId, uint256 amount, uint256 cost, uint256 nav);
    event ClaimMarkedLate(uint256 indexed claimId, uint8 stage, uint256 value);
    event ClaimWrittenOff(uint256 indexed claimId);
    event PricerSet(address indexed pricer);
    event FundImpaired(address indexed fund);
    event FundRecovered(address indexed fund);
    event FundWrittenOff(address indexed fund);
    event SleeveSet(address indexed sleeve);
    event ProtocolFeeSet(uint16 bps);
    event PerformanceFeeSet(uint16 bps);
    event TreasurySet(address indexed treasury);
    event SaleFeePaid(uint256 indexed claimId, address indexed treasury, uint256 amount);
    event PerformanceFeePaid(uint256 indexed claimId, address indexed treasury, uint256 amount);

    error NotBuyable(Verdict verdict, string reason);
    error BelowMinPayout(uint256 payout, uint256 minPayout);
    error AboveMaxCost(uint256 cost, uint256 maxCost);
    error ZeroAmount();
    error UnknownClaim(uint256 claimId);
    error NotHeld(uint256 claimId, uint256 held);
    error NotDue(uint64 settleAt);
    error AlreadyDue(uint64 settleAt);
    error IssuerNotFailed(address fund);
    error IssuerStillFailed(address fund);
    error NotImpaired(address fund);
    error FundNotListed(address fund);
    error SleeveNotEmpty();
    error SleeveShort();
    error FeeTooHigh(uint16 bps, uint16 cap);
    error BadTreasury(address treasury);
    error BadPricer();
    error NotOverdue(uint256 claimId);
    error NotAtRecovery(uint256 claimId);

    constructor(
        IERC20 usdc_,
        FundRegistry registry_,
        NavOracle oracle_,
        ClaimToken claims_,
        ClaimWrapper wrapper_,
        ClaimPricer pricer_
    ) ERC20("Earlyout USDC Vault", "eoUSDC") ERC4626(usdc_) Ownable(msg.sender) {
        usdc = usdc_;
        registry = registry_;
        oracle = oracle_;
        claims = claims_;
        wrapper = wrapper_;
        treasury = msg.sender;
        setPricer(pricer_);
    }

    // ---------------------------------------------------------------- pricing

    function quote(uint256 claimId, uint256 amount) public view returns (Quote memory q) {
        (address fund, uint64 settleAt) = _meta(claimId);
        if (fund == address(0)) revert UnknownClaim(claimId);
        return _quote(fund, settleAt, amount);
    }

    /// @notice Price a claim before it exists: the payout date is derived the
    ///         way IssuerStub derives it, so the Sell screen can show the
    ///         verdict before anything moves.
    function quoteFund(address fund, uint256 amount) external view returns (Quote memory) {
        if (!registry.isListed(fund)) revert FundNotListed(fund);
        return _quote(fund, pricer.payoutDate(fund), amount);
    }

    function _quote(address fund, uint64 settleAt, uint256 amount) private view returns (Quote memory) {
        return pricer.quote(
            ClaimPricer.PoolState({
                assets: totalAssets(),
                deployed: deployedUsdc,
                fundCost: fundCost[fund],
                cash: idleUsdc() + sleeveValue(),
                protocolBps: protocolBps,
                impaired: impaired[fund],
                late: lateCount[fund] > 0
            }),
            fund,
            settleAt,
            amount
        );
    }

    /// @notice Price a buyer pays the vault for a claim it holds: NAV minus the
    ///         time and credit terms, and never less than leaves liquidity
    ///         providers with the value they carry it at, after Earlyout's fee.
    function buyPrice(uint256 claimId, uint256 amount) public view returns (uint256 price) {
        (address fund, uint64 settleAt) = _meta(claimId);
        if (fund == address(0)) revert UnknownClaim(claimId);
        price = pricer.buyValue(fund, settleAt, amount);
        Position storage p = positions[claimId];
        if (p.amount == 0) return price;
        uint256 floor = pricer.afterGate(fund, positionValue(claimId), p.cost);
        if (floor > p.cost) floor = p.cost + Math.mulDiv(floor - p.cost, BPS, BPS - p.feeShareBps, Math.Rounding.Ceil);
        // Two units cover the rounding in the shares of cost and value a part sale takes.
        price = Math.max(price, Math.mulDiv(floor, amount, p.amount, Math.Rounding.Ceil) + 2);
    }

    // ---------------------------------------------------------------- trading

    /// @notice Sell `amount` of a claim to the vault. The claim moves first,
    ///         then USDC goes to `receiver`.
    function sell(uint256 claimId, uint256 amount, uint256 minPayout, address receiver)
        external
        nonReentrant
        returns (uint256 payout)
    {
        Quote memory q = quote(claimId, amount);
        if (q.verdict != Verdict.BUY) revert NotBuyable(q.verdict, q.reason);
        if (q.payout < minPayout) revert BelowMinPayout(q.payout, minPayout);
        payout = q.payout;

        claims.safeTransferFrom(msg.sender, address(this), claimId, amount, "");
        uint256 paid = payout + q.saleFee;
        _bookSale(claimId, amount, paid, amount * q.nav / 1e30);

        _ensureIdle(paid);
        usdc.safeTransfer(receiver, payout);
        if (q.saleFee > 0) {
            usdc.safeTransfer(treasury, q.saleFee);
            emit SaleFeePaid(claimId, treasury, q.saleFee);
        }
        emit ClaimSold(claimId, receiver, amount, payout, q.nav, q.baseBps, q.utilBps, q.timeBps, q.creditBps, q.staleBps);
    }

    /// @dev Both the payout and the sale fee left liquidity providers' cash, so
    ///      both are cost (`paid`).
    function _bookSale(uint256 claimId, uint256 amount, uint256 paid, uint256 gross) private {
        (address fund, uint64 settleAt) = _meta(claimId);
        uint256 value = _netTarget(gross, paid, performanceBps);
        _book(fund, claimId, settleAt, Lot(amount, paid, gross, pricer.bookValue(fund, paid, value), performanceBps));
        fundCost[fund] += paid;
        deployedUsdc += paid;
    }

    /// @dev Units joining a position: a sale, or the unpaid part of a settled claim.
    struct Lot {
        uint256 amount;
        uint256 cost;
        uint256 gross; // value at NAV
        uint256 value; // carried value on joining
        uint16 feeShareBps;
    }

    /// @dev Adds a lot to the claim's position. The accrual runs from its
    ///      carried value toward the net target: the gross amount expected at
    ///      payout minus Earlyout's share of the expected gain. A lot whose
    ///      payout date has passed joins the matured total instead.
    function _book(address fund, uint256 claimId, uint64 settleAt, Lot memory lot) private {
        _fold(fund, AUTO_FOLD);
        Position storage p = positions[claimId];
        bool due = block.timestamp >= settleAt;
        if (p.amount == 0) {
            p.settleAt = settleAt;
            p.folded = due;
            if (!_queued[claimId]) _enqueue(fund, claimId, settleAt);
        } else if (due) {
            _mature(fund, p);
        } else {
            uint256 v = positionValue(claimId);
            _removeAccrual(fund, p);
            p.value0 = v;
        }

        uint256 cost = p.cost + lot.cost;
        if (cost > 0) {
            // To the nearest bp: rounding down would let dust sales wear the share away after a fee cut.
            p.feeShareBps = uint16((p.cost * p.feeShareBps + lot.cost * lot.feeShareBps + cost / 2) / cost);
        }
        p.amount += lot.amount;
        p.cost = cost;
        p.grossTarget += lot.gross;
        p.target = _netTarget(p.grossTarget, cost, p.feeShareBps);
        // Units joining a claim already marked late are marked down with it.
        uint256 value = pricer.lateValue(fund, lot.value, lot.cost, p.lateStage);
        p.value0 += value;
        if (due) {
            maturedValue[fund] += value;
        } else {
            p.t0 = uint64(block.timestamp);
            _addAccrual(fund, p);
        }
    }

    function _meta(uint256 claimId) private view returns (address fund, uint64 settleAt) {
        return claims.meta(claimId);
    }

    function _netTarget(uint256 gross, uint256 cost, uint16 feeShareBps) private pure returns (uint256) {
        return gross - performanceFee(cost, gross, feeShareBps);
    }
    /// @notice Buy `amount` of a claim the vault holds. Buyer must be allowlisted on ClaimToken.
    function buy(uint256 claimId, uint256 amount, uint256 maxCost) external nonReentrant returns (uint256 cost) {
        if (amount == 0) revert ZeroAmount();
        Position storage p = positions[claimId];
        if (p.amount < amount) revert NotHeld(claimId, p.amount);
        (address fund, uint64 settleAt) = _meta(claimId);
        if (block.timestamp >= settleAt) revert AlreadyDue(settleAt);
        Quote memory q = quote(claimId, amount);
        if (q.verdict == Verdict.HALT) revert NotBuyable(q.verdict, q.reason);

        cost = buyPrice(claimId, amount);
        if (cost > maxCost) revert AboveMaxCost(cost, maxCost);

        _fold(fund, AUTO_FOLD);
        uint256 v = positionValue(claimId);
        _removeAccrual(fund, p);
        uint256 costShare = p.cost * amount / p.amount;
        uint256 fee = performanceFee(costShare, cost, p.feeShareBps);
        p.value0 = v - v * amount / p.amount;
        p.grossTarget -= p.grossTarget * amount / p.amount;
        p.amount -= amount;
        p.cost -= costShare;
        p.target = _netTarget(p.grossTarget, p.cost, p.feeShareBps);
        p.t0 = uint64(block.timestamp);
        if (p.amount == 0) delete positions[claimId]; // the queue entry stays; fold skips it
        else _addAccrual(fund, p);
        _releaseCost(fund, costShare);

        usdc.safeTransferFrom(msg.sender, address(this), cost);
        _payPerformanceFee(claimId, fee);
        emit ClaimBought(claimId, msg.sender, amount, cost);
        // Last: it calls the buyer, who must not see a share price that still counts the fee.
        claims.safeTransferFrom(address(this), msg.sender, claimId, amount, "");
    }

    /// @notice After the payout date, collect what the fund pays this round. Any
    ///         unpaid part moves to the claim on the next payout date.
    function settle(uint256 claimId) external nonReentrant returns (uint256 received) {
        return _settle(claimId);
    }

    function _settle(uint256 claimId) private returns (uint256 received) {
        Position storage p = positions[claimId];
        uint256 amount = p.amount;
        if (amount == 0) revert NotHeld(claimId, 0);
        (address fund, uint64 settleAt) = _meta(claimId);
        if (block.timestamp < settleAt) revert NotDue(settleAt);

        if (!wrapper.isCollected(claimId)) wrapper.collect(claimId);
        uint256 newClaimId;
        uint256 rolled;
        (received, newClaimId, rolled) = wrapper.redeem(claimId, amount);

        _fold(fund, AUTO_FOLD);
        _mature(fund, p);
        maturedValue[fund] -= p.value0;
        if (_isLate(p.lateStage)) --lateCount[fund];
        uint16 feeShareBps = p.feeShareBps;
        uint256 paidCost = p.cost;
        uint256 rolledCost = paidCost * rolled / amount;
        paidCost -= rolledCost;
        delete positions[claimId];

        _releaseCost(fund, paidCost);
        emit ClaimSettled(claimId, received);
        if (rolled > 0) _roll(fund, claimId, newClaimId, rolled, rolledCost, feeShareBps);
        if (!impaired[fund]) _payPerformanceFee(claimId, performanceFee(paidCost, received, feeShareBps));
    }

    function _releaseCost(address fund, uint256 cost) private {
        fundCost[fund] -= cost;
        deployedUsdc -= cost;
    }

    /// @dev Books the unpaid part of a settled claim under its next payout date,
    ///      marked to the NAV the round paid at, less the cost of waiting.
    function _roll(address fund, uint256 claimId, uint256 newClaimId, uint256 amount, uint256 cost, uint16 feeShareBps)
        private
    {
        ClaimWrapper.Collected memory c = wrapper.collected(claimId);
        uint256 gross = amount * c.nav / 1e30;
        uint256 value = pricer.valueUntil(fund, _netTarget(gross, cost, feeShareBps), c.nextSettleAt);
        emit ClaimRolled(claimId, newClaimId, amount, cost, c.nav);
        _book(fund, newClaimId, c.nextSettleAt, Lot(amount, cost, gross, value, feeShareBps));
    }

    /// @notice Earlyout's share of the actual gain on claims that cost `cost`
    ///         and brought in `received`. Zero on a loss.
    function performanceFee(uint256 cost, uint256 received, uint16 feeShareBps) public pure returns (uint256) {
        return received > cost ? (received - cost) * feeShareBps / BPS : 0;
    }

    function _payPerformanceFee(uint256 claimId, uint256 fee) private {
        if (fee == 0) return;
        usdc.safeTransfer(treasury, fee);
        emit PerformanceFeePaid(claimId, treasury, fee);
    }

    // ---------------------------------------------------------------- late and failed claims

    /// @notice Stop carrying an unpaid claim at full value. Anyone can call it:
    ///         LATE_GRACE after the payout date the claim drops to its cost, and
    ///         LATE_RECOVERY after that to its recovery value. If the money is
    ///         there after all, the claim is settled instead.
    function markOverdue(uint256 claimId) external nonReentrant {
        Position storage p = positions[claimId];
        if (p.amount == 0) revert NotHeld(claimId, 0);
        (address fund,) = _meta(claimId);
        uint8 stage = p.lateStage;
        uint256 from = stage == 0 ? uint256(p.settleAt) + LATE_GRACE : uint256(p.markedAt) + LATE_RECOVERY;
        // An impaired fund is already written down.
        if (impaired[fund] || stage >= LATE_AT_RECOVERY || block.timestamp <= from) revert NotOverdue(claimId);
        // Asked up front, not by catching a failed settle: a caller could make that fail by sending too little gas.
        if (wrapper.canCollect(claimId)) {
            _settle(claimId);
            return;
        }

        _mature(fund, p);
        if (stage == 0) ++lateCount[fund];
        ++stage;
        uint256 mark = pricer.lateValue(fund, p.value0, p.cost, stage);
        maturedValue[fund] -= p.value0 - mark;
        p.value0 = mark;
        p.lateStage = stage;
        p.markedAt = uint64(block.timestamp);
        if (stage == LATE_AT_COST) _marks[fund].push(claimId);
        emit ClaimMarkedLate(claimId, stage, mark);
    }

    /// @notice Accept that a claim at its recovery value may never pay, so it no
    ///         longer holds deposits closed. A later payment still reaches the pool.
    function writeOff(uint256 claimId) external onlyOwner {
        Position storage p = positions[claimId];
        if (p.lateStage != LATE_AT_RECOVERY) revert NotAtRecovery(claimId);
        p.lateStage = LATE_WRITTEN_OFF;
        (address fund,) = _meta(claimId);
        --lateCount[fund];
        emit ClaimWrittenOff(claimId);
    }

    function _isLate(uint8 stage) private pure returns (bool) {
        return stage == LATE_AT_COST || stage == LATE_AT_RECOVERY;
    }

    function _failed(address fund) private view returns (bool) {
        (,, uint8 status) = oracle.getNav(fund);
        return status == oracle.STATUS_FAILED();
    }

    /// @notice Once the oracle reports the issuer failed, write the fund's
    ///         claims down to recoveryBps of cost. One transaction, every LP.
    function markImpaired(address fund) external {
        if (!_failed(fund)) revert IssuerNotFailed(fund);
        impaired[fund] = true;
        emit FundImpaired(fund);
    }

    /// @notice Owner may lift a writedown once the oracle reports the issuer is back.
    function clearImpaired(address fund) external onlyOwner {
        if (!impaired[fund]) revert NotImpaired(fund);
        if (_failed(fund)) revert IssuerStillFailed(fund);
        impaired[fund] = false;
        writtenOff[fund] = false;
        emit FundRecovered(fund);
    }

    /// @notice Accept that an impaired fund may never pay, so it no longer holds
    ///         deposits closed. Ends when the write-down is lifted.
    function writeOffFund(address fund) external onlyOwner {
        if (!impaired[fund]) revert NotImpaired(fund);
        writtenOff[fund] = true;
        emit FundWrittenOff(fund);
    }

    // ---------------------------------------------------------------- accounting

    /// @notice The vault's carried value of a claim before any gate markdown:
    ///         linear from purchase to payout date toward its value at the
    ///         purchase NAV, flat after, and lower once marked late.
    function positionValue(uint256 claimId) public view returns (uint256) {
        Position storage p = positions[claimId];
        if (p.amount == 0) return 0;
        if (p.folded) return p.value0;
        if (block.timestamp >= p.settleAt) return p.target;
        return p.value0 + p.rate * (block.timestamp - p.t0) / WAD;
    }

    /// @notice Move up to `maxSteps` claims that reached their payout date out
    ///         of the fund's running totals. Anyone may call it; it never
    ///         changes totalAssets, only the gas totalAssets costs.
    function fold(address fund, uint256 maxSteps) external {
        _fold(fund, maxSteps);
    }

    function _fold(address fund, uint256 maxSteps) private {
        uint256[] storage q = _queue[fund];
        uint256 h = queueHead[fund];
        uint256 end = h + maxSteps < q.length ? h + maxSteps : q.length;
        while (h < end && _due[q[h]] <= block.timestamp) {
            uint256 id = q[h];
            Position storage p = positions[id];
            if (p.amount != 0) _mature(fund, p);
            _queued[id] = false;
            ++h;
        }
        queueHead[fund] = h;
        (_queueSeen[fund], _marksSeen[fund],) = _nextMarkable(fund, maxSteps);
    }

    /// @dev Looks for a claim markOverdue would mark down (or settle) now. Both
    ///      lists run in time order, so it stops at the first claim that is not
    ///      late enough yet. It steps over at most `maxSteps` entries of each that
    ///      are done with, and returns how far it got, so _fold never repeats them.
    function _nextMarkable(address fund, uint256 maxSteps) private view returns (uint256 i, uint256 j, bool found) {
        uint256[] storage q = _queue[fund];
        i = _queueSeen[fund];
        uint256 end = Math.min(Math.saturatingAdd(i, maxSteps), q.length);
        for (; i < end && block.timestamp > uint256(_due[q[i]]) + LATE_GRACE; ++i) {
            Position storage p = positions[q[i]];
            if (p.amount != 0 && p.lateStage == 0) {
                found = true;
                break;
            }
        }
        uint256[] storage m = _marks[fund];
        j = _marksSeen[fund];
        end = Math.min(Math.saturatingAdd(j, maxSteps), m.length);
        for (; j < end; ++j) {
            // Paid claims are gone and never marked again: a claim is paid only once its round is collected.
            Position storage p = positions[m[j]];
            if (p.lateStage == LATE_AT_COST) return (i, j, found || block.timestamp > uint256(p.markedAt) + LATE_RECOVERY);
        }
    }

    /// @dev Moves a position that reached its payout date from its line into maturedValue.
    function _mature(address fund, Position storage p) private {
        if (p.folded) return;
        _removeAccrual(fund, p);
        p.value0 = p.target;
        p.folded = true;
        maturedValue[fund] += p.target;
    }

    function _foldAll() private {
        uint256 n = registry.fundCount();
        for (uint256 i; i < n; ++i) {
            _fold(registry.fundAt(i), AUTO_FOLD);
        }
    }

    /// @dev Appends the id and moves it back past any later payout date, so
    ///      the queue stays ordered if a fund's terms change, or a part rolls into
    ///      a round that is already due.
    function _enqueue(address fund, uint256 claimId, uint64 settleAt) private {
        uint256[] storage q = _queue[fund];
        _due[claimId] = settleAt;
        _queued[claimId] = true;
        q.push(claimId);
        uint256 head = _queueSeen[fund];
        for (uint256 i = q.length - 1; i > head && _due[q[i - 1]] > settleAt; --i) {
            (q[i - 1], q[i]) = (q[i], q[i - 1]);
        }
    }

    /// @dev Sets the position's rate from value0 to target, then adds its line to the totals.
    function _addAccrual(address fund, Position storage p) private {
        if (p.target < p.value0) p.value0 = p.target; // never carry above what payout is worth
        p.rate = (p.target - p.value0) * WAD / (p.settleAt - p.t0);
        accBase[fund] += int256(p.value0 * WAD) - int256(p.rate * p.t0);
        accRate[fund] += p.rate;
    }

    function _removeAccrual(address fund, Position storage p) private {
        accBase[fund] -= int256(p.value0 * WAD) - int256(p.rate * p.t0);
        accRate[fund] -= p.rate;
    }

    // ---------------------------------------------------------------- settings

    /// @notice Replace the pricing contract. Open claims keep their cost and target,
    ///         but gate markdowns and recovery values follow the new one at once.
    function setPricer(ClaimPricer pricer_) public onlyOwner {
        if (address(pricer_).code.length == 0) revert BadPricer();
        pricer = pricer_;
        emit PricerSet(address(pricer_));
    }

    /// @notice Set the sale fee. Applies to sales after this call.
    function setProtocolFee(uint16 bps) external onlyOwner {
        if (bps > MAX_PROTOCOL_BPS) revert FeeTooHigh(bps, MAX_PROTOCOL_BPS);
        protocolBps = bps;
        emit ProtocolFeeSet(bps);
    }

    /// @notice Set the performance fee. Open claims keep the rate they were bought under.
    function setPerformanceFee(uint16 bps) external onlyOwner {
        if (bps > MAX_PERFORMANCE_BPS) revert FeeTooHigh(bps, MAX_PERFORMANCE_BPS);
        performanceBps = bps;
        emit PerformanceFeeSet(bps);
    }

    /// @notice Set where fees go. Never zero, never the vault itself.
    function setTreasury(address t) external onlyOwner {
        if (t == address(0) || t == address(this)) revert BadTreasury(t);
        treasury = t;
        emit TreasurySet(t);
    }

    // ---------------------------------------------------------------- USYC sleeve

    /// @notice Point the vault at a USYC sleeve (or zero to stop). The old
    ///         sleeve must be empty, so no value is left behind.
    function setSleeve(address sleeve_) external onlyOwner {
        if (address(sleeve) != address(0)) {
            if (sleeve.value() > 0) revert SleeveNotEmpty();
            usdc.forceApprove(address(sleeve), 0);
        }
        sleeve = UsycSleeve(sleeve_);
        if (sleeve_ != address(0)) usdc.forceApprove(sleeve_, type(uint256).max);
        emit SleeveSet(sleeve_);
    }

    /// @notice Move idle USDC into USYC.
    function sweepToSleeve(uint256 amount) external onlyOwner {
        sleeve.subscribe(amount);
    }

    /// @notice Bring at least `amount` USDC back from USYC.
    function pullFromSleeve(uint256 amount) external onlyOwner {
        sleeve.withdrawUsdc(amount);
    }

    /// @notice USYC value the vault can draw on: zero unless the sleeve also
    ///         points back at this vault, so a repointed sleeve is never
    ///         counted by two vaults.
    function sleeveValue() public view returns (uint256) {
        return _sleeveLive() ? sleeve.value() : 0;
    }

    function _sleeveLive() private view returns (bool) {
        return address(sleeve) != address(0) && sleeve.vault() == address(this);
    }

    /// @dev Tops idle USDC up from the sleeve when a payment needs more than is
    ///      idle. Repeat pulls cover a redemption fee the first one missed; each
    ///      shortfall is the fee on the last, so it shrinks to dust fast.
    function _ensureIdle(uint256 need) private {
        if (idleUsdc() >= need || !_sleeveLive()) return;
        for (uint256 i; i < 4 && idleUsdc() < need; ++i) {
            sleeve.withdrawUsdc(need - idleUsdc() + 2); // 2 units of margin for rounding on dust redemptions
        }
        if (idleUsdc() < need) revert SleeveShort();
    }

    function idleUsdc() public view returns (uint256) {
        return usdc.balanceOf(address(this));
    }

    /// @dev Idle USDC plus each open claim's carried value, less a markdown
    ///      while its fund is gated, or cost times recoveryBps where the fund is
    ///      impaired. Gains accrue over time, so settling a claim that pays in
    ///      full and was never gated realises only NAV drift.
    function totalAssets() public view override returns (uint256 total) {
        total = idleUsdc() + sleeveValue();
        uint256 n = registry.fundCount();
        for (uint256 i; i < n; ++i) {
            address fund = registry.fundAt(i);
            uint256 cost = fundCost[fund];
            if (cost == 0) continue;
            total += impaired[fund] ? pricer.recoveryValue(fund, cost) : pricer.afterGate(fund, _fundValue(fund), cost);
        }
    }

    /// @dev maturedValue plus the running line, with queue entries that matured
    ///      but are not folded yet swapped from their line to their target.
    function _fundValue(address fund) private view returns (uint256) {
        int256 running = accBase[fund] + int256(accRate[fund] * block.timestamp);
        uint256 matured = maturedValue[fund];
        uint256[] storage q = _queue[fund];
        for (uint256 h = queueHead[fund]; h < q.length && _due[q[h]] <= block.timestamp; ++h) {
            Position storage p = positions[q[h]];
            if (p.amount == 0 || p.folded) continue;
            running -= int256(p.value0 * WAD) + int256(p.rate * (block.timestamp - p.t0));
            matured += p.target;
        }
        return matured + (running > 0 ? uint256(running) / WAD : 0);
    }

    /// @dev Deposits and withdrawals fold matured claims first. Folding never
    ///      changes totalAssets; it only keeps the view loop short.
    function _deposit(address caller, address receiver, uint256 assets, uint256 shares) internal override {
        _foldAll();
        super._deposit(caller, receiver, assets, shares);
    }

    function _withdraw(address caller, address receiver, address owner_, uint256 assets, uint256 shares)
        internal
        override
    {
        _foldAll();
        _ensureIdle(assets);
        super._withdraw(caller, receiver, owner_, assets, shares);
    }

    /// @dev LP flows are paused while the share price is about to move for a fund
    ///      the vault has money in, so nobody can trade against it.
    ///      0 = open. 1 = entries paused: the fund is impaired and not written off,
    ///      or was and the oracle says it recovered; a claim is marked late; or a
    ///      gate marks claims down (a deposit now would buy the writedown cheap).
    ///      2 = entries and exits paused: the oracle says the issuer failed but
    ///      markImpaired has not run, or a claim can be marked late (or down again)
    ///      and has not been (an exit now would leave the loss with the remaining
    ///      LPs). markImpaired and markOverdue are permissionless, and settling
    ///      works as well, so state 2 never waits for the owner.
    function _lpLock() internal view returns (uint8 lock) {
        uint256 n = registry.fundCount();
        for (uint256 i; i < n; ++i) {
            address fund = registry.fundAt(i);
            if (fundCost[fund] == 0) continue;
            bool failed = _failed(fund);
            if (impaired[fund]) {
                if (!failed || !writtenOff[fund]) lock = 1;
                continue;
            }
            (,, bool markable) = _nextMarkable(fund, type(uint256).max);
            if (failed || markable) return 2;
            if (lateCount[fund] > 0 || pricer.haircut(fund) > 0) lock = 1;
        }
    }

    function maxDeposit(address receiver) public view override returns (uint256) {
        return _lpLock() == 0 ? super.maxDeposit(receiver) : 0;
    }

    function maxMint(address receiver) public view override returns (uint256) {
        return _lpLock() == 0 ? super.maxMint(receiver) : 0;
    }

    function maxWithdraw(address owner_) public view override returns (uint256) {
        if (_lpLock() == 2) return 0;
        return Math.min(super.maxWithdraw(owner_), idleUsdc() + sleeveValue());
    }

    function maxRedeem(address owner_) public view override returns (uint256) {
        if (_lpLock() == 2) return 0;
        return Math.min(super.maxRedeem(owner_), _convertToShares(idleUsdc() + sleeveValue(), Math.Rounding.Floor));
    }

    /// @notice USDC per one whole share, for display.
    function sharePrice() external view returns (uint256) {
        return convertToAssets(10 ** decimals());
    }

    function _decimalsOffset() internal pure override returns (uint8) {
        return 6;
    }
}
