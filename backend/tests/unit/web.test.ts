import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";

const mockConfig: Record<string, unknown> = {};
jest.mock("../../src/config/index.js", () => {
  const actual = jest.requireActual("../../src/config/index.js") as { config: object };
  return { ...actual, config: Object.assign(mockConfig, actual.config) };
});

import { createApp } from "../../src/app";

const HASHED = `_expo/static/js/web/entry-${"a1".repeat(16)}.js`;
const INLINE = 'globalThis.__EXPO_ROUTER_HYDRATE__=true;';
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "aurum-web-"));
  mkdirSync(path.join(dir, path.dirname(HASHED)), { recursive: true });
  writeFileSync(path.join(dir, "index.html"), `<html><script>${INLINE}</script><script src="/${HASHED}" defer></script><div id="root">app</div></html>`);
  writeFileSync(path.join(dir, HASHED), "console.log(1)");
  writeFileSync(path.join(dir, "favicon.ico"), "x");
  mockConfig.WEB_DIST = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const nav = { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" };

describe("web build", () => {
  it("serves the app at / and at client-side routes", async () => {
    const app = createApp();
    for (const p of ["/", "/lobby", "/voucher/3", "/slots"]) {
      const res = await request(app).get(p).set(nav);
      expect([p, res.status]).toEqual([p, 200]);
      expect(res.text).toContain('id="root"');
      expect(res.headers["cache-control"]).toBe("no-cache");
    }
    expect((await request(app).get(`/${HASHED}`)).headers["cache-control"]).toMatch(/immutable/);
  });

  it("API routes win, and unknown API calls and missing assets stay 404", async () => {
    const app = createApp();
    expect((await request(app).get("/health").set(nav)).body.status).toBe("ok");
    expect((await request(app).get("/demo/config").set(nav)).body.demo).toBe(true);
    expect((await request(app).get("/nfts").set(nav)).status).toBe(401);
    expect((await request(app).get("/nope").set("Accept", "application/json")).status).toBe(404);
    expect((await request(app).post("/nope").set(nav)).status).toBe(404);
    expect((await request(app).get("/missing.js").set(nav)).status).toBe(404);
    for (const p of ["/..%2f..%2fpackage.json", "/%2e%2e/%2e%2e/package.json"]) expect((await request(app).get(p)).text).not.toContain("prisma");
  });

  it("CSP allows the build's own inline script by hash and nothing looser", async () => {
    const csp = (await request(createApp()).get("/").set(nav)).headers["content-security-policy"];
    const directives = new Map(csp.split(";").map((d: string) => d.trim().split(/\s+/)).map(([k, ...v]: string[]) => [k, v] as const));
    const hash = `'sha256-${createHash("sha256").update(INLINE).digest("base64")}'`;
    expect(directives.get("script-src")).toEqual(["'self'", hash]);
    expect(directives.get("connect-src")).toEqual(["'self'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe-eval|upgrade-insecure|https?:|\*/);
  });

  it("allows WebAssembly only when the build contains some", async () => {
    writeFileSync(path.join(dir, "x.wasm"), "");
    const csp = (await request(createApp()).get("/").set(nav)).headers["content-security-policy"];
    rmSync(path.join(dir, "x.wasm"));
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("without WEB_DIST there is no page, and a WEB_DIST without a build fails at startup", async () => {
    mockConfig.WEB_DIST = undefined;
    expect((await request(createApp()).get("/").set(nav)).status).toBe(404);
    mockConfig.WEB_DIST = path.join(dir, "_expo");
    expect(() => createApp()).toThrow(/no index\.html/);
    mockConfig.WEB_DIST = dir;
  });
});
