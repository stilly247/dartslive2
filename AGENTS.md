# AGENTS.md — Darts Live

## Architecture

- **Frontend**: React SPA built by Vite into `dist/`. Routes: `/` (match list), `/new` (setup), `/m/:id` (live scoreboard + scorer pad). SPA fallbacks for `/new` and `/m/*` are defined in `netlify.toml` — do NOT add a `/*` catch-all, it would swallow `/api/*` before it reaches the server.
- **Backend**: a single Netlify Server entry, `netlify/server/index.ts`, with `config.path = "/api/*"`. It is a plain fetch handler with a tiny manual router (no framework).
- **Database**: Netlify Database via Drizzle (`drizzle-orm@beta` / `drizzle-kit@beta` — the beta tag is required for the `drizzle-orm/netlify-db` adapter). Schema in `db/schema.ts`, migrations in `netlify/database/migrations/` (generated with `npx drizzle-kit generate --name ...`; never hand-edit or apply them).

## Key directories

- `shared/game.ts` — pure scoring engine: `computeState(config, visits)` derives everything (remaining, legs, whose turn, stats) from the ordered visit list. `resolveVisit` decides bust/checkout; `suggestCheckout` gives double-out routes. Used by the server for validation and by the client for display. Keep it dependency-free.
- `src/pages/` — page components. `Match.tsx` contains the scoreboard, scorer pad, leg log and stats table.
- `src/api.ts` — fetch wrapper; scorer tokens live in `localStorage` under `darts-live:scorer:<matchId>`.
- `src/styles.css` — all styling, CSS variables at the top. Team colours come from `.t0`–`.t3` classes setting `--tc`.

## Non-obvious decisions

- **State is derived, not stored.** Only visits are persisted (`visits` table); the match row stores config plus `status`, `winnerTeam` and a `version` counter. The server always recomputes turn order, so clients can't submit a visit for the wrong team/player.
- **Scorer auth** is a per-match random token returned at creation and sent as `x-scorer-token`. There are no user accounts. A "scorer link" (`/m/:id#scorer=TOKEN`) hands scoring to another device; the hash is stripped on load.
- **Concurrency**: clients send the `version` they last saw; mismatches return 409 and the client refetches. A unique index on `(match_id, seq)` also blocks double inserts.
- **Live updates use polling** (2.5 s for viewers, 6 s for the scorer, paused when the tab is hidden) rather than WebSockets, since server instances don't share memory and polling stays correct across instances.
- Darts used is recorded only for checkouts (1–3); every other visit counts as 3 darts for averages.
