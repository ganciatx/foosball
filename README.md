# CFBD API Explorer

Local GUI for inspecting [College Football Data](https://api.collegefootballdata.com) responses.

The browser never sees the API key. Vite proxies `GET /cfbd/*` to `https://api.collegefootballdata.com` and attaches `Authorization: Bearer` from `.env`.

## Run

```bash
cp .env.example .env   # then paste CFBD_API_KEY
npm install
npm run dev
```

Open http://localhost:5173

- Filter endpoints in the left rail
- Edit query params, or use **Load sample**
- **Send** or Cmd/Ctrl+Enter
- Inspect the tree, expand records, or copy raw JSON
- **Aggregates → `/api/v1/teams/{team}/profile`** runs the aggregation API below from the same UI (see "Using it from the UI")

Start with `/info` to confirm the key and remaining quota, then `/ratings/core?year=2026` or `/games?year=2026&week=4&classification=fbs`.

## Aggregation API

A standalone server (`server/`) that calls several CFBD endpoints, organizes the results and returns one JSON document for other systems to consume. The CFBD key stays server-side; consumers authenticate with their own `X-API-Key`.

```bash
cp .env.example .env     # set CFBD_API_KEY and API_KEYS
npm run dev:api          # http://localhost:8787
npm test
```

### Using it from the UI

- **Local dev:** `npm run dev` is all you need. The dev server hosts the API in-process at `/profile-api/*` and attaches the consumer key itself (the first entry of `API_KEYS`, or a throwaway key if unset), so the browser never sees a key. Pick **Aggregates** in the sidebar, enter a team and year, and press Send. Tree view, raw JSON, copy and CSV/JSON export all work as for any other endpoint.
- **Deployed (GitHub Pages):** the static site cannot host the API. Run `npm run start:api` somewhere reachable, set `CORS_ORIGINS` to the UI's origin (e.g. `https://<user>.github.io`), then paste the API URL and a consumer key into the fields shown for Aggregates. Both are stored only in that browser.

### Routes

| Route | Auth | Description |
| --- | --- | --- |
| `GET /health` | none | liveness |
| `GET /api/v1/teams/:team/profile?year=2025` | `X-API-Key` | team profile: record, SP+/Elo/FPI/SRS, PPA and advanced stats, talent, recruiting, poll history, schedule/results |
| `GET /api/v1/openapi.json` | `X-API-Key` | OpenAPI 3.1 spec generated from the response schema |

```bash
curl -H "X-API-Key: $KEY" "http://localhost:8787/api/v1/teams/Ohio%20State/profile?year=2025"
```

- If one upstream call fails, that section is `null` and `meta.sources.<name>` is `"error"`; the response is still 200.
- Unknown team: 404 with `suggestions`. Missing/invalid `year`: 400. Bad key: 401. Over limit: 429. CFBD down: 502.
- Upstream responses are cached in memory for `CACHE_TTL_SECONDS` (default 900) and de-duplicated, to protect the CFBD quota.
- Response contract lives in `server/types.ts` (zod).
