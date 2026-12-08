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
    const { data } = await sb.from('club').select('name,full_name,colour,accent,logo,website').eq('id', 1).maybeSingle();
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

  return { ok, sb, esc, $, store, club, rpc, boards, live, subscribe, checkout, fullscreen, keepAwake, base, applyBrand };
})();
