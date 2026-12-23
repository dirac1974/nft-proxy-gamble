import { execSync } from "child_process";
import type { Application } from "express";
import request from "supertest";
import { Wallet } from "ethers";
import { prisma } from "../../src/db/client";
import { drainBackground } from "../../src/services/background";
import { installRecordGuard } from "../../src/services/playRecord";

/** Columns of a user who has passed every simulated licence check. */
export const LICENSED = {
  identityCheckedAt: new Date(),
  ageCheckedAt: new Date(),
  regionCode: "DEMO-A",
  regionCheckedAt: new Date(),
};

const tables = () => prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;

// TRUNCATE does not fire the row trigger that makes VoucherRecord write-once.
async function truncateAll(): Promise<void> {
  const names = (await tables()).map((t) => `"${t.tablename}"`);
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${names.join(", ")} CASCADE`);
}

/**
 * Empty the test database. The schema is expected to be there already (CI and
 * demo/test-backend.sh push it once per run); it is pushed here only when the
 * database is empty. After changing schema.prisma, run `npx prisma db push`.
 */
export async function setupTestDb(): Promise<void> {
  if ((await tables()).length === 0) {
    execSync("npx prisma db push --skip-generate", { env: { ...process.env }, stdio: "pipe" });
  }
  await truncateAll();
  await installRecordGuard();
}

export async function teardownTestDb(): Promise<void> {
  await drainBackground();
  await truncateAll();
  await prisma.$disconnect();
}

export interface TestPlayer {
  userId: string;
  address: string; // lowercase
  get: (path: string) => request.Test;
  post: (path: string, body?: object) => request.Test;
}

/** A new signed-in player; `data` sets User columns (e.g. { coinBalance: 500, ...LICENSED }). */
export async function signIn(app: Application, data: Parameters<typeof prisma.user.update>[0]["data"] = {}): Promise<TestPlayer> {
  const wallet = Wallet.createRandom();
  const { nonce } = (await request(app).get(`/auth/nonce?address=${wallet.address}`)).body as { nonce: string };
  const res = await request(app).post("/auth/verify").send({ address: wallet.address, signature: await wallet.signMessage(nonce) });
  const { token, userId } = res.body as { token: string; userId: string };
  await prisma.user.update({ where: { id: userId }, data });
  const bearer = { Authorization: `Bearer ${token}` };
  return {
    userId,
    address: wallet.address.toLowerCase(),
    get: (path) => request(app).get(path).set(bearer),
    post: (path, body = {}) => request(app).post(path).set(bearer).send(body),
  };
}

export { prisma };
