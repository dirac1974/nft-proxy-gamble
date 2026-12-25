import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { normalizeServerUrl, resolveApiBase } from "@/config/apiBase";
import { DemoRefused, parseDemoConfig, type DemoConfig } from "@/config/demo";

export const SERVER_KEY = "demo.server.v1";

export type DemoStatus = "loading" | "ready" | "unreachable" | "refused";

interface DemoState {
  status: DemoStatus;
  error: string | null;
  apiBase: string;
  config: DemoConfig | null;
  load: () => Promise<void>;
  /** Native only. Returns false when the address is not loopback / private LAN. */
  setServer: (input: string) => Promise<boolean>;
}

function baseFor(override: string | null): string {
  return resolveApiBase({
    platform: Platform.OS,
    envUrl: process.env.EXPO_PUBLIC_API_URL,
    override,
    origin: (globalThis as { location?: { origin?: string } }).location?.origin,
  });
}

export const useDemoStore = create<DemoState>((set, get) => ({
  status: "loading",
  error: null,
  apiBase: "",
  config: null,

  load: async () => {
    set({ status: "loading", error: null });
    try {
      const override = Platform.OS === "web" ? null : await AsyncStorage.getItem(SERVER_KEY).catch(() => null);
      const apiBase = baseFor(override);
      set({ apiBase });
      const res = await fetch(`${apiBase}/demo/config`);
      if (!res.ok) throw new Error(`The demo server answered HTTP ${res.status}.`);
      set({ config: parseDemoConfig(await res.json()), status: "ready" });
    } catch (err) {
      const refused = err instanceof DemoRefused;
      set({
        config: null,
        status: refused ? "refused" : "unreachable",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  setServer: async (input) => {
    const url = normalizeServerUrl(input);
    if (!url) return false;
    await AsyncStorage.setItem(SERVER_KEY, url).catch(() => null);
    await get().load();
    return true;
  },
}));

/** Config for code that only runs once the demo gate has passed. */
export function demoConfig(): DemoConfig {
  const c = useDemoStore.getState().config;
  if (!c) throw new Error("Demo server not ready");
  return c;
}
