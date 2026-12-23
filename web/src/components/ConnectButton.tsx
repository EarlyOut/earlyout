"use client";

import { Wallet, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { arcTestnet } from "@/lib/chain";
import { MODE } from "@/lib/addresses";
import { shortAddr } from "@/lib/format";
import { METAMASK_OPEN } from "@/lib/site";
import { Button } from "./ui/primitives";
import { errorMessage, useCircle } from "@/hooks/useEarlyout";
import { circleAvailable, restoreCircle, signInWithCircle, signOutOfCircle } from "@/lib/circle/wallet";

/// A wallet request that failed, said under the button that made it.
function Failed({ align, onClose, children }: { align: "left" | "right"; onClose: () => void; children: ReactNode }) {
  return (
    <div
      role="alert"
      className={`absolute ${align === "left" ? "left-0" : "right-0"} top-[calc(100%+6px)] z-50 flex w-72 max-w-[calc(100vw-2rem)] items-start gap-2 rounded-2xl border border-halt/35 bg-surface px-3 py-2.5 text-[13px] leading-relaxed text-ink shadow-[var(--shadow-float)]`}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <button type="button" aria-label="Close message" onClick={onClose} className="grid size-6 shrink-0 place-items-center rounded-full text-muted hover:bg-sunk">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}

const walletError = (e: unknown) => {
  const text = errorMessage(e);
  return text === "You cancelled the transaction" ? "You cancelled the request in your wallet." : text;
};

export function ConnectButton({ menuAlign = "right" }: { menuAlign?: "left" | "right" } = {}) {
  const { address, isConnected, chainId } = useAccount();
  const { connect, connectors, isPending, error: connectError, reset: clearConnect } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching, error: switchError, reset: clearSwitch } = useSwitchChain();
  const [open, setOpen] = useState(false);
  // Two of these buttons can be on a screen: only the one that asked Circle says how it went.
  const [askedCircle, setAskedCircle] = useState(false);
  const circle = useCircle();
  const toggle = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => void restoreCircle(), []);
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus();
  }, [open]);

  function close() {
    setOpen(false);
    toggle.current?.querySelector("button")?.focus();
  }
  function onMenuKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      return close();
    }
    if (e.key === "Tab") return setOpen(false);
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role='menuitem']")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + step + items.length) % items.length]?.focus();
  }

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
        <div className="relative">
          <Button size="sm" onClick={() => only && connect({ connector: only })} loading={isPending} disabled={!only}>
            Connect wallet
          </Button>
          {connectError && (
            <Failed align={menuAlign} onClose={clearConnect}>
              {walletError(connectError)}
            </Failed>
          )}
        </div>
      );
    }
    return (
      <div className="relative" ref={toggle}>
        <Button
          size="sm"
          onClick={() => {
            clearConnect();
            setAskedCircle(false);
            setOpen((o) => !o);
          }}
          loading={isPending || circle.status === "signing-in"}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          Connect wallet
        </Button>
        {!open && connectError && (
          <Failed align={menuAlign} onClose={clearConnect}>
            {walletError(connectError)}
          </Failed>
        )}
        {!open && !connectError && circle.status === "error" && askedCircle && (
          <Failed align={menuAlign} onClose={() => setAskedCircle(false)}>
            {errorMessage(circle.error)}
          </Failed>
        )}
        {open && (
          <>
            <button type="button" aria-label="Close wallet list" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={close} />
            <div ref={menu} role="menu" aria-label="Choose a wallet" onKeyDown={onMenuKey} className={`absolute ${menuAlign === "left" ? "left-0" : "right-0"} top-[calc(100%+6px)] z-50 w-72 max-w-[calc(100vw-2rem)] overflow-hidden rounded-[20px] border border-hairline bg-surface p-1.5 shadow-[var(--shadow-float)]`}>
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
                    setAskedCircle(true);
                    void signInWithCircle().catch(() => undefined);
                  }}
                  className="mt-1 flex h-auto w-full items-center gap-3 rounded-xl border-t border-hairline px-3 py-2.5 text-left hover:bg-sunk"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/circle.svg" alt="" className="size-7" />
                  <span className="flex-1">
                    <span className="block text-[14px]">Circle wallet</span>
                    <span className="block text-[12px] text-muted">No extension. Set a PIN and we cover the fees. It is tied to this browser: if you clear its data, you lose the wallet.</span>
                  </span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  }
  if (chainId !== arcTestnet.id) {
    return (
      <div className="relative">
        <Button size="sm" variant="secondary" onClick={() => switchChain({ chainId: arcTestnet.id })} loading={switching}>
          Switch to Arc
        </Button>
        {switchError && (
          <Failed align={menuAlign} onClose={clearSwitch}>
            {walletError(switchError)}
          </Failed>
        )}
      </div>
    );
  }
  return (
    <Button size="sm" variant="secondary" onClick={() => disconnect()} title="Disconnect">
      <span className="size-1.5 rounded-full bg-buy" />
      <span className="num">{shortAddr(address)}</span>
    </Button>
  );
}
