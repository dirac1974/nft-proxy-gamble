// The demo wallet: a key created on this device with a CSPRNG, used only on the local chain (31337)
// through the demo server's RPC proxy. There is no way to import or export a key.
import { createPublicClient, createWalletClient, defineChain, http, type Address } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { DEMO_CHAIN_ID } from "@/config/demo";
import { demoConfig, useDemoStore } from "@/stores/demoStore";
import { useWalletStore } from "@/stores/walletStore";
import { rememberCommitment } from "./commitment";
import { authApi } from "./api";
import * as storage from "./secureStorage";

export const DEMO_WALLET_KEY = "demo.wallet.key.v1";
export const DEMO_WALLET_WARNING = "Demo wallet. Never send real assets to this address.";

function randomKey(): `0x${string}` {
  const c = globalThis.crypto;
  if (!c || typeof c.getRandomValues !== "function") throw new Error("Secure random source unavailable");
  const bytes = c.getRandomValues(new Uint8Array(32));
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Loads the device's demo key, creating it on first use. */
export async function demoAccount(): Promise<PrivateKeyAccount> {
  const saved = await storage.getItem(DEMO_WALLET_KEY);
  if (saved && /^0x[0-9a-f]{64}$/.test(saved)) return privateKeyToAccount(saved as `0x${string}`);
  const key = randomKey();
  const account = privateKeyToAccount(key); // throws on the (~2^-128) out-of-range draw
  await storage.setItem(DEMO_WALLET_KEY, key);
  return account;
}

export async function hasDemoWallet(): Promise<boolean> {
  return !!(await storage.getItem(DEMO_WALLET_KEY).catch(() => null));
}

export function demoChain() {
  const url = `${useDemoStore.getState().apiBase}${demoConfig().rpcPath}`;
  return defineChain({
    id: DEMO_CHAIN_ID,
    name: "Demo chain (local)",
    nativeCurrency: { name: "Demo Ether (no value)", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [url] } },
  });
}

export function publicClient() {
  const chain = demoChain();
  return createPublicClient({ chain, transport: http() });
}

export async function walletClient() {
  const chain = demoChain();
  return createWalletClient({ account: await demoAccount(), chain, transport: http() });
}

/**
 * Sign-In with Ethereum, for the demo key or a browser wallet (`walletId`). `sign` is only ever given a message bound
 * to this address, this nonce and the demo chain.
 */
export async function signInAs(
  address: Address,
  walletId: string | null,
  sign: (message: string) => Promise<`0x${string}`>,
): Promise<Address> {
  const { nonce, message } = await authApi.nonce(address);
  if (
    !message ||
    !message.toLowerCase().includes(address.toLowerCase()) ||
    !message.includes(nonce) ||
    !message.includes(`Chain ID: ${DEMO_CHAIN_ID}\n`)
  ) {
    throw new Error("Sign-in message didn't match this wallet.");
  }
  const signature = await sign(message);
  const { token, userId, serverSeedChainHash } = await authApi.verify(address, signature, message);
  // The first round is checked against the seed hash published at sign-in.
  await rememberCommitment(userId, serverSeedChainHash);
  useWalletStore.getState().connect(address, walletId);
  useWalletStore.getState().setJwt(token, userId);
  return address;
}

/** Signs in with the key on this device. */
export async function signIn(): Promise<Address> {
  const account = await demoAccount();
  return signInAs(account.address, null, (message) => account.signMessage({ message }));
}

export async function signOut(): Promise<void> {
  await authApi.logout().catch(() => null); // best effort server-side revoke
  await useWalletStore.getState().disconnect();
}
