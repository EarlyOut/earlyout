import { test } from "node:test";
import assert from "node:assert/strict";
import { contentSecurityPolicy } from "../src/server/csp.ts";

const rpc = "https://rpc.example/v1?x=1";

test("framing, plugins, base address and forms are enforced; scripts only report", () => {
  const { enforced, reportOnly } = contentSecurityPolicy({ rpc, dev: false });
  assert.equal(enforced, "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
  assert.match(reportOnly, /script-src 'self' 'unsafe-inline';/);
  assert.match(reportOnly, /connect-src 'self' https:\/\/rpc\.example;/);
  assert.match(reportOnly, /frame-src 'self' https:\/\/pw-auth\.circle\.com$/);
});

test("eval and sockets are allowed only in development", () => {
  assert.doesNotMatch(contentSecurityPolicy({ rpc, dev: false }).reportOnly, /unsafe-eval|ws:/);
  assert.match(contentSecurityPolicy({ rpc, dev: true }).reportOnly, /'unsafe-eval'.*ws:/);
});
