import { z } from "zod";

const num = z.number().nullable();

export const SourceStatus = z.enum(["ok", "error", "empty"]);

export const TeamProfileSchema = z.object({
  meta: z.object({
    team: z.string(),
    year: z.number().int(),
    generatedAt: z.string(),
    cached: z.boolean(),
    sources: z.record(z.string(), SourceStatus),
  }),
  team: z
    .object({
      id: num,
      school: z.string(),
      mascot: z.string().nullable(),
      abbreviation: z.string().nullable(),
      conference: z.string().nullable(),
      classification: z.string().nullable(),
      colors: z.array(z.string()),
      logo: z.string().nullable(),
      venue: z.object({ name: z.string().nullable(), city: z.string().nullable(), state: z.string().nullable() }),
    })
    .nullable(),
  record: z
    .object({
      overall: z.object({ wins: num, losses: num, ties: num }),
      conference: z.object({ wins: num, losses: num, ties: num }),
      home: z.object({ wins: num, losses: num, ties: num }),
      away: z.object({ wins: num, losses: num, ties: num }),
      expectedWins: num,
    })
    .nullable(),
  ratings: z.object({
    sp: z.object({ rating: num, ranking: num, offense: num, defense: num, specialTeams: num, sos: num }).nullable(),
    elo: num,
    fpi: z.object({ fpi: num, offense: num, defense: num, specialTeams: num }).nullable(),
    srs: z.object({ rating: num, ranking: num }).nullable(),
  }),
  efficiency: z.object({
    ppa: z.object({ offense: num, defense: num }).nullable(),
    advanced: z
      .object({
        offense: z.object({ successRate: num, explosiveness: num, ppa: num }),
        defense: z.object({ successRate: num, explosiveness: num, ppa: num }),
      })
      .nullable(),
  }),
  talent: z.object({ rating: num, rank: num }).nullable(),
  recruiting: z.object({ rank: num, points: num }).nullable(),
  rankings: z.array(z.object({ poll: z.string(), week: num, seasonType: z.string(), rank: z.number() })),
  schedule: z.array(
    z.object({
      week: num,
      date: z.string().nullable(),
      seasonType: z.string().nullable(),
      opponent: z.string(),
      homeAway: z.enum(["home", "away", "neutral"]),
      conferenceGame: z.boolean(),
      completed: z.boolean(),
      result: z.enum(["W", "L", "T"]).nullable(),
      score: z.object({ team: num, opponent: num }),
    }),
  ),
});

export type TeamProfile = z.infer<typeof TeamProfileSchema>;
export type SourceStatusT = z.infer<typeof SourceStatus>;
