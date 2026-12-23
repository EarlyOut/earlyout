import { test } from "node:test";
import assert from "node:assert/strict";
import { clientIp, limitKey } from "../src/server/clientIp.ts";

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

test("limits count an IPv6 /64 as one visitor and leave IPv4 alone", () => {
  assert.equal(limitKey("203.0.113.7"), "203.0.113.7");
  assert.equal(limitKey("local"), "local");
  assert.equal(limitKey("2001:db8:1:2::5"), limitKey("2001:0DB8:1:2:ffff:1:2:3"));
  assert.notEqual(limitKey("2001:db8:1:2::5"), limitKey("2001:db8:1:3::5"));
  assert.equal(limitKey("2001:db8::5"), "2001:db8:0:0::/64");
  assert.equal(limitKey("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(limitKey("fe80::1%eth0"), "fe80:0:0:0::/64");
});
