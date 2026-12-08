CREATE TABLE "matches" (
	"id" text PRIMARY KEY,
	"title" text NOT NULL,
	"start_score" integer DEFAULT 501 NOT NULL,
	"double_out" boolean DEFAULT true NOT NULL,
	"legs_to_win" integer DEFAULT 3 NOT NULL,
	"teams" jsonb NOT NULL,
	"scorer_token" text NOT NULL,
	"status" text DEFAULT 'live' NOT NULL,
	"winner_team" integer,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" serial PRIMARY KEY,
	"match_id" text NOT NULL,
	"seq" integer NOT NULL,
	"leg" integer NOT NULL,
	"team_idx" integer NOT NULL,
	"player_idx" integer NOT NULL,
	"score" integer NOT NULL,
	"darts" integer DEFAULT 3 NOT NULL,
	"bust" boolean DEFAULT false NOT NULL,
	"checkout" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "visits_match_seq_idx" ON "visits" ("match_id","seq");--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_match_id_matches_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE;