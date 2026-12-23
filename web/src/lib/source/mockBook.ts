/// Sample book for NEXT_PUBLIC_MODE=mock, shaped like /api/book in chain mode.
export function mockBook() {
  const now = Math.floor(Date.now() / 1000);
  const nav = (1113_7732n * 10n ** 14n).toString();
  const claim = (i: number, symbol: string, settleAt: number, amount: bigint, paid: bigint, rolled = false) => ({
    key: `0x${(0xabc0 + i).toString(16).padStart(64, "0")}`,
    claimId: `0x${(0x1000 + i).toString(16).padStart(64, "0")}`,
    fund: symbol === "ACRED" ? "0x000000000000000000000000000000000000a11a" : "0x000000000000000000000000000000000000a11b",
    symbol,
    settleAt,
    status: "open" as const,
    amount: amount.toString(),
    usdcPaid: paid.toString(),
    nav,
    discountBps: rolled ? null : symbol === "ACRED" ? 414 : 64,
    seller: rolled ? null : "0x000000000000000000000000000000000000d3b0",
    holder: "0x00000000000000000000000000000000000000ab",
    txHash: `0x${(0x5555 + i).toString(16).padStart(64, "0")}`,
    soldAt: now - 600 * i,
  });
  return {
    claims: [
      claim(1, "ACREDd", now + 11 * 60, 5n * 10n ** 15n, 5_533_000n),
      claim(4, "ACRED", now + 45 * 86400, 5n * 10n ** 15n, 5_338_000n, true),
      claim(2, "ACRED", now + 89 * 86400, 10n ** 16n, 10_676_000n),
      claim(3, "ACRED", now + 89 * 86400, 2n * 10n ** 16n, 21_353_000n),
    ],
  };
}
