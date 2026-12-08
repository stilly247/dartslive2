# Darts Live

Darts Live is a team darts scoring app. One device at the oche enters each visit; everyone else opens a share link and watches the scoreboard update live.

## Features

- **Team matches** — 2 to 4 teams, 1 to 8 players each. Teams alternate visits and players rotate within each team; the starting team alternates every leg.
- **301 / 501 / 701**, first to _N_ legs, double-out or straight-out.
- **Rule-aware scoring** — impossible scores are rejected, busts are detected (including leaving 1 or finishing on a bogey number with double-out), and checkouts ask how many darts were used.
- **Checkout hints** for the team to throw, plus quick buttons for common scores and keyboard entry.
- **Live scoreboard** for viewers, refreshed automatically.
- **Stats** — three-dart and first-nine averages, 100+/140+/180 counts, highest checkout and legs won per player.
- **Undo** the last visit, hand scoring to another device with a private scorer link, or delete a match.

## Tech

- React 19 + Vite + React Router (static SPA in `dist/`)
- [Netlify Server](https://docs.netlify.com) handling `/api/*` (`netlify/server/index.ts`)
- Netlify Database (managed Postgres) via Drizzle ORM (`db/`)
- Shared, pure scoring engine in `shared/game.ts` used by both the API and the UI

## Running locally

Requires Node.js 24+ and the Netlify CLI.

```bash
npm install
netlify dev --port 8889
```

Then open http://localhost:8889.

After changing `db/schema.ts`, generate a migration:

```bash
npx drizzle-kit generate --name <describe_change>
```

Migrations in `netlify/database/migrations/` are applied automatically on deploy.
