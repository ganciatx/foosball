import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { createCfbdClient } from "./cfbd.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
const app = createApp({
  client: createCfbdClient({ apiKey: config.cfbdApiKey, ttlMs: config.cacheTtlMs }),
  apiKeys: config.apiKeys,
  rateLimitPerMinute: config.rateLimitPerMinute,
  corsOrigins: config.corsOrigins,
});

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`CFBD aggregation API listening on :${info.port}`);
});
