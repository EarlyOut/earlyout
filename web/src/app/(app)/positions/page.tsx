"use client";

import { AppHeader } from "@/components/AppHeader";
import { EmptyState } from "@/components/art/EmptyState";
import { FundMark } from "@/components/brand/FundMark";
import { Notice, Spinner } from "@/components/ui/primitives";
import { useBook } from "@/hooks/useBook";
import { errorMessage } from "@/hooks/useEarlyout";
import { useNow } from "@/hooks/useNow";
import { COPY } from "@/lib/copy";
import { fmtBps, fmtDay, fmtUnits, fmtUsdc, timeUntil } from "@/lib/format";
import { expectedReturn } from "@/lib/metrics";
import { positionsSummary, valueAtPayout } from "@/lib/positions";

const C = COPY.app.positions;

export default function PositionsPage() {
  const book = useBook();
  const now = useNow();
  // Every book row is a claim the Vault holds; the reader keeps only those.
  const held = book.data?.claims ?? [];
  const sum = positionsSummary(held);
  const ret = expectedReturn(sum.cost, sum.expected, 0);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
      <AppHeader title={C.title}>{C.description}</AppHeader>

      {book.isPending && (
        <div className="flex justify-center py-10 text-muted">
          <Spinner />
        </div>
      )}
      {book.isError && <Notice tone="error">Could not load the payouts: {errorMessage(book.error)}</Notice>}

      {book.data && (
        <dl className="grid grid-cols-2 gap-px overflow-hidden border-y border-hairline bg-hairline sm:grid-cols-4">
          {(
            [
              [C.deployed, fmtUsdc(sum.cost, true)],
              [C.expected, fmtUsdc(sum.expected, true)],
              [C.profit, fmtUsdc(sum.profit, true)],
              [COPY.figures.expectedReturn, fmtBps(ret.bps)],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="bg-canvas px-4 py-4">
              <dt className="t-label min-h-8">{k}</dt>
              <dd className="t-figure mt-1.5 text-[1.5rem] leading-none">{v}</dd>
            </div>
          ))}
        </dl>
      )}

      {book.data && held.length === 0 && <EmptyState art="positions" title={C.empty} />}

      {held.length > 0 && (
        <div className="overflow-x-auto a-card">
          <table className="tbl min-w-[720px]" aria-label="Payouts the pool holds">
            <thead>
              <tr>
                <th>Fund</th>
                <th className="r">Units</th>
                <th className="r">Paid</th>
                <th className="r">Worth at fund price</th>
                <th className="r">Return</th>
                <th className="r">Pays</th>
              </tr>
            </thead>
            <tbody>
              {held.map((c) => {
                const worth = valueAtPayout(c);
                const r = expectedReturn(BigInt(c.usdcPaid), worth, c.settleAt - now);
                return (
                  <tr key={c.key}>
                    <td>
                      <span className="flex items-center gap-3">
                        <FundMark symbol={c.symbol} size={24} />
                        <span className="font-medium text-ink">{c.symbol}</span>
                        {c.discountBps === null && <span className="text-[12px] text-muted">{COPY.app.book.rest}</span>}
                      </span>
                    </td>
                    <td className="r num">{fmtUnits(BigInt(c.amount))}</td>
                    <td className="r num">{fmtUsdc(BigInt(c.usdcPaid), true)}</td>
                    <td className="r num">{fmtUsdc(worth, true)}</td>
                    <td className={`r num ${r.profit < 0n ? "text-refuse" : "text-buy"}`}>
                      {fmtUsdc(r.profit, true)} <span className="text-muted">· {fmtBps(r.bps)}</span>
                    </td>
                    <td className="r">
                      <span className="num block">{fmtDay(c.settleAt)}</span>
                      <span className="block text-[12px] text-muted">{c.status === "due" ? COPY.app.sales.due : `in ${timeUntil(c.settleAt, now)}`}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {held.length > 0 && <p className="t-caption">{C.note}</p>}
    </div>
  );
}
