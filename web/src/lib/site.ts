// Every address the site links to in more than one place. Import from here, never write one out.

export const SITE_URL = "https://earlyout.app";
export const SITE_NAME = "Earlyout";
export const SITE_TAGLINE = "Your redemption, paid today.";
/// The home page's title in search results.
export const SITE_TITLE = "Earlyout: sell a pending fund redemption for USDC today";
export const SITE_DESCRIPTION =
  "Sell a pending redemption in a tokenized fund for USDC today. See the price, and every reason behind it, before you sell. Live on Arc testnet.";

/// Testnet preview: shows the site-wide strip and the test-token helpers.
/// Set NEXT_PUBLIC_TESTNET=false at mainnet.
export const TESTNET = process.env.NEXT_PUBLIC_TESTNET !== "false";

// PLACEHOLDER: owner to replace before launch.
export const PLATFORM_CONTACT_EMAIL = "platforms@example.com";

/// Circle's public faucet, which serves test USDC on Arc testnet.
export const ARC_USDC_FAUCET_URL = "https://faucet.circle.com";
export const ARC_EXPLORER = "https://explorer.testnet.arc.io";
export const ARC_RPC = "https://rpc.testnet.arc.io";
/// Opens a page of ours inside the MetaMask app on a phone. Without the app it leads to the app store, on a computer to the extension.
export const METAMASK_OPEN = "https://link.metamask.io/dapp/";

export const REPO = "https://github.com/EarlyOut/earlyout";
export const LINKEDIN = "https://www.linkedin.com/company/earlyout";
export const X_PROFILE = "https://x.com/earlyout__";
export const STUDIO = "https://studio.arc.io/app/b9396e35-441e-4180-9444-965d2ad5dc59";

export const PUBLIC_ROUTES = [
  "/",
  "/holders",
  "/liquidity",
  "/platforms",
  "/docs",
  "/security",
  "/company",
  "/legal",
  "/sell",
  "/sales",
  "/vault",
  "/positions",
  "/book",
  "/buy",
  "/status",
  "/api-access",
] as const;
export type PublicRoute = (typeof PUBLIC_ROUTES)[number];

/// Kept out of search: one wallet's own page, and screens that are only live figures.
export const NOINDEX_ROUTES: readonly PublicRoute[] = ["/sales", "/positions", "/book", "/status"];
