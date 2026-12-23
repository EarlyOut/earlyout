import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAmount } from "../src/lib/amount.ts";
import { parseUnitsSafe } from "../src/lib/format.ts";

const typed = (keys: string) => [...keys].reduce((field, k) => cleanAmount(field + k), "");

test("a comma from a phone keypad is a decimal mark", () => {
  assert.equal(typed("0,50"), "0.50");
  assert.equal(typed("1,005"), "1.005");
  assert.equal(cleanAmount("0,005"), "0.005");
  assert.equal(cleanAmount(",5"), ".5");
});

test("plain decimals pass through", () => {
  for (const s of ["", ".", "0.01", "1000", "12."]) assert.equal(cleanAmount(s), s);
});

test("pasted amounts with thousands marks keep their size", () => {
  assert.equal(cleanAmount("1,000.5"), "1000.5");
  assert.equal(cleanAmount("1.000,5"), "1000.5");
  assert.equal(cleanAmount("$1,234,567"), "1234567");
  assert.equal(cleanAmount("0.5 ACRED"), "0.5");
});

test("an amount that could mean two things is turned down, not guessed", () => {
  for (const s of ["1,000", "250,000", "1,2,3", "1.2.3", "12,34.5"]) {
    assert.equal(cleanAmount(s), s);
    assert.equal(parseUnitsSafe(cleanAmount(s), 6), null, s);
  }
});
