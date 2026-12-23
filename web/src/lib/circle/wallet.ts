"use client";

import type { Abi, Address, Hex } from "viem";
import { toCircleCall } from "../circleCall";
import { pollUntil } from "../poll";
import { TxError } from "../txError";

/// The browser half of Circle Wallets. A Circle user id lives in this browser;
/// the server trades it for a short-lived user token. Every write is a Circle
/// challenge the user approves with their PIN in Circle's frame, and the
/// smart account's gas is paid through Circle's Gas Station.

type Session = { userToken: string; encryptionKey: string; walletId: string; address: Address };
export type CircleState = { status: "off" } | { status: "signing-in" } | ({ status: "ready" } & Session) | { status: "error"; error: string };

const USER_KEY = "earlyout.circleUserId";
/// Set while signed in, so a reload brings the wallet back.
const SIGNED_IN_KEY = "earlyout.circleSignedIn";
const APP_ID = process.env.NEXT_PUBLIC_CIRCLE_APP_ID;

export const circleAvailable = !!APP_ID;

let state: CircleState = { status: "off" };
const listeners = new Set<() => void>();
function set(next: CircleState) {
  state = next;
  listeners.forEach((l) => l());
}
export const circleStore = {
  get: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};

export function circleAccount(): Address | undefined {
  return state.status === "ready" ? state.address : undefined;
}

type Sdk = { setAuthentication(a: { userToken: string; encryptionKey: string }): void; execute(id: string, cb: (err: unknown, res: unknown) => void): void };
let sdk: Sdk | undefined;

async function getSdk(): Promise<Sdk> {
  if (sdk) return sdk;
  const { W3SSdk } = await import("@circle-fin/w3s-pw-web-sdk");
  sdk = new W3SSdk({ appSettings: { appId: APP_ID! } }) as unknown as Sdk;
  return sdk;
}

function userId(): string {
  let id: string | null = null;
  try {
    id = localStorage.getItem(USER_KEY);
  } catch {}
  if (!id) {
    id = crypto.randomUUID();
    try {
      localStorage.setItem(USER_KEY, id);
    } catch {}
  }
  return id;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "Circle request failed");
  return json as T;
}

/// Runs one PIN challenge in Circle's frame. Circle's SDK says nothing when the
/// person closes the frame, so its disappearing is watched for too.
async function runChallenge(s: { userToken: string; encryptionKey: string }, challengeId: string): Promise<void> {
  const k = await getSdk();
  k.setAuthentication({ userToken: s.userToken, encryptionKey: s.encryptionKey });
  await new Promise<void>((resolve, reject) => {
    let gone = 0;
    let seen = false;
    const watch = setInterval(() => {
      if (document.getElementById("sdkIframe")) {
        seen = true;
        gone = 0;
      } else if (seen && ++gone >= 4) {
        // A finished challenge also removes the frame, but reports back at once.
        clearInterval(watch);
        reject(new Error("You closed the Circle window before it finished. Nothing was sent."));
      }
    }, 300);
    k.execute(challengeId, (err) => {
      clearInterval(watch);
      if (err) reject(new Error((err as { message?: string }).message ?? "Cancelled in Circle"));
      else resolve();
    });
  });
}

type SessionReply = { userToken: string; encryptionKey: string; wallet?: { id: string; address: Address }; challengeId?: string };

/// Sign in, setting a PIN and creating the Arc wallet the first time.
export async function signInWithCircle(): Promise<void> {
  if (!APP_ID) throw new Error("Circle wallets are not set up here");
  set({ status: "signing-in" });
  try {
    const id = userId();
    let r = await post<SessionReply>("/api/circle/session", { userId: id });
    if (!r.wallet && r.challengeId) {
      await runChallenge(r, r.challengeId);
      // Circle creates the wallet just after the PIN is set.
      for (let i = 0; i < 15 && !r.wallet; i++) {
        await new Promise((res) => setTimeout(res, 1_500));
        r = await post<SessionReply>("/api/circle/session", { userId: id });
      }
    }
    if (!r.wallet) throw new Error("Circle did not create the wallet. Try again.");
    set({ status: "ready", userToken: r.userToken, encryptionKey: r.encryptionKey, walletId: r.wallet.id, address: r.wallet.address });
    remember(true);
  } catch (e) {
    set({ status: "error", error: e instanceof Error ? e.message : "Could not sign in with Circle" });
    throw e;
  }
}

