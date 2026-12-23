import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

// z.coerce.boolean() maps the STRING "false" to true (Boolean("false")), which
// silently inverted flags like APP_ATTEST_ALLOW_DEV_ENV=false. Parse explicitly.
const envBool = (fallback: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return fallback;
      if (typeof v === "boolean") return v;
      const s = v.trim().toLowerCase();
      if (["1", "true", "yes", "on"].includes(s)) return true;
      if (["0", "false", "no", "off"].includes(s)) return false;
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must be true/false" });
      return z.NEVER;
    });

const optionalBool = envBool(false);

// The demo only ever talks to Hardhat's local chain id. Not configurable.
export const DEMO_CHAIN_ID = 31337;

// True for localhost / 127.0.0.0/8 / [::1]. WHATWG URL parsing has already
// normalised tricks such as 0x7f.1, and userinfo never counts as the host.
export function isLoopbackUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  return u.hostname === "localhost" || u.hostname === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(u.hostname);
}

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x address");

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRY: z.string().default("24h"),
  // Local chain only. Anything but a loopback host is refused at startup.
  CHAIN_RPC: z
    .string()
    .default("http://127.0.0.1:8545")
    .refine(isLoopbackUrl, "must be an http(s) URL on a loopback host (127.0.0.1, localhost or [::1])"),
  MINTER_PRIVATE_KEY: z.string().optional(),
  CONTRACT_ADDRESS: address.optional(), // DemoPlayVoucher
  CREDIT_ADDRESS: address.optional(), // DemoCredit

  // Listen on 127.0.0.1 unless DEMO_LAN=true (phones on the same network).
  DEMO_LAN: optionalBool,
  // Directory of the exported web build. Served at / when set.
  WEB_DIST: z.string().optional(),
  // Device attestation (optional — shadow mode when not set)
  APPLE_APP_ATTEST_TEAM_ID: z.string().optional(),   // Apple 10-char team ID
  APPLE_APP_ATTEST_BUNDLE_ID: z.string().optional(), // e.g. com.example.aurumdemo
  APP_ATTEST_ALLOW_DEV_ENV: optionalBool, // accept development aaguid (never in prod)
  GOOGLE_PLAY_INTEGRITY_PACKAGE: z.string().optional(), // e.g. com.example.aurumdemo
  // Play Integrity classic (local) verification keys from Play Console. Both
  // must be set for Android real verification; otherwise Android is shape-only.
  GOOGLE_PLAY_INTEGRITY_AES_KEY_B64: z.string().optional(),        // base64 AES-256 KEK
  GOOGLE_PLAY_INTEGRITY_EC_PUBLIC_KEY_B64: z.string().optional(),  // base64 DER SPKI P-256
  GOOGLE_PLAY_INTEGRITY_REQUIRE_STRONG: optionalBool,
  DEVICE_ATTESTATION_ENFORCE: optionalBool, // false = shadow mode
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // Reverse-proxy hops in front of the app (express "trust proxy"). Default 0:
  // clients connect directly, so X-Forwarded-For is client-supplied and ignored.
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  // Comma-separated browser origins allowed by CORS. Unset: loopback and private
  // LAN origins in development, none in production. Native apps send no Origin.
  CORS_ORIGINS: z.string().optional(),

  // EIP-4361 (Sign-In with Ethereum). SIWE_DOMAIN is required in production.
  SIWE_DOMAIN: z.string().optional(),
  SIWE_URI: z.string().url().optional(),
  SIWE_NONCE_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

  // Mint / commitment worker.
  MINT_WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).default(15_000),
  MINT_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(6),
  MINT_TX_TIMEOUT_MS: z.coerce.number().int().min(5_000).default(120_000),
  MINT_EVENT_LOOKBACK_BLOCKS: z.coerce.number().int().min(0).default(50_000),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;
const isProd = raw.NODE_ENV === "production";

if (isProd && !raw.SIWE_DOMAIN) {
  console.error("Invalid environment variables: SIWE_DOMAIN is required in production");
  process.exit(1);
}

// On a LAN there is no proxy in front of the app. Trusting X-Forwarded-For there
// would let any client pick its own rate-limit bucket.
if (raw.DEMO_LAN && raw.TRUST_PROXY > 0) {
  console.error("Invalid environment variables: TRUST_PROXY must be 0 when DEMO_LAN=true");
  process.exit(1);
}

const siweDomain = raw.SIWE_DOMAIN ?? "localhost";

export const config = {
  ...raw,
  SIWE_CHAIN_ID: DEMO_CHAIN_ID,
  HOST: raw.DEMO_LAN ? "0.0.0.0" : "127.0.0.1",
  CORS_ORIGINS: (raw.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  CORS_ORIGINS_SET: raw.CORS_ORIGINS !== undefined,
  SIWE_DOMAIN: siweDomain,
  SIWE_URI: raw.SIWE_URI ?? `https://${siweDomain}`,
};

export type AppConfig = typeof config;
