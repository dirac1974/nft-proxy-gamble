import { spawnSync } from "node:child_process";
import path from "node:path";
import { isLoopbackUrl } from "../../src/config/index";

describe("CHAIN_RPC must be loopback", () => {
  it.each(["http://127.0.0.1:8545", "http://localhost:8545", "http://[::1]:8545", "https://127.9.9.9", "http://0x7f.1:8545", "http://2130706433"])("accepts %s", (u) => {
    expect(isLoopbackUrl(u)).toBe(true);
  });
  it.each([
    "https://rpc-amoy.polygon.technology", "http://192.168.1.5:8545", "http://0.0.0.0:8545", "http://localhost.evil.example", "http://127.0.0.1.evil.example",
    "http://127.0.0.1@evil.example", "http://user:pass@127.0.0.1", "http://evil.example/#127.0.0.1", "ws://127.0.0.1:8545", "file:///etc/passwd", "127.0.0.1:8545", "",
  ])("refuses %j", (u) => {
    expect(isLoopbackUrl(u)).toBe(false);
  });
});

describe("startup validation", () => {
  const root = path.resolve(__dirname, "../..");
  // Loads the real config in its own process, because it exits on bad input.
  const load = (env: Record<string, string>) => {
    const r = spawnSync(process.execPath, ["--import", "tsx", "-e", 'import("./src/config/index.ts").then((m) => { const c = (m.config ?? m.default.config); console.log(JSON.stringify([c.HOST, c.SIWE_CHAIN_ID, c.TRUST_PROXY])); })'], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, JWT_SECRET: "x".repeat(40), NODE_ENV: "development", ...env },
    });
    return { code: r.status, out: r.stdout.trim(), err: r.stderr };
  };

  it("binds to loopback unless DEMO_LAN=true, and the chain id is not configurable", () => {
    expect(JSON.parse(load({ SIWE_CHAIN_ID: "137" }).out)).toEqual(["127.0.0.1", 31337, 0]);
    expect(JSON.parse(load({ DEMO_LAN: "true" }).out)).toEqual(["0.0.0.0", 31337, 0]);
  }, 30_000);

  it("exits on a remote RPC, and on a trusted proxy header in LAN mode", () => {
    const remote = load({ CHAIN_RPC: "https://polygon-rpc.com" });
    expect(remote.code).toBe(1);
    expect(remote.err).toMatch(/CHAIN_RPC/);
    const lan = load({ DEMO_LAN: "true", TRUST_PROXY: "1" });
    expect(lan.code).toBe(1);
    expect(lan.err).toMatch(/TRUST_PROXY/);
  }, 30_000);
});
