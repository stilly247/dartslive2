-- DartsLive database schema
-- Run once in a new Supabase project: SQL Editor > New query > paste > Run.
-- © 2026 Adrian Stillwell. All rights reserved.

create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------
create table if not exists public.club (
  id          int primary key default 1 check (id = 1),
  name        text not null default 'Turpin''s IBC',
  full_name   text default 'Turpin''s Indoor Bowling Club',
  colour      text default '#5a2a82',
  accent      text default '#e6b33c',
  logo        text,
  website     text default 'https://turpinsibc.com',
  admin_hash  text,
  updated_at  timestamptz default now()
);
insert into public.club (id) values (1) on conflict do nothing;

create table if not exists public.boards (
  id        int primary key,
  name      text not null,
  pin_hash  text,
  active    boolean not null default true
);
insert into public.boards (id, name) values (1,'Board 1'),(2,'Board 2'),(3,'Board 3')
on conflict do nothing;

create table if not exists public.board_live (
  board       int primary key references public.boards(id) on delete cascade,
  view        jsonb,          -- what the big screens show
  match       jsonb,          -- full match state so another tablet can take over
  device      text,           -- which tablet is scoring this board
  updated_at  timestamptz default now()
);

create table if not exists public.results (
  id         bigserial primary key,
  board      int,
  played_at  timestamptz default now(),
  game       int,
  summary    jsonb
);

create table if not exists public.pin_attempts (
  board  int not null,          -- 0 = admin
  at     timestamptz not null default now()
);
create index if not exists pin_attempts_idx on public.pin_attempts (board, at);

-- ---------- access ----------
alter table public.club         enable row level security;
alter table public.boards       enable row level security;
alter table public.board_live   enable row level security;
alter table public.results      enable row level security;
alter table public.pin_attempts enable row level security;

drop policy if exists "public read" on public.club;
drop policy if exists "public read" on public.boards;
drop policy if exists "public read" on public.board_live;
drop policy if exists "public read" on public.results;
create policy "public read" on public.club       for select to anon, authenticated using (true);
create policy "public read" on public.boards     for select to anon, authenticated using (true);
create policy "public read" on public.board_live for select to anon, authenticated using (true);
create policy "public read" on public.results    for select to anon, authenticated using (true);

-- hide the PIN hashes: only these columns are readable
revoke all on public.club, public.boards, public.board_live, public.results, public.pin_attempts from anon, authenticated;
grant select (id, name, full_name, colour, accent, logo, website, updated_at) on public.club to anon, authenticated;
grant select (id, name, active) on public.boards to anon, authenticated;
grant select (board, view, match, updated_at) on public.board_live to anon, authenticated;
grant select on public.results to anon, authenticated;

-- live updates for the big screens
do $$ begin
  alter publication supabase_realtime add table public.board_live;
exception when duplicate_object then null; end $$;

-- ---------- PIN checks (8 wrong tries in 10 minutes locks that board) ----------
create or replace function public._pin_ok(p_board int, p_pin text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  delete from pin_attempts where at < now() - interval '1 day';
  if (select count(*) from pin_attempts where board = p_board and at > now() - interval '10 minutes') >= 8 then
    raise exception 'Too many wrong PINs. Try again in 10 minutes.';
  end if;
  if p_board = 0 then select admin_hash into h from club where id = 1;
  else select pin_hash into h from boards where id = p_board and active; end if;
  if h is not null and p_pin is not null and crypt(p_pin, h) = h then return true; end if;
  insert into pin_attempts(board) values (p_board);
  return false;
end $$;
revoke all on function public._pin_ok(int, text) from public, anon, authenticated;

-- scorer: check PIN and get any match in progress
create or replace function public.board_check(p_board int, p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_board, p_pin) then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'match', (select match from board_live where board = p_board));
end $$;

