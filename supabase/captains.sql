-- DartsLive: named captains, each with their own PIN. Run after team.sql. Safe to run again.
-- © 2026 Adrian Stillwell. All rights reserved.

create table if not exists public.captains (
  id          bigserial primary key,
  name        text not null,
  pin_hash    text not null,
  active      boolean not null default true,
  created_at  timestamptz default now()
);
alter table public.captains enable row level security;
revoke all on public.captains from anon, authenticated;

-- who a captain/admin PIN belongs to: 'Admin', a captain's name, or null (wrong PIN – counted)
create or replace function public._cap_who(p_pin text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare a text; c text; nm text;
begin
  if (select count(*) from pin_attempts where board = -1 and at > now() - interval '10 minutes') >= 8 then
    raise exception 'Too many wrong PINs. Try again in 10 minutes.';
  end if;
  if p_pin is null or p_pin = '' then insert into pin_attempts(board) values (-1); return null; end if;
  select admin_hash, captain_hash into a, c from club where id = 1;
  if a is not null and crypt(p_pin, a) = a then return 'Admin'; end if;
  select name into nm from captains where active and crypt(p_pin, pin_hash) = pin_hash order by id limit 1;
  if nm is not null then return nm; end if;
  if c is not null and crypt(p_pin, c) = c then return 'Captain'; end if;
  insert into pin_attempts(board) values (-1);
  return null;
end $$;
revoke all on function public._cap_who(text) from public, anon, authenticated;

create or replace function public._cap_ok(p_pin text)
returns boolean language sql security definer set search_path = public as $$ select _cap_who(p_pin) is not null $$;
revoke all on function public._cap_ok(text) from public, anon, authenticated;

create or replace function public.captain_who(p_pin text)
returns text language sql security definer set search_path = public as $$ select _cap_who(p_pin) $$;

create or replace function public.admin_captains(p_admin text)
returns table(id bigint, name text, active boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(0, p_admin) then return; end if;
  return query select c.id, c.name, c.active from captains c order by c.name;
end $$;

create or replace function public.admin_save_captain(p_admin text, p_id bigint, p_name text, p_pin text, p_active boolean)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if not _pin_ok(0, p_admin) then return false; end if;
  if p_id is null then
    if coalesce(btrim(p_name),'') = '' then raise exception 'Enter the captain''s name'; end if;
    if length(coalesce(p_pin,'')) < 4 then raise exception 'Captain PINs need 4 or more characters'; end if;
    insert into captains(name, pin_hash, active) values (btrim(p_name), crypt(p_pin, gen_salt('bf')), coalesce(p_active, true));
  else
    update captains set name = coalesce(nullif(btrim(p_name),''), name), active = coalesce(p_active, active),
      pin_hash = case when length(coalesce(p_pin,'')) >= 4 then crypt(p_pin, gen_salt('bf')) else pin_hash end
    where id = p_id;
  end if;
  return true;
end $$;

create or replace function public.admin_delete_captain(p_admin text, p_id bigint)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not _pin_ok(0, p_admin) then return false; end if;
  delete from captains where id = p_id;
  return true;
end $$;

revoke all on function public.captain_who(text), public.admin_captains(text), public.admin_save_captain(text,bigint,text,text,boolean),
  public.admin_delete_captain(text,bigint) from public;
grant execute on function public.captain_who(text), public.admin_captains(text), public.admin_save_captain(text,bigint,text,text,boolean),
  public.admin_delete_captain(text,bigint) to anon, authenticated;
