import { pgTable, serial, text, timestamp, integer, boolean, jsonb, uniqueIndex } from "drizzle-orm/pg-core";

export type TeamConfig = { name: string; players: string[] };

export const matches = pgTable("matches", {
  id: text().primaryKey(),
  title: text().notNull(),
  startScore: integer("start_score").notNull().default(501),
  doubleOut: boolean("double_out").notNull().default(true),
  legsToWin: integer("legs_to_win").notNull().default(3),
  teams: jsonb().$type<TeamConfig[]>().notNull(),
  scorerToken: text("scorer_token").notNull(),
  status: text().notNull().default("live"),
  winnerTeam: integer("winner_team"),
  version: integer().notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const visits = pgTable(
  "visits",
  {
    id: serial().primaryKey(),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    seq: integer().notNull(),
    leg: integer().notNull(),
    teamIdx: integer("team_idx").notNull(),
    playerIdx: integer("player_idx").notNull(),
    score: integer().notNull(),
    darts: integer().notNull().default(3),
    bust: boolean().notNull().default(false),
    checkout: boolean().notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("visits_match_seq_idx").on(t.matchId, t.seq)],
);
