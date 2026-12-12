import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { createCfbdClient } from "./cfbd.ts";
import { TeamProfileSchema } from "./types.ts";

const fixtures: Record<string, unknown> = {
  "/teams": [
    {
      id: 194, school: "Ohio State", mascot: "Buckeyes", abbreviation: "OSU", conference: "Big Ten",
      classification: "fbs", color: "#ba0c2f", alternateColor: "#a7b1b7", logos: ["x.png"],
      location: { name: "Ohio Stadium", city: "Columbus", state: "OH" },
    },
    { id: 130, school: "Michigan" },
  ],
  "/records": [{ team: "Ohio State", expectedWins: 11.2, total: { wins: 12, losses: 1 }, conferenceGames: { wins: 9, losses: 0 }, homeGames: { wins: 7, losses: 0 }, awayGames: { wins: 4, losses: 1 } }],
  "/games": [
    { week: 2, startDate: "2025-09-06T16:00:00Z", seasonType: "regular", completed: true, homeTeam: "Ohio State", awayTeam: "Texas", homePoints: 14, awayPoints: 7, conferenceGame: false },
    { week: 1, startDate: "2025-08-30T16:00:00Z", seasonType: "regular", completed: true, homeTeam: "Akron", awayTeam: "Ohio State", homePoints: 3, awayPoints: 38 },
  ],
  "/ratings/sp": [{ team: "Ohio State", rating: 28.1, ranking: 1, sos: 2, offense: { rating: 40 }, defense: { rating: 12 }, specialTeams: { rating: 0.5 } }],
  "/ratings/elo": [{ team: "Ohio State", elo: 2100 }],
  "/ratings/fpi": [{ team: "Ohio State", fpi: 25, efficiencies: { offense: 70, defense: 80, specialTeams: 50 } }],
  "/ratings/srs": [{ team: "Ohio State", rating: 20, ranking: 2 }],
  "/stats/season/advanced": [{ team: "Ohio State", offense: { successRate: 0.5, explosiveness: 1.3, ppa: 0.3 }, defense: { successRate: 0.3, explosiveness: 1, ppa: -0.1 } }],
  "/ppa/teams": [{ team: "Ohio State", offense: { overall: 0.31 }, defense: { overall: -0.12 } }],
  "/talent": [{ team: "Michigan", talent: 800 }, { team: "Ohio State", talent: 950 }],
  "/recruiting/teams": [{ team: "Ohio State", rank: 2, points: 300 }],
  "/rankings": [{ week: 3, seasonType: "regular", polls: [{ poll: "AP Top 25", ranks: [{ rank: 1, school: "Ohio State" }] }] }],
};

function makeApp(opts: { failPath?: string; corsOrigins?: string[] } = {}) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (url.pathname === opts.failPath) return new Response("boom", { status: 400 });
    return Response.json(fixtures[url.pathname] ?? []);
  }) as typeof fetch;
  const client = createCfbdClient({ apiKey: "cfbd", ttlMs: 60_000, fetchImpl, retries: 0 });
  return { app: createApp({ client, apiKeys: ["good"], corsOrigins: opts.corsOrigins }), calls };
}
const json = async (r: Response) => (await r.json()) as any;
const auth = { headers: { "x-api-key": "good" } };

describe("GET /api/v1/teams/:team/profile", () => {
  it("rejects missing or wrong key", async () => {
    const { app } = makeApp();
    expect((await app.request("/api/v1/teams/Ohio%20State/profile?year=2025")).status).toBe(401);
    expect((await app.request("/api/v1/teams/Ohio%20State/profile?year=2025", { headers: { "x-api-key": "bad" } })).status).toBe(401);
  });

  it("validates year", async () => {
    const { app } = makeApp();
    expect((await app.request("/api/v1/teams/Ohio%20State/profile", auth)).status).toBe(400);
    expect((await app.request("/api/v1/teams/Ohio%20State/profile?year=abc", auth)).status).toBe(400);
  });

  it("returns a schema-valid aggregate", async () => {
    const { app } = makeApp();
    const res = await app.request("/api/v1/teams/ohio%20state/profile?year=2025", auth);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(TeamProfileSchema.safeParse(body).success).toBe(true);
    expect(body.meta.team).toBe("Ohio State");
    expect(body.record.overall).toEqual({ wins: 12, losses: 1, ties: null });
    expect(body.ratings.sp.offense).toBe(40);
    expect(body.talent).toEqual({ rating: 950, rank: 1 });
    expect(body.rankings[0]).toMatchObject({ poll: "AP Top 25", rank: 1 });
    expect(body.schedule.map((g: any) => [g.opponent, g.homeAway, g.result])).toEqual([
      ["Akron", "away", "W"],
      ["Texas", "home", "W"],
    ]);
  });

  it("404s with suggestions for unknown teams", async () => {
    const { app } = makeApp();
    const res = await app.request("/api/v1/teams/Ohio/profile?year=2025", auth);
    expect(res.status).toBe(404);
    expect((await json(res)).suggestions).toContain("Ohio State");
  });

  it("degrades to a partial response when one source fails", async () => {
    const { app } = makeApp({ failPath: "/ratings/elo" });
    const res = await app.request("/api/v1/teams/Ohio%20State/profile?year=2025", auth);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.meta.sources["elo"]).toBe("error");
    expect(body.ratings.elo).toBeNull();
    expect(body.ratings.sp.rating).toBe(28.1);
  });

  it("serves repeats from cache without new upstream calls", async () => {
    const { app, calls } = makeApp();
    await app.request("/api/v1/teams/Ohio%20State/profile?year=2025", auth);
    const before = calls.length;
    const body = await json(await app.request("/api/v1/teams/Ohio%20State/profile?year=2025", auth));
    expect(calls.length).toBe(before);
    expect(body.meta.cached).toBe(true);
  });
});

describe("CORS", () => {
  const url = "/api/v1/teams/Ohio%20State/profile?year=2025";
  it("answers preflight without a key for allowed origins", async () => {
    const { app } = makeApp({ corsOrigins: ["https://ui.example.com"] });
    const res = await app.request(url, {
      method: "OPTIONS",
      headers: { origin: "https://ui.example.com", "access-control-request-method": "GET", "access-control-request-headers": "x-api-key" },
    });
    expect(res.status).toBeLessThan(300);
    expect(res.headers.get("access-control-allow-origin")).toBe("https://ui.example.com");
    expect(res.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("x-api-key");
  });
  it("adds no CORS headers when not configured, and still requires a key", async () => {
    const { app } = makeApp();
    const res = await app.request(url, { headers: { origin: "https://evil.example.com" } });
    expect(res.status).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("misc routes", () => {
  it("health is open, openapi needs a key", async () => {
    const { app } = makeApp();
    expect((await app.request("/health")).status).toBe(200);
    expect((await app.request("/api/v1/openapi.json")).status).toBe(401);
    const spec = await json(await app.request("/api/v1/openapi.json", auth));
    expect(spec.openapi).toBe("3.1.0");
  });
});
