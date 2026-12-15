"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { FundMark } from "../brand/FundMark";
import { termsAt } from "../diagrams/SpreadExplorer";
import { useBook } from "@/hooks/useBook";
import { useFunds, useQuote } from "@/hooks/useEarlyout";
import { COPY, FEE_LABEL, TERM_LABELS } from "@/lib/copy";
import { fmtBps, fmtDay, fmtDuration, fmtNav, fmtUsdc } from "@/lib/format";
import { CATALOG, isScheduled, type CatalogFund } from "@/lib/glossary";
import { HERO_PROBE, perUnitQuote } from "@/lib/perUnit";
import { bpsSum, type Fund } from "@/lib/types";

const F = COPY.home.funds;
const P = COPY.home.pricing;
const DAYS = [7, 30, 90, 180] as const;
const VIZ = ["var(--color-viz-1)", "var(--color-viz-2)", "var(--color-viz-3)", "var(--color-viz-4)"];
// The example fund's terms, as on the pricing page: base 0.50%, no pool usage,
// fund risk 1.50%, the time term from an 8% volatility, and Earlyout's 0.50% fee.
const EXAMPLE = { baseBps: 50, utilBps: 0, creditBps: 150, volBps: 800, protocolBps: 50 };

/// The discount by days to payout, from the vault's own formula. The day
/// picker updates the four parts and what you keep, in place.
export function DiscountBoard() {
  const [days, setDays] = useState<(typeof DAYS)[number]>(90);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const t = termsAt(days, EXAMPLE);
  const parts = [t.base, t.util, t.time, t.credit];
  // Bars share one scale: the largest part at the longest wait.
  const max = Math.max(1, termsAt(DAYS[DAYS.length - 1], EXAMPLE).time);
  const keep = (10_000 - t.total) / 100;

  function onKey(e: KeyboardEvent, i: number) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + DAYS.length) % DAYS.length;
    setDays(DAYS[next]);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <span id="days-label" className="days-label">
        {P.daysLabel}
      </span>
      <div role="radiogroup" aria-labelledby="days-label" className="days">
        {DAYS.map((d, i) => (
          <button
            key={d}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={days === d}
            tabIndex={days === d ? 0 : -1}
            onClick={() => setDays(d)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {d} days
          </button>
        ))}
      </div>
      <div className="discount">
        <div className="card">
          <dl className="terms" aria-live="polite">
            {parts.map((bps, i) => (
              <div key={TERM_LABELS[i]}>
                <dt>{TERM_LABELS[i]}</dt>
                <span className="t-bar" aria-hidden>
                  <i style={{ width: `${Math.min(100, (bps / max) * 100)}%`, background: VIZ[i] }} />
                </span>
                <dd data-testid={i === 2 ? "board-time" : undefined}>{fmtBps(bps)}</dd>
              </div>
            ))}
            <div>
              <dt>{FEE_LABEL}</dt>
              <span className="t-bar" aria-hidden />
              <dd>{fmtBps(t.fee)}</dd>
            </div>
            <div className="total">
              <dt>{COPY.terms.total}</dt>
              <span aria-hidden />
              <dd>{fmtBps(t.total)}</dd>
            </div>
          </dl>
        </div>
        <div className="keep">
          <strong>{keep.toFixed(1)}%</strong>
          <p>
            {P.keep}, paid today instead of in {days} days.
          </p>
        </div>
      </div>
    </div>
  );
}