function remember(on: boolean) {
  try {
    if (on) localStorage.setItem(SIGNED_IN_KEY, "1");
    else localStorage.removeItem(SIGNED_IN_KEY);
  } catch {}
}

let restored = false;
/// After a reload, brings back the wallet that was signed in. Asks for no PIN and
/// stays signed out quietly if Circle cannot be reached.
export async function restoreCircle(): Promise<void> {
  if (restored || !APP_ID || state.status !== "off") return;
  restored = true;
  try {
    if (localStorage.getItem(SIGNED_IN_KEY) !== "1" || !localStorage.getItem(USER_KEY)) return;
  } catch {
    return;
  }
  set({ status: "signing-in" });
  try {
    await refreshSession();
  } catch {
    set({ status: "off" });
  }
}

export function signOutOfCircle() {
  remember(false);
  set({ status: "off" });
}

type CircleTx = { id: string; state: string; txHash?: Hex; errorReason?: string };

const isTokenError = (e: unknown) => e instanceof Error && /token/i.test(e.message);

/// Circle user tokens last about an hour. Gets a fresh one for the same user.
async function refreshSession(): Promise<Session> {
  const r = await post<SessionReply>("/api/circle/session", { userId: userId() });
  if (!r.wallet) throw new Error("Sign in with Circle again");
  const next: Session = { userToken: r.userToken, encryptionKey: r.encryptionKey, walletId: r.wallet.id, address: r.wallet.address };
  set({ status: "ready", ...next });
  return next;
}

/// Sends one contract call from the Circle wallet and waits for its Arc hash.
export async function circleWrite(call: { address: Address; abi: Abi; functionName: string; args: readonly unknown[] }): Promise<Hex> {
  if (state.status !== "ready") throw new Error("Sign in with Circle first");
  let s: Session = state;
  const ask = () =>
    post<{ challengeId: string; refId: string }>("/api/circle/execute", {
      userToken: s.userToken,
      walletId: s.walletId,
      contractAddress: call.address,
      ...toCircleCall(call.abi, call.functionName, call.args),
    });
  // Only asking for the challenge is tried twice: once the person has approved it, a second try could send it again.
  const { challengeId, refId } = await ask().catch(async (e) => {
    if (!isTokenError(e)) throw e;
    s = await refreshSession();
    return ask();
  });

  let answered = false;
  const findTx = async () => {
    const { tx } = await post<{ tx: CircleTx | null }>("/api/circle/tx", { userToken: s.userToken, walletId: s.walletId, refId });
    answered = true;
    return tx ?? undefined;
  };
  const poll = <T>(read: () => Promise<T | undefined>, timeoutMs: number) =>
    pollUntil(read, {
      timeoutMs,
      delay: () => 1_500,
      onError: async (e) => {
        if (isTokenError(e)) s = await refreshSession();
      },
    });

  try {
    await runChallenge(s, challengeId);
  } catch (e) {
    // The frame can close or fail just after the PIN was accepted. Believe Circle's record, not the frame.
    if (!(await poll(findTx, 6_000))) {
      if (answered) throw e;
      throw new TxError("We could not check with Circle whether this went through. Check your balance before you try again.", { pending: true });
    }
  }
  const done = await poll(async () => {
    const tx = await findTx();
    if (!tx) return undefined;
    if (["FAILED", "DENIED", "CANCELLED"].includes(tx.state)) return tx;
    return tx.txHash && ["SENT", "CONFIRMED", "COMPLETE"].includes(tx.state) ? tx : undefined;
  }, 180_000);
  if (!done) throw new TxError("You approved this in Circle, but it has not reached Arc yet. Check your balance before you try again.", { pending: true });
  if (["FAILED", "DENIED", "CANCELLED"].includes(done.state)) throw new TxError(done.errorReason ? `Circle: ${done.errorReason}` : "The transaction failed in Circle", { hash: done.txHash });
  return done.txHash!;
}
