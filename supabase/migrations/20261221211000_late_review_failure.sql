-- A definitive failure resolves uncertainty even after the reservation expired.
create or replace function public.reconcile_sample_delivery(action uuid, provider uuid, event text)
returns void language plpgsql security definer set search_path='' as $$
declare
  org uuid;
  delivery public.review_links;
  state text;
  started timestamptz;
  result text;
begin
  if provider is null or event is null or event not in ('accepted','delivered','failed') then return; end if;
  select o.id into org from public.actions a join public.locations l on l.id=a.location_id
    join public.organizations o on o.id=l.organization_id
    where a.id=action and o.is_test for update of o;
  if not found then return; end if;
  select review_delivery into state from public.actions where id=action for update;
  if state is null or state in ('delivered','late','failed') then return; end if;
  select * into delivery from public.review_links where action_id=action for update;
  if not found or (delivery.provider_id is not null and delivery.provider_id<>provider) then return; end if;
  select sample_at into started from public.review_consents where invitation=delivery.token;
  if started is null then return; end if;
  if delivery.provider_id is null then
    update public.review_links set provider_id=provider where token=delivery.token;
  end if;
  result := event;
  if event<>'failed' and started+interval '24 hours'<=public.review_clock() then
    result := case when event='delivered' then 'late' else 'expired' end;
  end if;
  if result='delivered' then
    insert into public.allowance_use(organization_id,kind,month,used)
      values(org,'review_requests',date_trunc('month',delivery.reserved_for at time zone 'UTC')::date,1)
      on conflict(organization_id,kind,month) do update set used=allowance_use.used+1;
  end if;
  update public.actions set review_delivery=result where id=action;
  update public.review_consents set sample_result=result where invitation=delivery.token;
end;
$$;
