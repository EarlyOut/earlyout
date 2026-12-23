import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Reveal } from "../motion/Reveal";
import { buttonClass } from "../ui/buttonClass";

export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("mx-auto w-full max-w-6xl px-4 sm:px-6", className)}>{children}</div>;
}

type Layout = "split" | "stack" | "bleed";

/// A page section. `split` puts the heading in a left column beside the
/// content; `stack` puts it above; `bleed` lets the content run the full
/// container width under a hairline. `eyebrow` and `center` remain for pages
/// not yet rebuilt.
export function Section({
  id,
  kicker,
  eyebrow,
  title,
  lede,
  layout = "stack",
  children,
  className,
  tint,
  center,
}: {
  id?: string;
  kicker?: string;
  eyebrow?: string;
  title?: ReactNode;
  lede?: ReactNode;
  layout?: Layout;
  children?: ReactNode;
  className?: string;
  tint?: boolean;
  center?: boolean;
}) {
  const k = kicker ?? eyebrow;
  const head = (k || title || lede) && (
    <Reveal className={cn(center && "mx-auto max-w-3xl text-center", layout === "split" && "lg:sticky lg:top-24")}>
      {k && <div className="t-label">{k}</div>}
      {title && <h2 className={cn("t-page mt-3", !center && "max-w-3xl")}>{title}</h2>}
      {lede && <p className={cn("t-lede mt-4 text-ink-2", center ? "mx-auto max-w-2xl" : "max-w-2xl")}>{lede}</p>}
    </Reveal>
  );
  return (
    <section id={id} data-layout={layout} className={cn("py-16 sm:py-24", tint && "bg-surface-2", layout === "bleed" && "border-t border-hairline", className)}>
      <Container>
        {layout === "split" ? (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-16">
            <div>{head}</div>
            <div className="min-w-0">{children}</div>
          </div>
        ) : (
          <>
            {head}
            {children && <div className={cn(head ? "mt-10" : "")}>{children}</div>}
          </>
        )}
      </Container>
    </section>
  );
}

export function PageHeader({ eyebrow, title, lede, children }: { eyebrow: string; title: ReactNode; lede?: ReactNode; glass?: boolean; children?: ReactNode }) {
  return (
    <div className="relative isolate overflow-hidden">
      <div className="a-field" aria-hidden />
      <Container className="relative pb-16 pt-16 sm:pb-24 sm:pt-24">
        <Reveal y={10}>
          <span className="a-pill">{eyebrow}</span>
          <h1 className="t-hero mt-6 max-w-4xl">{title}</h1>
          {lede && <p className="mt-6 max-w-2xl text-[1.1875rem] leading-relaxed text-ink-2">{lede}</p>}
          {children && <div className="mt-8 flex flex-wrap gap-3">{children}</div>}
        </Reveal>
      </Container>
    </div>
  );
}

/// The band that ends a site page: one headline, one line and its actions,
/// centred on the soft colour field, running straight into the footer.
export function CloseBand({ title, lede, children, note }: { title: ReactNode; lede?: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="relative isolate overflow-hidden py-24 text-center sm:py-32">
      <div className="a-field a-field--center opacity-70" aria-hidden />
      <Container>
        <Reveal>
          <h2 className="t-page mx-auto max-w-3xl">{title}</h2>
          {lede && <p className="mx-auto mt-5 max-w-xl text-[1.125rem] leading-relaxed text-ink-2">{lede}</p>}
          <div className="mt-9 flex flex-wrap justify-center gap-3">{children}</div>
          {note && <p className="t-caption mx-auto mt-8 max-w-xl">{note}</p>}
        </Reveal>
      </Container>
    </section>
  );
}

/// Label / value / note rows.
export function DataRows({ rows, className }: { rows: [ReactNode, ReactNode, ReactNode?][]; className?: string }) {
  return (
    <div className={cn("hairline-rows", className)}>
      {rows.map(([a, b, c], i) => (
        <div key={i} className="data-row">
          <span className="text-muted">{a}</span>
          <span className="font-medium">{b}</span>
          <span className="text-right text-muted">{c}</span>
        </div>
      ))}
    </div>
  );
}

/// Cells in one bordered block, the way institutional sites lay out feature grids.
export function Grid({ children, cols = 3 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  const c = { 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols];
  const items = Array.isArray(children) ? children : [children];
  return (
    <div className={cn("grid gap-4", c)}>
      {items.map((child, i) => (
        <Reveal key={i} delay={i * 0.06} className="h-full">
          {child}
        </Reveal>
      ))}
    </div>
  );
}

export function Tile({ index, title, children }: { index?: string; title: ReactNode; children: ReactNode }) {
  return (
    <div className="h-full rounded-[22px] bg-surface p-6 shadow-[var(--shadow-card)] sm:p-7">
      {index && <div className="grid size-9 place-items-center rounded-[10px] bg-ink text-[14px] font-semibold text-canvas">{index.replace(/^0/, "")}</div>}
      <h3 className={cn("text-[1.25rem] font-semibold tracking-[-0.025em] text-ink", index && "mt-5")}>{title}</h3>
      <div className="mt-1.5 text-[15px] leading-relaxed text-ink-2">{children}</div>
    </div>
  );
}

export function CTA({ href, children, variant = "primary" }: { href: string; children: ReactNode; variant?: "primary" | "secondary" }) {
  const external = href.startsWith("http");
  const cls = buttonClass(variant, "lg");
  const icon = external ? <ArrowUpRight size={16} /> : null;
  if (!external && !href.startsWith("/"))
    return (
      <a href={href} className={cls}>
        {children}
      </a>
    );
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" className={cls}>
      {children} {icon}
    </a>
  ) : (
    <Link href={href} className={cls}>
      {children} {icon}
    </Link>
  );
}

export function Code({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-2xl bg-ink p-6 font-mono text-[13px] leading-relaxed text-canvas/85 dark:bg-surface-2 dark:text-ink-2">
      <code>{children}</code>
    </pre>
  );
}

export const contracts: [string, string, string][] = [
  ["Vault", "0x23aA6Ea9DF0d6D78E7B56457b375A351148021bA", "ERC-4626 vault over USDC: quote, sell, buy, settle, markImpaired, fees"],
  ["ClaimWrapper", "0x43337BcBeeb178809Af1c019527e9aE7c6A9e866", "deposit, depositAndSell, collect, redeem"],
  ["ClaimPricer", "0xC3f02B115FB2d823E1a36e12b25f1ff1d639F871", "Works out prices, buyer value and markdowns for late funds"],
  ["UsycSleeve", "0x1457a5baaB6103E75FAA09fe7f4fA788F86c0277", "Built to hold idle vault USDC as USYC, Circle's tokenized Treasury fund. Empty until Circle allowlists it"],
  ["ClaimToken", "0x5bF07d43470Bf133691431cd66448a82B870b039", "ERC-1155 claims, one id per fund and payout date"],
  ["NavOracle", "0xCd55924a73771d508887905473d93B981ac4A08b", "NAV, time and issuer status, written by the ops wallet"],
  ["FundRegistry", "0x0839ad31271689Ed276A3Ce937BF09B88860332b", "Listed funds and pricing terms"],
  ["IssuerStub", "0x95678d06A78cd4A19e4C7e8A47924be4cEa497f3", "Stand-in issuer redemption desk"],
  ["ACRED (stand-in)", "0xCd5DE841b0f781A866cA6E978A19d6d5431683E2", "Fund token, 90-day payout"],
  ["ACREDd (demo)", "0x8d9FF934E08DA9f8AEbF2280dAD218e8d176d06F", "Fund token, 15-minute payout"],
];
