/* DartsLive shared code · © 2026 Adrian Stillwell */
window.DL = (() => {
  const cfg = window.DARTSLIVE || {};
  const ok = !!(cfg.url && cfg.key && !/YOUR/.test(cfg.url + cfg.key) && window.supabase);
  const sb = ok ? window.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: false } }) : null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v) } catch (e) { return d } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) {} },
    del(k) { try { localStorage.removeItem(k) } catch (e) {} }
  };
  const goodHex = h => /^#[0-9a-f]{6}$/i.test(h || '');

  function applyBrand(c) {
    if (!c) return;
    const r = document.documentElement.style;
    if (goodHex(c.colour)) r.setProperty('--c', c.colour);
    if (goodHex(c.accent)) r.setProperty('--a', c.accent);
    document.querySelectorAll('[data-club]').forEach(el => el.textContent = c.name || 'DartsLive');
    document.querySelectorAll('[data-logo]').forEach(el => {
      if (c.logo && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(c.logo)) { el.src = c.logo; el.hidden = false } else el.hidden = true;
    });
    const t = document.title.split(' · ').pop();
    document.title = (c.name ? c.name + ' · ' : '') + t;
  }
  async function club() {
    applyBrand(store.get('dl-club'));
    if (!sb) return store.get('dl-club');
    const { data } = await sb.from('club').select('name,full_name,colour,accent,logo,website,game_win_points,game_loss_points,match_win_points,match_draw_points,match_loss_points').eq('id', 1).maybeSingle();
    if (data) { store.set('dl-club', data); applyBrand(data) }
    return data;
  }
  async function rpc(name, args) {
    if (!sb) throw new Error('DartsLive is not connected to its database yet (see config.js).');
    const { data, error } = await sb.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  }
  async function boards() {
    const { data, error } = await sb.from('boards').select('id,name,active').order('id');
    if (error) throw error; return data || [];
  }
  async function live() {
    const { data, error } = await sb.from('board_live').select('board,view,updated_at');
    if (error) throw error; return data || [];
  }
  function subscribe(cb) {
    if (!sb) return () => {};
    const ch = sb.channel('dl-live-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'board_live' }, p => cb(p.new && p.new.board ? p.new : { board: p.old && p.old.board, view: null }))
      .subscribe();
    return () => sb.removeChannel(ch);
  }
  function watch(table, cb) {
    if (!sb) return () => {};
    const ch = sb.channel('dl-' + table + '-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table }, p => cb(p)).subscribe();
    return () => sb.removeChannel(ch);
  }
  const kindName = n => ({ 1: 'Singles', 2: 'Pairs', 3: 'Triples' })[n] || ('Team of ' + n);
  // team score: the game winner gets that game's points, the loser gets the match's loss points
  function teamScore(games, m) {
    let home = 0, away = 0; const lp = (m && m.game_loss_points) || 0;
    (games || []).forEach(g => { if (g.status === 'done') { if (g.winner === 'home') { home += g.points; away += lp } else if (g.winner === 'away') { away += g.points; home += lp } } });
    return { home, away };
  }
  // match result points (e.g. league points) once a match is finished
  function matchPoints(s, m) {
    const w = m && m.match_win_points != null ? m.match_win_points : 2, d = m && m.match_draw_points != null ? m.match_draw_points : 1, l = m && m.match_loss_points != null ? m.match_loss_points : 0;
    if (s.home > s.away) return { home: w, away: l, res: 'home' };
    if (s.away > s.home) return { home: l, away: w, res: 'away' };
    return { home: d, away: d, res: 'draw' };
  }
  async function liveTeam() {
    if (!sb) return null;
    // the team match in play: a live one first, otherwise the newest one not yet finished
    const { data: all } = await sb.from('team_matches').select('*').neq('status', 'done').order('created_at', { ascending: false }).limit(10);
    if (!all || !all.length) return null;
    const m = [all.find(x => x.status === 'live') || all[0]];
    const { data: g } = await sb.from('team_games').select('*').eq('match_id', m[0].id).order('seq');
    return { match: m[0], games: g || [] };
  }
  /* navigation for admins and captains */
  function nav(active) {
    const top = document.querySelector('.top'); if (!top || document.querySelector('.nav')) return;
    const who = store.get('dl-cap-name', '');
    const items = [['index.html', 'boards', 'Boards'], ['results.html', 'results', 'Results'], ['team.html', 'team', 'Team matches'], ['links.html', 'links', 'Screens & links'], ['admin.html', 'admin', 'Admin'], ['help.html', 'help', 'Help']];
    const n = document.createElement('nav'); n.className = 'nav'; n.setAttribute('aria-label', 'Main');
    n.innerHTML = '<div class="nav-in">' + items.map(([h, k, t]) => `<a href="${h}"${k === active ? ' aria-current="page"' : ''}>${t}</a>`).join('') +
      (who ? `<span class="who">Captain: ${esc(who)}</span>` : '') + '</div>';
    top.after(n);
    top.querySelectorAll('a.btn').forEach(a => { if (/^\/?(index|team|admin|links|results|help)(\.html)?$/.test(a.getAttribute('href') || '')) a.remove() });
  }
  function navWho(name) {
    const n = document.querySelector('.nav-in'); if (!n) return;
    let w = n.querySelector('.who'); if (!name) { if (w) w.remove(); return }
    if (!w) { w = document.createElement('span'); w.className = 'who'; n.appendChild(w) }
    w.textContent = name === 'Admin' ? 'Signed in as admin' : 'Captain: ' + name;
  }
  /* copy / share links */
  const ICON = {
    copy: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    share: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    open: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  const canShare = !!navigator.share;
  function linkRow(label, url, note) {
    return `<div class="lr"><div class="lt"><b>${esc(label)}</b>${note ? `<small>${esc(note)}</small>` : ''}<code>${esc(url)}</code></div>
      <div class="ib"><a href="${esc(url)}" target="_blank" rel="noopener" title="Open" aria-label="Open ${esc(label)}">${ICON.open}</a>
      <button type="button" data-copy="${esc(url)}" title="Copy link" aria-label="Copy link for ${esc(label)}">${ICON.copy}</button>
      ${canShare ? `<button type="button" data-share="${esc(url)}" data-title="${esc(label)}" title="Share" aria-label="Share ${esc(label)}">${ICON.share}</button>` : ''}</div></div>`;
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true } catch (e) {}
    try { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok } catch (e) { return false }
  }
  function toast(t) {
    let el = document.getElementById('dl-toast'); if (!el) { el = document.createElement('div'); el.id = 'dl-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el) }
    el.textContent = t; el.className = 'show'; clearTimeout(el._t); el._t = setTimeout(() => el.className = '', 2200);
  }
  document.addEventListener('click', async e => {
    const c = e.target.closest('[data-copy]'), sh = e.target.closest('[data-share]');
    if (c) { toast(await copyText(c.dataset.copy) ? 'Link copied' : 'Couldn’t copy – press and hold the link to copy it') }
    if (sh) { try { await navigator.share({ title: sh.dataset.title || document.title, url: sh.dataset.share }) } catch (err) { if (err && err.name !== 'AbortError') toast(await copyText(sh.dataset.share) ? 'Link copied' : 'Couldn’t share') } }
  });
  const base = () => location.href.replace(/[^/]*([?#].*)?$/, '');

  /* checkout routes */
  const darts = [];
  for (let i = 20; i >= 1; i--) darts.push({ l: 'T' + i, v: 3 * i, p: i >= 18 ? 20 - i : 8 + (20 - i) });
  for (let i = 20; i >= 1; i--) darts.push({ l: String(i), v: i, p: 3 + (20 - i) * .3 });
  darts.push({ l: '25', v: 25, p: 6 }, { l: 'Bull', v: 50, p: 7 });
  const dbl = []; for (let i = 1; i <= 20; i++) dbl.push({ l: 'D' + i, v: 2 * i }); dbl.push({ l: 'Bull', v: 50 });
  const dRank = ['D20', 'D16', 'D8', 'D18', 'D12', 'D10', 'D4', 'D6', 'D2', 'D14', 'D9', 'D5', 'D7', 'D3', 'D11', 'D13', 'D15', 'D17', 'D19', 'D1', 'Bull'];
  const dPen = d => { const k = dRank.indexOf(d); return k < 0 ? 30 : k };
  const cache = {};
  function checkout(r, dout) {
    if (r < 2 && dout || r < 1 || r > 170) return '';
    const k = r + '|' + dout; if (k in cache) return cache[k];
    const fin = dout ? dbl : darts.concat(dbl), fp = f => dout ? dPen(f.l) : (f.p || 0);
    let best = null;
    for (const f of fin) if (f.v === r) { const s = fp(f); if (!best || s < best.s) best = { s, r: [f.l] } }
    if (!best) for (const a of darts) for (const f of fin) if (a.v + f.v === r) { const s = a.p + fp(f) * 2; if (!best || s < best.s) best = { s, r: [a.l, f.l] } }
    if (!best) for (const a of darts) for (const b of darts) for (const f of fin) if (a.v + b.v + f.v === r) { const s = a.p + b.p + fp(f) * 2; if (!best || s < best.s) best = { s, r: [a.l, b.l, f.l] } }
    return cache[k] = best ? best.r.join(' · ') : '';
  }

  /* full screen + keep awake (tablets and TVs) */
  let lock = null;
  async function keepAwake() { try { if (!lock && navigator.wakeLock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => lock = null) } } catch (e) {} }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && DL._wantAwake) keepAwake() });
  function fullscreen() {
    DL._wantAwake = true; keepAwake();
    try { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' }); p && p.catch && p.catch(() => {}) } catch (e) {}
  }

  return { ok, sb, esc, $, store, nav, navWho, linkRow, copyText, toast, ICON, canShare, club, rpc, boards, live, subscribe, watch, kindName, teamScore, matchPoints, liveTeam, checkout, fullscreen, keepAwake, base, applyBrand };
})();
