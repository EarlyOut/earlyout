"use client";

import { ArrowUpRight, Menu, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Logo } from "../brand/Logo";
import { LINKEDIN, REPO, STUDIO, X_PROFILE } from "@/lib/site";
import { ThemeToggle } from "../ThemeToggle";
import { TestnetStrip } from "../TestnetStrip";
import { buttonClass } from "../ui/primitives";
import { COPY } from "@/lib/copy";

const N = COPY.nav;

export const siteLinks = [
  { href: "/holders", label: N.holders },
  { href: "/liquidity", label: N.liquidity },
  { href: "/platforms", label: N.platforms },
  { href: "/docs", label: N.docs },
];

const menuLinks = [
  ...siteLinks,
  { href: "/security", label: N.security },
  { href: "/company", label: N.company },
  { href: "/legal", label: N.testnet },
];

/// Top bar: logo, the four site sections, theme switch and the way into the
/// app. Below lg the sections open as a full-width sheet under the bar.
export function SiteNav() {
  const path = usePathname();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  // Close on route change.
  const [lastPath, setLastPath] = useState(path);
  if (path !== lastPath) {
    setLastPath(path);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    sheetRef.current?.querySelector<HTMLElement>("a")?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-30">
      <TestnetStrip />
      <div className="px-3 pt-3 sm:px-4">
        <div className="relative mx-auto flex h-16 max-w-6xl items-center gap-6 rounded-full border border-hairline/80 bg-surface/80 pl-5 pr-2 shadow-[0_1px_2px_rgba(20,26,46,0.04),0_12px_32px_-16px_rgba(30,40,80,0.25)] backdrop-blur-xl sm:pl-6">
          <Link href="/" aria-label="Earlyout home" className="flex shrink-0 items-center rounded-full focus-visible:outline-offset-4">
            <Logo />
          </Link>
          <nav aria-label="Site" className="hidden items-center gap-1 lg:ml-4 lg:flex">
            {siteLinks.map((l) => {
              const active = path === l.href;
              return (
                <Link
                  key={l.href}
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative rounded-full px-4 py-2 text-[14px] font-medium transition-colors ${active ? "text-ink" : "text-muted hover:text-ink"}`}
                >
                  {active && (
                    <motion.span
                      layoutId="site-nav-pill"
                      className="absolute inset-0 -z-10 rounded-full bg-sunk"
                      transition={reduce ? { duration: 0 } : { type: "spring", bounce: 0, duration: 0.35 }}
                    />
                  )}
                  {l.label}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle className="hidden sm:grid" />
            <Link href="/sell" className={buttonClass("primary", "md")}>
              {N.openApp}
            </Link>
            <button
              ref={toggleRef}
              type="button"
              aria-label={open ? N.closeMenu : N.openMenu}
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="pressable grid size-10 place-items-center rounded-full border border-hairline bg-surface text-ink lg:hidden"
            >
              {open ? <X size={16} aria-hidden /> : <Menu size={16} aria-hidden />}
            </button>
          </div>
          <AnimatePresence>
            {open && (
              <motion.div
                ref={sheetRef}
                role="dialog"
                aria-label="Site menu"
                initial={reduce ? false : { opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.15 } }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-x-0 top-[calc(100%+8px)] origin-top rounded-[24px] border border-hairline bg-surface p-2 shadow-[var(--shadow-float)] lg:hidden"
              >
                <nav aria-label="Site sections">
                  {menuLinks.map((l) => (
                    <Link
                      key={l.href}
                      href={l.href}
                      onClick={() => setOpen(false)}
                      aria-current={path === l.href ? "page" : undefined}
                      className="flex h-12 items-center rounded-2xl px-4 text-[16px] font-medium text-ink hover:bg-sunk aria-[current=page]:bg-sunk"
                    >
                      {l.label}
                    </Link>
                  ))}
                  <div className="mt-1 flex h-14 items-center justify-between border-t border-hairline px-4">
                    <span className="text-[15px] text-ink-2">{N.appearance}</span>
                    <ThemeToggle />
                  </div>
                </nav>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}

const F = COPY.footer;

const FOOT: [string, [string, string][]][] = [
  [F.columns.product, [["/sell", "Sell"], ["/vault", "Vault"], ["/book", "Open claims"], ["/status", "Oracle and risk"]]],
  [F.columns.audiences, [["/holders", N.holders], ["/liquidity", N.liquidity], ["/platforms", N.platforms]]],
  [F.columns.company, [["/company", N.company], ["/security", N.security], ["/docs", N.docs], ["/legal", "Legal"], [LINKEDIN, "LinkedIn"], [X_PROFILE, "X"]]],
  [F.columns.build, [[REPO, "GitHub"], [STUDIO, "Arc Studio"]]],
];

/// A dark panel: the pitch and the one action, the link columns, the legal
/// lines, and the wordmark set large and faint along the bottom edge.
export function SiteFooter() {
  return (
    <footer className="px-3 pb-3 sm:px-4 sm:pb-4">
      <div className="relative isolate mx-auto max-w-[1400px] overflow-hidden rounded-[28px] bg-[#141a2e] text-[#f2f4fa] sm:rounded-[36px] dark:bg-surface">
        <div aria-hidden className="absolute -right-40 -top-40 -z-10 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(58,92,224,0.45),transparent)] blur-2xl" />
        <div className="mx-auto max-w-6xl px-6 pt-16 sm:px-10 sm:pt-20">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-16">
            <div>
              <Link href="/" aria-label="Earlyout home" className="inline-flex rounded-full [&_span]:!text-[#f2f4fa] [&_svg]:!text-[#f2f4fa]">
                <Logo />
              </Link>
              <p className="mt-6 max-w-sm text-[1.5rem] font-semibold leading-tight tracking-[-0.03em]">{COPY.home.hero.title} {COPY.home.hero.titleItalic}</p>
              <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-[#a3aac0]">{COPY.home.hero.kicker}, settled on Arc in USDC.</p>
              <Link
                href="/sell"
                className="pressable mt-8 inline-flex h-12 items-center rounded-full bg-[#f2f4fa] px-6 text-[15px] font-semibold text-[#141a2e] hover:bg-white"
              >
                {COPY.home.closing.cta}
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-10 sm:grid-cols-4">
              {FOOT.map(([title, links]) => (
                <FooterCol key={title} title={title} links={links} />
              ))}
            </div>
          </div>
          <div className="mt-16 flex flex-col gap-2 border-t border-white/10 py-6 text-[12.5px] leading-relaxed text-[#a3aac0] md:flex-row md:justify-between md:gap-8">
            <span>{F.legal}</span>
            <span>{F.affiliation}</span>
          </div>
        </div>
        <div aria-hidden className="pointer-events-none select-none px-4 text-center text-[clamp(5rem,19vw,17rem)] font-semibold leading-[0.78] tracking-[-0.06em] text-white/[0.05]">
          Earlyout
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h2 className="text-[13px] font-medium text-[#a3aac0]">{title}</h2>
      <ul className="mt-4 space-y-3">
        {links.map(([href, label]) => (
          <li key={href}>
            {href.startsWith("http") ? (
              <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[14px] text-[#f2f4fa]/85 transition-colors hover:text-white">
                {label} <ArrowUpRight size={13} aria-hidden />
              </a>
            ) : (
              <Link href={href} className="text-[14px] text-[#f2f4fa]/85 transition-colors hover:text-white">
                {label}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
