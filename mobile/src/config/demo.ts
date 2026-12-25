// GET /demo/config: everything the client needs comes from the server. The app refuses to run
// against anything that is not a demo on the local development chain.

export const DEMO_CHAIN_ID = 31337;

export interface CoinPack {
  id: string;
  coins: number;
}

export interface DemoRegion {
  code: string;
  name: string;
  licensed: boolean;
}

export interface DemoConfig {
  demo: true;
  notice: string;
  chainId: typeof DEMO_CHAIN_ID;
  voucherAddress: `0x${string}`;
  creditAddress: `0x${string}`;
  rpcPath: string;
  balancePublicKey: string;
  coinsPerCredit: number;
  packs: CoinPack[];
  regions: DemoRegion[];
}

export class DemoRefused extends Error {}

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function parseDemoConfig(raw: unknown): DemoConfig {
  const c = (raw ?? {}) as Record<string, unknown>;
  if (c.demo !== true) throw new DemoRefused("This server does not identify itself as a demo.");
  if (c.chainId !== DEMO_CHAIN_ID) {
    throw new DemoRefused(`This server uses chain ${String(c.chainId)}. The demo runs only on local chain ${DEMO_CHAIN_ID}.`);
  }
  const { voucherAddress, creditAddress, balancePublicKey } = c;
  if (typeof voucherAddress !== "string" || !ADDRESS.test(voucherAddress)) throw new DemoRefused("Missing voucher contract address.");
  if (typeof creditAddress !== "string" || !ADDRESS.test(creditAddress)) throw new DemoRefused("Missing credit contract address.");
  if (typeof balancePublicKey !== "string" || !/^[0-9a-fA-F]{64}$/.test(balancePublicKey)) {
    throw new DemoRefused("Missing balance signing key.");
  }
  const rpcPath = typeof c.rpcPath === "string" ? c.rpcPath : "/rpc";
  // A path on the same server, never another host.
  if (!/^\/[A-Za-z0-9/_-]*$/.test(rpcPath) || rpcPath.startsWith("//")) throw new DemoRefused("Invalid RPC path.");
  const packs = Array.isArray(c.packs) ? (c.packs as CoinPack[]) : [];
  const regions = Array.isArray(c.regions) ? (c.regions as DemoRegion[]) : [];
  return {
    demo: true,
    notice: typeof c.notice === "string" ? c.notice : "",
    chainId: DEMO_CHAIN_ID,
    voucherAddress: voucherAddress as `0x${string}`,
    creditAddress: creditAddress as `0x${string}`,
    rpcPath,
    balancePublicKey: balancePublicKey.toLowerCase(),
    coinsPerCredit: typeof c.coinsPerCredit === "number" ? c.coinsPerCredit : 100,
    packs: packs.filter((p) => typeof p?.id === "string" && Number.isInteger(p.coins) && p.coins > 0),
    regions: regions.filter((r) => typeof r?.code === "string" && typeof r.name === "string"),
  };
}
