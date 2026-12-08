// Pure darts scoring engine shared by the API (validation) and the UI (display).
// A match is fully derived from its config plus the ordered list of visits.

export type Team = { name: string; players: string[] };

export type MatchConfig = {
  startScore: number;
  doubleOut: boolean;
  legsToWin: number;
  teams: Team[];
};

export type Visit = {
  seq: number;
  leg: number;
  teamIdx: number;
  playerIdx: number;
  score: number;
  darts: number;
  bust: boolean;
  checkout: boolean;
};

export type PlayerStats = {
  name: string;
  teamIdx: number;
  playerIdx: number;
  points: number;
  darts: number;
  average: number;
  first9Avg: number;
  tons: number;
  ton40s: number;
  max180s: number;
  highestCheckout: number;
  checkouts: number;
  bestVisit: number;
};

export type MatchState = {
  leg: number; // 1-based current leg
  remaining: number[]; // per team, current leg
  legsWon: number[];
  turnTeam: number;
  turnPlayer: number[]; // next player index per team
  legStarter: number;
  finished: boolean;
  winner: number | null;
  legVisits: Visit[]; // visits in the current leg
  lastVisit: Visit | null;
  stats: PlayerStats[];
  legWinners: number[]; // winning team per completed leg
};

// Scores that cannot be hit with three darts.
const IMPOSSIBLE_VISITS = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
// Numbers that cannot be checked out on a double with three darts.
const BOGEY_FINISHES = new Set([159, 162, 163, 165, 166, 168, 169]);

export function isValidVisitScore(score: number): boolean {
  return Number.isInteger(score) && score >= 0 && score <= 180 && !IMPOSSIBLE_VISITS.has(score);
}

export function canCheckout(remaining: number, doubleOut: boolean): boolean {
  if (doubleOut) return remaining >= 2 && remaining <= 170 && !BOGEY_FINISHES.has(remaining);
  return remaining >= 1 && remaining <= 180 && !IMPOSSIBLE_VISITS.has(remaining);
}

/** Determine what a visit of `score` does from `remaining`. */
export function resolveVisit(remaining: number, score: number, doubleOut: boolean): { bust: boolean; checkout: boolean } {
  const after = remaining - score;
  if (after < 0) return { bust: true, checkout: false };
  if (after === 0) {
    return canCheckout(remaining, doubleOut) ? { bust: false, checkout: true } : { bust: true, checkout: false };
  }
  if (doubleOut && after === 1) return { bust: true, checkout: false };
  return { bust: false, checkout: false };
}

export function computeState(config: MatchConfig, visits: Visit[]): MatchState {
  const teamCount = config.teams.length;
  const remaining = config.teams.map(() => config.startScore);
  const legsWon = config.teams.map(() => 0);
  const turnPlayer = config.teams.map(() => 0);
  const legWinners: number[] = [];
  let leg = 1;
  let legStarter = 0;
  let turnTeam = 0;
  let legVisits: Visit[] = [];
  let winner: number | null = null;

  const statMap = new Map<string, PlayerStats & { first9Points: number; first9Darts: number }>();
  config.teams.forEach((t, ti) =>
    t.players.forEach((name, pi) =>
      statMap.set(`${ti}:${pi}`, {
        name, teamIdx: ti, playerIdx: pi, points: 0, darts: 0, average: 0, first9Avg: 0,
        tons: 0, ton40s: 0, max180s: 0, highestCheckout: 0, checkouts: 0, bestVisit: 0,
        first9Points: 0, first9Darts: 0,
      }),
    ),
  );
  const legDartsByPlayer = new Map<string, number>();

  for (const v of visits) {
    legVisits.push(v);
    const s = statMap.get(`${v.teamIdx}:${v.playerIdx}`);
    const scored = v.bust ? 0 : v.score;
    if (s) {
      const key = `${v.teamIdx}:${v.playerIdx}`;
      const prevLegDarts = legDartsByPlayer.get(key) ?? 0;
      s.points += scored;
      s.darts += v.darts;
      if (prevLegDarts < 9) {
        s.first9Points += scored;
        s.first9Darts += v.darts;
      }
      legDartsByPlayer.set(key, prevLegDarts + v.darts);
      if (scored >= 100 && scored < 140) s.tons++;
      if (scored >= 140 && scored < 180) s.ton40s++;
      if (scored === 180) s.max180s++;
      if (scored > s.bestVisit) s.bestVisit = scored;
      if (v.checkout) {
        s.checkouts++;
        if (v.score > s.highestCheckout) s.highestCheckout = v.score;
      }
    }
    if (!v.bust) remaining[v.teamIdx] -= v.score;
    turnPlayer[v.teamIdx] = (v.playerIdx + 1) % config.teams[v.teamIdx].players.length;

    if (v.checkout) {
      legsWon[v.teamIdx]++;
      legWinners.push(v.teamIdx);
      if (legsWon[v.teamIdx] >= config.legsToWin) {
        winner = v.teamIdx;
        turnTeam = v.teamIdx;
        break;
      }
      leg++;
      legStarter = (legStarter + 1) % teamCount;
      turnTeam = legStarter;
      for (let i = 0; i < teamCount; i++) remaining[i] = config.startScore;
      legVisits = [];
      legDartsByPlayer.clear();
    } else {
      turnTeam = (v.teamIdx + 1) % teamCount;
    }
  }

  const stats = [...statMap.values()].map(({ first9Points, first9Darts, ...s }) => ({
    ...s,
    average: s.darts ? (s.points / s.darts) * 3 : 0,
    first9Avg: first9Darts ? (first9Points / first9Darts) * 3 : 0,
  }));

  return {
    leg,
    remaining,
    legsWon,
    turnTeam,
    turnPlayer,
    legStarter,
    finished: winner !== null,
    winner,
    legVisits,
    lastVisit: visits.length ? visits[visits.length - 1] : null,
    stats,
    legWinners,
  };
}

