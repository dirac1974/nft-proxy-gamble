// Wallets installed in the browser (MetaMask, Rabby, Coinbase Wallet, Brave and others), found through EIP-6963.
//
// These can hold real assets, so this file asks for exactly four things and nothing else may be added lightly:
//   * the account address, and a signature on the demo server's own sign-in message,
//   * the demo network (31337), whose RPC is this page's own server,
//   * redeem or send of a demo voucher, only after checking the wallet is on that network,
//   * to list a demo token in the wallet.
// It never asks for approvals, typed data, or a transaction on any other chain.
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { createWalletClient, custom, getAddress, isAddressEqual, stringToHex, type Address, type EIP1193Provider } from "viem";
import { DEMO_CHAIN_ID } from "@/config/demo";
import { useWalletStore } from "@/stores/walletStore";
import { demoChain, publicClient, signInAs, signOut } from "./demoWallet";

export interface WalletProvider {
  request(args: { method: string; params?: unknown }): Promise<unknown>;
  on?(event: string, listener: (value: never) => void): unknown;
  removeListener?(event: string, listener: (value: never) => void): unknown;
}

export interface BrowserWallet {
  /** The wallet's reverse domain name, e.g. io.metamask. */
  id: string;
  name: string;
  icon: string | null;
  provider: WalletProvider;
}

/** An error whose message is meant for the player. */
export class WalletError extends Error {}

const CHAIN_HEX = `0x${DEMO_CHAIN_ID.toString(16)}`;
const LEGACY_ID = "injected";
const LOOPBACK = /^(localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])$/;

const win = () =>
  Platform.OS === "web" && typeof window !== "undefined" && typeof window.addEventListener === "function"
    ? (window as Window & { ethereum?: WalletProvider })
    : null;

/** Wallets refuse a plain-http network anywhere except this computer, so a page opened over the LAN can't use one. */
export function browserWalletsPossible(): boolean {
  const w = win();
  return !!w && LOOPBACK.test(w.location.hostname);
}

// ---- Discovery ----

const announced = new Map<string, BrowserWallet>();
const listeners = new Set<() => void>();
let wallets: readonly BrowserWallet[] = [];
let started = false;

