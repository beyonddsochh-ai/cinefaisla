-- ==========================================================================
-- CineFaisla Phase 2 & Phase 3 — PostgreSQL Schema, RLS & Anti-Spam Triggers
-- Preserves exact locked scoring values (0, 30, 60, 80, 100) and formulas.
-- ==========================================================================

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Viewer',
  avatar_url text,
  preferred_lang text not null default 'en' check (preferred_lang in ('en', 'hi')),
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

drop policy if exists "Public profiles are readable" on public.profiles;
create policy "Public profiles are readable" on public.profiles for select using (true);
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles for update using (auth.uid() = id);
drop policy if exists "Users insert own profile" on public.profiles;
create policy "Users insert own profile" on public.profiles for insert with check (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email, 'Viewer'), '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Votes (One rating per account per title, strict locked score values)
create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title_id text not null,
  before_score int check (before_score in (0, 30, 60, 80, 100)),
  after_score int check (after_score in (0, 30, 60, 80, 100)),
  rec int check (rec in (0, 1, 2)),
  ticket_worth int check (ticket_worth in (0, 100, 150, 200, 250, 300, 400, 500)),
  fan text check (fan in ('fan', 'neutral')),
  language text,
  regret boolean,
  family boolean,
  afterparty jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, title_id)
);
alter table public.votes enable row level security;

drop policy if exists "Users read own votes" on public.votes;
create policy "Users read own votes" on public.votes for select using (auth.uid() = user_id);
drop policy if exists "Users insert own votes" on public.votes;
create policy "Users insert own votes" on public.votes for insert with check (auth.uid() = user_id);
drop policy if exists "Users update own votes" on public.votes;
create policy "Users update own votes" on public.votes for update using (auth.uid() = user_id);
drop policy if exists "Users delete own votes" on public.votes;
create policy "Users delete own votes" on public.votes for delete using (auth.uid() = user_id);

-- Rate limiting & manipulation guard on votes
create or replace function public.guard_vote_integrity()
returns trigger language plpgsql security definer set search_path = public as $$
declare recent_count int;
begin
  -- Prevent modifying before_score after after_score is already submitted
  if tg_op = 'UPDATE' and old.after_score is not null and new.before_score is distinct from old.before_score then
    raise exception 'Prediction cannot be changed after review is submitted';
  end if;
  select count(*) into recent_count from public.votes
    where user_id = new.user_id and updated_at > now() - interval '1 hour';
  if recent_count >= 25 then
    raise exception 'Rate limit exceeded: too many vote updates in 1 hour';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_votes on public.votes;
create trigger trg_guard_votes
  before insert or update on public.votes
  for each row execute function public.guard_vote_integrity();

-- 3. Upcoming Hype Votes
create table if not exists public.hype_votes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title_id text not null,
  hype int check (hype in (0, 30, 60, 80, 100)),
  wait boolean,
  updated_at timestamptz not null default now(),
  unique (user_id, title_id)
);
alter table public.hype_votes enable row level security;

drop policy if exists "Users read own hype" on public.hype_votes;
create policy "Users read own hype" on public.hype_votes for select using (auth.uid() = user_id);
drop policy if exists "Users insert own hype" on public.hype_votes;
create policy "Users insert own hype" on public.hype_votes for insert with check (auth.uid() = user_id);
drop policy if exists "Users update own hype" on public.hype_votes;
create policy "Users update own hype" on public.hype_votes for update using (auth.uid() = user_id);
drop policy if exists "Users delete own hype" on public.hype_votes;
create policy "Users delete own hype" on public.hype_votes for delete using (auth.uid() = user_id);

-- 4. Watchlists
create table if not exists public.watchlists (
  user_id uuid not null references auth.users(id) on delete cascade,
  title_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, title_id)
);
alter table public.watchlists enable row level security;

drop policy if exists "Users manage own watchlist" on public.watchlists;
create policy "Users manage own watchlist" on public.watchlists for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 5. Comments, Likes & Moderation Reports
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title_id text not null,
  author_name text not null,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  spoiler boolean not null default false,
  likes_count int not null default 0,
  report_count int not null default 0,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.comments enable row level security;

drop policy if exists "Public read visible comments" on public.comments;
create policy "Public read visible comments" on public.comments for select using (hidden = false or auth.uid() = user_id);
drop policy if exists "Users insert own comments" on public.comments;
create policy "Users insert own comments" on public.comments for insert with check (auth.uid() = user_id);
drop policy if exists "Users delete own comments" on public.comments;
create policy "Users delete own comments" on public.comments for delete using (auth.uid() = user_id);

create or replace function public.guard_comment_spam()
returns trigger language plpgsql security definer set search_path = public as $$
declare recent_comments int;
begin
  if new.body ~* '(https?://|www\.)' then
    raise exception 'External links are not allowed in comments';
  end if;
  select count(*) into recent_comments from public.comments
    where user_id = new.user_id and created_at > now() - interval '1 hour';
  if recent_comments >= 15 then
    raise exception 'Comment rate limit exceeded';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_comments on public.comments;
create trigger trg_guard_comments
  before insert on public.comments
  for each row execute function public.guard_comment_spam();

