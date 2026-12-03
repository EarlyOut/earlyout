"use client";

import { GlassBackdrop } from "../art/GlassBackdrop";
import { ConnectButton } from "../ConnectButton";
import { useWallet } from "@/hooks/useEarlyout";
import { COPY } from "@/lib/copy";

/// Shown above a ticket while no wallet is connected: a short welcome on the
/// soft colour field and the connect button.
export function WalletWelcome({ screen }: { screen: "sell" | "vault" | "buy" }) {
  const wallet = useWallet();
  if (wallet.isConnected) return null;
  const c = COPY.app.welcome[screen];
  return (
    <section aria-label={c.title} className="relative rounded-[24px] border border-hairline bg-surface shadow-[var(--shadow-card)]">
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
        <GlassBackdrop wash="center" />
      </div>
      <div className="relative px-5 py-6">
        <h2 className="text-[1.5rem] font-semibold leading-tight tracking-[-0.03em] text-ink">{c.title}</h2>
        <p className="mt-1.5 text-[14px] leading-relaxed !text-ink">{c.body}</p>
        <div className="mt-4">
          <ConnectButton menuAlign="left" />
        </div>
      </div>
    </section>
  );
}
