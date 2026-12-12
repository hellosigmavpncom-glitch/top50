create table if not exists public.dashboard_history (
  id bigint generated always as identity primary key,
  sampled_at timestamptz not null default now(),
  lucan_count bigint not null check (lucan_count >= 0)
);
create index if not exists dashboard_history_sampled_at_idx on public.dashboard_history (sampled_at desc);
alter table public.dashboard_history enable row level security;
revoke all on table public.dashboard_history from anon, authenticated;
grant select, insert on table public.dashboard_history to service_role;
grant usage, select on sequence public.dashboard_history_id_seq to service_role;
