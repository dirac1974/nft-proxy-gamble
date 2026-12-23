import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import "solidity-coverage";

/**
 * Local only, by construction. The contracts revert on any chain other than 31337, and this config has
 * no public network, no block-explorer key and no private key. A live version would need a gambling licence.
 */
const DEMO_CHAIN_ID = 31337;

/** CHAIN_RPC may move the local node to another port, never to another machine. */
function loopbackRpc(): string {
  const url = process.env.CHAIN_RPC?.trim() || "http://127.0.0.1:8545";
  const { hostname, protocol } = new URL(url);
  if (protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(hostname)) {
    throw new Error(`CHAIN_RPC must be an http loopback address, got "${hostname}"`);
  }
  return url;
}

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // OZ v5 utils/Arrays.sol uses `mcopy` (Cancun).
      evmVersion: "cancun",
    },
  },
  paths: {
    sources: "./src",
  },
  networks: {
    // Also what `hardhat node` serves. Zero base fee + zero gas price: wallets never need funding.
    // The base fee can only rise after a block fuller than half its gas limit. One transaction is
    // capped at 2^24 gas (EIP-7825), so this limit keeps it at zero whatever a client submits.
    hardhat: {
      chainId: DEMO_CHAIN_ID,
      gasPrice: 0,
      initialBaseFeePerGas: 0,
      blockGasLimit: 1_000_000_000,
    },
    localhost: {
      url: loopbackRpc(),
      chainId: DEMO_CHAIN_ID,
      gasPrice: 0,
    },
  },
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
    outputFile: process.env.GAS_REPORT_FILE || undefined,
  },
};

export default config;
