// Set required env vars before any module imports config/index.ts.
// Unconditional assignment ensures config/index.ts always caches the same
// secret regardless of what the CI environment injects.
const db = new URL(process.env.DATABASE_URL ?? "postgresql://nftp:nftp_dev@localhost:5432/nft_proxy_gamble_test");
// Prisma's default pool is 2 x cores + 1 per client. Several suites in parallel
// would run Postgres out of connections.
db.searchParams.set("connection_limit", "10");
process.env.DATABASE_URL = db.toString();
process.env.JWT_SECRET = "test_secret_that_is_long_enough_for_zod_validation";
process.env.JWT_EXPIRY = "24h";
process.env.NODE_ENV = "test";
