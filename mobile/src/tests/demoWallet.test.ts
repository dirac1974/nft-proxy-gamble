import { recoverMessageAddress } from "viem";
import { DEMO_WALLET_KEY, demoAccount, signIn } from "@/services/demoWallet";
import { authApi } from "@/services/api";
import { useWalletStore } from "@/stores/walletStore";

const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn((k: string) => Promise.resolve(mockStore.get(k) ?? null)),
  setItemAsync: jest.fn((k: string, v: string) => Promise.resolve(void mockStore.set(k, v))),
  deleteItemAsync: jest.fn((k: string) => Promise.resolve(void mockStore.delete(k))),
}));

beforeEach(() => mockStore.clear());

const siwe = (address: string, nonce: string, chain = 31337) =>
  `localhost wants you to sign in with your Ethereum account:\n${address}\n\nSign in.\n\nURI: http://localhost\nVersion: 1\nChain ID: ${chain}\nNonce: ${nonce}\nIssued At: 2026-01-01T00:00:00Z`;

describe("demo wallet", () => {
  it("creates a random key once and keeps it", async () => {
    const a = await demoAccount();
    const key = mockStore.get(DEMO_WALLET_KEY)!;
    expect(key).toMatch(/^0x[0-9a-f]{64}$/);
    expect((await demoAccount()).address).toBe(a.address);
    mockStore.clear();
    expect((await demoAccount()).address).not.toBe(a.address);
  });

  it("signs the server's sign-in message and stores the session", async () => {
    const { address } = await demoAccount();
    const message = siwe(address, "abcdef123456");
    jest.spyOn(authApi, "nonce").mockResolvedValueOnce({ nonce: "abcdef123456", message });
    const verify = jest.spyOn(authApi, "verify").mockResolvedValueOnce({ token: "jwt", userId: "u1", serverSeedChainHash: null });
    await signIn();
    const signature = verify.mock.calls[0]![1] as `0x${string}`;
    expect(await recoverMessageAddress({ message, signature })).toBe(address);
    expect(useWalletStore.getState()).toMatchObject({ isAuthenticated: true, userId: "u1", address });
  });

  it.each([
    ["another chain", (a: string) => siwe(a, "abcdef123456", 137)],
    ["another address", () => siwe(`0x${"9".repeat(40)}`, "abcdef123456")],
    ["another nonce", (a: string) => siwe(a, "zzzzzzzzzzzz")],
    ["no message", () => undefined],
  ])("refuses to sign a message for %s", async (_name, make) => {
    const { address } = await demoAccount();
    jest.spyOn(authApi, "nonce").mockResolvedValueOnce({ nonce: "abcdef123456", message: make(address) });
    const verify = jest.spyOn(authApi, "verify").mockClear();
    await expect(signIn()).rejects.toThrow(/didn't match/);
    expect(verify).not.toHaveBeenCalled();
  });
});
