import os from "node:os";

const mockConfig = { NODE_ENV: "development", DEMO_LAN: false, PORT: 3000, SIWE_DOMAIN: "localhost:3000", SIWE_URI: "http://localhost:3000" };
jest.mock("../../src/config/index.js", () => ({ config: mockConfig }));

import { isSiweDomain, siweOrigin } from "../../src/services/siwe";

const LAN = "192.168.7.20";
beforeAll(() => {
  const nic = (address: string, internal: boolean) => ({ address, internal, family: "IPv4" }) as os.NetworkInterfaceInfo;
  jest.spyOn(os, "networkInterfaces").mockReturnValue({ lo: [nic("127.0.0.1", true)], wifi: [nic(LAN, false)] });
});
afterAll(() => jest.restoreAllMocks());
beforeEach(() => Object.assign(mockConfig, { NODE_ENV: "development", DEMO_LAN: false }));

const DEFAULT = { domain: "localhost:3000", uri: "http://localhost:3000" };

describe("sign-in origin", () => {
  it("uses the LAN address a phone opened, only in LAN mode", () => {
    expect(siweOrigin(`${LAN}:3000`)).toEqual(DEFAULT);
    expect(isSiweDomain(`${LAN}:3000`)).toBe(false);
    mockConfig.DEMO_LAN = true;
    expect(siweOrigin(`${LAN}:3000`)).toEqual({ domain: `${LAN}:3000`, uri: `http://${LAN}:3000` });
    expect(isSiweDomain(`${LAN}:3000`)).toBe(true);
  });

  it("never signs for a host that is not this machine", () => {
    mockConfig.DEMO_LAN = true;
    for (const h of ["evil.example", "192.168.7.99:3000", `${LAN}:4000`, `${LAN}:3000.evil.example`, "", undefined]) {
      expect(siweOrigin(h)).toEqual(DEFAULT);
      if (h !== undefined) expect(isSiweDomain(h)).toBe(false);
    }
  });

  it("production accepts the configured domain only", () => {
    Object.assign(mockConfig, { NODE_ENV: "production", DEMO_LAN: true });
    expect(siweOrigin(`${LAN}:3000`)).toEqual(DEFAULT);
    expect(isSiweDomain("127.0.0.1:3000")).toBe(false);
  });
});