create table if not exists public.comment_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  comment_id uuid not null references public.comments(id) on delete cascade,
  primary key (user_id, comment_id)
);
alter table public.comment_likes enable row level security;
drop policy if exists "Users read own likes" on public.comment_likes;
create policy "Users read own likes" on public.comment_likes for select using (auth.uid() = user_id);
drop policy if exists "Users toggle own likes" on public.comment_likes;
create policy "Users toggle own likes" on public.comment_likes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.sync_comment_likes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.comments set likes_count = likes_count + 1 where id = new.comment_id;
  elsif tg_op = 'DELETE' then
    update public.comments set likes_count = greatest(0, likes_count - 1) where id = old.comment_id;
  end if;
  return null;
end;
$$;
drop trigger if exists trg_sync_comment_likes on public.comment_likes;
create trigger trg_sync_comment_likes after insert or delete on public.comment_likes for each row execute function public.sync_comment_likes();

create table if not exists public.comment_reports (
  user_id uuid not null references auth.users(id) on delete cascade,
  comment_id uuid not null references public.comments(id) on delete cascade,
  reason text default 'spam',
  created_at timestamptz not null default now(),
  primary key (user_id, comment_id)
);
alter table public.comment_reports enable row level security;
drop policy if exists "Users insert own report" on public.comment_reports;
create policy "Users insert own report" on public.comment_reports for insert with check (auth.uid() = user_id);

create or replace function public.sync_comment_reports()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.comments
    set report_count = report_count + 1,
        hidden = case when report_count + 1 >= 3 then true else hidden end
    where id = new.comment_id;
  return null;
end;
$$;
drop trigger if exists trg_sync_comment_reports on public.comment_reports;
create trigger trg_sync_comment_reports after insert on public.comment_reports for each row execute function public.sync_comment_reports();

-- 6. Daily Poll Votes & Title Requests
create table if not exists public.poll_votes (
  user_id uuid not null references auth.users(id) on delete cascade,
  poll_day text not null,
  choice int not null check (choice between 0 and 3),
  primary key (user_id, poll_day)
);
alter table public.poll_votes enable row level security;
drop policy if exists "Users manage own poll" on public.poll_votes;
create policy "Users manage own poll" on public.poll_votes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.title_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  title text not null check (char_length(trim(title)) between 1 and 150),
  kind text not null,
  year text,
  created_at timestamptz not null default now()
);
alter table public.title_requests enable row level security;
drop policy if exists "Authenticated users insert requests" on public.title_requests;
create policy "Authenticated users insert requests" on public.title_requests for insert with check (auth.uid() = user_id);
drop policy if exists "Users read own requests" on public.title_requests;
create policy "Users read own requests" on public.title_requests for select using (auth.uid() = user_id);

-- 7. Public Aggregated Views (Security Definer RPCs so anon users see aggregates without raw user_ids)
create or replace function public.get_public_stats()
returns table (
  title_id text,
  n bigint,
  score_sum bigint,
  pn bigint,
  pre_sum bigint,
  post_sum bigint,
  fan_n bigint,
  fan_sum bigint,
  non_n bigint,
  non_sum bigint,
  rec_0 bigint,
  rec_1 bigint,
  rec_2 bigint,
  reg_yes bigint,
  reg_n bigint,
  fam_yes bigint,
  fam_n bigint
) language sql security definer set search_path = public as $$
  select
    title_id,
    count(*) filter (where after_score is not null) as n,
    coalesce(sum(after_score) filter (where after_score is not null), 0) as score_sum,
    count(*) filter (where after_score is not null and before_score is not null) as pn,
    coalesce(sum(before_score) filter (where after_score is not null and before_score is not null), 0) as pre_sum,
    coalesce(sum(after_score) filter (where after_score is not null and before_score is not null), 0) as post_sum,
    count(*) filter (where after_score is not null and fan = 'fan') as fan_n,
    coalesce(sum(after_score) filter (where after_score is not null and fan = 'fan'), 0) as fan_sum,
    count(*) filter (where after_score is not null and fan = 'neutral') as non_n,
    coalesce(sum(after_score) filter (where after_score is not null and fan = 'neutral'), 0) as non_sum,
    count(*) filter (where rec = 0) as rec_0,
    count(*) filter (where rec = 1) as rec_1,
    count(*) filter (where rec = 2) as rec_2,
    count(*) filter (where regret = true) as reg_yes,
    count(*) filter (where regret is not null) as reg_n,
    count(*) filter (where family = true) as fam_yes,
    count(*) filter (where family is not null) as fam_n
  from public.votes
  group by title_id;
$$;

create or replace function public.get_public_hype_stats()
returns table (
  title_id text,
  hn bigint,
  hype_sum bigint,
  wn bigint,
  wait_yes bigint
) language sql security definer set search_path = public as $$
  select
    title_id,
    count(*) filter (where hype is not null) as hn,
    coalesce(sum(hype) filter (where hype is not null), 0) as hype_sum,
    count(*) filter (where wait is not null) as wn,
    count(*) filter (where wait = true) as wait_yes
  from public.hype_votes
  group by title_id;
$$;

create or replace function public.get_public_poll_stats(p_day text)
returns table (choice int, cnt bigint)
language sql security definer set search_path = public as $$
  select choice, count(*) as cnt
  from public.poll_votes
  where poll_day = p_day
  group by choice;
$$;

grant execute on function public.get_public_stats() to anon, authenticated;
grant execute on function public.get_public_hype_stats() to anon, authenticated;
grant execute on function public.get_public_poll_stats(text) to anon, authenticated;

-- 8. Self-Service Account Deletion (GDPR / Privacy compliance)
create or replace function public.delete_own_account()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
grant execute on function public.delete_own_account() to authenticated;

