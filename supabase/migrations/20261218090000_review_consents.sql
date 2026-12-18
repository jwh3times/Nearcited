-- ADR 0037. Independent of the account and of the short-lived cancellation receipt.
create table public.review_consents (
  invitation uuid primary key,
  business_key text not null,
  location_id uuid not null,
  transaction_id uuid not null,
  address_key text not null,
  consent_at timestamptz not null,
  consent_version date not null check (consent_version=date '2026-12-18'),
  zone text not null,
  adult boolean not null,
  nc_resident boolean not null,
  verified_at timestamptz not null,
  withdrawn_at timestamptz,
  outcome text not null check (outcome in ('sample_unsent','cancel','expire','decline','fail')),
  expires_at timestamptz not null,
  hold_case uuid,
  hold_until timestamptz
);
alter table public.review_consents enable row level security;
revoke all on public.review_consents from public,anon,authenticated,service_role;
create policy no_direct_access on public.review_consents for all using (false) with check (false);
create index consent_expiry on public.review_consents(expires_at);

-- Only the synthetic reservation RPC can attest a successful challenge. Its
-- 2026-12-18 form requires both declarations before it issues a code.
create function public.capture_review_consent() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.verified_at is null and new.verified_at is not null then
    insert into public.review_consents (
      invitation,business_key,location_id,transaction_id,address_key,consent_at,
      consent_version,zone,adult,nc_resident,verified_at,outcome,expires_at
    ) values (
      new.token,(select encode(business_key,'hex') from public.business_reviews where id=new.review_id),
      new.location_id,new.transaction_id,new.verification_key,new.requested_at,
      new.consent_version,new.zone,true,true,new.verified_at,'sample_unsent',
      ((new.verified_at at time zone 'UTC') + interval '3 years') at time zone 'UTC'
    );
    new.verification_key := null;
    new.requested_at := null;
    new.consent_version := null;
  elsif old.released_at is null and new.released_at is not null then
    update public.review_consents set outcome=new.release_reason,
      withdrawn_at=case when new.release_reason='cancel' then new.released_at end
      where invitation=new.token;
  end if;
  return new;
end;
$$;
revoke execute on function public.capture_review_consent() from public,anon,authenticated,service_role;
create trigger record_review_consent before update of verified_at,released_at on public.review_links
  for each row execute function public.capture_review_consent();

create function public.review_consent(link_token uuid, fingerprint text) returns jsonb
language sql stable security definer set search_path='' as $$
  select to_jsonb(c) - 'address_key' - 'hold_case' - 'hold_until' from public.review_consents c
  where invitation=link_token and address_key=fingerprint and (expires_at>now() or hold_until>now());
$$;
revoke execute on function public.review_consent(uuid,text) from public,anon,authenticated;
grant execute on function public.review_consent(uuid,text) to service_role;

-- Reference the restricted case file, never its contents. Null ends that case's hold.
create function public.review_consent_hold(link_token uuid, case_id uuid, until_at timestamptz)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if case_id is null then return false; end if;
  if until_at is null then
    update public.review_consents set hold_case=null,hold_until=null
      where invitation=link_token and hold_case=case_id;
  else
    update public.review_consents set hold_case=case_id,hold_until=until_at
      where invitation=link_token and isfinite(until_at) and until_at>now()
        and (expires_at>now() or hold_until>now())
        and (hold_until is null or hold_until<=now() or hold_case=case_id);
  end if;
  return found;
end;
$$;
revoke execute on function public.review_consent_hold(uuid,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.review_consent_hold(uuid,uuid,timestamptz) to service_role;

-- Proposed three-year term for simulations only, pending counsel confirmation.
create or replace function public.drop_spent_contacts() returns integer
language plpgsql security definer set search_path='' as $$
begin
  delete from public.review_consents where expires_at<=now() and (hold_until is null or hold_until<=now());
  -- Pre-migration simulations used ephemeral keys. Never reconstruct their declarations.
  update public.review_links set verification_key=null,requested_at=null,consent_version=null
    where verification_key is not null and verified_at<=now()-interval '3 years';
  delete from public.business_holds where expires_at<=now();
  return public.drop_spent_contacts_only();
end;
$$;
