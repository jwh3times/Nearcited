-- Keep contacts_to_ask() available to the previous Worker during deployment.
-- A later change of deployment mode or test status cannot turn a receipt into sample data.
create function public.review_contacts_to_ask()
returns table (
  id uuid, organization_id uuid, location_id uuid, address text, masked text, job_day date,
  sample_data boolean
)
language sql stable security definer set search_path = ''
as $$
  select ready.*, c.sample_data
  from public.contacts_to_ask() ready
  join public.customer_contacts c on c.id = ready.id
  order by c.received_at, c.id;
$$;

revoke execute on function public.review_contacts_to_ask() from public, anon, authenticated;
grant execute on function public.review_contacts_to_ask() to service_role;
