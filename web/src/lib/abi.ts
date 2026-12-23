import { parseAbi } from "viem";

/// Exactly the surface the app and indexer use. Verified against
/// contracts/out after each build; see scripts/check-abi.ts.
export const quoteStruct =
  "struct Quote { uint8 verdict; string reason; uint256 nav; uint64 navUpdatedAt; uint16 baseBps; uint16 utilBps; uint16 timeBps; uint16 creditBps; uint16 staleBps; uint16 protocolBps; uint64 expectedWait; uint256 payout; uint256 saleFee; uint256 capacityLeft; }";

export const termsStruct =
  "struct Terms { bool listed; uint64 settlementDelay; uint64 window; uint64 maxAge; uint64 rollPeriod; uint16 volBps; uint16 creditBps; uint16 recoveryBps; uint16 fillBps; uint16 staleBpsPerDay; uint256 exposureCapUsdc; uint256 gatedCapUsdc; string symbol; }";

/// Events the server scans for. One definition, so the scan and the ABI cannot drift.
export const claimSoldEvent =
  "event ClaimSold(uint256 indexed claimId, address indexed receiver, uint256 amount, uint256 usdcPaid, uint256 nav, uint16 baseBps, uint16 utilBps, uint16 timeBps, uint16 creditBps, uint16 staleBps)";
export const claimBoughtEvent = "event ClaimBought(uint256 indexed claimId, address indexed buyer, uint256 amount, uint256 usdcCost)";
/// Logged in the same transaction as ClaimSold, just before it.
export const saleFeePaidEvent = "event SaleFeePaid(uint256 indexed claimId, address indexed treasury, uint256 amount)";
/// Vault: the unpaid part of a settled claim moved to the next payout date.
export const vaultRolledEvent =
  "event ClaimRolled(uint256 indexed claimId, uint256 indexed newClaimId, uint256 amount, uint256 cost, uint256 nav)";
/// ClaimWrapper: the same, for any holder that redeemed.
export const claimRolledEvent =
  "event ClaimRolled(uint256 indexed claimId, uint256 indexed newClaimId, address indexed holder, uint256 amount)";

export const erc20Abi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

export const fundTokenAbi = parseAbi([
  "function allowlisted(address) view returns (bool)",
  "function setAllowlisted(address account, bool allowed)",
  "function mint(address to, uint256 amount)",
]);

export const registryAbi = parseAbi([
  termsStruct,
  "function funds() view returns (address[])",
  "function getTerms(address fund) view returns (Terms)",
  "function baseBps() view returns (uint16)",
  "function utilSlopeBps() view returns (uint16)",
  "function moneyBps() view returns (uint16)",
]);

export const oracleAbi = parseAbi([
  "function getNav(address fund) view returns (uint256 nav, uint64 updatedAt, uint8 status)",
  "function forwarder() view returns (address)",
  "function onReport(bytes metadata, bytes report)",
  "event NavUpdated(address indexed fund, uint256 nav, uint64 updatedAt, uint8 status)",
]);

export const issuerAbi = parseAbi([
  "function failed() view returns (bool)",
  "function setFailed(bool failed)",
]);

export const claimTokenAbi = parseAbi([
  "function claimId(address fund, uint64 settleAt) pure returns (uint256)",
  "function balanceOf(address account, uint256 id) view returns (uint256)",
  "function isApprovedForAll(address account, address operator) view returns (bool)",
  "function setApprovalForAll(address operator, bool approved)",
  "function setAllowlisted(address account, bool allowed)",
  "function allowlisted(address) view returns (bool)",
]);

export const wrapperAbi = parseAbi([
  "function deposit(address fund, uint256 amount) returns (uint256 claimId)",
  "function isCollected(uint256 claimId) view returns (bool)",
  "function depositAndSell(address fund, uint256 amount, uint256 minPayout) returns (uint256 claimId, uint256 payout)",
  "function claimFund(uint256 claimId) view returns (address)",
  "function claimSettleAt(uint256 claimId) view returns (uint64)",
  "function collect(uint256 claimId) returns (uint256 usdcCollected)",
  "function redeem(uint256 claimId, uint256 amount) returns (uint256 usdcPaid, uint256 newClaimId, uint256 rolled)",
  "event ClaimMinted(uint256 indexed claimId, address indexed fund, uint64 settleAt, address indexed owner, uint256 amount)",
  "event ClaimRedeemed(uint256 indexed claimId, address indexed holder, uint256 amount, uint256 usdcPaid)",
  claimRolledEvent,
]);

