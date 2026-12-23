"use client";

import { useState } from "react";
import { FaucetLink, SetupButton, TestTokens, useTestSetup } from "./TestTokens";
import { stepLabel, TxDone, TxErrorNotice, WalletReadError } from "./TxNotice";
import { WalletWelcome } from "./WalletWelcome";
import { EmptyState } from "../art/EmptyState";
import { FundMark } from "../brand/FundMark";
import { TermLine, TermSheet } from "../ui/TermSheet";
import { Button, Notice, radioKeys, Spinner } from "../ui/primitives";
import { useBook } from "@/hooks/useBook";
import { errorMessage, useAccountState, useBuy, useClaimPosition, useClaimPositions, useHoldings, useRedeem, useWallet } from "@/hooks/useEarlyout";
import { useNow } from "@/hooks/useNow";
import { COPY } from "@/lib/copy";
import { fmtBps, fmtDay, fmtUnits, fmtUsdc, timeUntil } from "@/lib/format";
import { expectedReturn } from "@/lib/metrics";
import { TESTNET } from "@/lib/site";
import { usdcNeeded } from "@/lib/spend";
import type { ClaimPosition, Holding, Receipt } from "@/lib/types";
import { cn } from "@/lib/utils";

const C = COPY.app.buy;
/// Room for the price to rise between the quote and the block: the buy price
/// climbs toward the fund price as the payout date nears.
const MAX_COST_BPS = 50n;

/// The most a buyer agrees to pay for a claim now priced at `price`.
const maxCostOf = (price: bigint) => price + (price * MAX_COST_BPS + 9_999n) / 10_000n;

/// Where a claim the wallet holds stands. Past its date it can still wait: the fund may not have paid yet.
function payoutState(h: Holding, now: number): { ready: boolean; label: string } {
  if (h.canCollect) return { ready: true, label: "Ready" };
  return { ready: false, label: h.settleAt <= now ? C.notPaidYet : `Pays in ${timeUntil(h.settleAt, now)}` };
}

type OpenClaim = { id: bigint; symbol: string; settleAt: number; units: bigint };

const COLS =
  "grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.9fr)] sm:grid-cols-[minmax(7.25rem,1.3fr)_repeat(4,minmax(0,0.8fr))_minmax(5.75rem,1fr)] items-center gap-3";

