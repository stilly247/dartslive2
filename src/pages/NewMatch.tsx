import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, setScorerToken } from "../api";

type DraftTeam = { name: string; players: string[] };

const DEFAULT_TEAMS: DraftTeam[] = [
  { name: "", players: ["", ""] },
  { name: "", players: ["", ""] },
];

export function NewMatchPage() {
  const nav = useNavigate();
  const [title, setTitle] = useState("");
  const [startScore, setStartScore] = useState(501);
  const [legsToWin, setLegsToWin] = useState(3);
  const [doubleOut, setDoubleOut] = useState(true);
  const [teams, setTeams] = useState<DraftTeam[]>(DEFAULT_TEAMS);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const updateTeam = (i: number, fn: (t: DraftTeam) => DraftTeam) =>
    setTeams((ts) => ts.map((t, j) => (j === i ? fn(t) : t)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const cleaned = teams.map((t, i) => ({
      name: t.name.trim() || `Team ${i + 1}`,
      players: t.players.map((p, j) => p.trim() || `${t.name.trim() || `Team ${i + 1}`} P${j + 1}`),
    }));
    setBusy(true);
    try {
      const { match, scorerToken } = await api.create({ title, startScore, legsToWin, doubleOut, teams: cleaned });
      setScorerToken(match.id, scorerToken);
      nav(`/m/${match.id}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form className="setup" onSubmit={submit}>
      <div className="setup-head">
        <p className="eyebrow">New match</p>
        <h1>Set the oche</h1>
        <p className="muted">
          Pick the game, name your teams and list players in throwing order. Teams alternate visits and players rotate
          within each team.
        </p>
      </div>

      <section className="panel">
        <h2 className="panel-title">
          <span>01</span> Game
        </h2>
        <label className="field">
          <span>Match name (optional)</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Friday league — Round 4" maxLength={80} />
        </label>

        <div className="field">
          <span>Starting score</span>
          <div className="seg">
            {[301, 501, 701].map((s) => (
              <button type="button" key={s} className={startScore === s ? "on" : ""} onClick={() => setStartScore(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="field-row">
          <div className="field">
            <span>First to (legs)</span>
            <div className="stepper">
              <button type="button" onClick={() => setLegsToWin((n) => Math.max(1, n - 1))} aria-label="Fewer legs">
                −
              </button>
              <strong>{legsToWin}</strong>
              <button type="button" onClick={() => setLegsToWin((n) => Math.min(11, n + 1))} aria-label="More legs">
                +
              </button>
            </div>
            <small className="muted">Best of {legsToWin * 2 - 1}</small>
          </div>
          <div className="field">
            <span>Finish</span>
            <div className="seg">
              <button type="button" className={doubleOut ? "on" : ""} onClick={() => setDoubleOut(true)}>
                Double out
              </button>
              <button type="button" className={!doubleOut ? "on" : ""} onClick={() => setDoubleOut(false)}>
                Straight out
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <h2 className="panel-title">
          <span>02</span> Teams
        </h2>
        <div className="team-editors">
          {teams.map((t, i) => (
            <div className={`team-editor t${i}`} key={i}>
              <div className="te-head">
                <input
                  className="te-name"
                  value={t.name}
                  onChange={(e) => updateTeam(i, (x) => ({ ...x, name: e.target.value }))}
                  placeholder={`Team ${i + 1}`}
                  maxLength={40}
                  aria-label={`Team ${i + 1} name`}
                />
                {teams.length > 2 && (
                  <button type="button" className="icon-btn" onClick={() => setTeams((ts) => ts.filter((_, j) => j !== i))} aria-label="Remove team">
                    ×
                  </button>
                )}
              </div>
              <ol className="te-players">
                {t.players.map((p, j) => (
                  <li key={j}>
                    <input
                      value={p}
                      onChange={(e) =>
                        updateTeam(i, (x) => ({ ...x, players: x.players.map((q, k) => (k === j ? e.target.value : q)) }))
                      }
                      placeholder={`Player ${j + 1}`}
                      maxLength={30}
                      aria-label={`Team ${i + 1} player ${j + 1}`}
                    />
                    {t.players.length > 1 && (
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => updateTeam(i, (x) => ({ ...x, players: x.players.filter((_, k) => k !== j) }))}
                        aria-label="Remove player"
                      >
                        ×
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {t.players.length < 8 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => updateTeam(i, (x) => ({ ...x, players: [...x.players, ""] }))}>
                  + Add player
                </button>
              )}
            </div>
          ))}
        </div>
        {teams.length < 4 && (
          <button type="button" className="btn btn-ghost" onClick={() => setTeams((ts) => [...ts, { name: "", players: ["", ""] }])}>
            + Add another team
          </button>
        )}
      </section>

      {err && <p className="notice notice-error">{err}</p>}
      <div className="setup-actions">
        <button className="btn btn-red btn-lg" disabled={busy}>
          {busy ? "Setting up…" : "Game on"}
        </button>
      </div>
    </form>
  );
}
