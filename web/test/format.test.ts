import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtCut, timeAgo } from "../src/lib/format.ts";

test("fmtCut marks a deduction with a minus sign", () => {
  assert.equal(fmtCut(398), "−3.98%");
});

test("fmtCut shows a zero deduction without a minus sign", () => {
  assert.equal(fmtCut(0), "0.00%");
});

test("timeAgo stays in hours for two days and never rounds an age up", () => {
  const ago = (s: number) => timeAgo(0, s);
  assert.equal(ago(59), "59s ago");
  assert.equal(ago(119), "1 min ago");
  assert.equal(ago(3_600 * 2 - 1), "1 h ago");
  assert.equal(ago(36.5 * 3_600), "36 h ago");
  assert.equal(ago(48 * 3_600 - 1), "47 h ago");
  assert.equal(ago(48 * 3_600), "2 days ago");
  assert.equal(ago(3 * 86_400 - 1), "2 days ago");
});
