"use client";

import type { ReactNode } from "react";
import type { Hex } from "viem";
import { Button, Notice } from "../ui/primitives";
import { errorMessage, useAccountState, useWallet } from "@/hooks/useEarlyout";
import { txUrl } from "@/lib/chain";
import { TxError } from "@/lib/txError";
import type { TxStep } from "@/lib/types";

export function TxLink({ hash }: { hash: Hex }) {
  return (
    <a className="whitespace-nowrap underline underline-offset-4" href={txUrl(hash)} target="_blank" rel="noreferrer">
      View transaction
    </a>
  );
}

/// What went wrong with a write, with its transaction when one was sent. One that
/// was sent and is still unconfirmed is a warning, not a failure.
export function TxErrorNotice({ error }: { error: unknown }) {
  if (!error) return null;
  const tx = error instanceof TxError ? error : undefined;
  return (
    <Notice tone={tx?.pending ? "warn" : "error"}>
      {errorMessage(error)} {tx?.hash && <TxLink hash={tx.hash} />}
    </Notice>
  );
}

export function TxDone({ hash, children }: { hash: Hex; children: ReactNode }) {
  return (
    <Notice tone="success">
      {children} <TxLink hash={hash} />
    </Notice>
  );
}

/// What the button says while a write runs. Null before the first wallet request.
export function stepLabel(step: TxStep | null): string | null {
  if (!step) return null;
  const what = step.sent ? "waiting for Arc" : step.at < step.of ? "approve in your wallet" : "confirm in your wallet";
  return step.of === 2 ? `Step ${step.at} of 2: ${what}` : what[0].toUpperCase() + what.slice(1);
}

/// Shown when the wallet's balances could not be read, since nothing can be checked without them.
export function WalletReadError() {
  const wallet = useWallet();
  const account = useAccountState();
  if (!wallet.isConnected || !account.isError || account.data) return null;
  return (
    <Notice tone="error">
      <span className="flex flex-wrap items-center justify-between gap-3">
        <span>Could not read your balances. {errorMessage(account.error)}</span>
        <Button size="sm" variant="secondary" onClick={() => account.refetch()} loading={account.isFetching}>
          Try again
        </Button>
      </span>
    </Notice>
  );
}
