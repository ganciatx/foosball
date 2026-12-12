import type { CfbdClient } from "./cfbd.ts";
import type { SourceStatusT, TeamProfile } from "./types.ts";

// CFBD payloads are loosely typed on purpose: every field is read defensively
// so a schema drift upstream degrades to null instead of a 500.
type Obj = Record<string, any>;

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : []);
const same = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

export class TeamNotFoundError extends Error {
  constructor(
    readonly team: string,
    readonly suggestions: string[],
  ) {
    super(`Team not found: ${team}`);
  }
}

const record = (r: Obj | undefined) => ({ wins: num(r?.wins), losses: num(r?.losses), ties: num(r?.ties) });

export async function buildTeamProfile(client: CfbdClient, teamInput: string, year: number): Promise<TeamProfile> {
  // Resolve the canonical CFBD school name first (also handles case differences).
  const teams = arr((await client.get("/teams", { year })).data);
  const teamRow = teams.find((t) => same(t.school, teamInput));
  if (!teamRow) {
    const needle = teamInput.toLowerCase();
    const suggestions = teams
      .map((t) => String(t.school))
      .filter((s) => s.toLowerCase().includes(needle) || needle.includes(s.toLowerCase()))
      .slice(0, 10);
    throw new TeamNotFoundError(teamInput, suggestions);
  }
  const school = String(teamRow.school);
  const q = { year, team: school };

  const calls = {
    records: client.get("/records", q),
    games: client.get("/games", { ...q, seasonType: "both" }),
    sp: client.get("/ratings/sp", q),
    elo: client.get("/ratings/elo", q),
    fpi: client.get("/ratings/fpi", q),
    srs: client.get("/ratings/srs", q),
    advanced: client.get("/stats/season/advanced", q),
    ppa: client.get("/ppa/teams", q),
    talent: client.get("/talent", { year }),
    recruiting: client.get("/recruiting/teams", q),
    rankings: client.get("/rankings", { year, seasonType: "both" }),
  } as const;

  const names = Object.keys(calls) as (keyof typeof calls)[];
  const settled = await Promise.allSettled(names.map((n) => calls[n]));
  const sources: Record<string, SourceStatusT> = { teams: "ok" };
  const data: Record<string, Obj[]> = {};
  let allCached = true;
  names.forEach((n, i) => {
    const s = settled[i];
    if (s.status === "fulfilled") {
      data[n] = arr(s.value.data);
      sources[n] = data[n].length > 0 ? "ok" : "empty";
      allCached &&= s.value.cached;
    } else {
      data[n] = [];
      sources[n] = "error";
      allCached = false;
    }
  });
  const mine = (rows: Obj[]) => rows.filter((r) => same(r.team ?? r.school, school));

  // --- record
  const rec = mine(data.records)[0];
  const recordOut = rec
    ? {
        overall: record(rec.total),
        conference: record(rec.conferenceGames),
        home: record(rec.homeGames),
        away: record(rec.awayGames),
        expectedWins: num(rec.expectedWins),
      }
    : null;

  // --- ratings
  const sp = mine(data.sp)[0];
  const fpi = mine(data.fpi)[0];
  const srs = mine(data.srs)[0];
  const elo = mine(data.elo)[0];

  // --- efficiency
  const ppa = mine(data.ppa)[0];
  const adv = mine(data.advanced)[0];
  const advSide = (s: Obj | undefined) => ({
    successRate: num(s?.successRate),
    explosiveness: num(s?.explosiveness),
    ppa: num(s?.ppa),
  });

  // --- talent (list is league-wide, so derive the rank)
  const talentSorted = [...data.talent]
    .filter((t) => num(Number(t.talent)) !== null)
    .sort((a, b) => Number(b.talent) - Number(a.talent));
  const talentIdx = talentSorted.findIndex((t) => same(t.team, school));

  // --- recruiting
  const rcr = mine(data.recruiting)[0];

  // --- rankings: every weekly poll appearance
  const rankings: TeamProfile["rankings"] = [];
  for (const week of data.rankings) {
    for (const poll of arr(week.polls)) {
      const hit = arr(poll.ranks).find((r) => same(r.school, school));
      if (hit && num(hit.rank) !== null) {
        rankings.push({
          poll: String(poll.poll),
          week: num(week.week),
          seasonType: String(week.seasonType ?? "regular"),
          rank: hit.rank,
        });
      }
    }
  }

  // --- schedule
  const schedule = data.games
    .map((g) => {
      const isHome = same(g.homeTeam, school);
      const own = num(isHome ? g.homePoints : g.awayPoints);
      const opp = num(isHome ? g.awayPoints : g.homePoints);
      const completed = Boolean(g.completed);
      const result: "W" | "L" | "T" | null =
        completed && own !== null && opp !== null ? (own > opp ? "W" : own < opp ? "L" : "T") : null;
      return {
        week: num(g.week),
        date: str(g.startDate),
        seasonType: str(g.seasonType),
        opponent: String(isHome ? g.awayTeam : g.homeTeam),
        homeAway: (g.neutralSite ? "neutral" : isHome ? "home" : "away") as "home" | "away" | "neutral",
        conferenceGame: Boolean(g.conferenceGame),
        completed,
        result,
        score: { team: own, opponent: opp },
      };
    })
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

  return {
    meta: { team: school, year, generatedAt: new Date().toISOString(), cached: allCached, sources },
    team: {
      id: num(teamRow.id),
      school,
      mascot: str(teamRow.mascot),
      abbreviation: str(teamRow.abbreviation),
      conference: str(teamRow.conference),
      classification: str(teamRow.classification),
      colors: [str(teamRow.color), str(teamRow.alternateColor)].filter((c): c is string => c !== null),
      logo: str(arr(teamRow.logos)[0]),
      venue: {
        name: str(teamRow.location?.name),
        city: str(teamRow.location?.city),
        state: str(teamRow.location?.state),
      },
    },
    record: recordOut,
    ratings: {
      sp: sp
        ? {
            rating: num(sp.rating),
            ranking: num(sp.ranking),
            offense: num(sp.offense?.rating),
            defense: num(sp.defense?.rating),
            specialTeams: num(sp.specialTeams?.rating),
            sos: num(sp.sos),
          }
        : null,
      elo: num(elo?.elo),
      fpi: fpi
        ? {
            fpi: num(fpi.fpi),
            offense: num(fpi.efficiencies?.offense),
            defense: num(fpi.efficiencies?.defense),
            specialTeams: num(fpi.efficiencies?.specialTeams),
          }
        : null,
      srs: srs ? { rating: num(srs.rating), ranking: num(srs.ranking) } : null,
    },
    efficiency: {
      ppa: ppa ? { offense: num(ppa.offense?.overall), defense: num(ppa.defense?.overall) } : null,
      advanced: adv ? { offense: advSide(adv.offense), defense: advSide(adv.defense) } : null,
    },
    talent: talentIdx >= 0 ? { rating: num(Number(talentSorted[talentIdx].talent)), rank: talentIdx + 1 } : null,
    recruiting: rcr ? { rank: num(rcr.rank), points: num(rcr.points) } : null,
    rankings,
    schedule,
  };
}
