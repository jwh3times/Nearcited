-- An exhausted pool can reopen. An invitation that already reserved cannot.
-- Keep cancellation available independently of the offer.
create or replace function public.sample_review_place(link_token uuid, change jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  r public.review_links;
  delivery timestamptz;
  op text := change->>'step';
begin
  select o.id into org from public.organizations o
    join public.locations l on l.organization_id=o.id
    join public.review_links t on t.location_id=l.id
    where t.token=link_token and o.is_test for update of o;
  if not found then return false; end if;
  select * into r from public.review_links where token=link_token for update;
  if not found then return false; end if;
  if op in ('cancel','decline','expire','fail') then
    if r.reserved_for is null or r.released_at is not null
      or (op='cancel' and r.cancellation_receipt is distinct from (change->>'receipt')::uuid)
      or (op='expire' and now() < r.reserved_for + interval '15 minutes') then return false; end if;
    update public.review_links set released_at=now(), release_reason=op where token=link_token;
    return true;
  end if;
  if (public.open_review_link(link_token)->'sample_offer') is null then return false; end if;
  delivery := ((r.transaction_day + 1) + time '10:00') at time zone r.zone;
  if coalesce(public.sample_review_pool(org,delivery),0)<1 then return false; end if;
  if op='available' then return r.verified_at is null; end if;
  if op is distinct from 'reserve' or r.verified_at is not null
    or coalesce(change->>'address_key','') !~ '^[a-f0-9]{64}$'
    or change->>'receipt' is null or change->>'consent_version' is null
    or change->>'requested_at' is null then return false; end if;
  update public.review_links set reserved_for=delivery,verified_at=now(),
    verification_key=change->>'address_key',requested_at=(change->>'requested_at')::timestamptz,
    consent_version=(change->>'consent_version')::date,cancellation_receipt=(change->>'receipt')::uuid
    where token=link_token;
  return true;
end;
$$;
