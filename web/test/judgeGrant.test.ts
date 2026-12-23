import { test } from "node:test";
import assert from "node:assert/strict";
import { GAS_GRANT, grantUnits, JUDGE_FLOOR, planGrant, PUSH_FLOOR, type VisitorState } from "../src/server/judgeGrant.ts";

const NAV = 1_113_081_070_000_000_000_000n;
const fund = { address: "0x1" as const, nav: NAV, allowed: true, balance: grantUnits(NAV) };
const ready: VisitorState = { claimAllowed: true, hasCode: false, gas: GAS_GRANT, funds: [fund] };
const kinds = (v: Partial<VisitorState>) => planGrant({ ...ready, ...v }).map((s) => s.kind);

test("a grant is worth about 1.25 USDC and covers the 0.001 ACREDd sale we suggest", () => {
  const value = (grantUnits(NAV) * NAV) / 10n ** 30n; // 6dp
  assert.ok(value >= 1_249_999n && value <= 1_250_000n, String(value));
  assert.ok(grantUnits(NAV) > 10n ** 15n);
  assert.equal(grantUnits(0n), 0n);
});

test("a new wallet gets approval, gas and tokens; a ready one gets nothing", () => {
  assert.deepEqual(kinds({ claimAllowed: false, gas: 0n, funds: [{ ...fund, allowed: false, balance: 0n }] }), ["claim", "gas", "allow", "mint"]);
  assert.deepEqual(kinds({}), []);
});

test("tokens without claim approval still get the approval", () => {
  assert.deepEqual(kinds({ claimAllowed: false }), ["claim"]);
});

test("a contract gets approval and tokens but never gas", () => {
  assert.deepEqual(kinds({ hasCode: true, claimAllowed: false, gas: 0n, funds: [{ ...fund, balance: 0n }] }), ["claim", "mint"]);
});

test("tops up only below a quarter, and only what is missing", () => {
  const units = grantUnits(NAV);
  assert.deepEqual(kinds({ funds: [{ ...fund, balance: units / 4n }] }), []);
  const balance = units / 4n - 1n;
  assert.deepEqual(planGrant({ ...ready, funds: [{ ...fund, balance }] }), [{ kind: "mint", fund: "0x1", units: units - balance }]);
  assert.deepEqual(kinds({ funds: [{ ...fund, nav: 0n, balance: 0n }] }), [], "no price, no grant");
});

test("visitors stop well before price updates do", () => {
  assert.ok(JUDGE_FLOOR >= PUSH_FLOOR * 10n);
});
