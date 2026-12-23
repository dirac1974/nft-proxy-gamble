import { ed25519 } from "@noble/curves/ed25519";
import { hexToBytes } from "@noble/hashes/utils";
import { useDemoStore } from "@/stores/demoStore";
import { useWalletStore } from "@/stores/walletStore";

// Balances are signed server-side with Ed25519; the public key comes from GET /demo/config.
// No key, no balance: verification fails closed.

const HEX64 = /^[0-9a-fA-F]{64}$/;
const HEX128 = /^[0-9a-fA-F]{128}$/;
const MAX_AGE_SEC = 60;

export interface SignedBalanceResponse {
  coinBalance: number;
  balanceSig: string;
  sigTimestamp: number;
  sigAlg?: string;
}

export function balancePayload(userId: string, coinBalance: number, sigTimestamp: number): string {
  return `${userId}:${coinBalance}:${sigTimestamp}`;
}

export function verifyAndExtractBalance(response: SignedBalanceResponse): number | null {
  const pub = useDemoStore.getState().config?.balancePublicKey;
  if (!pub || !HEX64.test(pub)) return null;
  if (typeof response.sigTimestamp !== "number" || typeof response.balanceSig !== "string") return null;
  if (response.sigAlg !== undefined && response.sigAlg !== "ed25519") return null;
  if (!HEX128.test(response.balanceSig)) return null;
  if (Math.floor(Date.now() / 1000) - response.sigTimestamp > MAX_AGE_SEC) return null;

  const userId = useWalletStore.getState().userId;
  if (!userId) return null;

  const payload = new TextEncoder().encode(balancePayload(userId, response.coinBalance, response.sigTimestamp));
  try {
    const ok = ed25519.verify(hexToBytes(response.balanceSig.toLowerCase()), payload, hexToBytes(pub.toLowerCase()), {
      zip215: false,
    });
    return ok ? response.coinBalance : null;
  } catch {
    return null;
  }
}
