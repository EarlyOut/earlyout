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

/// What the rate limits count by. One IPv6 connection owns a whole /64, so all its
/// addresses count as one visitor. An IPv4 address written as IPv6 counts as that IPv4.
export function limitKey(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const address = ip.split("%")[0]; // without the zone
  const [head, tail = ""] = new URL(`http://[${address}]/`).hostname.slice(1, -1).split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right].map((g) => parseInt(g, 16));
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}
