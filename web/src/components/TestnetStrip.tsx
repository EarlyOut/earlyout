import Link from "next/link";
import { TESTNET } from "@/lib/site";

/// Site-wide notice while Earlyout runs on Arc testnet. Not dismissible.
export function TestnetStrip() {
  if (!TESTNET) return null;
  return (
    <div
      role="note"
      aria-label="Testnet notice"
      className="flex h-8 w-full items-center justify-center gap-2 bg-ink px-4 text-[12.5px] text-canvas/75"
    >
      <span className="truncate">Testnet preview. Test USDC only. Fund tokens are stand-ins.</span>
      <Link href="/legal" className="shrink-0 font-medium text-canvas underline underline-offset-2">
        Learn more
      </Link>
    </div>
  );
}
