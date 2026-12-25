import { DEFAULT_ANDROID_API, DEFAULT_IOS_API, isPrivateHost, normalizeServerUrl, resolveApiBase } from "@/config/apiBase";
import { DemoRefused, parseDemoConfig } from "@/config/demo";

describe("demo server address", () => {
  it.each(["localhost", "127.0.0.1", "10.0.2.2", "192.168.1.20", "172.16.0.1", "172.31.255.254", "[::1]"])("accepts %s", (h) => {
    expect(isPrivateHost(h)).toBe(true);
  });

  it.each(["8.8.8.8", "172.32.0.1", "172.15.0.1", "192.169.0.1", "999.1.1.1", "example.com", "localhost.evil.com", "10.0.0.1.nip.io"])(
    "refuses %s",
    (h) => {
      expect(isPrivateHost(h)).toBe(false);
    },
  );

  it("normalises input to an origin and refuses anything else", () => {
    expect(normalizeServerUrl(" 192.168.1.20:3000/ ")).toBe("http://192.168.1.20:3000");
    expect(normalizeServerUrl("https://LOCALHOST:8443")).toBe("https://localhost:8443");
    for (const bad of ["", "http://api.example.com", "http://user@evil.com", "http://10.0.0.1@evil.com", "http://10.0.0.1/path", "ftp://127.0.0.1", "http://127.0.0.1:99999"]) {
      expect(normalizeServerUrl(bad)).toBeNull();
    }
  });

  it("web uses its own origin; native has platform defaults", () => {
    expect(resolveApiBase({ platform: "web", origin: "http://localhost:3000" })).toBe("http://localhost:3000");
    expect(resolveApiBase({ platform: "web", envUrl: "http://127.0.0.1:4100", origin: "http://x" })).toBe("http://127.0.0.1:4100");
    expect(() => resolveApiBase({ platform: "web", envUrl: "https://api.example.com" })).toThrow(/private/);
    expect(resolveApiBase({ platform: "android" })).toBe(DEFAULT_ANDROID_API);
    expect(resolveApiBase({ platform: "ios" })).toBe(DEFAULT_IOS_API);
    expect(resolveApiBase({ platform: "ios", override: "192.168.0.9:3000" })).toBe("http://192.168.0.9:3000");
    expect(resolveApiBase({ platform: "ios", override: "http://evil.example.com" })).toBe(DEFAULT_IOS_API);
  });
});

describe("parseDemoConfig", () => {
  const good = {
    demo: true,
    chainId: 31337,
    voucherAddress: `0x${"1".repeat(40)}`,
    creditAddress: `0x${"2".repeat(40)}`,
    balancePublicKey: "ab".repeat(32),
    rpcPath: "/rpc",
    packs: [{ id: "demo-500", coins: 500, demoPrice: 5 }],
    regions: [{ code: "DEMO-A", name: "Demo Region A (licensed)", licensed: true }],
  };

  it("accepts a demo on the local chain", () => {
    expect(parseDemoConfig(good).packs).toHaveLength(1);
  });

  it.each([
    ["not a demo", { demo: false }],
    ["mainnet", { chainId: 137 }],
    ["testnet", { chainId: 80002 }],
    ["no contract", { voucherAddress: null }],
    ["no balance key", { balancePublicKey: "" }],
    ["rpc on another host", { rpcPath: "//evil.example.com" }],
    ["absolute rpc URL", { rpcPath: "https://evil.example.com" }],
  ])("refuses to start: %s", (_name, patch) => {
    expect(() => parseDemoConfig({ ...good, ...patch })).toThrow(DemoRefused);
  });
});
