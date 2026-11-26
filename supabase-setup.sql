-- CrowdTune: run this WHOLE file in Supabase > SQL Editor (safe to run again any time)

-- 1) No duplicate music
alter table public.tracks add column if not exists audio_hash text;
create unique index if not exists tracks_audio_hash_uniq on public.tracks (audio_hash) where audio_hash is not null;

-- 2) Profile photos
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists avatar_key text;
do $$ begin
  drop policy if exists "profiles update own" on public.profiles;
  create policy "profiles update own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
  revoke update on public.profiles from authenticated;
  grant update (username, avatar_url, avatar_key) on public.profiles to authenticated;
exception when others then raise notice 'profile policy step skipped: %', sqlerrm; end $$;

-- 3) Comment replies + likes on comments (works whether comment ids are uuid or text)
do $$ declare t text; begin
  select data_type into t from information_schema.columns where table_schema='public' and table_name='comments' and column_name='id';
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='comments' and column_name='parent_id') then
    execute format('alter table public.comments add column parent_id %s references public.comments(id) on delete cascade', case when t = 'uuid' then 'uuid' else 'text' end);
  end if;
end $$;
alter table public.likes drop constraint if exists likes_target_type_check;
create or replace function public.cleanup_comment_likes() returns trigger language plpgsql security definer set search_path = public as $$
begin delete from public.likes where target_type = 'comment' and target_id::text = old.id::text; return old; exception when others then return old; end $$;
drop trigger if exists comment_likes_cleanup on public.comments;
create trigger comment_likes_cleanup after delete on public.comments for each row execute function public.cleanup_comment_likes();

-- 4) Private messages (only text is stored; photos are never stored)
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  text text not null default '' check (char_length(text) <= 1000),
  has_image boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id),
  check (text <> '' or has_image)
);
create index if not exists messages_pair_idx on public.messages (sender_id, recipient_id, created_at);
create index if not exists messages_rcpt_idx on public.messages (recipient_id, created_at);
alter table public.messages enable row level security;
drop policy if exists "dm read own" on public.messages;
create policy "dm read own" on public.messages for select to authenticated using (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists "dm send" on public.messages;
create policy "dm send" on public.messages for insert to authenticated with check (sender_id = auth.uid());
drop policy if exists "dm delete own" on public.messages;
create policy "dm delete own" on public.messages for delete to authenticated using (sender_id = auth.uid());
grant select, insert, delete on public.messages to authenticated;

create or replace function public.mark_read(other uuid) returns void
language sql security definer set search_path = public as $$
  update public.messages set read_at = now() where recipient_id = auth.uid() and sender_id = other and read_at is null;
$$;
grant execute on function public.mark_read(uuid) to authenticated;

do $$ begin alter publication supabase_realtime add table public.messages;
exception when others then null; end $$;

-- 5) Private live channel that delivers photos (so strangers can't listen in)
do $$ begin
  execute 'drop policy if exists "dm channel read own" on realtime.messages';
  execute $p$create policy "dm channel read own" on realtime.messages for select to authenticated using (realtime.topic() = 'dm-' || auth.uid()::text)$p$;
  execute 'drop policy if exists "dm channel send" on realtime.messages';
  execute $p$create policy "dm channel send" on realtime.messages for insert to authenticated with check (realtime.topic() like 'dm-%')$p$;
exception when others then raise notice 'photo channel policies skipped: %', sqlerrm; end $$;

-- 6) Notifications. Every trigger below swallows its own errors, so a notification problem can NEVER block a message, comment or like.
-- (messages are announced live by the app itself, so the old message trigger is removed)
drop trigger if exists trg_notify_message on public.messages;
drop function if exists public.notify_message();
do $$ begin
  alter table public.notifications drop constraint if exists notifications_type_check;
  alter table public.notifications drop constraint if exists notifications_target_type_check;
exception when others then null; end $$;

create or replace function public.notify_reply() returns trigger language plpgsql security definer set search_path = public as $$
declare pa uuid; ow uuid;
begin
  if new.parent_id is null then return new; end if;
  select user_id into pa from public.comments where id::text = new.parent_id::text;
  if new.target_type = 'track' then select owner_id into ow from public.tracks where id::text = new.target_id::text;
  else select owner_id into ow from public.playlists where id::text = new.target_id::text; end if;
  if pa is not null and pa <> new.user_id and pa is distinct from ow then
    insert into public.notifications (user_id, actor_id, type, target_type, target_id, label)
    values (pa, new.user_id, 'reply', new.target_type, new.target_id::text, left(new.text, 60));
  end if;
  return new;
exception when others then return new; end $$;
drop trigger if exists trg_notify_reply on public.comments;
create trigger trg_notify_reply after insert on public.comments for each row execute function public.notify_reply();

create or replace function public.notify_comment_like() returns trigger language plpgsql security definer set search_path = public as $$
declare ca uuid; tx text;
begin
  if new.target_type <> 'comment' then return new; end if;
  select user_id, left(text, 60) into ca, tx from public.comments where id::text = new.target_id::text;
  if ca is not null and ca <> new.user_id then
    insert into public.notifications (user_id, actor_id, type, target_type, target_id, label)
    values (ca, new.user_id, 'like', 'comment', new.target_id::text, tx);
  end if;
  return new;
exception when others then return new; end $$;
drop trigger if exists trg_notify_comment_like on public.likes;
create trigger trg_notify_comment_like after insert on public.likes for each row execute function public.notify_comment_like();

-- 7) Share a song inside a chat (private or group)
alter table public.messages add column if not exists track_id text;
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%has_image%' loop
    execute format('alter table public.messages drop constraint %I', c.conname);
  end loop;
  alter table public.messages add constraint messages_content_chk check (text <> '' or has_image or track_id is not null);
