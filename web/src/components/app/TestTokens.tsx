"use client";

import { ArrowUpRight } from "lucide-react";
import type { Address } from "viem";
import { Button, Notice } from "../ui/primitives";
import { errorMessage, useAccountState, useGetTestTokens, useWallet } from "@/hooks/useEarlyout";
import { MODE } from "@/lib/addresses";
import { COPY } from "@/lib/copy";
import { ARC_USDC_FAUCET_URL, TESTNET } from "@/lib/site";

const C = COPY.app.testTokens;
const ONE_USDC = 1_000_000n;

export function FaucetLink() {
  return (
    <a href={ARC_USDC_FAUCET_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] text-ink underline underline-offset-4">
      Get test USDC <ArrowUpRight size={12} aria-hidden />
    </a>
  );
}

/// Testnet only: puts stand-in fund tokens in the connected wallet and adds it to
/// the allowlists. One setup is shared by a screen's main button and its TestTokens
/// panel. `fund`: also needed while the wallet holds none of this fund.
export function useTestSetup(fund?: Address) {
  const wallet = useWallet();
  const account = useAccountState().data;
  const get = useGetTestTokens();
  const mine = get.variables === wallet.address;
  const missing = !!account && (!account.claimAllowlisted || (fund !== undefined && (account.fundBalances[fund] ?? 0n) === 0n));
  return {
    needed: TESTNET && MODE === "chain" && wallet.isConnected && missing,
    run: () => {
      if (wallet.address) get.mutate(wallet.address);
    },
    isPending: get.isPending,
    done: mine && get.isSuccess,
    error: mine ? get.error : null,
  };
}

/// The setup as a screen's main button, in the place of Sell or Buy.
export function SetupButton({ setup }: { setup: ReturnType<typeof useTestSetup> }) {
  return (
    <Button size="lg" className="w-full" onClick={setup.run} loading={setup.isPending}>
      {setup.isPending ? C.busy : C.first}
    </Button>
  );
}

/// Offers the setup, and says how it went once it ran.
export function TestTokens({ setup }: { setup: ReturnType<typeof useTestSetup> }) {
  if (!setup.needed) return setup.done ? <Notice tone="success">{C.done}</Notice> : null;
  return (
    <aside aria-label={C.title} className="border-y border-hairline bg-surface-2 px-4 py-4">
      <div className="text-[14px] font-medium text-ink">{C.title}</div>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{C.body}</p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <Button size="sm" variant="secondary" onClick={setup.run} loading={setup.isPending}>
          {setup.isPending ? C.busy : C.cta}
        </Button>
        <FaucetLink />
      </div>
      <p role="status" className="t-caption mt-2">
        {setup.isPending ? C.wait : C.faucet}
      </p>
      {setup.error && (
        <p role="alert" className="mt-2 text-[13px] text-halt">
          {errorMessage(setup.error)}
        </p>
      )}
    </aside>
  );
}

/// Deposits need test USDC, which only Circle's faucet gives.
export function TestUsdc() {
  const account = useAccountState().data;
  if (!TESTNET || MODE === "mock" || !account || account.usdc >= ONE_USDC) return null;
  return (
    <aside aria-label={C.usdcTitle} className="border-y border-hairline bg-surface-2 px-4 py-4">
      <div className="text-[14px] font-medium text-ink">{C.usdcTitle}</div>
      <p className="mb-3 mt-1 text-[13px] leading-relaxed text-ink-2">{C.usdcBody}</p>
      <FaucetLink />
    </aside>
  );
}
