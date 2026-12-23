import "server-only";
import { createPublicClient, createWalletClient, http, keccak256, TransactionNotFoundError, TransactionReceiptNotFoundError } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arcTestnet } from "@/lib/chain";
import { serverEnv } from "./env";
import { createOpsSender } from "./opsSender";

/// Contract reads made together go out as one Multicall3 call: the public RPC refuses bursts.
export const arcPublic = createPublicClient({
  chain: arcTestnet,
  batch: { multicall: true },
  transport: http(serverEnv.arcRpc, { retryCount: 5, retryDelay: 300 }),
});

function createOps(key: `0x${string}`) {
  const account = privateKeyToAccount(key);
  const { address } = account;
  const wallet = createWalletClient({ chain: arcTestnet, transport: http(serverEnv.arcRpc), account });
  const send = createOpsSender({
    balance: () => arcPublic.getBalance({ address }),
    pendingNonce: () => arcPublic.getTransactionCount({ address, blockTag: "pending" }),
    minedNonce: () => arcPublic.getTransactionCount({ address, blockTag: "latest" }),
    async sign(call, nonce) {
      const request = await wallet.prepareTransactionRequest({ ...call, nonce });
      const raw = await wallet.signTransaction(request);
      return { raw, hash: keccak256(raw) };
    },
    broadcast: (raw) => wallet.sendRawTransaction({ serializedTransaction: raw }),
    async known(hash) {
      try {
        await arcPublic.getTransaction({ hash });
        return true;
      } catch (e) {
        if (e instanceof TransactionNotFoundError) return false;
        throw e;
      }
    },
    async receipt(hash) {
      try {
        const r = await arcPublic.getTransactionReceipt({ hash });
        return { hash: r.transactionHash, ok: r.status === "success" };
      } catch (e) {
        if (e instanceof TransactionReceiptNotFoundError) return null;
        throw e;
      }
    },
  });
  return { address, send };
}

let ops: ReturnType<typeof createOps> | null = null;

/// The ops wallet. One per server instance, so every route shares its queue.
export function opsWallet() {
  if (!serverEnv.opsKey) return null;
  return (ops ??= createOps(serverEnv.opsKey));
}
