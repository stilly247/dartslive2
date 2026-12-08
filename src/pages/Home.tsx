import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, getScorerToken, type MatchSummary } from "../api";
import { Dartboard } from "../components/Dartboard";

function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

export function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .list()
        .then((m) => alive && (setMatches(m), setErr(null)))
        .catch((e) => alive && setErr(e.message));
    load();
    const t = setInterval(load, 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const live = matches?.filter((m) => m.status === "live") ?? [];
  const done = matches?.filter((m) => m.status === "finished") ?? [];

  return (
    <div className="home">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow rise" style={{ "--d": "0ms" } as React.CSSProperties}>
            Team darts scoring · 301 · 501 · 701
          </p>
          <h1 className="rise" style={{ "--d": "80ms" } as React.CSSProperties}>
            Every visit.
            <br />
            <span className="red">Every team.</span>
            <br />
            Live.
          </h1>
          <p className="lede rise" style={{ "--d": "160ms" } as React.CSSProperties}>
            Score your league night or pub match from one phone at the oche, and send everyone else a link to follow the
            scoreboard as it happens: remaining scores, legs, checkout routes and player averages.
          </p>
          <div className="hero-actions rise" style={{ "--d": "240ms" } as React.CSSProperties}>
            <Link to="/new" className="btn btn-red btn-lg">
              Start a match
            </Link>
            <a href="#matches" className="btn btn-ghost btn-lg">
              Watch live
            </a>
          </div>
        </div>
        <div className="hero-board">
          <Dartboard className="board-spin" />
          <div className="hero-ticker">
            <span>T20</span>
            <span>T20</span>
            <span className="hot">T20</span>
            <strong>180</strong>
          </div>
        </div>
      </section>

      <section id="matches" className="match-section">
        <div className="section-head">
          <h2>
            <span className="live-dot" /> On the oche
          </h2>
          <span className="muted">{live.length} live</span>
        </div>

        {err && <p className="notice notice-error">Couldn't load matches: {err}</p>}
        {!matches && !err && (
          <div className="match-grid">
            {[0, 1, 2].map((i) => (
              <div key={i} className="match-card skeleton" />
            ))}
          </div>
        )}
        {matches && live.length === 0 && (
          <div className="empty">
            <p className="empty-big">No darts flying yet.</p>
            <p className="muted">Set up teams, pick a game and the scoreboard goes live instantly.</p>
            <Link to="/new" className="btn btn-red">
              Start the first match
            </Link>
          </div>
        )}
        {live.length > 0 && (
          <div className="match-grid">
            {live.map((m) => (
              <MatchCard key={m.id} m={m} />
            ))}
          </div>
        )}

        {done.length > 0 && (
          <>
            <div className="section-head section-head-sub">
              <h3>Recent results</h3>
            </div>
            <div className="match-grid">
              {done.map((m) => (
                <MatchCard key={m.id} m={m} />
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function MatchCard({ m }: { m: MatchSummary }) {
  const scorer = !!getScorerToken(m.id);
  return (
    <Link to={`/m/${m.id}`} className={`match-card ${m.status}`}>
      <div className="mc-top">
        <span className="mc-format">
          {m.startScore} · First to {m.legsToWin}
        </span>
        {m.status === "live" ? (
          <span className="badge badge-live">Live</span>
        ) : (
          <span className="badge">Final</span>
        )}
      </div>
      <div className="mc-teams">
        {m.teams.map((t, i) => (
          <div key={i} className={`mc-team ${m.winnerTeam === i ? "won" : ""}`}>
            <span className="mc-name">{t.name}</span>
            <span className="mc-legs">{m.legsWon[i]}</span>
          </div>
        ))}
      </div>
      <div className="mc-foot">
        <span>{m.title}</span>
        <span>
          {scorer && <em className="mc-scorer">You're scoring · </em>}
          {timeAgo(m.updatedAt)}
        </span>
      </div>
    </Link>
  );
}
