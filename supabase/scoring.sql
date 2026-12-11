-- DartsLive: points for wins, losses and draws. Run after allocation.sql. Safe to run again.
-- Club defaults (Admin) are copied onto each new team match, and captains can change them per match.
--   game win / game loss points  -> the team score during a match
--   match win / draw / loss      -> points for the match result (e.g. league points)
-- © 2026 Adrian Stillwell. All rights reserved.

alter table public.club add column if not exists game_win_points   int not null default 1;
alter table public.club add column if not exists game_loss_points  int not null default 0;
alter table public.club add column if not exists match_win_points  int not null default 2;
alter table public.club add column if not exists match_draw_points int not null default 1;
alter table public.club add column if not exists match_loss_points int not null default 0;
grant select (game_win_points, game_loss_points, match_win_points, match_draw_points, match_loss_points) on public.club to anon, authenticated;

alter table public.team_matches add column if not exists game_loss_points  int not null default 0;
alter table public.team_matches add column if not exists match_win_points  int not null default 2;
alter table public.team_matches add column if not exists match_draw_points int not null default 1;
alter table public.team_matches add column if not exists match_loss_points int not null default 0;

create or replace function public.admin_save_club(p_admin text, p jsonb)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if not _pin_ok(0, p_admin) then return false; end if;
  update club set
    name      = coalesce(nullif(p->>'name',''), name),
    full_name = coalesce(p->>'full_name', full_name),
    colour    = coalesce(p->>'colour', colour),
    accent    = coalesce(p->>'accent', accent),
    logo      = case when p ? 'logo' then nullif(p->>'logo','') else logo end,
    website   = coalesce(p->>'website', website),
    game_win_points   = greatest(0, coalesce((p->>'game_win_points')::int,   game_win_points)),
    game_loss_points  = greatest(0, coalesce((p->>'game_loss_points')::int,  game_loss_points)),
    match_win_points  = greatest(0, coalesce((p->>'match_win_points')::int,  match_win_points)),
    match_draw_points = greatest(0, coalesce((p->>'match_draw_points')::int, match_draw_points)),
    match_loss_points = greatest(0, coalesce((p->>'match_loss_points')::int, match_loss_points)),
    admin_hash = case when length(coalesce(p->>'new_admin','')) >= 4 then crypt(p->>'new_admin', gen_salt('bf')) else admin_hash end,
    updated_at = now()
  where id = 1;
  return true;
end $$;

create or replace function public.team_save(p_pin text, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare mid uuid; g jsonb; keep uuid[] := '{}'; gid uuid; c club;
begin
  if not _cap_ok(p_pin) then return null; end if;
  if coalesce(btrim(p->>'opponent'),'') = '' then raise exception 'Enter the visiting team'; end if;
  select * into c from club where id = 1;
  mid := nullif(p->>'id','')::uuid;
  if mid is null then
    insert into team_matches(opponent, title, played_on, status, game_loss_points, match_win_points, match_draw_points, match_loss_points)
    values (btrim(p->>'opponent'), nullif(btrim(p->>'title'),''), coalesce(nullif(p->>'played_on','')::date, current_date), coalesce(p->>'status','setup'),
      greatest(0,coalesce((p->>'game_loss_points')::int, c.game_loss_points)), greatest(0,coalesce((p->>'match_win_points')::int, c.match_win_points)),
      greatest(0,coalesce((p->>'match_draw_points')::int, c.match_draw_points)), greatest(0,coalesce((p->>'match_loss_points')::int, c.match_loss_points)))
    returning id into mid;
  else
    update team_matches set opponent = btrim(p->>'opponent'), title = nullif(btrim(p->>'title'),''),
      played_on = coalesce(nullif(p->>'played_on','')::date, played_on), status = coalesce(p->>'status', status),
      game_loss_points  = greatest(0,coalesce((p->>'game_loss_points')::int,  game_loss_points)),
      match_win_points  = greatest(0,coalesce((p->>'match_win_points')::int,  match_win_points)),
      match_draw_points = greatest(0,coalesce((p->>'match_draw_points')::int, match_draw_points)),
      match_loss_points = greatest(0,coalesce((p->>'match_loss_points')::int, match_loss_points))
    where id = mid;
  end if;
  for g in select * from jsonb_array_elements(coalesce(p->'games','[]'::jsonb)) loop
    gid := nullif(g->>'id','')::uuid;
    if gid is null then
      insert into team_games(match_id, seq, size, home_players, away_players, game, legs_to_win, points, planned_board)
      values (mid, coalesce((g->>'seq')::int,1), greatest(1,least(8,coalesce((g->>'size')::int,1))),
        coalesce(array(select jsonb_array_elements_text(g->'home')),'{}'), coalesce(array(select jsonb_array_elements_text(g->'away')),'{}'),
        coalesce((g->>'game')::int,501), greatest(1,coalesce((g->>'legs_to_win')::int,2)), greatest(0,coalesce((g->>'points')::int, c.game_win_points)),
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

-- captains/admin: correct the points of a game already played (e.g. a scoring mix-up)
create or replace function public.team_game_points(p_pin text, p_game uuid, p_points int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _cap_ok(p_pin) then return false; end if;
  update team_games set points = greatest(0, p_points), updated_at = now() where id = p_game;
  return true;
end $$;
revoke all on function public.team_game_points(text,uuid,int) from public;
grant execute on function public.team_game_points(text,uuid,int) to anon, authenticated;
