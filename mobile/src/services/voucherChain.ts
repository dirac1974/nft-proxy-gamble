// Everything the client reads from or writes to the voucher contract, over the demo server's RPC proxy.
import type { Address, Hash } from "viem";
import { DEMO_CHAIN_ID } from "@/config/demo";
import { demoConfig } from "@/stores/demoStore";
import { useWalletStore } from "@/stores/walletStore";
import { browserWalletClient } from "./browserWallet";
import { publicClient, walletClient } from "./demoWallet";

export const VOUCHER_ABI = [
  { type: "function", name: "redeem", stateMutability: "nonpayable", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [] },
  {
    type: "function",
    name: "safeTransferFrom",
    stateMutability: "nonpayable",
    inputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "id", type: "uint256" },
      { name: "amount", type: "uint256" },
      { name: "data", type: "bytes" },
    ],
    outputs: [],
  },
  { type: "function", name: "statusOf", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ name: "", type: "uint8" }] },
  { type: "function", name: "recordHashOf", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ name: "", type: "bytes32" }] },
  { type: "function", name: "coinBalance", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ name: "", type: "uint256" }] },
  { type: "function", name: "uri", stateMutability: "view", inputs: [{ name: "tokenId", type: "uint256" }], outputs: [{ name: "", type: "string" }] },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [
      { name: "account", type: "address" },
      { name: "id", type: "uint256" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

export const VOUCHER_STATUS = ["none", "live", "redeemed", "voided", "frozen"] as const;
export type VoucherChainStatus = (typeof VOUCHER_STATUS)[number];

export interface VoucherMetadata {
  name: string;
  description: string;
  image: string;
  attributes: { trait_type: string; value: string | number }[];
}

export interface OnChainVoucher {
  status: VoucherChainStatus;
  recordHash: `0x${string}`;
  coinBalance: number;
  /** True when the given address currently holds the token. */
  held: boolean;
  metadata: VoucherMetadata | null;
}

function decodeBase64(b64: string): string {
  const bin = globalThis.atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** uri() is fully on chain: a base64 data URI. Anything else (an external URL) is refused. */
export function parseTokenUri(uri: string): VoucherMetadata | null {
  const prefix = "data:application/json;base64,";
  if (!uri.startsWith(prefix)) return null;
  try {
    const m = JSON.parse(decodeBase64(uri.slice(prefix.length))) as Partial<VoucherMetadata>;
    const image = typeof m.image === "string" && m.image.startsWith("data:image/svg+xml") ? m.image : "";
    return {
      name: String(m.name ?? ""),
      description: String(m.description ?? ""),
      image,
      attributes: Array.isArray(m.attributes) ? m.attributes : [],
    };
  } catch {
    return null;
  }
}

/** The SVG markup inside a data:image/svg+xml URI, for react-native-svg. */
export function svgFromDataUri(image: string): string | null {
  const m = /^data:image\/svg\+xml(;base64|;utf8|;charset=utf-8)?,(.*)$/s.exec(image);
  if (!m) return null;
  try {
    return m[1] === ";base64" ? decodeBase64(m[2]!) : decodeURIComponent(m[2]!);
  } catch {
    return null;
  }
}

/**
 * The same picture for react-native-svg, which does not pass `text-anchor` down from the <svg> element and shows
 * character references such as &#183; as they are written. References to ASCII stay, so markup cannot appear.
 */
export function svgForPhone(svg: string): string {
  const anchor = /^[^>]*<svg[^>]*\stext-anchor="(\w+)"/.exec(svg)?.[1];
  const plain = svg.replace(/&#(\d{1,7});/g, (ref, n: string) => (Number(n) > 127 && Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : ref));
  return anchor ? plain.replace(/<text(?![^>]*\stext-anchor=)(?=[\s>])/g, `<text text-anchor="${anchor}"`) : plain;
}

export async function readVoucher(tokenId: bigint, holder: Address | null): Promise<OnChainVoucher> {
  const client = publicClient();
  const at = { address: demoConfig().voucherAddress, abi: VOUCHER_ABI } as const;
  const status = await client.readContract({ ...at, functionName: "statusOf", args: [tokenId] });
  const name = VOUCHER_STATUS[Number(status)] ?? "none";
  if (name === "none") {
    return { status: name, recordHash: `0x${"0".repeat(64)}`, coinBalance: 0, held: false, metadata: null };
  }
  const [recordHash, coins, uri, balance] = await Promise.all([
    client.readContract({ ...at, functionName: "recordHashOf", args: [tokenId] }),
    client.readContract({ ...at, functionName: "coinBalance", args: [tokenId] }),
    client.readContract({ ...at, functionName: "uri", args: [tokenId] }),
    holder ? client.readContract({ ...at, functionName: "balanceOf", args: [holder, tokenId] }) : Promise.resolve(0n),
  ]);
  return { status: name, recordHash, coinBalance: Number(coins), held: balance > 0n, metadata: parseTokenUri(uri) };
}

// The local chain charges no gas, so no wallet needs funding. The price is set
// explicitly: a default tip would require a balance.
async function prepared() {
  const { walletId, address } = useWalletStore.getState();
  const client = walletId && address ? await browserWalletClient(walletId, address as Address) : await walletClient();
  if ((await publicClient().getChainId()) !== DEMO_CHAIN_ID) throw new Error("Refusing to sign: not the demo chain.");
  // Each demo start is a new chain with the same number, and a browser wallet goes on counting from the old one
  // ("nonce too high"). This chain's own count is the right one, and MetaMask uses it when it is given.
  const nonce = await publicClient().getTransactionCount({ address: client.account.address, blockTag: "pending" });
  return { client, nonce };
}

async function mined(hash: Hash): Promise<Hash> {
  const receipt = await publicClient().waitForTransactionReceipt({ hash, pollingInterval: 500, timeout: 60_000 });
  if (receipt.status !== "success") throw new Error("The transaction was reverted by the contract.");
  return hash;
}

export async function redeemVoucher(tokenId: bigint): Promise<Hash> {
  const { client, nonce } = await prepared();
  return mined(
    await client.writeContract({
      address: demoConfig().voucherAddress,
      abi: VOUCHER_ABI,
      functionName: "redeem",
      args: [tokenId],
      // Demo wallets hold no ETH: zero fees must be explicit or viem suggests 1 gwei.
      maxFeePerGas: 0n,
      maxPriorityFeePerGas: 0n,
      nonce,
    }),
  );
}

export async function transferVoucher(tokenId: bigint, to: Address): Promise<Hash> {
  const { client, nonce } = await prepared();
  return mined(
    await client.writeContract({
      address: demoConfig().voucherAddress,
      abi: VOUCHER_ABI,
      functionName: "safeTransferFrom",
      args: [client.account.address, to, tokenId, 1n, "0x"],
      // Demo wallets hold no ETH: zero fees must be explicit or viem suggests 1 gwei.
      maxFeePerGas: 0n,
      maxPriorityFeePerGas: 0n,
      nonce,
    }),
  );
}
