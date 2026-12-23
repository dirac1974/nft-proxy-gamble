import request from "supertest";
import { createApp, isExpectedHost } from "../../src/app.js";

// Other web pages in the same browser must not be able to read or drive the API.
describe("origin and host admission (default config)", () => {
  const app = createApp();

  it.each(["https://evil.example", "http://localhost:9999", "http://127.0.0.1:9999", "http://192.168.1.77", "null"])(
    "gives no CORS access to %s",
    async (origin) => {
      for (const r of [await request(app).get("/health").set("Origin", origin), await request(app).options("/rpc").set("Origin", origin)]) {
        expect(r.headers["access-control-allow-origin"]).toBeUndefined();
      }
    },
  );

  it.each(["evil.example", "evil.example:3000", "localhost.evil.example", "127.0.0.1.evil.example:3000", "localhost@evil.example"])(
    "refuses the rebindable host %s on every kind of route",
    async (host) => {
      for (const path of ["/health", "/demo/config", "/"]) expect((await request(app).get(path).set("Host", host)).status).toBe(421);
      expect((await request(app).post("/rpc").set("Host", host).send({ jsonrpc: "2.0", id: 1, method: "eth_chainId" })).status).toBe(421);
    },
  );

  it.each(["localhost", "localhost:3000", "127.0.0.1:3000", "10.0.2.2:3000", "192.168.1.20:3000", "[::1]:3000"])("serves %s", async (host) => {
    expect((await request(app).get("/health").set("Host", host)).status).toBe(200);
  });

  it("refuses a missing Host", () => expect(isExpectedHost(undefined)).toBe(false));
});
