-- The owner can run this file before deployment. Reapplying it preserves the digest.
-- No API role may read or change the expected value, including the service role.
create table if not exists public.review_stop_config (
  singleton boolean primary key default true check (singleton),
  digest text not null check (digest ~ '^[0-9a-f]{64}$')
);
alter table public.review_stop_config enable row level security;
revoke all on public.review_stop_config from public, anon, authenticated, service_role;
drop policy if exists no_direct_access on public.review_stop_config;
create policy no_direct_access on public.review_stop_config for all using (false) with check (false);