/** Team-level aggregate stats. */
export function teamAverage(stats: PlayerStats[], teamIdx: number): number {
  const ps = stats.filter((s) => s.teamIdx === teamIdx);
  const darts = ps.reduce((a, s) => a + s.darts, 0);
  const pts = ps.reduce((a, s) => a + s.points, 0);
  return darts ? (pts / darts) * 3 : 0;
}

// ---------- Checkout suggestions ----------

type Dart = { label: string; value: number; double: boolean };

const DARTS: Dart[] = (() => {
  const list: Dart[] = [];
  for (let n = 20; n >= 1; n--) list.push({ label: `T${n}`, value: n * 3, double: false });
  for (let n = 20; n >= 1; n--) list.push({ label: `D${n}`, value: n * 2, double: true });
  list.push({ label: "BULL", value: 50, double: true });
  list.push({ label: "25", value: 25, double: false });
  for (let n = 20; n >= 1; n--) list.push({ label: `${n}`, value: n, double: false });
  return list;
})();

const PREFERRED_DOUBLES = ["D20", "D16", "D18", "D10", "D8", "D12", "D14", "D6", "D4", "D2", "BULL", "D19", "D17", "D15", "D13", "D11", "D9", "D7", "D5", "D3", "D1"];
const doubleRank = (label: string) => {
  const i = PREFERRED_DOUBLES.indexOf(label);
  return i === -1 ? 99 : i;
};

const checkoutCache = new Map<number, string[] | null>();

/** Suggested finishing route for `remaining` with double-out, or null. */
export function suggestCheckout(remaining: number): string[] | null {
  if (checkoutCache.has(remaining)) return checkoutCache.get(remaining)!;
  let result: string[] | null = null;
  if (canCheckout(remaining, true)) {
    const finishers = DARTS.filter((d) => d.double).sort((a, b) => doubleRank(a.label) - doubleRank(b.label));
    // one dart
    const one = finishers.find((f) => f.value === remaining);
    if (one) result = [one.label];
    // two darts
    if (!result) {
      let best: { r: string[]; rank: number } | null = null;
      for (const f of finishers) {
        const rest = remaining - f.value;
        const d = DARTS.find((x) => x.value === rest);
        if (d) {
          const rank = doubleRank(f.label) * 2 + (d.label.startsWith("T") ? 1 : 0);
          if (!best || rank < best.rank) best = { r: [d.label, f.label], rank };
        }
      }
      if (best) result = best.r;
    }
    // three darts: prefer a treble first, a single-or-treble setup, and a favourite double
    if (!result) {
      let best: { r: string[]; rank: number } | null = null;
      for (const f of finishers) {
        for (const a of DARTS) {
          const rest = remaining - f.value - a.value;
          if (rest <= 0) continue;
          for (const b of DARTS) {
            if (b.value !== rest) continue;
            const kind = (d: Dart) => (d.label.startsWith("T") ? 0 : d.double ? 2 : 1);
            const rank = doubleRank(f.label) * 10 + kind(a) * 3 + (kind(b) === 2 ? 4 : kind(b));
            if (!best || rank < best.rank) best = { r: [a.label, b.label, f.label], rank };
          }
        }
      }
      if (best) result = best.r;
    }
  }
  checkoutCache.set(remaining, result);
  return result;
}
