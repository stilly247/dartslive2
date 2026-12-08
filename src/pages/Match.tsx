import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, clearScorerToken, getScorerToken, setScorerToken, type MatchPayload } from "../api";
import {
  computeState,
  isValidVisitScore,
  resolveVisit,
  suggestCheckout,
  teamAverage,
  type MatchConfig,
  type MatchState,
  type Visit,
} from "../../shared/game";

const QUICK = [26, 41, 45, 60, 81, 85, 100, 140, 180];

export function MatchPage() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState<MatchPayload | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [isScorer, setIsScorer] = useState(false);
  const [tab, setTab] = useState<"leg" | "stats">("leg");
  const busyRef = useRef(false);

  // Accept a scorer hand-off link (#scorer=TOKEN) and strip it from the URL.
  useEffect(() => {
    const m = window.location.hash.match(/scorer=([\w-]+)/);
    if (m) {
      setScorerToken(id, m[1]);
      history.replaceState(null, "", window.location.pathname);
    }
    if (getScorerToken(id)) {
      api
        .verifyScorer(id)
        .then((r) => {
          setIsScorer(r.scorer);
          if (!r.scorer) clearScorerToken(id);
        })
        .catch(() => setIsScorer(false));
    }
  }, [id]);

  const load = useCallback(async () => {
    if (busyRef.current) return;
    try {
      const d = await api.get(id);
      setData((prev) => (prev && prev.match.version === d.match.version ? prev : d));
      setErr(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, isScorer ? 6000 : 2500);
    return () => clearInterval(t);
  }, [load, isScorer]);

  const config: MatchConfig | null = data
    ? { startScore: data.match.startScore, doubleOut: data.match.doubleOut, legsToWin: data.match.legsToWin, teams: data.match.teams }
    : null;
  const state = useMemo(() => (config && data ? computeState(config, data.visits) : null), [data]); // eslint-disable-line react-hooks/exhaustive-deps

  async function mutate(fn: () => Promise<MatchPayload>) {
    busyRef.current = true;
    try {
      const d = await fn();
      setData(d);
      setErr(null);
      return true;
    } catch (e) {
      setErr((e as Error).message);
      if (e instanceof ApiError && e.status === 409) {
        busyRef.current = false;
        await load();
      }
      return false;
    } finally {
      busyRef.current = false;
    }
  }

  if (notFound)
    return (
      <div className="empty empty-page">
        <p className="empty-big">That match isn't on the board.</p>
        <p className="muted">It may have been deleted, or the link is incomplete.</p>
        <Link to="/" className="btn btn-red">
          Back to matches
        </Link>
      </div>
    );

  if (!data || !state || !config) return <MatchSkeleton err={err} />;

  const { match } = data;

  return (
    <div className="match">
      <div className="match-head">
        <div>
          <p className="eyebrow">
            {match.startScore} · First to {match.legsToWin} · {match.doubleOut ? "Double out" : "Straight out"}
          </p>
          <h1>{match.title}</h1>
        </div>
        <div className="match-head-actions">
          {match.status === "live" ? <span className="badge badge-live">Live · Leg {state.leg}</span> : <span className="badge">Final</span>}
          <ShareButton id={id} isScorer={isScorer} />
        </div>
      </div>

      <Scoreboard config={config} state={state} />

      {err && <p className="notice notice-error">{err}</p>}

      {state.finished && state.winner !== null && (
        <div className="winner-banner">
          <span className="wb-label">Match winner</span>
          <strong>{config.teams[state.winner].name}</strong>
          <span className="wb-score">{state.legsWon.join(" – ")}</span>
        </div>
      )}

      <div className={`match-body ${isScorer && !state.finished ? "with-pad" : ""}`}>
        {isScorer && (
          <ScorerPad
            config={config}
            state={state}
            disabled={state.finished}
            onSubmit={(score, darts) => mutate(() => api.addVisit(id, score, darts, match.version))}
            onUndo={() => mutate(() => api.undo(id))}
            canUndo={data.visits.length > 0}
          />
        )}

        <section className="panel log-panel">
          <div className="tabs">
            <button className={tab === "leg" ? "on" : ""} onClick={() => setTab("leg")}>
              {state.finished ? "Final leg" : `Leg ${state.leg}`}
            </button>
            <button className={tab === "stats" ? "on" : ""} onClick={() => setTab("stats")}>
              Player stats
            </button>
          </div>
          {tab === "leg" ? <LegLog config={config} visits={state.legVisits} /> : <StatsTable config={config} state={state} />}
        </section>
      </div>

      {!isScorer && match.status === "live" && (
        <p className="viewer-note muted">
          You're watching live — the scoreboard updates automatically. Only the scorer's device can enter visits.
        </p>
      )}

      {isScorer && (
        <div className="danger-zone">
          <button
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              if (!confirm("Delete this match for everyone? This can't be undone.")) return;
              try {
                await api.remove(id);
                clearScorerToken(id);
                nav("/");
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            Delete match
          </button>
        </div>
      )}
    </div>
  );
}

function MatchSkeleton({ err }: { err: string | null }) {
  return (
    <div className="match">
      <div className="match-head">
        <div className="sk-line sk-title" />
      </div>
      <div className="scoreboard">
        <div className="team-panel skeleton" />
        <div className="team-panel skeleton" />
      </div>
      {err && <p className="notice notice-error">{err}</p>}
    </div>
  );
}

function ShareButton({ id, isScorer }: { id: string; isScorer: boolean }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const viewUrl = `${location.origin}/m/${id}`;
  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      prompt("Copy this link", text);
    }
  };
  return (
    <div className="share">
      <button className="btn btn-ghost btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Share
      </button>
      {open && (
        <div className="share-pop" role="dialog">
          <button onClick={() => copy(viewUrl, "view")}>
            <strong>{copied === "view" ? "Copied!" : "Copy live scoreboard link"}</strong>
            <small>Anyone with this link can watch.</small>
          </button>
          {isScorer && (
            <button onClick={() => copy(`${viewUrl}#scorer=${getScorerToken(id)}`, "score")}>
              <strong>{copied === "score" ? "Copied!" : "Copy scorer link"}</strong>
              <small>Hand scoring to another device. Keep it private.</small>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Scoreboard({ config, state }: { config: MatchConfig; state: MatchState }) {
  return (
    <div className={`scoreboard teams-${config.teams.length}`}>
      {config.teams.map((t, i) => {
        const active = !state.finished && state.turnTeam === i;
        const remaining = state.remaining[i];
        const route = active && config.doubleOut ? suggestCheckout(remaining) : null;
        const lastForTeam = [...state.legVisits].reverse().find((v) => v.teamIdx === i);
        const thrower = t.players[state.turnPlayer[i]];
        return (
          <div key={i} className={`team-panel t${i} ${active ? "active" : ""} ${state.winner === i ? "winner" : ""}`}>
            <div className="tp-top">
              <span className="tp-name">{t.name}</span>
              <span className="tp-legs" aria-label={`${state.legsWon[i]} legs won`}>
                {Array.from({ length: config.legsToWin }).map((_, k) => (
                  <i key={k} className={k < state.legsWon[i] ? "on" : ""} />
                ))}
              </span>
            </div>
            <div className="tp-remaining" key={remaining}>
              {state.finished && state.winner === i ? "✓" : remaining}
            </div>
            <div className="tp-meta">
              <span className="tp-thrower">
                {active ? <span className="arrow">▶</span> : <span className="tp-next">Next:</span>} {thrower}
              </span>
              <span className="tp-avg">Avg {teamAverage(state.stats, i).toFixed(1)}</span>
            </div>
            <div className="tp-foot">
              {route ? (
                <span className="tp-route">
                  {route.map((d, k) => (
                    <b key={k}>{d}</b>
                  ))}
                </span>
              ) : lastForTeam ? (
                <span className="tp-last">
                  Last: {lastForTeam.bust ? <em className="bust">BUST</em> : lastForTeam.score}
                </span>
              ) : (
                <span className="tp-last muted">{state.legStarter === i && !state.finished ? "Throws first" : " "}</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ScorerPad({
  config,
  state,
  disabled,
  onSubmit,
  onUndo,
  canUndo,
}: {
  config: MatchConfig;
  state: MatchState;
  disabled: boolean;
  onSubmit: (score: number, darts: number) => Promise<boolean>;
  onUndo: () => Promise<boolean>;
  canUndo: boolean;
}) {
  const [entry, setEntry] = useState("");
  const [pendingCheckout, setPendingCheckout] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const team = config.teams[state.turnTeam];
  const thrower = team?.players[state.turnPlayer[state.turnTeam]];
  const remaining = state.remaining[state.turnTeam];
  const value = entry === "" ? null : Number(entry);
  const invalid = value !== null && !isValidVisitScore(value);

  const send = useCallback(
    async (score: number, darts = 3) => {
      if (sending || disabled) return;
      if (!isValidVisitScore(score)) return;
      const outcome = resolveVisit(remaining, score, config.doubleOut);
      if (outcome.checkout && pendingCheckout === null) {
        setPendingCheckout(score);
        return;
      }
      setSending(true);
      const ok = await onSubmit(score, darts);
      setSending(false);
      setPendingCheckout(null);
      if (ok) {
        setEntry("");
        setFlash(outcome.bust ? "BUST" : outcome.checkout ? "GAME SHOT" : score === 180 ? "ONE HUNDRED AND EIGHTY!" : null);
        setTimeout(() => setFlash(null), 1400);
      }
    },
    [sending, disabled, remaining, config.doubleOut, pendingCheckout, onSubmit],
  );

  const press = useCallback(
    (k: string) => {
      if (pendingCheckout !== null) return;
      if (k === "del") setEntry((e) => e.slice(0, -1));
      else if (k === "ok") {
        if (entry !== "") send(Number(entry));
      } else setEntry((e) => (e.length >= 3 ? e : (e + k).replace(/^0+(?=\d)/, "")));
    },
    [entry, send, pendingCheckout],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (pendingCheckout !== null) {
        if (["1", "2", "3"].includes(e.key)) send(pendingCheckout, Number(e.key));
        if (e.key === "Escape") setPendingCheckout(null);
        return;
      }
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("del");
      else if (e.key === "Enter") press("ok");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [press, send, pendingCheckout]);

  if (disabled) {
    return (
      <section className="panel pad-panel pad-done">
        <p className="muted">Match complete. Made a mistake on the last visit?</p>
        <button className="btn btn-ghost" onClick={onUndo} disabled={!canUndo}>
          Undo last visit
        </button>
      </section>
    );
  }

  const preview = value !== null && !invalid ? resolveVisit(remaining, value, config.doubleOut) : null;

  return (
    <section className={`panel pad-panel t${state.turnTeam}`}>
      {flash && (
        <div className={`pad-flash ${flash === "BUST" ? "bust" : ""}`} key={flash}>
          {flash}
        </div>
      )}
      <div className="pad-who">
        <span className="pad-team">{team.name}</span>
        <span className="pad-player">{thrower} to throw</span>
        <span className="pad-rem">
          needs <b>{remaining}</b>
        </span>
      </div>

      <div className={`pad-display ${invalid ? "invalid" : ""}`}>
        <span className="pad-entry">{entry || "—"}</span>
        <span className="pad-hint">
          {invalid
            ? "Not a possible score"
            : preview?.bust
              ? "Bust — scores nothing"
              : preview?.checkout
                ? "Checkout!"
                : value !== null
                  ? `Leaves ${remaining - value}`
                  : "Enter visit total"}
        </span>
      </div>

      <div className="quick">
        <button onClick={() => send(0)} disabled={sending} className="quick-zero">
          No score
        </button>
        {QUICK.map((q) => (
          <button key={q} onClick={() => send(q)} disabled={sending}>
            {q}
          </button>
        ))}
        {canCheckoutNow(remaining, config.doubleOut) && (
          <button className="quick-out" onClick={() => send(remaining)} disabled={sending}>
            Out {remaining}
          </button>
        )}
      </div>

      <div className="keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"].map((k) => (
          <button
            key={k}
            className={k === "ok" ? "key-ok" : k === "del" ? "key-del" : ""}
            onClick={() => press(k)}
            disabled={sending || (k === "ok" && (entry === "" || invalid))}
          >
            {k === "del" ? "⌫" : k === "ok" ? "Enter" : k}
          </button>
        ))}
      </div>

      <div className="pad-foot">
        <button className="btn btn-ghost btn-sm" onClick={onUndo} disabled={!canUndo || sending}>
          ↶ Undo last visit
        </button>
        <small className="muted">Keyboard: digits · Enter · Backspace</small>
      </div>

      {pendingCheckout !== null && (
        <div className="checkout-modal" role="dialog" aria-label="Darts used for checkout">
          <p className="cm-title">Game shot! {pendingCheckout} checkout</p>
          <p className="muted">How many darts did {thrower} use?</p>
          <div className="cm-options">
            {[1, 2, 3].map((d) => (
              <button key={d} className="btn btn-red btn-lg" onClick={() => send(pendingCheckout, d)} disabled={sending}>
                {d}
              </button>
            ))}
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setPendingCheckout(null)} disabled={sending}>
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}

function canCheckoutNow(remaining: number, doubleOut: boolean) {
  return resolveVisit(remaining, remaining, doubleOut).checkout && isValidVisitScore(remaining);
}

function LegLog({ config, visits }: { config: MatchConfig; visits: Visit[] }) {
  if (!visits.length) return <p className="muted log-empty">No darts thrown this leg yet.</p>;
  const startScore = config.startScore;
  const running = config.teams.map(() => startScore);
  const rows = visits.map((v) => {
    if (!v.bust) running[v.teamIdx] -= v.score;
    return { v, left: running[v.teamIdx] };
  });
  return (
    <ol className="log">
      {rows
        .slice()
        .reverse()
        .map(({ v, left }) => (
          <li key={v.seq} className={`t${v.teamIdx} ${v.bust ? "is-bust" : ""} ${v.checkout ? "is-out" : ""}`}>
            <span className="log-who">
              <b>{config.teams[v.teamIdx].players[v.playerIdx]}</b>
              <small>{config.teams[v.teamIdx].name}</small>
            </span>
            <span className="log-score">{v.bust ? "BUST" : v.score}</span>
            <span className="log-left">{v.checkout ? `Out in ${v.darts}` : left}</span>
          </li>
        ))}
    </ol>
  );
}

function StatsTable({ config, state }: { config: MatchConfig; state: MatchState }) {
  return (
    <div className="stats-wrap">
      <table className="stats">
        <thead>
          <tr>
            <th>Player</th>
            <th title="Three-dart average">Avg</th>
            <th title="First-nine average">F9</th>
            <th>100+</th>
            <th>140+</th>
            <th>180</th>
            <th title="Highest checkout">HC</th>
            <th title="Legs won">Legs</th>
          </tr>
        </thead>
        <tbody>
          {config.teams.map((t, ti) => (
            <TeamRows key={ti} name={t.name} ti={ti} state={state} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TeamRows({ name, ti, state }: { name: string; ti: number; state: MatchState }) {
  const rows = state.stats.filter((s) => s.teamIdx === ti);
  return (
    <>
      <tr className={`team-row t${ti}`}>
        <td colSpan={8}>
          {name} <span className="muted">· avg {teamAverage(state.stats, ti).toFixed(2)}</span>
        </td>
      </tr>
      {rows.map((s) => (
        <tr key={s.playerIdx}>
          <td>{s.name}</td>
          <td className="num strong">{s.darts ? s.average.toFixed(2) : "–"}</td>
          <td className="num">{s.darts ? s.first9Avg.toFixed(2) : "–"}</td>
          <td className="num">{s.tons || "–"}</td>
          <td className="num">{s.ton40s || "–"}</td>
          <td className="num">{s.max180s || "–"}</td>
          <td className="num">{s.highestCheckout || "–"}</td>
          <td className="num">{s.checkouts || "–"}</td>
        </tr>
      ))}
    </>
  );
}
