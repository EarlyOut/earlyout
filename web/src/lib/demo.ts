import { MODE } from "./addresses";

const flag = (name: string) => MODE === "mock" && typeof window !== "undefined" && new URLSearchParams(window.location.search).has(name);

let gated = false;
/// Mock mode only: add `?gated` to see every fund paying redemptions one third at a
/// time. Stays on until the page is reloaded, so it survives moving between screens.
export const mockGated = () => (gated ||= flag("gated"));

/// Mock mode only: add `?empty` to a screen's URL to see its lists empty, so
/// the empty states can be checked without a chain.
export function mockEmpty(): boolean {
  return flag("empty");
}
