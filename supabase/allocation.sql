-- DartsLive: board allocation for team games (admins and captains). Run after captains.sql. Safe to run again.
-- © 2026 Adrian Stillwell. All rights reserved.

alter table public.team_games add column if not exists planned_board int;

-- captain/admin: create or update a team match and its games (now with planned_board per game)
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
      insert into team_games(match_id, seq, size, home_players, away_players, game, legs_to_win, points, planned_board)
      values (mid, coalesce((g->>'seq')::int,1), greatest(1,least(8,coalesce((g->>'size')::int,1))),
        coalesce(array(select jsonb_array_elements_text(g->'home')),'{}'), coalesce(array(select jsonb_array_elements_text(g->'away')),'{}'),
        coalesce((g->>'game')::int,501), greatest(1,coalesce((g->>'legs_to_win')::int,2)), greatest(0,coalesce((g->>'points')::int,1)),
        nullif(g->>'board','')::int)
      returning id into gid;
    else
      update team_games set seq = coalesce((g->>'seq')::int, seq), size = greatest(1,least(8,coalesce((g->>'size')::int,size))),
        home_players = coalesce(array(select jsonb_array_elements_text(g->'home')), home_players),
        away_players = coalesce(array(select jsonb_array_elements_text(g->'away')), away_players),
        game = coalesce((g->>'game')::int, game), legs_to_win = greatest(1,coalesce((g->>'legs_to_win')::int, legs_to_win)),
        points = greatest(0,coalesce((g->>'points')::int, points)),
        planned_board = case when g ? 'board' then nullif(g->>'board','')::int else planned_board end,
        updated_at = now()
      where id = gid and match_id = mid and status = 'pending';
    end if;
    keep := keep || gid;
  end loop;
  delete from team_games where match_id = mid and status = 'pending' and not (id = any(keep));
  return mid;
end $$;

-- captain/admin: move one game to a board straight away (null = any board)
create or replace function public.team_allocate(p_pin text, p_game uuid, p_board int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _cap_ok(p_pin) then return false; end if;
  update team_games set planned_board = p_board, updated_at = now() where id = p_game and status = 'pending';
  return true;
end $$;

-- tablet: start a team game; refuses a game allocated to a different board
create or replace function public.team_game_start(p_board int, p_pin text, p_game uuid, p_home text[], p_away text[])
returns text language plpgsql security definer set search_path = public as $$
declare g team_games;
begin
  if not _pin_ok(p_board, p_pin) then return 'pin'; end if;
  select * into g from team_games where id = p_game for update;
  if g.id is null then return 'missing'; end if;
  if g.status = 'done' then return 'done'; end if;
  if g.status = 'live' and g.board is distinct from p_board then return 'elsewhere'; end if;
  if g.status = 'pending' and g.planned_board is not null and g.planned_board <> p_board then return 'assigned'; end if;
  update team_games set status = 'live', board = p_board, home_players = coalesce(p_home, home_players),
    away_players = coalesce(p_away, away_players), home_legs = 0, away_legs = 0, updated_at = now() where id = p_game;
  update team_matches set status = 'live' where id = g.match_id and status = 'setup';
  return 'ok';
end $$;

revoke all on function public.team_allocate(text,uuid,int) from public;
grant execute on function public.team_allocate(text,uuid,int) to anon, authenticated;
