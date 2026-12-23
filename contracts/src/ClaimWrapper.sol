// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC1155Holder} from "@openzeppelin/contracts/token/ERC1155/utils/ERC1155Holder.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {FundRegistry} from "./FundRegistry.sol";
import {IssuerStub} from "./IssuerStub.sol";
import {ClaimToken} from "./ClaimToken.sol";

interface IVaultSell {
    function sell(uint256 claimId, uint256 amount, uint256 minPayout, address receiver) external returns (uint256);
}

/// @notice Turns a fund redemption into a claim token, and pays claim holders
///         once the issuer has settled. When the issuer pays only part, the
///         rest becomes a claim on the next payout date.
contract ClaimWrapper is ERC1155Holder, Ownable {
    using SafeERC20 for IERC20;

    struct Collected {
        bool done;
        uint256 usdc;
        uint256 supplyAtCollect; // claim units the round is shared between
        uint256 rolled; // fund units the round left unpaid
        uint64 nextSettleAt; // payout date they moved to
        uint256 nav; // NAV the round paid at (18dp)
    }

    IERC20 public immutable usdc;
    FundRegistry public immutable registry;
    IssuerStub public immutable issuer;
    ClaimToken public immutable claims;
    IVaultSell public vault;

    mapping(uint256 => Collected) private _collected;
    /// @notice Rolled units filed under a claim id that their holders have not
    ///         taken yet. They count toward that claim's share of its payout.
    mapping(uint256 => uint256) public unmintedRolled;

    event ClaimMinted(uint256 indexed claimId, address indexed fund, uint64 settleAt, address indexed owner, uint256 amount);
    event ClaimCollected(uint256 indexed claimId, uint256 usdcCollected, uint256 supply);
    event ClaimRedeemed(uint256 indexed claimId, address indexed holder, uint256 amount, uint256 usdcPaid);
    event ClaimRolled(uint256 indexed claimId, uint256 indexed newClaimId, address indexed holder, uint256 amount);
    event VaultSet(address indexed vault);

    error NotListed(address fund);
    error NotDue(uint64 settleAt);
    error AlreadyCollected();
    error NotCollected();
    error VaultNotSet();
    error ZeroAmount();
    error NotAllowlisted(address account);

    constructor(IERC20 usdc_, FundRegistry registry_, IssuerStub issuer_, ClaimToken claims_) Ownable(msg.sender) {
        usdc = usdc_;
        registry = registry_;
        issuer = issuer_;
        claims = claims_;
    }

    function setVault(address vault_) external onlyOwner {
        vault = IVaultSell(vault_);
        claims.setApprovalForAll(vault_, true);
        emit VaultSet(vault_);
    }

    /// @notice Deposit fund tokens, file the redemption, receive the claim.
    function deposit(address fund, uint256 amount) external returns (uint256 claimId) {
        return _deposit(msg.sender, fund, amount);
    }

    /// @notice Deposit and sell the claim to the vault in one transaction.
    function depositAndSell(address fund, uint256 amount, uint256 minPayout)
        external
        returns (uint256 claimId, uint256 payout)
    {
        if (address(vault) == address(0)) revert VaultNotSet();
        claimId = _deposit(address(this), fund, amount);
        payout = vault.sell(claimId, amount, minPayout, msg.sender);
    }

    function _deposit(address to, address fund, uint256 amount) private returns (uint256 claimId) {
        if (!registry.isListed(fund)) revert NotListed(fund);
        if (amount == 0) revert ZeroAmount();
        // Same eligibility whether the claim lands with the caller (deposit) or
        // passes straight through to the vault (depositAndSell).
        if (!claims.allowlisted(msg.sender)) revert NotAllowlisted(msg.sender);
        IERC20(fund).safeTransferFrom(msg.sender, address(this), amount);
        IERC20(fund).forceApprove(address(issuer), amount);
        uint64 settleAt = issuer.requestRedemption(fund, amount);
        claimId = claims.mint(to, fund, settleAt, amount);
        emit ClaimMinted(claimId, fund, settleAt, to, amount);
    }

    /// @notice After the payout date, pull this round's USDC from the issuer.
    function collect(uint256 claimId) public returns (uint256 usdcCollected) {
        Collected storage c = _collected[claimId];
        if (c.done) revert AlreadyCollected();
        (address fund, uint64 settleAt) = claims.meta(claimId);
        if (block.timestamp < settleAt) revert NotDue(settleAt);
        IssuerStub.Settlement memory s = issuer.settle(fund, settleAt);
        usdcCollected = s.usdcPaid;
        c.done = true;
        c.usdc = usdcCollected;
        c.nav = s.nav;
        c.supplyAtCollect = claims.totalSupply(claimId) + unmintedRolled[claimId];
        if (s.rolled > 0) {
            c.rolled = s.rolled;
            c.nextSettleAt = s.nextSettleAt;
            unmintedRolled[claims.claimId(fund, s.nextSettleAt)] += s.rolled;
            registry.reportFill(fund, s.fillBps); // the price reacts to a gate in the transaction that proves it
        }
        emit ClaimCollected(claimId, usdcCollected, c.supplyAtCollect);
    }

    /// @notice Whether the claim's money is here, or can be collected now.
    function canCollect(uint256 claimId) external view returns (bool) {
        if (_collected[claimId].done) return true;
        (address fund, uint64 settleAt) = claims.meta(claimId);
        return fund != address(0) && issuer.canSettle(address(this), fund, settleAt);
    }

    /// @notice Burn claims for a pro-rata share of the collected USDC, and of
    ///         the unpaid part as a claim on the next payout date.
    /// @return usdcPaid USDC sent to the caller
    /// @return newClaimId claim the unpaid part moved to, zero if paid in full
    /// @return rolled units of it minted to the caller
    function redeem(uint256 claimId, uint256 amount)
        external
        returns (uint256 usdcPaid, uint256 newClaimId, uint256 rolled)
    {
        Collected storage c = _collected[claimId];
        if (!c.done) revert NotCollected();
        if (amount == 0) revert ZeroAmount();
        usdcPaid = c.usdc * amount / c.supplyAtCollect;
        rolled = c.rolled * amount / c.supplyAtCollect;
        claims.burn(msg.sender, claimId, amount);
        usdc.safeTransfer(msg.sender, usdcPaid);
        emit ClaimRedeemed(claimId, msg.sender, amount, usdcPaid);
        if (rolled > 0) {
            (address fund,) = claims.meta(claimId);
            newClaimId = claims.claimId(fund, c.nextSettleAt);
            unmintedRolled[newClaimId] -= rolled;
            emit ClaimRolled(claimId, newClaimId, msg.sender, rolled);
            claims.mint(msg.sender, fund, c.nextSettleAt, rolled); // last: it can call the holder back
        }
    }

    function claimFund(uint256 claimId) external view returns (address fund) {
        (fund,) = claims.meta(claimId);
    }

    function claimSettleAt(uint256 claimId) external view returns (uint64 settleAt) {
        (, settleAt) = claims.meta(claimId);
    }

    function isCollected(uint256 claimId) external view returns (bool) {
        return _collected[claimId].done;
    }

    function collected(uint256 claimId) external view returns (Collected memory) {
        return _collected[claimId];
    }
}