/** What an extension says about itself is untrusted: the name is trimmed and an icon must be inline image data. */
export function parseAnnouncement(detail: unknown): BrowserWallet | null {
  const { info, provider } = (detail ?? {}) as { info?: Record<string, unknown>; provider?: WalletProvider };
  if (!info || typeof provider?.request !== "function") return null;
  if (typeof info.rdns !== "string" || !/^[a-zA-Z0-9.-]{1,100}$/.test(info.rdns)) return null;
  const name = typeof info.name === "string" ? info.name.replace(/[^\p{L}\p{N} .&()'-]/gu, "").trim().slice(0, 30) : "";
  const icon = typeof info.icon === "string" && /^data:image\/(svg\+xml|png|webp|jpeg|gif)[;,]/.test(info.icon) ? info.icon : null;
  return { id: info.rdns, name: name || "Browser wallet", icon, provider };
}

function publish() {
  const legacy = win()?.ethereum;
  wallets =
    announced.size > 0
      ? [...announced.values()].sort((a, b) => a.name.localeCompare(b.name))
      : typeof legacy?.request === "function"
        ? [{ id: LEGACY_ID, name: "Browser wallet", icon: null, provider: legacy }]
        : [];
  for (const l of listeners) l();
}

function discover() {
  const w = win();
  if (!w || started || !browserWalletsPossible()) return;
  started = true;
  w.addEventListener("eip6963:announceProvider", (e) => {
    const found = parseAnnouncement((e as CustomEvent).detail);
    if (!found || announced.has(found.id)) return;
    announced.set(found.id, found);
    publish();
  });
  w.dispatchEvent(new Event("eip6963:requestProvider"));
  publish();
}

export function browserWallets(): readonly BrowserWallet[] {
  discover();
  return wallets;
}

export function useBrowserWallets(): readonly BrowserWallet[] {
  return useSyncExternalStore(
    (l) => {
      discover();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => wallets,
    () => wallets,
  );
}

function walletById(id: string): BrowserWallet {
  const w = browserWallets().find((x) => x.id === id);
  if (!w) throw new WalletError("Your wallet isn't available in this browser. Check that its extension is on, then reload.");
  return w;
}

// ---- Errors ----

const codes = (e: unknown, depth = 0): number[] => {
  if (typeof e !== "object" || e === null || depth > 5) return [];
  const x = e as { code?: unknown; cause?: unknown; data?: { originalError?: unknown } };
  return [...(typeof x.code === "number" ? [x.code] : []), ...codes(x.cause, depth + 1), ...codes(x.data?.originalError, depth + 1)];
};

/** Plain words for a failure in a wallet, or null when there is nothing specific to say. */
export function walletErrorText(e: unknown): string | null {
  if (e instanceof WalletError) return e.message;
  const c = codes(e);
  if (c.includes(4001)) return "You cancelled in your wallet. Nothing was changed.";
  const text = e instanceof Error ? e.message : String((e as { message?: unknown } | null)?.message ?? "");
  // MetaMask also uses -32002 for "resource unavailable", so the code alone doesn't mean a request is waiting.
  if (c.includes(-32002) && /pending|already/i.test(text)) return "Your wallet already has a request waiting. Open the wallet and finish it there.";
  if (c.includes(4100)) return "Your wallet is locked or no longer connected. Unlock it and try again.";
  if (/nonce/i.test(text)) {
    return "Your wallet remembers an earlier run of this demo. Clear its activity data for this account in the wallet's settings, then try again.";
  }
  return null;
}

// ---- The demo network ----

const chainOf = async (p: WalletProvider) => Number(await p.request({ method: "eth_chainId" }));

async function addDemoNetwork(p: WalletProvider) {
  const chain = demoChain();
  await p.request({
    method: "wallet_addEthereumChain",
    params: [
      {
        chainId: CHAIN_HEX,
        chainName: "Aurum demo (no real value)",
        nativeCurrency: { name: "Demo gas (no value)", symbol: "TEST", decimals: 18 },
        rpcUrls: [...chain.rpcUrls.default.http],
      },
    ],
  });
}

async function switchToDemo(p: WalletProvider) {
  await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: CHAIN_HEX }] });
}

/**
 * 31337 is every developer's local chain, so the wallet may already know it at another address.
 * True when a recent block the wallet sees is one our server's chain has.
 */
async function seesOurChain(p: WalletProvider): Promise<boolean> {
  try {
    const block = (await p.request({ method: "eth_getBlockByNumber", params: ["latest", false] })) as { hash?: `0x${string}` } | null;
    return !!block?.hash && !!(await publicClient().getBlock({ blockHash: block.hash }).catch(() => null));
  } catch {
    return false;
  }
}

/** Puts the wallet on the demo network, adding it if needed. Throws rather than leave it anywhere else. */
export async function ensureDemoNetwork(p: WalletProvider): Promise<void> {
  if ((await chainOf(p)) !== DEMO_CHAIN_ID) {
    try {
      await switchToDemo(p);
    } catch (e) {
      if (codes(e).includes(4001)) throw e;
      await addDemoNetwork(p); // not known to the wallet yet (4902, though not every wallet says so)
      if ((await chainOf(p)) !== DEMO_CHAIN_ID) await switchToDemo(p);
    }
  }
  if ((await chainOf(p)) === DEMO_CHAIN_ID && !(await seesOurChain(p))) await addDemoNetwork(p); // point it at this server
  if ((await chainOf(p)) !== DEMO_CHAIN_ID) throw new WalletError("Your wallet didn't switch to the demo network, so nothing was sent.");
  if (!(await seesOurChain(p))) {
    throw new WalletError(
      `Your wallet has another network saved as ${DEMO_CHAIN_ID}. Remove it in the wallet's network settings and try again.`,
    );
  }
}

// ---- Connecting ----

/**
 * MetaMask authorises an account network by network. Adding the demo network after connecting leaves the account
 * unauthorised there, and signing fails with 4100 before anything is shown. Asking for the account again fixes it.
 */
