import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp } from "../src/server/clientIp.ts";

const ip = (h: Record<string, string>) => clientIp(new Headers(h));

test("direct visits use the address that connected", () => {
  assert.equal(ip({ "x-forwarded-for": "203.0.113.7" }), "203.0.113.7");
  assert.equal(ip({ "x-real-ip": "203.0.113.8" }), "203.0.113.8");
  assert.equal(ip({}), "local");
});

test("visits through Cloudflare use the visitor's address, not Cloudflare's", () => {
  assert.equal(ip({ "x-forwarded-for": "172.68.1.1", "cf-connecting-ip": "203.0.113.7" }), "203.0.113.7");
  assert.equal(ip({ "x-forwarded-for": "2606:4700::1", "cf-connecting-ip": "2001:db8::5" }), "2001:db8::5");
});

test("the Cloudflare header is ignored from anyone else, and when it is not an address", () => {
  assert.equal(ip({ "x-forwarded-for": "203.0.113.7", "cf-connecting-ip": "198.51.100.1" }), "203.0.113.7");
  assert.equal(ip({ "x-forwarded-for": "172.68.1.1", "cf-connecting-ip": "nonsense" }), "172.68.1.1");
  assert.equal(ip({ "x-forwarded-for": "172.68.1.1" }), "172.68.1.1");
});
