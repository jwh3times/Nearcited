-- Each owner accepts for one organization. Keep their identity through membership changes,
-- and remove the history with the organization. Never infer acceptance from a sign-in.
create table public.terms_acceptances (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid not null,
  version text not null,
  accepted_at timestamptz not null default now(),
  primary key (organization_id, actor_id, version)
);

alter table public.terms_acceptances enable row level security;
revoke all on public.terms_acceptances from public, anon, authenticated, service_role;
grant select on public.terms_acceptances to authenticated, service_role;
create policy "Owners read their own acceptances" on public.terms_acceptances
  for select to authenticated using (
    (select public.is_operator()) or
    (actor_id = (select auth.uid()) and
      public.has_org_role(organization_id, array['owner']::public.member_role[]))
  );

-- Replace this function in a new migration for each material revision. A stale client
-- gets the new requirement back and cannot agree to it on the owner's behalf.
create function public.owner_terms(org uuid, accept_version text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  required_version constant text := '2026-12-17';
begin
  if not public.has_org_role(org, array['owner']::public.member_role[]) then
    return null;
  end if;
  if accept_version = required_version then
    insert into public.terms_acceptances (organization_id, actor_id, version)
    values (org, caller, required_version) on conflict do nothing;
  end if;
  return jsonb_build_object('current_version', required_version, 'history', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'version', a.version, 'actor_id', a.actor_id, 'accepted_at', a.accepted_at
    ) order by a.version desc), '[]'::jsonb)
    from public.terms_acceptances a
    where a.organization_id = org and a.actor_id = caller
  ));
end;
$$;

revoke execute on function public.owner_terms(uuid, text) from public, anon, service_role;
grant execute on function public.owner_terms(uuid, text) to authenticated;
