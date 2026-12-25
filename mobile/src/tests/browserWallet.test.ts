import { WalletError, ensureDemoNetwork, parseAnnouncement, reauthorising, walletErrorText, type WalletProvider } from "@/services/browserWallet";
import { useDemoStore } from "@/stores/demoStore";
import * as demoWallet from "@/services/demoWallet";

const OURS = `0x${"a".repeat(64)}`;
const fail = (code: number, message = "") => Object.assign(new Error(message), { code });

/** A wallet with scripted answers: a function is called, anything else is returned. */
function wallet(script: Record<string, unknown>) {
  const calls: string[] = [];
  const provider: WalletProvider = {
    request: jest.fn(async ({ method, params }) => {
      calls.push(method);
      const r = script[method];
      return typeof r === "function" ? r(params) : r;
    }),
  };
  return { provider, calls };
}

beforeEach(() => {
  useDemoStore.setState({ apiBase: "http://localhost:3000", config: { rpcPath: "/rpc" } as never });
  jest.spyOn(demoWallet, "publicClient").mockReturnValue({
    getBlock: async ({ blockHash }: { blockHash: string }) => {
      if (blockHash !== OURS) throw new Error("not found");
      return {};
    },
  } as never);
});

describe("announced wallets", () => {
  const provider = { request: jest.fn() };
  const info = { rdns: "io.metamask", name: "MetaMask", icon: "data:image/svg+xml,<svg/>" };

  it("keeps an inline icon and refuses a remote one", () => {
    expect(parseAnnouncement({ info, provider })).toMatchObject({ id: "io.metamask", name: "MetaMask", icon: info.icon });
    expect(parseAnnouncement({ info: { ...info, icon: "https://example.com/x.png" }, provider })!.icon).toBeNull();
    expect(parseAnnouncement({ info: { ...info, icon: "data:text/html,<script>" }, provider })!.icon).toBeNull();
  });

  it("cleans up names and ignores malformed announcements", () => {
    expect(parseAnnouncement({ info: { ...info, name: `<b>${"x".repeat(80)}` }, provider })!.name).toBe(`b${"x".repeat(29)}`);
    expect(parseAnnouncement({ info: { ...info, name: "  " }, provider })!.name).toBe("Browser wallet");
    for (const bad of [null, {}, { info }, { info, provider: {} }, { info: { ...info, rdns: "a b" }, provider }]) expect(parseAnnouncement(bad)).toBeNull();
  });
});

describe("the demo network", () => {
  it("does nothing when the wallet is already on it", async () => {
    const w = wallet({ eth_chainId: "0x7a69", eth_getBlockByNumber: { hash: OURS } });
    await ensureDemoNetwork(w.provider);
    expect(w.calls.some((c) => c.startsWith("wallet_"))).toBe(false);
  });

  it("adds the network, with this server as its RPC, when the wallet doesn't know it", async () => {
    let chain = "0x1";
    const add = jest.fn((_: unknown) => void (chain = "0x7a69"));
    const w = wallet({
      eth_chainId: () => chain,
      eth_getBlockByNumber: { hash: OURS },
      wallet_switchEthereumChain: () => Promise.reject(fail(4902)),
      wallet_addEthereumChain: add,
    });
    await ensureDemoNetwork(w.provider);
    expect(add.mock.calls[0]![0]).toMatchObject([{ chainId: "0x7a69", rpcUrls: ["http://localhost:3000/rpc"] }]);
  });

  it("stops when the person says no", async () => {
    const w = wallet({ eth_chainId: "0x1", wallet_switchEthereumChain: () => Promise.reject(fail(4001)) });
    await expect(ensureDemoNetwork(w.provider)).rejects.toMatchObject({ code: 4001 });
    expect(w.calls).not.toContain("wallet_addEthereumChain");
  });

  it("refuses a wallet that claims success but stays on another chain", async () => {
    const w = wallet({ eth_chainId: "0x1", wallet_switchEthereumChain: null, wallet_addEthereumChain: null });
    await expect(ensureDemoNetwork(w.provider)).rejects.toThrow(/didn't switch/);
  });

  it("refuses a different local chain with the same number", async () => {
    const w = wallet({ eth_chainId: "0x7a69", eth_getBlockByNumber: { hash: `0x${"b".repeat(64)}` }, wallet_addEthereumChain: null });
    await expect(ensureDemoNetwork(w.provider)).rejects.toThrow(/another network saved as 31337/);
  });
});

describe("accounts authorised network by network", () => {
  it("asks for the account again once, then repeats the call", async () => {
    let allowed = false;
    const w = wallet({
      personal_sign: () => (allowed ? "0xsig" : Promise.reject(fail(4100))),
      wallet_requestPermissions: () => void (allowed = true),
    });
    await expect(reauthorising(w.provider).request({ method: "personal_sign" })).resolves.toBe("0xsig");
    expect(w.calls).toEqual(["personal_sign", "wallet_requestPermissions", "personal_sign"]);
  });

  it("never repeats a transaction that was cancelled or failed for another reason", async () => {
    for (const code of [4001, -32603]) {
      const w = wallet({ eth_sendTransaction: () => Promise.reject(fail(code)) });
      await expect(reauthorising(w.provider).request({ method: "eth_sendTransaction" })).rejects.toMatchObject({ code });
      expect(w.calls).toEqual(["eth_sendTransaction"]);
    }
  });
});

describe("error wording", () => {
  it.each([
    [fail(4001), /cancelled/],
    [Object.assign(new Error("wrapped"), { cause: fail(4001) }), /cancelled/],
    [fail(-32002, "Request already pending"), /request waiting/],
    [fail(4100), /locked/],
    [fail(-32603, "Nonce too high"), /earlier run/],
    [new WalletError("As is."), /^As is\.$/],
  ])("%s", (e, text) => expect(walletErrorText(e)).toMatch(text));

  it("has nothing to say about -32002 when it isn't about a waiting request", () => {
    expect(walletErrorText(fail(-32002, "Suggested NFT is not owned by the selected account"))).toBeNull();
    expect(walletErrorText(new Error("boom"))).toBeNull();
  });
});
