// Where the demo API lives. The demo only ever talks to this machine or the local network:
// web uses the origin that served it, native uses a loopback / private-LAN address.

export const DEFAULT_ANDROID_API = "http://10.0.2.2:3000";
export const DEFAULT_IOS_API = "http://localhost:3000";

/** Loopback or RFC 1918 private addresses only. Names other than localhost are refused. */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h === "[::1]") return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number) as [number, number, number, number];
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

/**
 * Normalises user input ("192.168.1.20:3000") to an origin, or null when it is not an
 * http(s) origin on a loopback/private host. Credentials, paths and queries are refused.
 * Parsed by hand: React Native's URL implementation is incomplete.
 */
export function normalizeServerUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `http://${raw}`;
  const m = /^(https?):\/\/(\[::1\]|[a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(withScheme);
  if (!m) return null;
  const [, scheme, host, port] = m;
  if (!isPrivateHost(host!)) return null;
  if (port && (Number(port) < 1 || Number(port) > 65535)) return null;
  return `${scheme!.toLowerCase()}://${host!.toLowerCase()}${port ? `:${port}` : ""}`;
}

export interface ApiBaseInput {
  platform: string;
  envUrl?: string;
  /** Native "Demo server" screen. */
  override?: string | null;
  /** Web page origin. */
  origin?: string;
}

export function resolveApiBase({ platform, envUrl, override, origin }: ApiBaseInput): string {
  if (platform === "web") {
    if (envUrl) {
      const url = normalizeServerUrl(envUrl);
      if (!url) throw new Error(`EXPO_PUBLIC_API_URL must be a loopback or private LAN address (got ${envUrl})`);
      return url;
    }
    return origin ?? "";
  }
  return (
    (override ? normalizeServerUrl(override) : null) ??
    (envUrl ? normalizeServerUrl(envUrl) : null) ??
    (platform === "android" ? DEFAULT_ANDROID_API : DEFAULT_IOS_API)
  );
}
