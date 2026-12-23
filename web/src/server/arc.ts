import "server-only";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arcTestnet } from "@/lib/chain";
import { serverEnv } from "./env";

/// Contract reads made together go out as one Multicall3 call: the public RPC refuses bursts.
export const arcPublic = createPublicClient({
  chain: arcTestnet,
  batch: { multicall: true },
  transport: http(serverEnv.arcRpc, { retryCount: 5, retryDelay: 300 }),
});

export function opsWallet() {
  if (!serverEnv.opsKey) return null;
  return createWalletClient({ chain: arcTestnet, transport: http(serverEnv.arcRpc), account: privateKeyToAccount(serverEnv.opsKey) });
}
