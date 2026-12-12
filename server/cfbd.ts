const ORIGIN = "https://api.collegefootballdata.com";

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

type CacheEntry = { expires: number; value: unknown };

export type CfbdClient = {
  get<T = unknown>(path: string, params?: Record<string, string | number>): Promise<{ data: T; cached: boolean }>;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Minimal CFBD client: bearer auth, timeout, retry on 429/5xx,
 * in-flight de-duplication and a TTL cache to protect the monthly quota.
 */
export function createCfbdClient(opts: {
  apiKey: string;
  ttlMs: number;
  fetchImpl?: typeof fetch;
  retries?: number;
  timeoutMs?: number;
  backoffMs?: number;
}): CfbdClient {
  const f = opts.fetchImpl ?? fetch;
  const retries = opts.retries ?? 2;
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const backoffMs = opts.backoffMs ?? 400;
  const cache = new Map<string, CacheEntry>();
  const inflight = new Map<string, Promise<unknown>>();

  async function fetchOnce(url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await f(url, {
          headers: { Authorization: `Bearer ${opts.apiKey}`, Accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) return await res.json();
        const retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt >= retries) {
          throw new UpstreamError(`CFBD responded ${res.status}`, res.status);
        }
      } catch (err) {
        if (err instanceof UpstreamError) throw err;
        if (attempt >= retries) {
          throw new UpstreamError(err instanceof Error ? err.message : "CFBD request failed", 502);
        }
      }
      await sleep(backoffMs * 2 ** attempt);
    }
  }

  return {
    async get<T>(path: string, params: Record<string, string | number> = {}) {
      const search = new URLSearchParams();
      for (const [k, v] of Object.entries(params).sort(([a], [b]) => a.localeCompare(b))) {
        search.set(k, String(v));
      }
      const q = search.toString();
      const url = `${ORIGIN}${path}${q ? `?${q}` : ""}`;

      const hit = cache.get(url);
      if (hit && hit.expires > Date.now()) return { data: hit.value as T, cached: true };

      let pending = inflight.get(url);
      if (!pending) {
        pending = fetchOnce(url)
          .then((value) => {
            cache.set(url, { value, expires: Date.now() + opts.ttlMs });
            return value;
          })
          .finally(() => inflight.delete(url));
        inflight.set(url, pending);
      }
      return { data: (await pending) as T, cached: false };
    },
  };
}
