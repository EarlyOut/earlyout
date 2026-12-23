import type { Page } from "@playwright/test";
import { encodeErrorResult } from "viem";
import { errorsAbi } from "../src/lib/abi";
import { ARC_RPC } from "../src/lib/site";
import { toWire } from "../src/lib/wire";
import { expect, test } from "./test";

// The Sell flow with a pretend browser wallet, a pretend Arc and pretend API
// answers, so nothing is ever sent. Mock mode has no wallet, so these need a
// chain-mode build: start one yourself, then
//   E2E_CHAIN=1 E2E_BASE_URL=http://127.0.0.1:3100 pnpm test:e2e e2e/wallet.spec.ts
test.skip(!process.env.E2E_CHAIN || !process.env.E2E_BASE_URL, "needs a chain-mode build");

const ME = "0x1111111111111111111111111111111111111111";
const FUND = "0x2222222222222222222222222222222222222222" as const;
const HASH = `0x${"ab".repeat(32)}`;
const NAV = 1_113_773_200_000_000_000_000n;

type Setup = { allowlisted?: boolean; receipt?: (tries: number) => { status: number; body: unknown }; rpc?: () => { status: number; body: unknown } };

/// Opens /sell with the pretend wallet connected. `sent` counts transactions the wallet was asked for.
async function open(page: Page, o: Setup = {}) {
  let allowlisted = o.allowlisted ?? true;
  let tries = 0;
  const now = Math.floor(Date.now() / 1000);
  const pool = { totalAssets: 100_000_000n, idle: 100_000_000n, deployed: 0n, sharePrice: 1_000_000n, totalSupply: 10n ** 11n, shareDecimals: 9, baseBps: 50, utilSlopeBps: 300, moneyBps: 500, protocolBps: 50, performanceBps: 1000 };
  const fund = { address: FUND, symbol: "ACRED", name: "Apollo Diversified Credit", nav: NAV, navUpdatedAt: now - 3600, status: 0, impaired: false, settlementDelay: 90 * 86_400, window: 86_400, maxAge: 345_600, capUsdc: 20_000_000n, deployedUsdc: 0n, volBps: 400, creditBps: 120, staleBpsPerDay: 10, rollPeriod: 90 * 86_400, fillBps: 10_000, lateClaims: 0 };
  const quote = { verdict: "BUY", reason: "", nav: NAV, navUpdatedAt: now - 3600, baseBps: 50, utilBps: 2, timeBps: 322, creditBps: 30, staleBps: 0, protocolBps: 50, payout: 1_063_000n, saleFee: 5_500n, capacityLeft: 20_000_000n, settleAt: now + 90 * 86_400, expectedWait: 90 * 86_400, value: 1_113_773n };
  const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: toWire(body) });

  await page.route("**/api/**", (r) => {
    const { pathname, searchParams } = new URL(r.request().url());
    if (pathname === "/api/state") return r.fulfill(json({ funds: [fund], vault: pool, readAt: now }));
    if (pathname === "/api/quote") return r.fulfill(json(quote));
    if (pathname === "/api/account" && searchParams.has("token")) return r.fulfill(json({ allowance: 10n ** 30n }));
    if (pathname === "/api/account") return r.fulfill(json({ address: ME, usdc: 5_000_000n, fundBalances: { [FUND]: allowlisted ? 10n ** 16n : 0n }, shares: 0n, sharesValue: 0n, maxWithdraw: 0n, maxDeposit: 10n ** 30n, claimAllowlisted: allowlisted }));
    if (pathname === "/api/demo/judge") {
      allowlisted = true;
      return r.fulfill(json({ ok: true, transactions: [] }));
    }
    if (pathname === "/api/receipt") {
      const a = o.receipt?.(++tries) ?? { status: 200, body: { status: "success", logs: [] } };
      return r.fulfill(json(a.body, a.status));
    }
    return r.fulfill(json({}));
  });
  await page.route(`${ARC_RPC}/**`, (r) => {
    const a = o.rpc?.() ?? { status: 429, body: { error: "rate limited" } };
    return r.fulfill(json(a.body, a.status));
  });
  await page.addInitScript(
    ({ me, hash }) => {
      const w = window as unknown as { sent: number; ethereum: unknown };
      w.sent = 0;
      w.ethereum = {
        on() {},
        removeListener() {},
        async request({ method }: { method: string }) {
          if (method === "eth_chainId") return "0x4cef52";
          if (method === "eth_accounts" || method === "eth_requestAccounts") return [me];
          if (method === "wallet_requestPermissions") return [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [me] }] }];
          if (method === "eth_sendTransaction") {
            w.sent++;
            return hash;
          }
          throw new Error(`Not in this pretend wallet: ${method}`);
        },
      };
    },
    { me: ME, hash: HASH },
  );
  await page.goto("/sell");
  await page.getByRole("button", { name: "Connect wallet" }).first().click();
  const browserWallet = page.getByRole("menuitem", { name: "Browser wallet" });
  if (await browserWallet.isVisible()) await browserWallet.click();
  await page.getByLabel(/Amount in/).fill("0.001");
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: number }).sent);
const sellButton = (page: Page) => page.getByRole("button", { name: /^Sell for \$/ });

test("the main button sets up a new wallet, then sells", async ({ page }) => {
  await open(page, { allowlisted: false });
  await page.getByRole("button", { name: "Get test tokens first" }).click();
  await expect(page.getByText("Your wallet is ready and the test tokens are in it.")).toBeVisible();
  await expect(sellButton(page)).toBeEnabled();
});

test("failed receipt polls and a rate-limited check do not fail a sale", async ({ page }) => {
  await open(page, { receipt: (n) => (n < 3 ? { status: 502, body: { error: "Read failed" } } : { status: 200, body: { status: "success", logs: [] } }) });
  await sellButton(page).click();
  await expect(page.getByRole("dialog", { name: "Sold" })).toBeVisible({ timeout: 20_000 });
  expect(await sent(page)).toBe(1);
});

test("a sale Arc turned down links to its transaction", async ({ page }) => {
  await open(page, { receipt: () => ({ status: 200, body: { status: "reverted", logs: [] } }) });
  await sellButton(page).click();
  const alert = page.getByRole("alert").filter({ hasText: "Arc did not accept the transaction" });
  await expect(alert.getByRole("link", { name: "View transaction" })).toHaveAttribute("href", new RegExp(HASH));
});

test("a sale the contract would turn down never reaches the wallet", async ({ page }) => {
  const data = encodeErrorResult({ abi: errorsAbi, errorName: "BelowMinPayout", args: [1n, 2n] });
  await open(page, { rpc: () => ({ status: 200, body: { jsonrpc: "2.0", id: 1, error: { code: 3, message: "execution reverted", data } } }) });
  await sellButton(page).click();
  await expect(page.getByText(/The price fell below your minimum/)).toBeVisible();
  expect(await sent(page)).toBe(0);
});
