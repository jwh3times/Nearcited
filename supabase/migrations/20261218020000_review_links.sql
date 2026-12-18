-- A transaction is a staff declaration, never proof of purchase or consent.
-- No API role can list tokens or write the clock, destination or review binding.
create table public.review_links (
  token uuid primary key default gen_random_uuid(),
  location_id uuid not null references public.locations(id) on delete cascade,
  transaction_id uuid not null,
  form text not null,
  zone text,
  transaction_day date,
  issued_at timestamptz not null default now(),
  review_id uuid references public.business_reviews(id) on delete set null,
  unique (location_id, transaction_id)
);
alter table public.review_links enable row level security;
revoke all on public.review_links from public, anon, authenticated, service_role;
create policy no_direct_access on public.review_links for all using (false) with check (false);

create function public.issue_review_link(loc uuid, transaction_key uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  destination text;
  verified uuid;
  result uuid;
begin
  select * into l from public.locations where id=loc;
  if not found or auth.uid() is null or public.is_operator()
    or not public.is_org_member(l.organization_id) or transaction_key is null then return null; end if;
  select url into destination from public.listings where location_id=loc and site='google.com';
  if destination is null or destination !~ '^https://(g\.page/r/[A-Za-z0-9_-]+/review/?|search\.google\.com/local/writereview\?placeid=[A-Za-z0-9_-]+)$'
    then return null; end if;

  -- Only bind a current approval. Even a bound link never enables email.
  if not l.paused_by_plan and l.time_zone is not null and exists (
    select 1 from public.memberships m where m.organization_id=l.organization_id and m.role='owner'
    and public.merchant_renewal_at(loc,m.user_id,now())->>'state'='current'
  ) then
    select id into verified from public.business_reviews where location_id=loc and current_review;
  end if;
  insert into public.review_links(location_id,transaction_id,form,zone,transaction_day,review_id)
    values(loc,transaction_key,destination,l.time_zone,(now() at time zone l.time_zone)::date,verified)
    on conflict (location_id,transaction_id) do nothing;
  select token into result from public.review_links
    where location_id=loc and transaction_id=transaction_key and form=destination;
  return result;
end;
$$;
revoke execute on function public.issue_review_link(uuid,uuid) from public,anon,service_role;
grant execute on function public.issue_review_link(uuid,uuid) to authenticated;

-- Opening a copy never refreshes the day, schedules work or exposes a merchant decision.
create function public.open_review_link(link_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('form',r.form,'expired',
    r.transaction_day is distinct from (now() at time zone r.zone)::date or r.zone is null)
  from public.review_links r
    join public.listings s on s.location_id=r.location_id and s.site='google.com' and s.url=r.form
    join public.locations l on l.id=r.location_id
    join public.organizations o on o.id=l.organization_id and o.closing_at is null
  where r.token=link_token;
$$;
revoke execute on function public.open_review_link(uuid) from public,authenticated,service_role;
grant execute on function public.open_review_link(uuid) to anon;
