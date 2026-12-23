"use client";

import type { ReactNode } from "react";
import type { NavGroup } from "./nav";
import { useFunds, useVault } from "@/hooks/useEarlyout";
import { useNow } from "@/hooks/useNow";
import { fmtBps, fmtNav, fmtUsdc, timeAgo } from "@/lib/format";

/// Live figures for the screen in view. Holders see the price and its health;
/// liquidity and market screens add the vault's size, usage and share price.
export function MarketStrip({ scope }: { scope: NavGroup }) {
  const funds = useFunds().data;
  const v = useVault().data;
  const now = useNow();
  const lead = funds?.find((f) => f.symbol === "ACRED") ?? funds?.[0];
  const failed = funds?.some((f) => f.status === 1 || f.impaired) ?? false;
  const slow = funds?.some((f) => f.lateClaims > 0 || f.fillBps < 10_000) ?? false;
  // Past its limit a price is too old to sell on, whatever the fund itself reports.
  const stale = funds?.some((f) => now - f.navUpdatedAt > f.maxAge) ?? false;
  const health = !funds ? "…" : failed ? "Problem reported" : stale ? "Price out of date" : slow ? "Paying late or in parts" : "All healthy";
  const healthCls = !funds ? undefined : failed ? "text-halt" : stale || slow ? "text-refuse" : "text-buy";
  const deployed = v && v.totalAssets > 0n ? Number((v.deployed * 10_000n) / v.totalAssets) : 0;
  const items: [string, ReactNode, string, string?][] = [];
  if (lead) {
    items.push(["nav", `${lead.symbol} price`, fmtNav(lead.nav)]);
    items.push(["age", "Updated", timeAgo(lead.navUpdatedAt, now)]);
  }
  items.push(["issuer", "Funds", health, healthCls]);
  if (v && scope !== "Holders" && scope !== "Platforms") {
    items.push(["tvl", "Pool size", fmtUsdc(v.totalAssets)]);
    items.push(["util", "In use", fmtBps(deployed)]);
  }
  if (v && scope === "Liquidity") items.push(["share", "Share price", fmtUsdc(v.sharePrice, true)]);

  return (
    <div aria-label="Live market data" role="group" className="flex min-w-0 items-center gap-2 overflow-x-auto whitespace-nowrap text-[12.5px] text-muted [scrollbar-width:none]">
      <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 font-medium text-canvas">
        <span className={`size-1.5 rounded-full ${failed ? "bg-halt" : stale || slow ? "bg-refuse" : "bg-buy"}`} aria-hidden />
        Live
      </span>
      {items.map(([k, label, val, cls]) => (
        <span key={k} className="inline-flex h-8 items-center rounded-full border border-hairline bg-surface px-3">
          {label} <span className={`num ml-1.5 font-medium ${cls ?? "text-ink"}`}>{val}</span>
        </span>
      ))}
    </div>
  );
}
