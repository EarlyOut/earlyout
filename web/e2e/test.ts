import { test as base } from "@playwright/test";

export { expect } from "@playwright/test";

let n = 0;

/// Every test is its own visitor. The API limits requests per client address, and
/// the whole suite runs from one, so without this the later tests get 429s.
export const test = base.extend({
  extraHTTPHeaders: async ({}, provide, info) => {
    n += 1;
    await provide({ "x-forwarded-for": `10.${info.workerIndex % 256}.${n >> 8}.${n % 256}` });
  },
});