export const vaultAbi = parseAbi([
  quoteStruct,
  "function quote(uint256 claimId, uint256 amount) view returns (Quote)",
  "function quoteFund(address fund, uint256 amount) view returns (Quote)",
  "function sell(uint256 claimId, uint256 amount, uint256 minPayout, address receiver) returns (uint256)",
  "function buyPrice(uint256 claimId, uint256 amount) view returns (uint256)",
  "function positions(uint256 claimId) view returns (uint256 amount, uint256 cost, uint256 value0, uint256 target, uint256 rate, uint256 grossTarget, uint64 t0, uint64 settleAt, bool folded, uint16 feeShareBps, uint8 lateStage, uint64 markedAt)",
  "function fold(address fund, uint256 maxSteps)",
  "function positionValue(uint256 claimId) view returns (uint256)",
  "function sharePrice() view returns (uint256)",
  "function buy(uint256 claimId, uint256 amount, uint256 maxCost) returns (uint256)",
  "function settle(uint256 claimId) returns (uint256)",
  "function markImpaired(address fund)",
  "function impaired(address fund) view returns (bool)",
  "function lateCount(address fund) view returns (uint256)",
  "function fundCost(address fund) view returns (uint256)",
  "function deployedUsdc() view returns (uint256)",
  "function totalAssets() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function convertToShares(uint256 assets) view returns (uint256)",
  "function maxWithdraw(address owner) view returns (uint256)",
  "function maxDeposit(address receiver) view returns (uint256)",
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
  "function asset() view returns (address)",
  claimSoldEvent,
  vaultRolledEvent,
  claimBoughtEvent,
  "event ClaimSettled(uint256 indexed claimId, uint256 usdcCollected)",
  saleFeePaidEvent,
  "event PerformanceFeePaid(uint256 indexed claimId, address indexed treasury, uint256 amount)",
  "function protocolBps() view returns (uint16)",
  "function performanceBps() view returns (uint16)",
  "function treasury() view returns (address)",
  "event FundImpaired(address indexed fund)",
]);

/// Every error a write can end in, from all the contracts it passes through, so a
/// failed simulation can be explained whichever one raised it.
export const errorsAbi = parseAbi([
  // Vault
  "error NotBuyable(uint8 verdict, string reason)",
  "error BelowMinPayout(uint256 payout, uint256 minPayout)",
  "error AboveMaxCost(uint256 cost, uint256 maxCost)",
  "error UnknownClaim(uint256 claimId)",
  "error NotHeld(uint256 claimId, uint256 held)",
  "error AlreadyDue(uint64 settleAt)",
  "error IssuerNotFailed(address fund)",
  "error IssuerStillFailed(address fund)",
  "error NotImpaired(address fund)",
  "error FundNotListed(address fund)",
  "error SleeveShort()",
  "error ReentrancyGuardReentrantCall()",
  "error ERC4626ExceededMaxDeposit(address receiver, uint256 assets, uint256 max)",
  "error ERC4626ExceededMaxWithdraw(address owner, uint256 assets, uint256 max)",
  // ClaimWrapper
  "error AlreadyCollected()",
  "error NotCollected()",
  "error VaultNotSet()",
  // IssuerStub
  "error BadFill(uint16 fillBps)",
  "error IssuerFailed()",
  "error NavStale(address fund, uint64 updatedAt, uint64 maxAge)",
  "error NoNav(address fund)",
  "error NothingPending()",
  "error OracleReportsFailure(address fund)",
  "error PayoutsPaused(address fund)",
  // Shared by several of them
  "error ZeroAmount()",
  "error NotDue(uint64 settleAt)",
  "error NotListed(address fund)",
  "error NotAllowlisted(address account)",
  "error SafeERC20FailedOperation(address token)",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC1155InsufficientBalance(address sender, uint256 balance, uint256 needed, uint256 tokenId)",
]);
