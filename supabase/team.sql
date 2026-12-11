-- DartsLive: team matches (home club v visitors), squad list and captain PIN.
-- Run after schema.sql. Safe to run again.
-- © 2026 Adrian Stillwell. All rights reserved.

alter table public.club add column if not exists captain_hash text;

create table if not exists public.squad (
  id      bigserial primary key,
  name    text not null unique,
  active  boolean not null default true
);

create table if not exists public.team_matches (
  id          uuid primary key default gen_random_uuid(),
  opponent    text not null,
  title       text,                       -- e.g. league or cup name
  played_on   date default current_date,
  status      text not null default 'setup' check (status in ('setup','live','done')),
  created_at  timestamptz default now()
);

create table if not exists public.team_games (
  id           uuid primary key default gen_random_uuid(),
  match_id     uuid not null references public.team_matches(id) on delete cascade,
  seq          int not null default 1,
  size         int not null default 1 check (size between 1 and 8),   -- players per side: 1 singles, 2 pairs, 3 triples…
  home_players text[] not null default '{}',
  away_players text[] not null default '{}',
  game         int not null default 501,
  legs_to_win  int not null default 2,
  points       int not null default 1,
  board        int,
  status       text not null default 'pending' check (status in ('pending','live','done')),
  home_legs    int not null default 0,
  away_legs    int not null default 0,
  winner       text check (winner in ('home','away')),
  summary      jsonb,
  updated_at   timestamptz default now()
);
create index if not exists team_games_match on public.team_games(match_id, seq);

alter table public.squad        enable row level security;
alter table public.team_matches enable row level security;
alter table public.team_games   enable row level security;
drop policy if exists "public read" on public.squad;
drop policy if exists "public read" on public.team_matches;
drop policy if exists "public read" on public.team_games;
create policy "public read" on public.squad        for select to anon, authenticated using (true);
create policy "public read" on public.team_matches for select to anon, authenticated using (true);
create policy "public read" on public.team_games   for select to anon, authenticated using (true);
revoke all on public.squad, public.team_matches, public.team_games from anon, authenticated;
grant select on public.squad, public.team_matches, public.team_games to anon, authenticated;

do $$ begin alter publication supabase_realtime add table public.team_games;   exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.team_matches; exception when duplicate_object then null; end $$;