export function reauthorising(p: WalletProvider): WalletProvider {
  return {
    request: async (args) => {
      try {
        return await p.request(args);
      } catch (e) {
        if (!["personal_sign", "eth_sendTransaction"].includes(args.method) || !codes(e).includes(4100)) throw e;
        await p.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
        return p.request(args);
      }
    },
  };
}

async function accounts(p: WalletProvider, method: "eth_accounts" | "eth_requestAccounts"): Promise<Address[]> {
  const list = await p.request({ method });
  return Array.isArray(list) ? list.map((a) => getAddress(String(a))) : [];
}

export async function connectBrowserWallet(wallet: BrowserWallet): Promise<Address> {
  const [address] = await accounts(wallet.provider, "eth_requestAccounts");
  if (!address) throw new WalletError("Your wallet didn't share an account.");
  await ensureDemoNetwork(wallet.provider);
  return signInAs(address, wallet.id, async (message) => {
    const signature = await reauthorising(wallet.provider).request({ method: "personal_sign", params: [stringToHex(message), address] });
    if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) {
      throw new WalletError("That is a smart-contract account, which this demo can't sign in. Use a regular account.");
    }
    return signature as `0x${string}`;
  });
}

/** A client that can only act as the signed-in account, on the demo network. */
export async function browserWalletClient(id: string, address: Address) {
  const { provider } = walletById(id);
  const has = (list: Address[]) => list.some((a) => isAddressEqual(a, address));
  // A locked wallet lists no accounts until it is asked to unlock.
  if (!has(await accounts(provider, "eth_accounts")) && !has(await accounts(provider, "eth_requestAccounts"))) {
    throw new WalletError(`Your wallet is on a different account. Switch it to ${address.slice(0, 6)}…${address.slice(-4)} and try again.`);
  }
  await ensureDemoNetwork(provider);
  return createWalletClient({ account: address, chain: demoChain(), transport: custom(reauthorising(provider) as EIP1193Provider, { retryCount: 0 }) });
}

/** A session belongs to one account. Choosing another in the wallet ends it; locking the wallet does not. */
export function watchAccount(): () => void {
  let stop = () => {};
  const follow = () => {
    stop();
    stop = () => {};
    const { walletId, isAuthenticated } = useWalletStore.getState();
    const provider = walletId && isAuthenticated ? browserWallets().find((w) => w.id === walletId)?.provider : undefined;
    if (!provider?.on) return;
    const changed = (list: never) => {
      const { address } = useWalletStore.getState();
      const next = (list as string[])[0];
      if (address && next && next.toLowerCase() !== address.toLowerCase()) void signOut();
    };
    provider.on("accountsChanged", changed);
    stop = () => void provider.removeListener?.("accountsChanged", changed);
  };
  const offStore = useWalletStore.subscribe((s, prev) => {
    if (s.walletId !== prev.walletId || s.isAuthenticated !== prev.isAuthenticated) follow();
  });
  listeners.add(follow); // a wallet may announce itself after the session is restored
  follow();
  return () => {
    stop();
    offStore();
    listeners.delete(follow);
  };
}

// ---- Listing demo tokens in the wallet ----

export type DemoAsset =
  | { type: "ERC20"; options: { address: Address; symbol: string; decimals: number } }
  | { type: "ERC1155"; options: { address: Address; tokenId: string } };

const CATCH_UP_MS = 30_000;

export async function showInWallet(id: string, asset: DemoAsset): Promise<void> {
  const { provider } = walletById(id);
  await ensureDemoNetwork(provider);
  // MetaMask looks for new blocks only every few seconds. Until it has seen a fresh voucher's mint it answers that
  // the account doesn't own it.
  for (const giveUp = Date.now() + CATCH_UP_MS; ; ) {
    try {
      return void (await provider.request({ method: "wallet_watchAsset", params: asset }));
    } catch (e) {
      if (!/not owned/i.test((e as { message?: string } | null)?.message ?? "")) throw e;
      if (Date.now() > giveUp) throw new WalletError("Your wallet hasn't caught up with the demo chain yet. Try again in a moment.");
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}
