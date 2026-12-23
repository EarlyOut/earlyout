import { BlockList, isIP } from "node:net";

/// Cloudflare's published ranges: https://www.cloudflare.com/ips
const CLOUDFLARE = [
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
  "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
];

const cloudflare = new BlockList();
for (const range of CLOUDFLARE) {
  const [net, prefix] = range.split("/");
  cloudflare.addSubnet(net, Number(prefix), net.includes(":") ? "ipv6" : "ipv4");
}

/// The visitor's address. Vercel sets x-forwarded-for to whoever connected to it, which
/// is a Cloudflare server when the proxy is on; then Cloudflare's own header names the
/// visitor. That header is ignored from anyone else, since they could write anything in it.
export function clientIp(headers: Headers): string {
  const peer = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local";
  const family = isIP(peer);
  if (family === 0 || !cloudflare.check(peer, family === 6 ? "ipv6" : "ipv4")) return peer;
  const visitor = headers.get("cf-connecting-ip")?.trim() ?? "";
  return isIP(visitor) ? visitor : peer;
}