-- captain or admin PIN (wrong tries count against "board -1")
create or replace function public._cap_ok(p_pin text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare a text; c text;
begin
  if (select count(*) from pin_attempts where board = -1 and at > now() - interval '10 minutes') >= 8 then
    raise exception 'Too many wrong PINs. Try again in 10 minutes.';
  end if;
  select admin_hash, captain_hash into a, c from club where id = 1;
  if p_pin is not null and ((a is not null and crypt(p_pin, a) = a) or (c is not null and crypt(p_pin, c) = c)) then return true; end if;
  insert into pin_attempts(board) values (-1);
  return false;
end $$;
revoke all on function public._cap_ok(text) from public, anon, authenticated;

create or replace function public.captain_check(p_pin text)
returns boolean language sql security definer set search_path = public as $$ select _cap_ok(p_pin) $$;

-- admin: captain PIN and squad
create or replace function public.admin_set_captain(p_admin text, p_new text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if not _pin_ok(0, p_admin) then return false; end if;
  if length(coalesce(p_new,'')) < 4 then raise exception 'Use at least 4 characters'; end if;
  update club set captain_hash = crypt(p_new, gen_salt('bf')) where id = 1;
  return true;
end $$;

create or replace function public.admin_has_captain(p_admin text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(0, p_admin) then return null; end if;
  return (select captain_hash is not null from club where id = 1);
end $$;

create or replace function public.squad_save(p_pin text, p_names text[])
returns boolean language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if not _cap_ok(p_pin) then return false; end if;
  update squad set active = false where not (name = any(p_names));
  foreach n in array p_names loop
    n := btrim(n);
    if n <> '' then insert into squad(name, active) values (n, true) on conflict (name) do update set active = true; end if;
  end loop;
  return true;
end $$;

-- captain: create or update a team match and its games.
-- p = {id?, opponent, title, played_on, status, games:[{id?, seq, size, home:[], away:[], game, legs_to_win, points}]}
-- Games already being played or finished keep their results.
create or replace function public.team_save(p_pin text, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare mid uuid; g jsonb; keep uuid[] := '{}'; gid uuid;
begin
  if not _cap_ok(p_pin) then return null; end if;
  if coalesce(btrim(p->>'opponent'),'') = '' then raise exception 'Enter the visiting team'; end if;
  mid := nullif(p->>'id','')::uuid;
  if mid is null then
    insert into team_matches(opponent, title, played_on, status)
    values (btrim(p->>'opponent'), nullif(btrim(p->>'title'),''), coalesce(nullif(p->>'played_on','')::date, current_date), coalesce(p->>'status','setup'))
    returning id into mid;
  else
    update team_matches set opponent = btrim(p->>'opponent'), title = nullif(btrim(p->>'title'),''),
      played_on = coalesce(nullif(p->>'played_on','')::date, played_on), status = coalesce(p->>'status', status)
    where id = mid;
  end if;
  for g in select * from jsonb_array_elements(coalesce(p->'games','[]'::jsonb)) loop
    gid := nullif(g->>'id','')::uuid;
    if gid is null then
      insert into team_games(match_id, seq, size, home_players, away_players, game, legs_to_win, points)
      values (mid, coalesce((g->>'seq')::int,1), greatest(1,least(8,coalesce((g->>'size')::int,1))),
        coalesce(array(select jsonb_array_elements_text(g->'home')),'{}'), coalesce(array(select jsonb_array_elements_text(g->'away')),'{}'),
        coalesce((g->>'game')::int,501), greatest(1,coalesce((g->>'legs_to_win')::int,2)), greatest(0,coalesce((g->>'points')::int,1)))
      returning id into gid;
    else
      update team_games set seq = coalesce((g->>'seq')::int, seq), size = greatest(1,least(8,coalesce((g->>'size')::int,size))),
        home_players = coalesce(array(select jsonb_array_elements_text(g->'home')), home_players),
        away_players = coalesce(array(select jsonb_array_elements_text(g->'away')), away_players),
        game = coalesce((g->>'game')::int, game), legs_to_win = greatest(1,coalesce((g->>'legs_to_win')::int, legs_to_win)),
        points = greatest(0,coalesce((g->>'points')::int, points)), updated_at = now()
      where id = gid and match_id = mid and status = 'pending';
    end if;
    keep := keep || gid;
  end loop;
  delete from team_games where match_id = mid and status = 'pending' and not (id = any(keep));
  return mid;
end $$;

create or replace function public.team_delete(p_pin text, p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _cap_ok(p_pin) then return false; end if;
  delete from team_matches where id = p_id;
  return true;
end $$;

-- captain: put a game back to "not played" (e.g. started by mistake)
create or replace function public.team_game_reset(p_pin text, p_game uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _cap_ok(p_pin) then return false; end if;
  update team_games set status = 'pending', board = null, home_legs = 0, away_legs = 0, winner = null, summary = null, updated_at = now() where id = p_game;
  return true;
end $$;

-- tablet: start a team game on this board (board PIN)
create or replace function public.team_game_start(p_board int, p_pin text, p_game uuid, p_home text[], p_away text[])
returns text language plpgsql security definer set search_path = public as $$
declare g team_games;
begin
  if not _pin_ok(p_board, p_pin) then return 'pin'; end if;
  select * into g from team_games where id = p_game for update;
  if g.id is null then return 'missing'; end if;
  if g.status = 'done' then return 'done'; end if;
  if g.status = 'live' and g.board is distinct from p_board then return 'elsewhere'; end if;
  update team_games set status = 'live', board = p_board, home_players = coalesce(p_home, home_players),
    away_players = coalesce(p_away, away_players), home_legs = 0, away_legs = 0, updated_at = now() where id = p_game;
  update team_matches set status = 'live' where id = g.match_id and status = 'setup';
  return 'ok';
end $$;

-- tablet: legs so far (keeps the team page and TV up to date)
create or replace function public.team_game_legs(p_board int, p_pin text, p_game uuid, p_home int, p_away int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_board, p_pin) then return false; end if;
  update team_games set home_legs = p_home, away_legs = p_away, updated_at = now() where id = p_game and status = 'live';
  return true;
end $$;

-- tablet: game finished
create or replace function public.team_game_result(p_board int, p_pin text, p_game uuid, p_home int, p_away int, p_summary jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_board, p_pin) then return false; end if;
  update team_games set status = 'done', board = p_board, home_legs = p_home, away_legs = p_away,
    winner = case when p_home > p_away then 'home' when p_away > p_home then 'away' end,
    summary = p_summary, updated_at = now() where id = p_game;
  return true;
end $$;

revoke all on function public.captain_check(text), public.admin_set_captain(text,text), public.admin_has_captain(text),
  public.squad_save(text,text[]), public.team_save(text,jsonb), public.team_delete(text,uuid), public.team_game_reset(text,uuid),
  public.team_game_start(int,text,uuid,text[],text[]), public.team_game_legs(int,text,uuid,int,int),
  public.team_game_result(int,text,uuid,int,int,jsonb) from public;
grant execute on function public.captain_check(text), public.admin_set_captain(text,text), public.admin_has_captain(text),
  public.squad_save(text,text[]), public.team_save(text,jsonb), public.team_delete(text,uuid), public.team_game_reset(text,uuid),
  public.team_game_start(int,text,uuid,text[],text[]), public.team_game_legs(int,text,uuid,int,int),
  public.team_game_result(int,text,uuid,int,int,jsonb) to anon, authenticated;