-- scorer: publish the board after every visit.
-- Returns 'ok', 'pin' (wrong PIN) or 'taken' (another tablet is scoring this board; pass p_force to take over).
create or replace function public.board_push(p_board int, p_pin text, p_view jsonb, p_match jsonb, p_device text, p_force boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare cur board_live;
begin
  if not _pin_ok(p_board, p_pin) then return 'pin'; end if;
  select * into cur from board_live where board = p_board for update;
  if not coalesce(p_force, false) and cur.device is not null and cur.device <> coalesce(p_device,'')
     and cur.match is not null and cur.updated_at > now() - interval '30 minutes' then
    return 'taken';
  end if;
  insert into board_live(board, view, match, device, updated_at) values (p_board, p_view, p_match, p_device, now())
  on conflict (board) do update set view = excluded.view, match = excluded.match, device = excluded.device, updated_at = now();
  return 'ok';
end $$;

-- scorer: save a finished match
create or replace function public.board_result(p_board int, p_pin text, p_game int, p_summary jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(p_board, p_pin) then return false; end if;  -- no raise, so the failed try is counted
  insert into results(board, game, summary) values (p_board, p_game, p_summary);
  return true;
end $$;

-- ---------- admin ----------
create or replace function public.admin_needs_setup()
returns boolean language sql security definer set search_path = public as $$
  select admin_hash is null from club where id = 1;
$$;

create or replace function public.admin_setup(p_new text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if length(coalesce(p_new,'')) < 4 then raise exception 'Use at least 4 characters'; end if;
  update club set admin_hash = crypt(p_new, gen_salt('bf')) where id = 1 and admin_hash is null;
  return found;
end $$;

create or replace function public.admin_check(p_admin text)
returns boolean language sql security definer set search_path = public as $$
  select _pin_ok(0, p_admin);
$$;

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
    admin_hash = case when length(coalesce(p->>'new_admin','')) >= 4 then crypt(p->>'new_admin', gen_salt('bf')) else admin_hash end,
    updated_at = now()
  where id = 1;
  return true;
end $$;

create or replace function public.admin_save_board(p_admin text, p_id int, p_name text, p_pin text, p_active boolean)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if not _pin_ok(0, p_admin) then return false; end if;
  if p_id < 1 or p_id > 99 then raise exception 'Board number must be 1-99'; end if;
  insert into boards(id, name, active) values (p_id, coalesce(nullif(p_name,''), 'Board '||p_id), coalesce(p_active, true))
  on conflict (id) do update set name = coalesce(nullif(p_name,''), boards.name), active = coalesce(p_active, boards.active);
  if length(coalesce(p_pin,'')) >= 4 then
    update boards set pin_hash = crypt(p_pin, gen_salt('bf')) where id = p_id;
    delete from pin_attempts where board = p_id;
  end if;
  return true;
end $$;

create or replace function public.admin_delete_board(p_admin text, p_id int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(0, p_admin) then return false; end if;
  delete from boards where id = p_id;
  return true;
end $$;

create or replace function public.admin_clear_board(p_admin text, p_id int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(0, p_admin) then return false; end if;
  delete from board_live where board = p_id;
  return true;
end $$;

create or replace function public.admin_boards(p_admin text)
returns table(id int, name text, active boolean, has_pin boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(0, p_admin) then return; end if;
  return query select b.id, b.name, b.active, b.pin_hash is not null from boards b order by b.id;
end $$;

revoke all on function public.board_check(int,text), public.board_push(int,text,jsonb,jsonb,text,boolean), public.board_result(int,text,int,jsonb),
  public.admin_needs_setup(), public.admin_setup(text), public.admin_check(text), public.admin_save_club(text,jsonb),
  public.admin_save_board(text,int,text,text,boolean), public.admin_delete_board(text,int), public.admin_clear_board(text,int),
  public.admin_boards(text) from public;
grant execute on function public.board_check(int,text), public.board_push(int,text,jsonb,jsonb,text,boolean), public.board_result(int,text,int,jsonb),
  public.admin_needs_setup(), public.admin_setup(text), public.admin_check(text), public.admin_save_club(text,jsonb),
  public.admin_save_board(text,int,text,text,boolean), public.admin_delete_board(text,int), public.admin_clear_board(text,int),
  public.admin_boards(text) to anon, authenticated;