exception when others then raise notice 'message constraint step skipped: %', sqlerrm; end $$;

-- 8) Group chats (text + shared songs; "seen by" uses each member's last_read_at)
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create table if not exists public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  text text not null default '' check (char_length(text) <= 1000),
  track_id text,
  created_at timestamptz not null default now(),
  check (text <> '' or track_id is not null)
);
create index if not exists group_messages_idx on public.group_messages (group_id, created_at);
create index if not exists group_members_user_idx on public.group_members (user_id);

create or replace function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid());
$$;
grant execute on function public.is_group_member(uuid) to authenticated;

alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.group_messages enable row level security;

drop policy if exists "groups read" on public.groups;
create policy "groups read" on public.groups for select to authenticated using (public.is_group_member(id));
drop policy if exists "groups delete owner" on public.groups;
create policy "groups delete owner" on public.groups for delete to authenticated using (owner_id = auth.uid());
drop policy if exists "gmembers read" on public.group_members;
create policy "gmembers read" on public.group_members for select to authenticated using (public.is_group_member(group_id));
drop policy if exists "gmembers leave" on public.group_members;
create policy "gmembers leave" on public.group_members for delete to authenticated using (user_id = auth.uid());
drop policy if exists "gmsg read" on public.group_messages;
create policy "gmsg read" on public.group_messages for select to authenticated using (public.is_group_member(group_id));
drop policy if exists "gmsg send" on public.group_messages;
create policy "gmsg send" on public.group_messages for insert to authenticated with check (sender_id = auth.uid() and public.is_group_member(group_id));
drop policy if exists "gmsg delete own" on public.group_messages;
create policy "gmsg delete own" on public.group_messages for delete to authenticated using (sender_id = auth.uid());
grant select, delete on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;
grant select, insert, delete on public.group_messages to authenticated;

create or replace function public.create_group(gname text, members uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if gname is null or char_length(btrim(gname)) < 1 then raise exception 'group name required'; end if;
  insert into public.groups (name, owner_id) values (left(btrim(gname), 60), auth.uid()) returning id into gid;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid());
  insert into public.group_members (group_id, user_id)
    select gid, p.id from public.profiles p where p.id = any (coalesce(members, '{}')) and p.id <> auth.uid() limit 49
    on conflict do nothing;
  return gid;
end $$;
grant execute on function public.create_group(text, uuid[]) to authenticated;

create or replace function public.add_group_members(gid uuid, members uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_group_member(gid) then raise exception 'not a member'; end if;
  insert into public.group_members (group_id, user_id)
    select gid, p.id from public.profiles p where p.id = any (coalesce(members, '{}'))
    and (select count(*) from public.group_members where group_id = gid) < 50
    on conflict do nothing;
end $$;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;

create or replace function public.mark_group_read(gid uuid) returns void
language sql security definer set search_path = public as $$
  update public.group_members set last_read_at = now() where group_id = gid and user_id = auth.uid();
$$;
grant execute on function public.mark_group_read(uuid) to authenticated;

do $$ begin alter publication supabase_realtime add table public.group_messages; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.group_members; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.groups; exception when others then null; end $$;

-- 9) Live channels for online status and typing (private: only the right people can join)
--    ct-presence = who is online / what they listen to, pair-* = typing in a private chat, grp-* = typing in a group
create or replace function public.can_use_topic(t text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if t = 'ct-presence' then return auth.uid() is not null;
  elsif t like 'pair-%' then return position(auth.uid()::text in t) > 0;
  elsif t like 'grp-%' then return public.is_group_member(substr(t, 5)::uuid);
  end if;
  return false;
exception when others then return false; end $$;
grant execute on function public.can_use_topic(text) to authenticated;
do $$ begin
  execute 'drop policy if exists "live topics read" on realtime.messages';
  execute $p$create policy "live topics read" on realtime.messages for select to authenticated using (public.can_use_topic(realtime.topic()))$p$;
  execute 'drop policy if exists "live topics send" on realtime.messages';
  execute $p$create policy "live topics send" on realtime.messages for insert to authenticated with check (public.can_use_topic(realtime.topic()))$p$;
exception when others then raise notice 'live channel policies skipped: %', sqlerrm; end $$;

-- 10) Block / unblock members in private chats
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
drop policy if exists "blocks read own" on public.blocks;
create policy "blocks read own" on public.blocks for select to authenticated using (blocker_id = auth.uid());
drop policy if exists "blocks add own" on public.blocks;
create policy "blocks add own" on public.blocks for insert to authenticated with check (blocker_id = auth.uid());
drop policy if exists "blocks remove own" on public.blocks;
create policy "blocks remove own" on public.blocks for delete to authenticated using (blocker_id = auth.uid());
grant select, insert, delete on public.blocks to authenticated;

create or replace function public.is_blocked_pair(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;
grant execute on function public.is_blocked_pair(uuid, uuid) to authenticated;

-- nobody can send a private message across a block (in either direction)
drop policy if exists "dm send" on public.messages;
create policy "dm send" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and not public.is_blocked_pair(sender_id, recipient_id));

-- 11) "Listen together" sessions use a live channel named listen-<host id>
create or replace function public.can_use_topic(t text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if t = 'ct-presence' then return auth.uid() is not null;
  elsif t like 'listen-%' then return auth.uid() is not null;
  elsif t like 'pair-%' then return position(auth.uid()::text in t) > 0;
  elsif t like 'grp-%' then return public.is_group_member(substr(t, 5)::uuid);
  end if;
  return false;
exception when others then return false; end $$;
grant execute on function public.can_use_topic(text) to authenticated;