/// The funds Earlyout buys, then the daily-liquidity funds folded under
/// "Also priced".
export function FundsBoard() {
  const funds = useFunds().data;
  const [open, setOpen] = useState(false);
  const live = (symbol: string) => funds?.find((f) => f.symbol === symbol);
  const buyable = CATALOG.filter((c) => isScheduled(c.symbol));
  const daily = CATALOG.filter((c) => !isScheduled(c.symbol));

  return (
    <table className="funds" aria-label="Funds">
      <thead>
        <tr>
          <th scope="col">Fund</th>
          <th scope="col">Issuer</th>
          <th scope="col" className="r">
            NAV
          </th>
          <th scope="col" className="r">
            Bid, per unit
          </th>
          <th scope="col" className="r">
            Pays in
          </th>
          <th scope="col" className="r">
            Price source
          </th>
        </tr>
      </thead>
      <tbody>
        {buyable.map((c) => (
          <FundRow key={c.symbol} c={c} fund={live(c.symbol)} loaded={!!funds} buy />
        ))}
      </tbody>
      <tbody className="more-row">
        <tr>
          <td colSpan={6} className="wide">
            <button type="button" aria-expanded={open} aria-controls="also-priced" onClick={() => setOpen((o) => !o)} className="more">
              <span>
                {F.alsoPriced}, {daily.length} daily-liquidity funds
              </span>
              <span aria-hidden>{open ? "Hide" : "Show"}</span>
            </button>
          </td>
        </tr>
      </tbody>
      <tbody id="also-priced" hidden={!open}>
        {daily.map((c) => (
          <FundRow key={c.symbol} c={c} fund={live(c.symbol)} loaded={!!funds} />
        ))}
        <tr>
          <td colSpan={6} className="wide note">
            {F.alsoPricedNote}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function FundRow({ c, fund, buy, loaded }: { c: CatalogFund; fund?: Fund; buy?: boolean; loaded: boolean }) {
  const none = <span className="dim">{loaded ? "Not in demo" : "…"}</span>;
  return (
    <tr>
      <td className="wide">
        <span className="fund">
          <FundMark symbol={c.symbol} size={36} />
          <span>
            <b>{c.symbol}</b>
            <small>{c.name}</small>
          </span>
        </span>
      </td>
      <td data-label="Issuer" className="dim wide">
        {c.issuer}
      </td>
      <td data-label="NAV" className="r">
        {fund ? fmtNav(fund.nav) : none}
      </td>
      <td data-label="Bid" className="r">
        {!fund && loaded ? none : buy ? <Bid fund={fund} /> : <span className="dim">Not bought</span>}
      </td>
      <td data-label="Pays in" className="r">
        {fund ? buy ? <span className="chip">{fmtDuration(fund.settlementDelay)}</span> : fmtDuration(fund.settlementDelay) : none}
      </td>
      <td className="r">
        <a href={`https://etherscan.io/address/${c.feed}#readProxyContract`} target="_blank" rel="noreferrer" title={c.feed} aria-label={`${c.symbol} ${F.feedLink}`} className="feed">
          {F.feedLink}
        </a>
      </td>
    </tr>
  );
}

function Bid({ fund }: { fund?: Fund }) {
  const q = useQuote(fund?.address, fund ? HERO_PROBE : null).data;
  if (!q) return <>…</>;
  if (q.verdict !== "BUY") return <span className="dim">{q.verdict}</span>;
  return <>{fmtUsdc(perUnitQuote(q, HERO_PROBE).payout)}</>;
}

/// The small panel at the top of each "how a sale works" step, drawn from the
/// same live reads as the hero: the quote, the one signature, the public book.
export function StepVisual({ step }: { step: 0 | 1 | 2 }) {
  if (step === 0) return <StepQuote />;
  if (step === 1)
    return (
      <Mini
        rows={[
          ["You send", "ACRED"],
          ["You receive", "USDC"],
          ["Network", "Arc"],
          ["Signatures", "1"],
        ]}
      />
    );
  return <StepBook />;
}

function Mini({ rows, head }: { rows: [string, string][]; head?: [string, string] }) {
  return (
    <div className="mini">
      {head && (
        <div className="mini__head">
          <span>{head[0]}</span>
          <strong>{head[1]}</strong>
        </div>
      )}
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function StepQuote() {
  const fund = useFunds().data?.find((f) => f.symbol === "ACRED");
  const probe = useQuote(fund?.address, fund ? HERO_PROBE : null).data;
  if (!probe) return <Mini head={["ACRED, 1 unit", "…"]} rows={[["Fund price", "…"], ["Discount", "…"]]} />;
  const q = perUnitQuote(probe, HERO_PROBE);
  const total = bpsSum(q);
  return (
    <Mini
      head={["You receive now", fmtUsdc(q.payout)]}
      rows={[
        ["Fund price", fmtUsdc(q.value)],
        ["Total discount", fmtBps(total)],
      ]}
    />
  );
}

function StepBook() {
  const book = useBook().data;
  const open = (book?.claims ?? []).filter((c) => c.status === "open");
  const next = open.length ? Math.min(...open.map((c) => c.settleAt)) : null;
  return (
    <Mini
      head={["Open claims", book ? String(open.length) : "…"]}
      rows={[
        ["Next payout", next ? fmtDay(next) : book ? "None open" : "…"],
        ["Paid to", "The vault"],
      ]}
    />
  );
}
