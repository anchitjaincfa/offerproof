import { SEC_RATE_LIMIT, TokenBucket } from "./rateLimit";

/** Thrown whenever SOURCE_NETWORK=deny and something tries to reach the wire. */
export class SourceNetworkDeniedError extends Error {
  readonly url: string;
  constructor(url: string) {
    super(`SOURCE_NETWORK=deny: refused outbound request to ${url}`);
    this.name = "SourceNetworkDeniedError";
    this.url = url;
  }
}

export class SecUserAgentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecUserAgentError";
  }
}

export class SecHttpError extends Error {
  readonly status: number;
  readonly url: string;
  constructor(url: string, status: number, body: string) {
    super(`SEC request failed ${status} for ${url}: ${body.slice(0, 200)}`);
    this.name = "SecHttpError";
    this.status = status;
    this.url = url;
  }
}

export const DEFAULT_SEC_USER_AGENT =
  "Offerproof/0.1 (job-offer evidence review; contact: evidence@offerproof.app)";

/**
 * The SEC requires a descriptive User-Agent identifying the application and a
 * contact. A default browser UA gets the whole deployment IP-blocked, so this
 * is enforced rather than hoped for.
 */
export function assertDescriptiveUserAgent(ua: string): void {
  if (!ua || ua.trim().length < 12) {
    throw new SecUserAgentError("SEC User-Agent must be a descriptive string identifying the app");
  }
  const hasContact = /[\w.+-]+@[\w-]+\.[\w.]+/.test(ua) || /https?:\/\//i.test(ua);
  if (!hasContact) {
    throw new SecUserAgentError("SEC User-Agent must include a contact email or URL");
  }
}

export function resolveSecUserAgent(): string {
  return process.env.SEC_USER_AGENT?.trim() || DEFAULT_SEC_USER_AGENT;
}

/** Read at CALL time, never at import time, so tests can flip it per case. */
export function isNetworkDenied(): boolean {
  return process.env.SOURCE_NETWORK === "deny";
}

const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "www.sec.gov",
  "data.sec.gov",
  "efts.sec.gov",
]);

export function assertAllowedHost(url: string): void {
  const host = new URL(url).host;
  if (!ALLOWED_HOSTS.has(host)) {
    throw new Error(`edgar http: host not allowed: ${host}`);
  }
}

export interface HttpResponse {
  readonly url: string;
  readonly status: number;
  readonly body: string;
}

export interface SecHttpClient {
  get(url: string): Promise<HttpResponse>;
  requestCount(): number;
}

export interface SecHttpClientOptions {
  readonly fetchImpl?: typeof fetch;
  readonly userAgent?: string;
  readonly bucket?: TokenBucket;
}

export function createSecHttpClient(options: SecHttpClientOptions = {}): SecHttpClient {
  const userAgent = options.userAgent ?? resolveSecUserAgent();
  assertDescriptiveUserAgent(userAgent);
  const bucket = options.bucket ?? new TokenBucket(SEC_RATE_LIMIT);
  let count = 0;

  return {
    requestCount: () => count,
    async get(url: string): Promise<HttpResponse> {
      // Denial is checked BEFORE the host check, the limiter, and the fetch, so
      // no code path can leak a request while a config error is being reported.
      if (isNetworkDenied()) throw new SourceNetworkDeniedError(url);
      assertAllowedHost(url);
      await bucket.acquire();
      const doFetch = options.fetchImpl ?? globalThis.fetch;
      if (typeof doFetch !== "function") throw new Error("edgar http: no fetch implementation available");
      count += 1;
      const res = await doFetch(url, {
        headers: {
          "User-Agent": userAgent,
          "Accept-Encoding": "gzip, deflate",
          Accept: "application/json, text/html;q=0.9, */*;q=0.5",
        },
      });
      const body = await res.text();
      if (!res.ok) throw new SecHttpError(url, res.status, body);
      return { url, status: res.status, body };
    },
  };
}
