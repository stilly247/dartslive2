import type { Config } from "@netlify/server";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { matches, visits } from "../../db/schema.js";
import { computeState, isValidVisitScore, resolveVisit, type MatchConfig, type Visit } from "../../shared/game.js";

export const config: Config = { path: "/api/*" };

type MatchRow = typeof matches.$inferSelect;

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
const error = (message: string, status = 400) => json({ error: message }, status);

const newId = (bytes: number) => randomBytes(bytes).toString("base64url");

function tokenMatches(match: MatchRow, req: Request): boolean {
  const given = req.headers.get("x-scorer-token") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(match.scorerToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

function toConfig(m: MatchRow): MatchConfig {
  return { startScore: m.startScore, doubleOut: m.doubleOut, legsToWin: m.legsToWin, teams: m.teams };
}

function publicMatch(m: MatchRow) {
  const { scorerToken: _omit, ...rest } = m;
  return rest;
}

async function loadVisits(matchId: string): Promise<Visit[]> {
  const rows = await db.select().from(visits).where(eq(visits.matchId, matchId)).orderBy(asc(visits.seq));
  return rows.map((r) => ({
    seq: r.seq, leg: r.leg, teamIdx: r.teamIdx, playerIdx: r.playerIdx,
    score: r.score, darts: r.darts, bust: r.bust, checkout: r.checkout,
  }));
}

async function getMatch(id: string) {
  const [m] = await db.select().from(matches).where(eq(matches.id, id)).limit(1);
  return m ?? null;
}

const cleanName = (v: unknown, max = 40) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// ---------- Handlers ----------

async function listMatches() {
  const rows = await db.select().from(matches).orderBy(desc(matches.updatedAt)).limit(30);
  const ids = rows.map((r) => r.id);
  const legRows = ids.length
    ? await db
        .select({ matchId: visits.matchId, teamIdx: visits.teamIdx, legs: sql<number>`count(*)::int` })
        .from(visits)
        .where(and(inArray(visits.matchId, ids), eq(visits.checkout, true)))
        .groupBy(visits.matchId, visits.teamIdx)
    : [];
  return json(
    rows.map((m) => {
      const legsWon = m.teams.map((_, ti) => legRows.find((l) => l.matchId === m.id && l.teamIdx === ti)?.legs ?? 0);
      return { ...publicMatch(m), legsWon };
    }),
  );
}

async function createMatch(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return error("Invalid JSON body");

  const startScore = Number(body.startScore);
  if (![301, 501, 701].includes(startScore)) return error("Start score must be 301, 501 or 701");
  const legsToWin = Number(body.legsToWin);
  if (!Number.isInteger(legsToWin) || legsToWin < 1 || legsToWin > 11) return error("Legs to win must be between 1 and 11");
  const doubleOut = body.doubleOut !== false;

  if (!Array.isArray(body.teams) || body.teams.length < 2 || body.teams.length > 4) return error("Add between 2 and 4 teams");
  const teams = body.teams.map((t: any, i: number) => {
    const players = Array.isArray(t?.players) ? t.players.map((p: unknown) => cleanName(p, 30)).filter(Boolean) : [];
    return { name: cleanName(t?.name) || `Team ${i + 1}`, players };
  });
  if (teams.some((t) => t.players.length < 1 || t.players.length > 8)) return error("Each team needs 1 to 8 players");

  const title = cleanName(body.title, 80) || teams.map((t) => t.name).join(" vs ");
  const id = newId(6);
  const scorerToken = newId(24);
  const [m] = await db
    .insert(matches)
    .values({ id, title, startScore, legsToWin, doubleOut, teams, scorerToken })
    .returning();
  return json({ match: publicMatch(m), scorerToken }, 201);
}

async function showMatch(id: string) {
  const m = await getMatch(id);
  if (!m) return error("Match not found", 404);
  return json({ match: publicMatch(m), visits: await loadVisits(id) });
}

async function addVisit(id: string, req: Request) {
  const m = await getMatch(id);
  if (!m) return error("Match not found", 404);
  if (!tokenMatches(m, req)) return error("Only the scorer can enter scores", 403);
  if (m.status === "finished") return error("This match is already finished", 409);

  const body = (await req.json().catch(() => null)) as { score?: unknown; darts?: unknown; version?: unknown } | null;
  const score = Number(body?.score);
  if (!isValidVisitScore(score)) return error(`${body?.score} isn't a possible three-dart score`);
  if (typeof body?.version === "number" && body.version !== m.version) {
    return error("The match was updated from another device — refreshing", 409);
  }

  const cfg = toConfig(m);
  const existing = await loadVisits(id);
  const state = computeState(cfg, existing);
  const teamIdx = state.turnTeam;
  const playerIdx = state.turnPlayer[teamIdx];
  const outcome = resolveVisit(state.remaining[teamIdx], score, cfg.doubleOut);
  let darts = 3;
  if (outcome.checkout) {
    const d = Number(body?.darts);
    darts = [1, 2, 3].includes(d) ? d : 3;
  }

  const visit: Visit = {
    seq: existing.length + 1, leg: state.leg, teamIdx, playerIdx, score, darts,
    bust: outcome.bust, checkout: outcome.checkout,
  };
  const next = computeState(cfg, [...existing, visit]);

  try {
    await db.insert(visits).values({ matchId: id, ...visit });
  } catch {
    return error("The match was updated from another device — refreshing", 409);
  }
  const [updated] = await db
    .update(matches)
    .set({
      version: sql`${matches.version} + 1`,
      updatedAt: new Date(),
      status: next.finished ? "finished" : "live",
      winnerTeam: next.winner,
    })
    .where(eq(matches.id, id))
    .returning();
  return json({ match: publicMatch(updated), visits: [...existing, visit] }, 201);
}

async function undoVisit(id: string, req: Request) {
  const m = await getMatch(id);
  if (!m) return error("Match not found", 404);
  if (!tokenMatches(m, req)) return error("Only the scorer can undo", 403);

  const [last] = await db.select().from(visits).where(eq(visits.matchId, id)).orderBy(desc(visits.seq)).limit(1);
  if (!last) return error("Nothing to undo", 409);
  await db.delete(visits).where(eq(visits.id, last.id));
  const remaining = await loadVisits(id);
  const state = computeState(toConfig(m), remaining);
  const [updated] = await db
    .update(matches)
    .set({
      version: sql`${matches.version} + 1`,
      updatedAt: new Date(),
      status: state.finished ? "finished" : "live",
      winnerTeam: state.winner,
    })
    .where(eq(matches.id, id))
    .returning();
  return json({ match: publicMatch(updated), visits: remaining });
}

async function deleteMatch(id: string, req: Request) {
  const m = await getMatch(id);
  if (!m) return error("Match not found", 404);
  if (!tokenMatches(m, req)) return error("Only the scorer can delete this match", 403);
  await db.delete(matches).where(eq(matches.id, id));
  return json({ ok: true });
}

async function verifyScorer(id: string, req: Request) {
  const m = await getMatch(id);
  if (!m) return error("Match not found", 404);
  return json({ scorer: tokenMatches(m, req) });
}

// ---------- Router ----------

export default async (req: Request) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean);
  const method = req.method;

  try {
    if (parts[0] !== "matches") return error("Not found", 404);
    if (parts.length === 1) {
      if (method === "GET") return await listMatches();
      if (method === "POST") return await createMatch(req);
    }
    const id = parts[1];
    if (parts.length === 2) {
      if (method === "GET") return await showMatch(id);
      if (method === "DELETE") return await deleteMatch(id, req);
    }
    if (parts.length === 3 && parts[2] === "visits" && method === "POST") return await addVisit(id, req);
    if (parts.length === 3 && parts[2] === "scorer" && method === "GET") return await verifyScorer(id, req);
    if (parts.length === 4 && parts[2] === "visits" && parts[3] === "last" && method === "DELETE") return await undoVisit(id, req);
    return error("Not found", 404);
  } catch (err) {
    console.error(err);
    return error("Something went wrong on the server", 500);
  }
};
