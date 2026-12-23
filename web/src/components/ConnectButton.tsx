"use client";

import { Wallet } from "lucide-react";
import { useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { arcTestnet } from "@/lib/chain";
import { MODE } from "@/lib/addresses";
import { shortAddr } from "@/lib/format";
import { METAMASK_OPEN } from "@/lib/site";
import { Button } from "./ui/primitives";
import { useCircle } from "@/hooks/useEarlyout";
import { circleAvailable, signInWithCircle, signOutOfCircle } from "@/lib/circle/wallet";

export function ConnectButton({ menuAlign = "right" }: { menuAlign?: "left" | "right" } = {}) {
  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const circle = useCircle();

  if (MODE === "mock") {
    return <span className="num inline-flex h-10 items-center rounded-full border border-line-strong bg-surface px-3 text-xs text-muted">0x0000…d3b0</span>;
  }
  if (circle.status === "ready") {
    return (
      <Button size="sm" variant="secondary" onClick={() => signOutOfCircle()} title="Sign out of your Circle wallet">
        <span className="size-1.5 rounded-full bg-buy" />
        <span className="num">{shortAddr(circle.address)}</span>
        <span className="t-label !text-[10px]">Circle</span>
      </Button>
    );
  }
  if (!isConnected || !address) {
    // Wallets that announce themselves (EIP-6963) appear by name; the generic
    // "injected" entry is whichever extension grabbed window.ethereum, so it is
    // only offered when nothing announced itself and such an extension exists.
    const named = connectors.filter((c) => c.id !== "injected");
    const choices = named.length > 0 ? named : connectors;
    if (choices.length <= 1 && !circleAvailable) {
      const only = choices[0];
      return (
        <Button size="sm" onClick={() => only && connect({ connector: only })} loading={isPending} disabled={!only}>
          Connect wallet
        </Button>
      );
    }
    return (
      <div className="relative">
        <Button size="sm" onClick={() => setOpen((o) => !o)} loading={isPending || circle.status === "signing-in"} aria-haspopup="menu" aria-expanded={open}>
          Connect wallet
        </Button>
        {open && (
          <>
            <button type="button" aria-label="Close wallet list" className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
            <div role="menu" aria-label="Choose a wallet" className={`absolute ${menuAlign === "left" ? "left-0" : "right-0"} top-[calc(100%+6px)] z-50 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-[20px] border border-hairline bg-surface p-1.5 shadow-[var(--shadow-float)]`}>
              <div className="t-label px-3 pb-1 pt-3">Choose a wallet</div>
              {named.length === 0 && !("ethereum" in window) && (
                <a
                  href={`${METAMASK_OPEN}${window.location.host}${window.location.pathname}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-sunk"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/metamask.svg" alt="" className="size-7" />
                  <span className="flex-1">
                    <span className="block text-[14px]">Get MetaMask</span>
                    <span className="block text-[12px] text-muted">No wallet found here. Install it, then reload this page.</span>
                  </span>
                </a>
              )}
              {choices.filter((c) => c.id !== "injected" || "ethereum" in window).map((c) => (
                <button
                  key={c.uid}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    connect({ connector: c });
                  }}
                  className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-sunk"
                >
                  {c.icon ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.icon} alt="" className="size-7 rounded-lg" />
                  ) : (
                    <span className="grid size-7 place-items-center rounded-lg bg-sunk text-muted">
                      <Wallet className="size-4" aria-hidden />
                    </span>
                  )}
                  <span className="flex-1 text-[14px]">{c.id === "injected" ? "Browser wallet" : c.name}</span>
                </button>
              ))}
              {circleAvailable && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    void signInWithCircle().catch(() => undefined);
                  }}
                  className="mt-1 flex h-auto w-full items-center gap-3 rounded-xl border-t border-hairline px-3 py-2.5 text-left hover:bg-sunk"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/circle.svg" alt="" className="size-7" />
                  <span className="flex-1">
                    <span className="block text-[14px]">Circle wallet</span>
                    <span className="block text-[12px] text-muted">No extension. Set a PIN, gas is covered.</span>
                  </span>
                </button>
              )}
              {circle.status === "error" && <p className="px-3 pb-2 text-[12px] text-halt">{circle.error}</p>}
            </div>
          </>
        )}
      </div>
    );
  }
  if (chainId !== arcTestnet.id) {
    return (
      <Button size="sm" variant="secondary" onClick={() => switchChain({ chainId: arcTestnet.id })} loading={switching}>
        Switch to Arc
      </Button>
    );
  }
  return (
    <Button size="sm" variant="secondary" onClick={() => disconnect()} title="Disconnect">
      <span className="size-1.5 rounded-full bg-buy" />
      <span className="num">{shortAddr(address)}</span>
    </Button>
  );
}
