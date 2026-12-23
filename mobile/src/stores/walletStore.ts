import { create } from "zustand";
import * as storage from "@/services/secureStorage";

const JWT_KEY = "nfpg_jwt";
const WALLET_KEY = "nfpg_wallet";
const USERID_KEY = "nfpg_userid";
const WALLET_ID_KEY = "nfpg_wallet_id";
const KEYS = [JWT_KEY, WALLET_KEY, USERID_KEY, WALLET_ID_KEY];

export type ConnectionStatus = "idle" | "connecting" | "connected" | "authenticated" | "error";

interface WalletState {
  address: string | null;
  /** The browser wallet that holds the key (see browserWallet.ts), or null for the demo key on this device. */
  walletId: string | null;
  userId: string | null;
  jwtToken: string | null;
  isAuthenticated: boolean;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  connect: (address: string, walletId?: string | null) => void;
  setJwt: (token: string, userId?: string) => void;
  setStatus: (status: ConnectionStatus) => void;
  setConnectionError: (error: string | null) => void;
  /** Ends the session. The demo key stays on the device, so vouchers it holds are not lost. */
  disconnect: () => Promise<void>;
  hydrate: () => Promise<void>;
}

const SIGNED_OUT = {
  address: null,
  walletId: null,
  userId: null,
  jwtToken: null,
  isAuthenticated: false,
  connectionStatus: "idle" as const,
  connectionError: null,
};

export const useWalletStore = create<WalletState>((set) => ({
  ...SIGNED_OUT,

  connect: (address, walletId = null) => {
    storage.setItem(WALLET_KEY, address).catch(() => null);
    (walletId ? storage.setItem(WALLET_ID_KEY, walletId) : storage.deleteItem(WALLET_ID_KEY)).catch(() => null);
    set({ address, walletId, connectionStatus: "connected" });
  },

  setJwt: (token, userId) => {
    storage.setItem(JWT_KEY, token).catch(() => null);
    if (userId) storage.setItem(USERID_KEY, userId).catch(() => null);
    set({ jwtToken: token, userId: userId ?? null, isAuthenticated: true, connectionStatus: "authenticated" });
  },

  setStatus: (status) => set({ connectionStatus: status }),

  setConnectionError: (error) => set({ connectionError: error, connectionStatus: error ? "error" : "idle" }),

  disconnect: async () => {
    await Promise.all(
      KEYS.map((k) => storage.deleteItem(k).catch(() => null)),
    );
    set(SIGNED_OUT);
  },

  hydrate: async () => {
    const [token, address, userId, walletId] = await Promise.all(
      KEYS.map((k) => storage.getItem(k).catch(() => null)),
    );
    if (token && address && userId) {
      set({ jwtToken: token, address, userId, walletId: walletId ?? null, isAuthenticated: true, connectionStatus: "authenticated" });
    }
  },
}));
