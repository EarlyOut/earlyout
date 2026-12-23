import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeErrorResult, getContractError, InternalRpcError, LimitExceededRpcError, RawContractError, type Hex } from "viem";
import { errorsAbi, wrapperAbi } from "../src/lib/abi.ts";
import { errorText, mayBeLag, revertOf, TxError } from "../src/lib/txError.ts";

const abi = [...wrapperAbi, ...errorsAbi];
const fund = "0x000000000000000000000000000000000000a11a" as const;
/// What viem's simulateContract throws for this revert data.
const failed = (data: Hex) => getContractError(new RawContractError({ data }), { abi, functionName: "redeem", args: [1n, 1n] });
const node = (e: InternalRpcError | LimitExceededRpcError) => getContractError(e, { abi, functionName: "redeem", args: [1n, 1n] });

test("a contract error reads as a plain sentence", () => {
  const e = failed(encodeErrorResult({ abi: errorsAbi, errorName: "BelowMinPayout", args: [1n, 2n] }));
  assert.deepEqual(revertOf(e), { name: "BelowMinPayout", args: [1n, 2n] });
  assert.match(errorText(e), /fell below your minimum/);
});

test("the pool's own reason is explained", () => {
  assert.match(errorText(failed(encodeErrorResult({ abi: errorsAbi, errorName: "NotBuyable", args: [1, "Vault short of USDC"] }))), /spare cash/);
  assert.match(errorText(failed(encodeErrorResult({ abi: errorsAbi, errorName: "NotBuyable", args: [2, "Fund is impaired"] }))), /right now: Fund is impaired\./);
});

test("every contract error has some sentence, with no dashes", () => {
  for (const item of errorsAbi) {
    const args = item.inputs.map((i) => (i.type === "address" ? fund : i.type === "string" ? "why" : i.type === "uint256" ? 1n : i.type === "uint64" ? 1n : 1));
    const text = errorText(failed(encodeErrorResult({ abi: [item], errorName: item.name, args } as never)));
    assert.ok(text.length > 10, item.name);
    assert.doesNotMatch(text, /[\u2013\u2014]/, item.name);
  }
});

test("a node fault is not a contract answer", () => {
  assert.equal(revertOf(node(new InternalRpcError(new Error("rate limited")))), null);
  assert.equal(revertOf(node(new LimitExceededRpcError(new Error("too many")))), null);
  assert.equal(revertOf(new Error("Failed to fetch")), null);
  assert.equal(revertOf(failed("0x12345678")), null);
});

test("a node one block behind cannot stop the step after an approval or a collect", () => {
  assert.equal(mayBeLag({ name: "ERC20InsufficientAllowance", args: [] }), true);
  assert.equal(mayBeLag({ name: "Error", args: ["ERC20: transfer amount exceeds allowance"] }), true);
  assert.equal(mayBeLag({ name: "NotCollected", args: [] }), true);
  assert.equal(mayBeLag({ name: "BelowMinPayout", args: [] }), false);
});

test("wallet, network and server errors read plainly", () => {
  assert.equal(errorText(new Error("User rejected the request.\nmore")), "You cancelled the transaction");
  for (const m of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) assert.match(errorText(new Error(m)), /^Could not connect/);
  assert.match(errorText(new Error("Too many requests")), /Wait a minute/);
  assert.equal(errorText(new TxError("Sent.", { hash: "0x1", pending: true })), "Sent.");
  assert.equal(errorText(undefined), "");
});
