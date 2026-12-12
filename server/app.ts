import { timingSafeEqual, createHash } from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import type { CfbdClient } from "./cfbd.ts";
import { UpstreamError } from "./cfbd.ts";
import { buildTeamProfile, TeamNotFoundError } from "./profile.ts";
import { TeamProfileSchema } from "./types.ts";

export type AppOptions = {
  client: CfbdClient;
  apiKeys: string[];
  rateLimitPerMinute?: number;
  corsOrigins?: string[];
};

const digest = (s: string) => createHash("sha256").update(s).digest();

function keyIsValid(given: string | undefined, valid: Buffer[]): boolean {
  if (!given) return false;
  const g = digest(given);
  // Compare against every key without short-circuiting.
  return valid.map((v) => timingSafeEqual(g, v)).some(Boolean);
}

const ProfileQuery = z.object({
  year: z.coerce.number().int().min(2000).max(new Date().getFullYear() + 1),
});

export function createApp(opts: AppOptions) {
  const app = new Hono();
  const validKeys = opts.apiKeys.map(digest);
  const limit = opts.rateLimitPerMinute ?? 60;
  const hits = new Map<string, { count: number; reset: number }>();

  app.get("/health", (c) => c.json({ status: "ok" }));

  // Registered before auth so browser preflights (which carry no key) succeed.
  if (opts.corsOrigins?.length) {
    app.use(
      "/api/*",
      cors({ origin: opts.corsOrigins, allowHeaders: ["X-API-Key"], allowMethods: ["GET", "OPTIONS"], maxAge: 600 }),
    );
  }

  app.use("/api/*", async (c, next) => {
    if (c.req.method === "OPTIONS") return next();
    const key = c.req.header("x-api-key");
    if (!keyIsValid(key, validKeys)) {
      return c.json({ error: "unauthorized", message: "Missing or invalid X-API-Key" }, 401);
    }
    const id = digest(key!).toString("hex");
    const now = Date.now();
    const slot = hits.get(id);
    if (!slot || slot.reset <= now) hits.set(id, { count: 1, reset: now + 60_000 });
    else if (++slot.count > limit) {
      c.header("Retry-After", String(Math.ceil((slot.reset - now) / 1000)));
      return c.json({ error: "rate_limited" }, 429);
    }
    await next();
  });

  app.get("/api/v1/teams/:team/profile", async (c) => {
    const parsed = ProfileQuery.safeParse({ year: c.req.query("year") });
    if (!parsed.success) {
      return c.json({ error: "bad_request", message: "year is required (e.g. ?year=2025)", issues: parsed.error.issues }, 400);
    }
    try {
      const profile = await buildTeamProfile(opts.client, c.req.param("team"), parsed.data.year);
      return c.json(profile);
    } catch (err) {
      if (err instanceof TeamNotFoundError) {
        return c.json({ error: "team_not_found", team: err.team, suggestions: err.suggestions }, 404);
      }
      if (err instanceof UpstreamError) {
        return c.json({ error: "upstream_error", message: err.message }, 502);
      }
      throw err;
    }
  });

  app.get("/api/v1/openapi.json", (c) =>
    c.json({
      openapi: "3.1.0",
      info: { title: "CFBD aggregation API", version: "1.0.0" },
      components: { securitySchemes: { apiKey: { type: "apiKey", in: "header", name: "X-API-Key" } } },
      security: [{ apiKey: [] }],
      paths: {
        "/api/v1/teams/{team}/profile": {
          get: {
            summary: "Aggregated team profile for one season",
            parameters: [
              { name: "team", in: "path", required: true, schema: { type: "string" } },
              { name: "year", in: "query", required: true, schema: { type: "integer" } },
            ],
            responses: {
              "200": {
                description: "Team profile",
                content: { "application/json": { schema: z.toJSONSchema(TeamProfileSchema) } },
              },
              "400": { description: "Invalid query" },
              "401": { description: "Missing or invalid API key" },
              "404": { description: "Team not found (includes suggestions)" },
              "429": { description: "Rate limited" },
              "502": { description: "CFBD upstream failure" },
            },
          },
        },
      },
    }),
  );

  app.notFound((c) => c.json({ error: "not_found" }, 404));
  app.onError((err, c) => {
    console.error(err);
    return c.json({ error: "internal_error" }, 500);
  });

  return app;
}
