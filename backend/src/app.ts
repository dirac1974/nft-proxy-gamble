import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import authRoutes from "./routes/auth.js";
import balanceRoutes from "./routes/balance.js";
import complianceRoutes from "./routes/compliance.js";
import demoRoutes from "./routes/demo.js";
import fairnessRoutes from "./routes/fairness.js";
import gameRoutes from "./routes/game.js";
import rouletteRoutes from "./routes/roulette.js";
import baccaratRoutes from "./routes/baccarat.js";
import derbyRoutes from "./routes/derby.js";
import kenoRoutes from "./routes/keno.js";
import slotsRoutes from "./routes/slots.js";
import slotGameRoutes from "./routes/slotGames.js";
import attestationRoutes from "./routes/attestation.js";
import blackjackRoutes from "./routes/blackjack.js";
import nftRoutes from "./routes/nfts.js";
import rpcRoutes from "./routes/rpc.js";
import voucherRoutes from "./routes/vouchers.js";
import walletRoutes from "./routes/wallet.js";
import adminRoutes from "./routes/admin.js";
import rgRoutes from "./routes/rg.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { config } from "./config/index.js";
import { chainHealth } from "./services/chainSync.js";
import { getPendingBatchSize } from "./services/purchaseCommitmentService.js";
import { userOrIpKey } from "./middleware/attestationRateLimit.js";
import { cspDirectives, loadWebBuild, serveWebBuild } from "./web.js";

// DNS rebinding: a page on evil.example can point its own name at 127.0.0.1 and
// become "same origin" with this server, which CORS does not stop. The Host header
// still carries the name, so only localhost, a bare IP address (which cannot be
// rebound; phones and the Android emulator use one) or SIWE_DOMAIN is served.
const LOCAL_HOST = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])(:\d+)?$/i;
export function isExpectedHost(host: string | undefined): boolean {
  return host !== undefined && (LOCAL_HOST.test(host) || host.toLowerCase() === config.SIWE_DOMAIN.toLowerCase());
}

export function createApp(): express.Application {
  const app = express();

  // Rate limiters and req.ip must see the real client address. TRUST_PROXY is the
  // number of proxy hops in front of the app: 0 by default, and forced to 0 with
  // DEMO_LAN, so X-Forwarded-For from a directly connected client is ignored and
  // cannot be used to dodge a limit. Never "true".
  app.set("trust proxy", config.TRUST_PROXY);

  app.use((req, res, next) => {
    if (isExpectedHost(req.headers.host)) return next();
    res.status(421).json({ error: "This demo is only served on localhost or this machine's own address", code: "UNEXPECTED_HOST" });
  });

  const web = config.WEB_DIST ? loadWebBuild(config.WEB_DIST) : null;
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: cspDirectives(web) },
      // The demo is plain HTTP. Forcing HTTPS would break it on a LAN address, and
      // browsers log a warning for these headers on untrustworthy origins.
      strictTransportSecurity: false,
      crossOriginOpenerPolicy: config.DEMO_LAN ? false : { policy: "same-origin" },
      originAgentCluster: !config.DEMO_LAN,
    }),
  );

  // The web app is served from this origin and native apps send none, so no other
  // origin is allowed unless CORS_ORIGINS names it (an Expo dev server, say).
  app.use(cors({ origin: config.CORS_ORIGINS }));

  // Before the general JSON parser: the RPC proxy has its own, smaller body cap.
  app.use("/rpc", rpcRoutes);

  // Bound request bodies (FABLE-2026-07 M-4): prevents memory-pressure DoS on the
  // JSON parser. Every legitimate body is far smaller.
  app.use(express.json({ limit: "256kb" }));

  const skipInTest = () => config.NODE_ENV === "test";
  const limiterDefaults = { windowMs: 60_000, skip: skipInTest, standardHeaders: true, legacyHeaders: false, validate: { xForwardedForHeader: false } };
  const authLimiter = rateLimit({ ...limiterDefaults, max: 10 });
  // Keyed per authenticated user (fallback IP) so NAT/shared-IP users do not
  // share one budget and an abuser cannot dodge it by rotating IPs. One budget
  // covers every game and wallet call: a fast slot spin is two requests, so this
  // allows about two rounds a second.
  const gameLimiter = rateLimit({ ...limiterDefaults, max: 240, keyGenerator: userOrIpKey });

  // Pictures come in dozens per screen and cost nothing, so they do not use up the budget for play.
  const slotGameLimiter: express.RequestHandler = (req, res, next) => (req.path.includes("/art/") ? next() : gameLimiter(req, res, next));

  // /health is the canonical liveness probe. Keep additions cheap — no DB calls,
  // no network. `chain` says whether voucher status can be trusted right now.
  app.get("/health", (_req, res) => res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    pendingCommitBatch: getPendingBatchSize(),
    chain: chainHealth(),
  }));

  app.use("/auth", authLimiter, authRoutes);
  app.use("/balance", gameLimiter, balanceRoutes);
  app.use("/compliance", gameLimiter, complianceRoutes);
  app.use("/demo", gameLimiter, demoRoutes);
  app.use("/fairness", gameLimiter, fairnessRoutes);
  app.use("/game", gameLimiter, gameRoutes);
  app.use("/roulette", gameLimiter, rouletteRoutes);
  app.use("/baccarat", gameLimiter, baccaratRoutes);
  app.use("/derby", gameLimiter, derbyRoutes);
  app.use("/keno", gameLimiter, kenoRoutes);
  app.use("/slots", gameLimiter, slotsRoutes);
  app.use("/slot-games", slotGameLimiter, slotGameRoutes());
  app.use("/attestation", gameLimiter, attestationRoutes);
  app.use("/blackjack", gameLimiter, blackjackRoutes);
  app.use("/nfts", gameLimiter, nftRoutes);
  app.use("/vouchers", gameLimiter, voucherRoutes);
  app.use("/wallet", gameLimiter, walletRoutes);
  app.use("/admin", gameLimiter, adminRoutes);
  app.use("/rg", gameLimiter, rgRoutes);

  // After every API route, so the API always wins.
  if (web) app.use(...serveWebBuild(web));

  app.use((_req, res) => res.status(404).json({ error: "Not found" }));
  app.use(errorHandler);

  return app;
}
