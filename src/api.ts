import type { Team, Visit } from "../shared/game";

export type Match = {
  id: string;
  title: string;
  startScore: number;
  doubleOut: boolean;
  legsToWin: number;
  teams: Team[];
  status: "live" | "finished";
  winnerTeam: number | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};

export type MatchSummary = Match & { legsWon: number[] };
export type MatchPayload = { match: Match; visits: Visit[] };

const TOKEN_KEY = (id: string) => `darts-live:scorer:${id}`;
export const getScorerToken = (id: string) => localStorage.getItem(TOKEN_KEY(id));
export const setScorerToken = (id: string, token: string) => localStorage.setItem(TOKEN_KEY(id), token);
export const clearScorerToken = (id: string) => localStorage.removeItem(TOKEN_KEY(id));

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}, matchId?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set("content-type", "application/json");
  const token = matchId ? getScorerToken(matchId) : null;
  if (token) headers.set("x-scorer-token", token);
  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status);
  return data as T;
}

export const api = {
  list: () => request<MatchSummary[]>("/api/matches"),
  get: (id: string) => request<MatchPayload>(`/api/matches/${id}`),
  create: (body: { title: string; startScore: number; legsToWin: number; doubleOut: boolean; teams: Team[] }) =>
    request<{ match: Match; scorerToken: string }>("/api/matches", { method: "POST", body: JSON.stringify(body) }),
  addVisit: (id: string, score: number, darts: number, version: number) =>
    request<MatchPayload>(`/api/matches/${id}/visits`, { method: "POST", body: JSON.stringify({ score, darts, version }) }, id),
  undo: (id: string) => request<MatchPayload>(`/api/matches/${id}/visits/last`, { method: "DELETE" }, id),
  remove: (id: string) => request<{ ok: true }>(`/api/matches/${id}`, { method: "DELETE" }, id),
  verifyScorer: (id: string) => request<{ scorer: boolean }>(`/api/matches/${id}/scorer`, {}, id),
};
