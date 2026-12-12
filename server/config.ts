export type Config = {
  cfbdApiKey: string;
  apiKeys: string[];
  port: number;
  cacheTtlMs: number;
  rateLimitPerMinute: number;
  /** Browser origins allowed to call the API (for the static UI). Empty = no CORS headers. */
  corsOrigins: string[];
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cfbdApiKey = env.CFBD_API_KEY?.trim();
  if (!cfbdApiKey) {
    throw new Error("CFBD_API_KEY is required (see .env.example)");
  }
  const apiKeys = (env.API_KEYS ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  if (apiKeys.length === 0) {
    throw new Error("API_KEYS is required: comma-separated consumer keys");
  }
  return {
    cfbdApiKey,
    apiKeys,
    port: Number(env.PORT ?? 8787),
    cacheTtlMs: Number(env.CACHE_TTL_SECONDS ?? 900) * 1000,
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 60),
    corsOrigins: (env.CORS_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  };
}
