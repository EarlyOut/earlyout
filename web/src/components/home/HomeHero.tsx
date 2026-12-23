"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { blockedHint } from "../QuoteCard";
import { FundMark } from "../brand/FundMark";
import { buttonClass } from "../ui/buttonClass";
import { VerdictStamp } from "../ui/VerdictStamp";
import { useBook } from "@/hooks/useBook";
import { useFunds, useQuote, useVault } from "@/hooks/useEarlyout";
import { useNow } from "@/hooks/useNow";
import { COPY, FEE_LABEL, TERM_LABELS } from "@/lib/copy";
import { fmtBps, fmtCut, fmtDay, fmtUsdc } from "@/lib/format";
import { annualisedBps, daysSkipped } from "@/lib/metrics";
import { HERO_PROBE, perUnitQuote } from "@/lib/perUnit";
import { bpsSum, termList } from "@/lib/types";

const H = COPY.home.hero;
const VIZ = ["var(--color-viz-1)", "var(--color-viz-2)", "var(--color-viz-3)", "var(--color-viz-4)", "var(--color-viz-5)"];

/// The hero's stage: the live quote for one unit of ACRED, floating over the
/// vault's live total and the public book's open claims.
export function HomeHero() {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="field" aria-hidden />
      <div className="wrap hero__grid">
        <div className="hero__text">
          <span className="pill">
            <b>Live</b> {H.pill}
          </span>
          <h1 id="hero-title">
            {H.title} <span>{H.titleItalic}</span>
          </h1>
          <p className="hero__line">{H.lede}</p>
          <div className="hero__cta">
            <Link href="/sell" className={buttonClass("primary", "lg")}>
              {H.doors.holder.cta}
            </Link>
            <Link href="/holders" className="btn-quiet">
              {H.secondary}
            </Link>
          </div>
        </div>
        <div className="stack" role="region" aria-label="Live quote" aria-live="polite">
          <div className="halo" aria-hidden />
          <QuoteCard />
        </div>
      </div>
    </section>
  );
}

function QuoteCard() {
  const now = useNow();
  const funds = useFunds();
  const fund = funds.data?.find((f) => f.symbol === "ACRED");
  const quote = useQuote(fund?.address, fund ? HERO_PROBE : null);
  const pool = useVault().data;
  const probe = quote.data;
  if (!probe) {
    const failed = funds.isError || quote.isError;
    return (
      <div className="quote">
        <div className="wait">
          {failed ? (
            <span>
              The live price did not load.{" "}
              <button type="button" className="underline underline-offset-4" onClick={() => void (funds.isError ? funds.refetch() : quote.refetch())}>
                Try again
              </button>
            </span>
          ) : (
            "Reading the live price…"
          )}
        </div>
      </div>
    );
  }
  const q = perUnitQuote(probe, HERO_PROBE);
  const total = bpsSum(q);
  const parts = termList(q);
  const buy = q.verdict === "BUY";
  // Later rounds count when the fund is paying in parts.
  const inParts = !!fund && fund.fillBps < 10_000;
  const wait = inParts ? q.expectedWait : q.settleAt - now;
  const skip = daysSkipped(wait, 0);
  const yearly = annualisedBps(total, wait);
  return (
    <div className="quote">
      <div className="quote__head">
        <span className="quote__fund">
          <FundMark symbol="ACRED" size={40} />
          <span>
            <b>ACRED, 1 unit</b>
            <small>Pays {fmtDay(q.settleAt)}</small>
          </span>
        </span>
        <VerdictStamp verdict={q.verdict} reason={q.reason} animate={false} />
      </div>
      {buy ? (
        <>
          <small className="quote__label">You receive today</small>
          <div className="quote__big">{fmtUsdc(q.payout)}</div>
          <p className="quote__sub">
            {inParts ? COPY.figures.skipAverage(skip.value, skip.unit) : COPY.figures.skip(skip.value, skip.unit)}
            {yearly === null ? "." : `. About ${fmtBps(yearly)} a year.`}
          </p>
        </>
      ) : (
        <>
          <div className="quote__big quote__big--off">Not available</div>
          <p className="quote__sub">
            {q.reason ? `${q.reason}. ` : ""}
            {blockedHint(probe, "ACRED", pool)}
          </p>
        </>
      )}
      <div className="terms-bar" aria-hidden>
        {parts.map((bps, i) => (
          <i key={i} style={{ width: `${total ? (bps / total) * 100 : 0}%`, background: VIZ[i] }} />
        ))}
      </div>
      <dl className="quote__rows">
        {parts.map((bps, i) => (
          <div key={TERM_LABELS[i]}>
            <dt>
              <span className="swatch" style={{ background: VIZ[i] }} aria-hidden />
              {TERM_LABELS[i]}
            </dt>
            <dd>{fmtCut(bps)}</dd>
          </div>
        ))}
        {q.protocolBps > 0 && (
          <div>
            <dt>{FEE_LABEL}</dt>
            <dd>{fmtCut(q.protocolBps)}</dd>
          </div>
        )}
        <div className="total">
          <dt>{COPY.terms.total}</dt>
          <dd>{fmtBps(total)}</dd>
        </div>
      </dl>
      <Link href="/sell" className="quote__go">
        {buy ? `Sell for ${fmtUsdc(q.payout)}` : "Open the sell screen"}
      </Link>
      <Facts />
    </div>
  );
}

/// The card's footer: the vault's live size, the public book's open claims,
/// and how a sale settles.
function Facts() {
  const vault = useVault().data;
  const book = useBook().data;
  const open = (book?.claims ?? []).filter((c) => c.status === "open").length;
  return (
    <dl className="quote__facts">
      <div>
        <dt>Vault</dt>
        <dd>{vault ? fmtUsdc(vault.totalAssets) : "…"}</dd>
      </div>
      <div>
        <dt>Open claims</dt>
        <dd>{book ? open : "…"}</dd>
      </div>
      <div>
        <dt>Settles in</dt>
        <dd>
          <Check size={14} aria-hidden /> 1 transaction
        </dd>
      </div>
    </dl>
  );
}
