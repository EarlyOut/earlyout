import "server-only";

/// Blocks per getLogs call; keeps public RPCs happy.
export const MAX_RANGE = 5_000n;
/// First block worth scanning for Earlyout logs (the deploy block).
export const deployBlock = () => BigInt(process.env.ARC_DEPLOY_BLOCK ?? "0");
