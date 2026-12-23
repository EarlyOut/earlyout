import { test } from "node:test";
import assert from "node:assert/strict";
import { readJson } from "../src/server/body.ts";

const read = (body: string) => readJson(new Request("http://x", { method: "POST", body }));

test("only a JSON object counts as a body", async () => {
  assert.deepEqual(await read('{"a":1}'), { a: 1 });
  for (const bad of ["null", "[]", "1", '"x"', "{", ""]) assert.equal(await read(bad), null, bad);
});
