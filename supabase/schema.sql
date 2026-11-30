-- Miqat (ميقات) – cloud sync for the planner. Run ONCE in the SAME Supabase project as "Your Love"
-- (Supabase → SQL Editor → New query → paste → Run). Each user only ever sees their own rows.
create table if not exists public.planner_records (
  id          text        not null,
  user_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  type        text        not null,
  data        jsonb       not null,
  updated_at  bigint      not null,
  deleted     boolean     not null default false,
  server_ts   timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists planner_records_pull on public.planner_records (user_id, server_ts);

create or replace function public.planner_touch() returns trigger language plpgsql as $$
begin new.server_ts := clock_timestamp(); return new; end $$;
drop trigger if exists planner_touch on public.planner_records;
create trigger planner_touch before insert or update on public.planner_records for each row execute function public.planner_touch();

alter table public.planner_records enable row level security;
grant select, insert, update, delete on public.planner_records to authenticated;
drop policy if exists "planner own select" on public.planner_records;
drop policy if exists "planner own insert" on public.planner_records;
drop policy if exists "planner own update" on public.planner_records;
drop policy if exists "planner own delete" on public.planner_records;
create policy "planner own select" on public.planner_records for select using (auth.uid() = user_id);
create policy "planner own insert" on public.planner_records for insert with check (auth.uid() = user_id);
create policy "planner own update" on public.planner_records for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "planner own delete" on public.planner_records for delete using (auth.uid() = user_id);
