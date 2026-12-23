import { DEMO_CHAIN_ID, config } from "../config/index.js";

// Startup check: refuse to run against anything but the local demo chain.

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const res = await fetch(config.CHAIN_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    redirect: "error",
    signal: AbortSignal.timeout(5_000),
  });
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message ?? "RPC error");
  return body.result;
}

/** Throws with a message fit for the console unless CHAIN_RPC is chain 31337 with our contracts on it. */
export async function assertDemoChain(retries = 10, delayMs = 1_000): Promise<void> {
  let chainId: unknown;
  for (let attempt = 0; ; attempt++) {
    try {
      chainId = await rpc("eth_chainId", []);
      break;
    } catch (err) {
      if (attempt >= retries) {
        throw new Error(`The local demo chain at ${config.CHAIN_RPC} is not reachable (${(err as Error).message}). Start it with "npx hardhat node" in contracts/.`);
      }
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  if (Number(chainId) !== DEMO_CHAIN_ID) {
    throw new Error(`Refusing to start: ${config.CHAIN_RPC} is chain ${Number(chainId)}. This demo only runs on the local chain ${DEMO_CHAIN_ID}.`);
  }
  for (const name of ["CONTRACT_ADDRESS", "CREDIT_ADDRESS"] as const) {
    const address = config[name];
    if (!address) throw new Error(`${name} is not set. Deploy the demo contracts and pass their addresses.`);
    if ((await rpc("eth_getCode", [address, "latest"])) === "0x") {
      throw new Error(`${name} ${address} has no contract on the local chain. If the chain was restarted, deploy again.`);
    }
  }
  if (!config.MINTER_PRIVATE_KEY) throw new Error("MINTER_PRIVATE_KEY is not set. Without it vouchers cannot be minted.");
}
