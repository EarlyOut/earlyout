// Verifies every function and event in src/lib/abi.ts against the compiled contracts
// (contracts/out): the signature, what it returns field by field, and which event
// arguments are indexed. A wrong field order would otherwise decode to wrong numbers.
//   pnpm check:abi   (run `forge build` in ../contracts first)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { toFunctionSignature, toEventSignature, type Abi, type AbiFunction, type AbiEvent, type AbiParameter } from "viem";
import { claimTokenAbi, fundTokenAbi, issuerAbi, oracleAbi, registryAbi, vaultAbi, wrapperAbi } from "../src/lib/abi.ts";

const out = resolve(import.meta.dirname, "../../contracts/out");
const load = (name: string) => JSON.parse(readFileSync(resolve(out, `${name}.sol/${name}.json`), "utf8")).abi as Abi;
const sigOf = (i: Abi[number]) => (i.type === "function" ? toFunctionSignature(i as AbiFunction) : i.type === "event" ? toEventSignature(i as AbiEvent) : null);

/// Why two parameter lists differ, or null. Names count only where both sides give one.
function mismatch(ours: readonly AbiParameter[], theirs: readonly AbiParameter[]): string | null {
  if (ours.length !== theirs.length) return `${ours.length} fields, the contract has ${theirs.length}`;
  for (const [i, a] of ours.entries()) {
    const b = theirs[i];
    if (a.type !== b.type || (a.name && b.name && a.name !== b.name)) return `field ${i} is ${a.type} ${a.name ?? ""}, the contract has ${b.type} ${b.name ?? ""}`;
    if ("indexed" in b && Boolean((a as { indexed?: boolean }).indexed) !== Boolean(b.indexed)) return `field ${i} (${b.name}) differs in indexed`;
    if ("components" in a && "components" in b) {
      const inner = mismatch(a.components as AbiParameter[], b.components as AbiParameter[]);
      if (inner) return inner;
    }
  }
  return null;
}

const checks: [string, Abi][] = [
  ["FundToken", fundTokenAbi],
  ["FundRegistry", registryAbi],
  ["NavOracle", oracleAbi],
  ["IssuerStub", issuerAbi],
  ["ClaimToken", claimTokenAbi],
  ["ClaimWrapper", wrapperAbi],
  ["Vault", vaultAbi],
];
let bad = 0;
for (const [name, abi] of checks) {
  const have = new Map(load(name).map((i) => [sigOf(i), i]));
  for (const item of abi) {
    const sig = sigOf(item);
    if (!sig) continue;
    const real = have.get(sig);
    const why = !real
      ? "missing"
      : item.type === "function"
        ? mismatch(item.outputs, (real as AbiFunction).outputs)
        : mismatch((item as AbiEvent).inputs, (real as AbiEvent).inputs);
    if (why) {
      console.log(`MISMATCH in ${name}: ${sig}: ${why}`);
      bad++;
    }
  }
}
console.log(bad ? `${bad} mismatches` : "web ABI matches compiled contracts");
process.exit(bad ? 1 : 0);