/// Buy a whole claim the vault holds, then hold it until payout day and redeem
/// it for what the fund pays. Several sales into the same payout window share one
/// claim id, so the book's rows are grouped by claim.
export function BuyScreen() {
  const book = useBook();
  const now = useNow(10_000);
  const wallet = useWallet();
  const accountState = useAccountState();
  const account = accountState.data;
  const holdings = useHoldings();
  const buy = useBuy();
  const redeem = useRedeem();
  const setup = useTestSetup();
  const [picked, setPicked] = useState<bigint | null>(null);
  const [last, setLast] = useState<{ receipt: Receipt; claim: string } | null>(null);

  const grouped = new Map<bigint, OpenClaim>();
  for (const c of book.data?.claims ?? []) {
    if (c.status !== "open" || c.settleAt <= now) continue;
    const id = BigInt(c.claimId);
    const g = grouped.get(id);
    if (g) g.units += BigInt(c.amount);
    else grouped.set(id, { id, symbol: c.symbol, settleAt: c.settleAt, units: BigInt(c.amount) });
  }
  // The book is a few seconds behind, so ask the vault which claims it still holds.
  const prices = useClaimPositions([...grouped.keys()]);
  const open = [...grouped.values()].filter((c) => prices.get(c.id)?.held !== 0n).sort((a, b) => a.settleAt - b.settleAt);
  // The first claim is offered until one is picked. Once its price is in it counts as
  // picked, so the ticket never moves to another claim by itself.
  const sel = picked === null ? open[0] : open.find((c) => c.id === picked);
  if (picked === null && sel && prices.has(sel.id)) setPicked(sel.id);
  if (picked !== null && !sel && last?.receipt.claimId === picked) setPicked(null);

  const pos = useClaimPosition(sel?.id, null);
  const p = pos.data && sel && pos.data.claimId === sel.id ? pos.data : undefined;
  const inParts = !!p && p.fillBps < 10_000;
  const ret = p ? expectedReturn(p.price, p.value, inParts ? p.expectedWait : p.settleAt - now) : null;
  // ClaimToken only moves claims to allowlisted wallets, so Vault.buy would
  // revert after the approval. Those get test tokens from the same button.
  const blocked = account?.claimAllowlisted === false;
  const need = p ? usdcNeeded(maxCostOf(p.price), wallet.paysGas) : undefined;
  const short = need !== undefined && account !== undefined && account.usdc < need;
  // Until the balance is known, nothing here can be checked, so nothing can be bought.
  const can = !!p && p.verdict === "BUY" && p.held > 0n && wallet.isConnected && account !== undefined && !blocked && !short && !buy.isPending;
  const buyLabel = !wallet.isConnected
    ? "Connect a wallet to buy"
    : blocked
      ? "This wallet can't buy yet"
      : buy.isPending
        ? (stepLabel(buy.step) ?? "Checking the price")
        : accountState.isPending
          ? "Checking your wallet"
          : p?.verdict === "BUY"
            ? `Buy for ${fmtUsdc(p.price, p.price < 10_000n)}`
            : "Buy";

  function onBuy() {
    if (!p) return;
    const claim = `${fmtUnits(p.held)} ${p.symbol}`;
    setLast(null);
    buy.mutate({ claimId: p.claimId, amount: p.held, maxCost: maxCostOf(p.price) }, { onSuccess: (receipt) => setLast({ receipt, claim }) });
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10">
      {book.isPending && (
        <div className="flex justify-center py-10 text-muted">
          <Spinner />
        </div>
      )}
      {book.isError && <Notice tone="error">{errorMessage(book.error)}</Notice>}

      {book.data && (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 lg:grid-cols-[minmax(0,1fr)_420px]">
          <section aria-label={C.choose} className="min-w-0">
            <h2 className="t-label mb-3">{C.choose}</h2>
            {open.length === 0 ? (
              <EmptyState art="claims" title={C.empty} />
            ) : (
              <>
                <div className={cn(COLS, "t-label border-b border-hairline pb-2")}>
                  <span>Fund</span>
                  <span className="hidden text-right sm:block">Units</span>
                  <span className="text-right">Price</span>
                  <span className="hidden text-right sm:block">Fund price</span>
                  <span className="hidden text-right sm:block">Return</span>
                  <span className="text-right">Pays</span>
                </div>
                <div role="radiogroup" aria-label="Claims for sale" onKeyDown={radioKeys}>
                  {open.map((c, i) => (
                    <ClaimRow key={c.id.toString()} c={c} active={c.id === sel?.id} focusable={sel ? c.id === sel.id : i === 0} now={now} onPick={() => setPicked(c.id)} />
                  ))}
                </div>
              </>
            )}
          </section>

          <div className="grid gap-4 lg:sticky lg:top-[100px]">
            {sel && (
              <>
                <WalletWelcome screen="buy" />
                <div role="region" aria-label={C.ticket}>
                  <TermSheet raised header={`${C.ticket} · ${sel.symbol}`} stamp={p ? { verdict: p.verdict, reason: p.reason || undefined } : undefined}>
                    <TermLine label="Units" value={p ? fmtUnits(p.held) : "…"} hint="The whole claim" />
                    <TermLine label={C.worth} value={p ? fmtUsdc(p.value, true) : "…"} />
                    <TermLine label={C.price} value={p ? fmtUsdc(p.price, true) : "…"} tone="strong" />
                    <TermLine
                      label={C.gain}
                      value={ret ? `${fmtUsdc(ret.profit, true)} · ${fmtBps(ret.bps)}` : "…"}
                      hint={ret?.annualisedBps != null ? `${fmtBps(ret.annualisedBps)} a year` : undefined}
                    />
                    <TermLine label={C.pays} value={fmtDay(sel.settleAt)} hint={`in ${timeUntil(sel.settleAt, now)}`} />
                    {p && inParts && <p className="mt-2 border-l-2 border-refuse pl-3 text-[13px] leading-relaxed text-ink-2">{p.fillBps === 0 ? C.pausedFund : C.partsFund}</p>}
                    {ret && ret.profit < 0n && <p className="mt-2 border-l-2 border-refuse pl-3 text-[13px] leading-relaxed text-ink-2">{C.loses}</p>}
                    {p && p.verdict !== "BUY" && p.reason && <p className="pt-2 text-[13px] text-ink-2">{p.reason}</p>}
                    {short && !blocked && p?.verdict === "BUY" && (
                      <p role="status" className="pt-3 text-[13px] text-refuse">
                        {C.short(fmtUsdc(need, true), fmtUsdc(account.usdc, true), wallet.paysGas)} {TESTNET && <FaucetLink />}
                      </p>
                    )}
                    <div className="mt-4">
                      {setup.needed ? (
                        <SetupButton setup={setup} />
                      ) : (
                        <Button size="lg" className="w-full" onClick={onBuy} disabled={!can} loading={buy.isPending}>
                          {buyLabel}
                        </Button>
                      )}
                    </div>
                  </TermSheet>
                </div>
                <TestTokens setup={setup} />
                <WalletReadError />
                <p className="t-caption">{C.whole}</p>
              </>
            )}
            {last && !buy.isPending && (
              <TxDone hash={last.receipt.hash}>
                {last.receipt.payout === undefined ? C.bought(last.claim) : C.boughtFor(last.claim, fmtUsdc(last.receipt.payout, true))}
              </TxDone>
            )}
            <TxErrorNotice error={buy.error} />
            {picked !== null && !sel && open.length > 0 && <Notice>{C.gone}</Notice>}
          </div>
        </div>
      )}

      {wallet.isConnected && (
        <section aria-label={C.yours}>
          <h2 className="t-label mb-3">{C.yours}</h2>
          {holdings.isError && <Notice tone="error">{errorMessage(holdings.error)}</Notice>}
          {holdings.data && holdings.data.length === 0 && <p className="border-y border-hairline py-4 text-[14px] text-ink-2">{C.yoursEmpty}</p>}
          {holdings.data && holdings.data.length > 0 && (
            /* Phones: one entry per claim, with the Redeem button in reach. */
            <ul className="a-card sm:hidden">
              {holdings.data.map((h) => {
                const { ready, label } = payoutState(h, now);
                return (
                  <li key={h.claimId.toString()} className="flex items-center justify-between gap-3 border-b border-hairline py-3 last:border-b-0">
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <FundMark symbol={h.symbol} size={22} />
                        <span className="font-medium text-ink">{h.symbol}</span>
                        <span className="num text-ink">{fmtUsdc(h.value, true)}</span>
                      </span>
                      <span className="num mt-1 block text-[13px] text-ink-2">
                        {fmtUnits(h.amount)} units · {label}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="shrink-0"
                      disabled={!ready || redeem.isPending}
                      loading={redeem.isPending && redeem.variables?.claimId === h.claimId}
                      onClick={() => redeem.mutate({ claimId: h.claimId, amount: h.amount })}
                    >
                      {C.redeem}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {holdings.data && holdings.data.length > 0 && (
            <div className="relative hidden overflow-x-auto a-card sm:block">
              <table className="tbl min-w-[560px]" aria-label={C.yours}>
                <thead>
                  <tr>
                    <th>Fund</th>
                    <th className="r">Units</th>
                    <th className="r">Fund price</th>
                    <th className="r">Pays</th>
                    <th className="r">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.data.map((h) => {
                    const { ready, label } = payoutState(h, now);
                    const busy = redeem.isPending && redeem.variables?.claimId === h.claimId;
                    return (
                      <tr key={h.claimId.toString()}>
                        <td>
                          <span className="flex items-center gap-2">
                            <FundMark symbol={h.symbol} size={22} />
                            <span className="font-medium text-ink">{h.symbol}</span>
                          </span>
                        </td>
                        <td className="r num">{fmtUnits(h.amount)}</td>
                        <td className="r num">{fmtUsdc(h.value, true)}</td>
                        <td className="r">
                          <span className="num block">{fmtDay(h.settleAt)}</span>
                          <span className="block text-[12px] text-muted">{label}</span>
                        </td>
                        <td className="r">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!ready || redeem.isPending}
                            loading={busy}
                            title={ready ? undefined : C.redeemNote}
                            onClick={() => redeem.mutate({ claimId: h.claimId, amount: h.amount })}
                          >
                            {C.redeem}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {redeem.isError && (
            <div className="mt-3">
              <TxErrorNotice error={redeem.error} />
            </div>
          )}
          {redeem.data && !redeem.isPending && (
            <div className="mt-3">
              <TxDone hash={redeem.data.hash}>
                {redeem.data.rolled
                  ? C.partPaid(fmtUsdc(redeem.data.payout ?? 0n, true), fmtUnits(redeem.data.rolled))
                  : redeem.data.payout === undefined
                    ? C.redeemed
                    : C.redeemedFor(fmtUsdc(redeem.data.payout, true))}
              </TxDone>
            </div>
          )}
          <p className="t-caption mt-2">{C.redeemNote}</p>
        </section>
      )}
    </div>
  );
}

/// One claim for sale. Prices itself from the vault (the same query the ticket
/// uses).
function ClaimRow({ c, active, focusable, now, onPick }: { c: OpenClaim; active: boolean; focusable: boolean; now: number; onPick: () => void }) {
  const pos = useClaimPosition(c.id, null).data as ClaimPosition | undefined;
  const units = pos?.held ?? c.units;
  const ret = pos ? expectedReturn(pos.price, pos.value, c.settleAt - now) : null;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      tabIndex={focusable ? 0 : -1}
      aria-label={`${c.symbol} claim, ${fmtUnits(units)} units, ${pos ? `costs ${fmtUsdc(pos.price, true)}, ` : ""}pays ${fmtDay(c.settleAt)}`}
      onClick={onPick}
      className={cn(COLS, "relative w-full border-b border-hairline py-3 text-left transition-colors hover:bg-surface-2", active && "bg-surface")}
    >
      {active && <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-ink" />}
      <span className="flex min-w-0 items-center gap-3 pl-3">
        <FundMark symbol={c.symbol} size={26} />
        <span className="truncate text-[15px] font-medium text-ink">{c.symbol}</span>
      </span>
      <span className="num hidden text-right text-[14px] text-ink-2 sm:block">{fmtUnits(units)}</span>
      <span className="num text-right text-[14px] text-ink">{pos ? fmtUsdc(pos.price, true) : "…"}</span>
      <span className="num hidden text-right text-[14px] text-ink-2 sm:block">{pos ? fmtUsdc(pos.value, true) : "…"}</span>
      <span className={cn("num hidden text-right text-[14px] sm:block", ret && ret.profit < 0n ? "text-refuse" : "text-buy")}>{ret ? fmtBps(ret.bps) : "…"}</span>
      <span className="text-right">
        <span className="num block text-[14px] text-ink-2">{fmtDay(c.settleAt)}</span>
        <span className="block text-[12px] text-muted">in {timeUntil(c.settleAt, now)}</span>
      </span>
    </button>
  );
}
