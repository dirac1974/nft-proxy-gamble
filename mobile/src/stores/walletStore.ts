import { create } from "zustand";
import * as storage from "@/services/secureStorage";

const JWT_KEY = "nfpg_jwt";
const WALLET_KEY = "nfpg_wallet";
const USERID_KEY = "nfpg_userid";

export type ConnectionStatus = "idle" | "connecting" | "connected" | "authenticated" | "error";

interface WalletState {
  address: string | null;
  userId: string | null;
  jwtToken: string | null;
  isAuthenticated: boolean;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  connect: (address: string) => void;
  setJwt: (token: string, userId?: string) => void;
  setStatus: (status: ConnectionStatus) => void;
  setConnectionError: (error: string | null) => void;
  /** Ends the session. The demo key stays on the device, so vouchers it holds are not lost. */
  disconnect: () => Promise<void>;
  hydrate: () => Promise<void>;
}

const SIGNED_OUT = {
  address: null,
  userId: null,
  jwtToken: null,
  isAuthenticated: false,
  connectionStatus: "idle" as const,
  connectionError: null,
};

export const useWalletStore = create<WalletState>((set) => ({
  ...SIGNED_OUT,

  connect: (address) => {
    storage.setItem(WALLET_KEY, address).catch(() => null);
    set({ address, connectionStatus: "connected" });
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
      [JWT_KEY, WALLET_KEY, USERID_KEY].map((k) => storage.deleteItem(k).catch(() => null)),
    );
    set(SIGNED_OUT);
  },

  hydrate: async () => {
    const [token, address, userId] = await Promise.all(
      [JWT_KEY, WALLET_KEY, USERID_KEY].map((k) => storage.getItem(k).catch(() => null)),
    );
    if (token && address && userId) {
      set({ jwtToken: token, address, userId, isAuthenticated: true, connectionStatus: "authenticated" });
    }
  },
}));
