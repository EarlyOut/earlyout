// The site's Content Security Policy. No imports, so next.config.ts and the unit tests can load it.

/// The Circle SDK shows its PIN screen in a frame from here and makes no other requests.
const CIRCLE_FRAME = "https://pw-auth.circle.com";

const join = (d: Record<string, string>) => Object.entries(d).map(([k, v]) => `${k} ${v}`).join("; ");

/// `enforced` blocks: who may frame us, plugins, a changed base address, forms sent elsewhere.
/// `reportOnly` lists where scripts and data may come from. Next writes inline scripts
/// into static pages, and allowing only ours needs a nonce, which would make every page
/// dynamic. So inline scripts stay allowed and this part only reports.
export function contentSecurityPolicy({ rpc, dev }: { rpc: string; dev: boolean }) {
  return {
    enforced: join({ "frame-ancestors": "'self'", "object-src": "'none'", "base-uri": "'self'", "form-action": "'self'" }),
    reportOnly: join({
      "default-src": "'self'",
      "script-src": `'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
      "style-src": "'self' 'unsafe-inline'",
      "img-src": "'self' data: blob:", // wallets hand over their icons as data: addresses
      "font-src": "'self'",
      "connect-src": `'self' ${new URL(rpc).origin}${dev ? " ws:" : ""}`,
      "frame-src": `'self' ${CIRCLE_FRAME}`,
    }),
  };
}
