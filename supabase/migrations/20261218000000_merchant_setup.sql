-- Owner attestations, never delivery permission. Keep the old receipts on renewal.
create table public.merchant_setups (
  review_id uuid references public.business_reviews on delete cascade,
  owner_id uuid not null,
  version text not null,
  confirmed_at timestamptz not null default now(),
  destination_at timestamptz,
  accepted_at timestamptz,
  previewed_at timestamptz,
  tested_at timestamptz,
  primary key (review_id,owner_id,version)
);
alter table public.merchant_setups enable row level security;
-- No direct client access, including through default Supabase grants.
revoke all on public.merchant_setups from public, anon, authenticated, service_role;
grant select on public.merchant_setups to service_role;

-- The time displayed on the consent page is part of the owner's approval.
create trigger merchant_zone after update of time_zone on public.locations for each row
  when (old.time_zone is distinct from new.time_zone)
  execute function public.expire_business_review();

create function public.merchant_setup(loc uuid, change jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  l public.locations;
  r public.business_reviews;
  s public.merchant_setups;
  actor uuid := auth.uid();
  edition constant text := '2026-12-17';
  destination text;
  stage text;
begin
  select * into l from public.locations where id=loc;
  if not found or actor is null or public.is_operator()
    or not public.has_org_role(l.organization_id,array['owner']::public.member_role[])
    then return null; end if;
  if change is not null then
    select * into l from public.locations where id=loc for update;
  end if;
  select * into r from public.business_reviews where location_id=loc and current_review;
  if not found or public.business_review(loc)->>'status' is distinct from 'verified'
    then return null; end if;

  select url into destination from public.listings where location_id=loc and site='google.com';
  if destination !~* '^https://([a-z0-9-]+\.)*(g\.page|google\.com)/[^[:space:]\\]+$'
    or destination ~* '^https://([^/]+\.)?business\.google\.com/|^https://[^/]+/search/?([?#]|$)'
    then destination := null; end if;

  select * into s from public.merchant_setups
    where review_id=r.id and owner_id=actor and version=edition;
  stage := case
    when r.reviewed_at + interval '1 year' <= now() then 'renew'
    when s.confirmed_at is null then 'contacts'
    when s.destination_at is null then 'destination'
    when s.accepted_at is null then 'agreement'
    when s.previewed_at is null then 'preview'
    when s.tested_at is null then 'test'
    else 'pending' end;

  if change is not null then
    if change->>'review_id' is distinct from r.id::text
      or change->>'version' is distinct from edition
      or change->>'step' is distinct from stage then return null; end if;
    if stage='contacts' then
      -- Compare to independently verified values. Never return unmatched evidence.
      if lower(change->>'reply_email') is distinct from lower(r.evidence->>'reply_email')
        or change->>'postal_address' is distinct from r.evidence->>'postal_address'
        or coalesce(change->>'reply_email','') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
        or length(btrim(coalesce(change->>'postal_address',''))) not between 8 and 300
        then return null; end if;
      insert into public.merchant_setups(review_id,owner_id,version) values(r.id,actor,edition);
    elsif stage='destination' and destination is not null and change->>'url'=destination
      and l.time_zone is not null then
      update public.merchant_setups set destination_at=now()
        where review_id=r.id and owner_id=actor and version=edition;
    elsif stage='agreement' and change @> '{"accepted":true}' then
      update public.merchant_setups set accepted_at=now()
        where review_id=r.id and owner_id=actor and version=edition;
    elsif stage='preview' and change @> '{"approved":true}' then
      update public.merchant_setups set previewed_at=now()
        where review_id=r.id and owner_id=actor and version=edition;
    elsif stage='test' and change->>'code'='482615' then
      -- A fixed sample code exercises the preview only. No mailbox challenge or delivery.
      update public.merchant_setups set tested_at=now()
        where review_id=r.id and owner_id=actor and version=edition;
    else return null; end if;
    return public.merchant_setup(loc);
  end if;
  return jsonb_build_object('review_id',r.id,'version',edition,'step',stage,
    'business',l.name,'zone',l.time_zone,'destination',destination,
    'reply_email',case when s.confirmed_at is not null then r.evidence->>'reply_email' end,
    'postal_address',case when s.confirmed_at is not null then r.evidence->>'postal_address' end,
    'accepted_at',s.accepted_at,'tested_at',s.tested_at);
end;
$$;
revoke execute on function public.merchant_setup(uuid,jsonb) from public, anon, service_role;
grant execute on function public.merchant_setup(uuid,jsonb) to authenticated;
