"use client";

import Link from "next/link";
import { useState } from "react";
import { AppHeader } from "@/components/AppHeader";
import { EmptyState } from "@/components/art/EmptyState";
import { FundMark } from "@/components/brand/FundMark";
import { Notice, Segmented, Spinner } from "@/components/ui/primitives";
import { ClaimsTimeline } from "@/components/viz/ClaimsTimeline";
import { useBook } from "@/hooks/useBook";
import { useVault } from "@/hooks/useEarlyout";
import { useNow } from "@/hooks/useNow";
import { txUrl } from "@/lib/chain";
import { COPY } from "@/lib/copy";
import { fmtBps, fmtDay, fmtUnits, fmtUsdc, shortAddr, timeUntil } from "@/lib/format";
import { gainAfterFee, positionsSummary } from "@/lib/positions";

const C = COPY.app.book;

function Proof({ tx }: { tx: string }) {
  return (
    <a className="text-[13px] text-ink underline underline-offset-4" href={txUrl(tx as `0x${string}`)} target="_blank" rel="noreferrer">
      Arc transaction
    </a>
  );
}

export default function BookPage() {
  const book = useBook();
  const now = useNow(10_000);
  const [filter, setFilter] = useState<string>("all");
  const symbols = Array.from(new Set(book.data?.claims.map((c) => c.symbol) ?? []));
  const rows = (book.data?.claims ?? []).filter((c) => filter === "all" || c.symbol === filter);
  const sum = positionsSummary(rows);
  const pool = useVault().data;
  // A claim past its payout date may never pay the rest, so it is left out of the gain.
  const gain = pool && gainAfterFee(rows.filter((c) => c.status === "open"), pool.performanceBps);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <AppHeader
        title={C.title}
        aside={
          book.data && symbols.length > 1 ? (
            <Segmented label="Fund" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, ...symbols.map((s) => ({ value: s, label: s }))]} />
          ) : undefined
        }
      >
        {C.description}
      </AppHeader>

      {book.isPending && (
        <div className="flex justify-center py-10 text-muted">
          <Spinner />
        </div>
      )}
      {book.isError && <Notice tone="error">{(book.error as Error).message}</Notice>}

      {book.data && (
        <>
          <dl className="grid grid-cols-2 gap-px overflow-hidden border-y border-hairline bg-hairline sm:grid-cols-4">
            {(
              [
                ["Open claims", String(rows.length)],
                ["Paid for them", fmtUsdc(sum.cost)],
                ["Worth at fund price", fmtUsdc(sum.expected, true)],
                [COPY.app.vault.toEarn, gain === undefined ? "…" : fmtUsdc(gain, true)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="bg-canvas px-4 py-4">
                <dt className="t-label min-h-8">{k}</dt>
                <dd className="t-figure mt-1.5 text-[1.375rem] leading-none">{v}</dd>
              </div>
            ))}
          </dl>

          {rows.length === 0 && <EmptyState art="claims" title={C.empty} action={{ href: "/sell", label: "Sell a redemption" }} />}

          {rows.some((c) => c.status === "open") && (
            <section aria-label="Payout timeline">
              <div className="t-label mb-3">When they pay out</div>
              <ClaimsTimeline claims={rows.filter((c) => c.status === "open")} now={now} />
            </section>
          )}

          {rows.length > 0 && (
            <section aria-label="Every open payout">
              <div className="t-label mb-3">Every open payout</div>
              {/* Phones: one entry per payout instead of a wide table. */}
              <ul className="a-card sm:hidden">
                {rows.map((c) => (
                  <li key={c.key} className="border-b border-hairline py-3 last:border-b-0">
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <FundMark symbol={c.symbol} size={22} />
                        <span className="font-medium text-ink">{c.symbol}</span>
                      </span>
                      <span className="num text-ink">{fmtUsdc(BigInt(c.usdcPaid), true)}</span>
                    </div>
                    <div className="mt-1 flex justify-between gap-3 text-[13px] text-ink-2">
                      <span className="num">
                        {fmtUnits(BigInt(c.amount))} units · {c.discountBps === null ? C.rest : `${fmtBps(c.discountBps)} discount`}
                      </span>
                      <span className="num whitespace-nowrap">{c.status === "due" ? COPY.app.sales.due : `pays in ${timeUntil(c.settleAt, now)}`}</span>
                    </div>
                    <div className="mt-1.5">
                      <Proof tx={c.txHash} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="relative hidden overflow-x-auto a-card sm:block">
                <table className="tbl min-w-[860px]" aria-label="Every open payout">
                  <thead>
                    <tr>
                      <th>Fund</th>
                      <th className="r">Units</th>
                      <th className="r">Paid</th>
                      <th className="r">Discount</th>
                      <th>Added</th>
                      <th>Pays</th>
                      <th>Held by</th>
                      <th>Proof</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.key}>
                        <td>
                          <span className="flex items-center gap-2">
                            <FundMark symbol={c.symbol} size={22} />
                            <span className="font-medium text-ink">{c.symbol}</span>
                          </span>
                        </td>
                        <td className="num r">{fmtUnits(BigInt(c.amount))}</td>
                        <td className="num r">{fmtUsdc(BigInt(c.usdcPaid), true)}</td>
                        <td className="num r">{c.discountBps === null ? <span className="text-muted">{C.rest}</span> : fmtBps(c.discountBps)}</td>
                        <td className="num text-ink-2">{fmtDay(c.soldAt)}</td>
                        <td className="num">
                          {fmtDay(c.settleAt)} <span className="text-muted">· {c.status === "due" ? "not paid yet" : `in ${timeUntil(c.settleAt, now)}`}</span>
                        </td>
                        <td className="num text-muted">{shortAddr(c.holder)}</td>
                        <td>
                          <Proof tx={c.txHash} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="t-caption">
              Read live from the Vault on Arc. The discount here leaves out the Earlyout fee, which My sales includes. The expected gain is after our share, if every fund pays in full. A claim leaves the book once it is bought or paid. If the fund pays only part, the rest comes back with a new payout date.
            </p>
            <Link href="/buy" className="text-[14px] font-medium text-ink underline underline-offset-4">
              {C.buyLink}
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
