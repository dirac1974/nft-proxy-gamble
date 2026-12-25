import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import express from "express";
import type { RequestHandler } from "express";

// Serves the exported Expo web build (WEB_DIST) and derives what its
// Content-Security-Policy must allow from the files themselves.

export interface WebBuild {
  dir: string;
  index: string;
  /** CSP hashes of the inline <script> blocks in the build's HTML files. */
  scriptHashes: string[];
  usesWasm: boolean;
}

export function loadWebBuild(dir: string): WebBuild {
  const root = path.resolve(dir);
  const index = path.join(root, "index.html");
  if (!existsSync(index)) throw new Error(`WEB_DIST has no index.html: ${root}`);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" });
  const hashes = new Set<string>();
  for (const f of files.filter((f) => f.endsWith(".html"))) {
    const html = readFileSync(path.join(root, f), "utf8");
    for (const [, attrs, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!/\bsrc\s*=/i.test(attrs) && code) hashes.add(`'sha256-${createHash("sha256").update(code, "utf8").digest("base64")}'`);
    }
  }
  return { dir: root, index, scriptHashes: [...hashes], usesWasm: files.some((f) => f.endsWith(".wasm")) };
}

/**
 * Same-origin only. Inline styles are needed by React Native Web, which styles
 * elements inline and through an injected <style>. Scripts never get
 * 'unsafe-inline' or 'unsafe-eval': inline ones are allowed by hash, and
 * WebAssembly only when the build ships any.
 */
export function cspDirectives(build: WebBuild | null): Record<string, string[]> {
  return {
    "default-src": ["'self'"],
    "script-src": ["'self'", ...(build?.scriptHashes ?? []), ...(build?.usesWasm ? ["'wasm-unsafe-eval'"] : [])],
    "script-src-attr": ["'none'"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    "media-src": ["'self'", "data:", "blob:"],
    "connect-src": ["'self'"],
    "worker-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "frame-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'none'"],
  };
}

export function serveWebBuild(build: WebBuild): RequestHandler[] {
  const files = express.static(build.dir, {
    extensions: ["html"], // Expo's static export writes /wallet as wallet.html
    redirect: false,
    setHeaders: (res, file) => {
      // Expo puts a content hash in these names; everything else is revalidated.
      const hashed = /\.[0-9a-f]{32}\.\w+$|-[0-9a-f]{32}\.\w+$/.test(file);
      res.setHeader("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
    },
  });
  // Client-side routes: a page navigation that matched no file gets the app. A
  // fetch or a missing asset still gets a real 404.
  const fallback: RequestHandler = (req, res, next) => {
    const navigation = (req.method === "GET" || req.method === "HEAD") && req.accepts(["json", "html"]) === "html";
    if (!navigation || path.extname(req.path) !== "") return next();
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(build.index);
  };
  return [files, fallback];
}
