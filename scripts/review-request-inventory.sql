-- Run with full visibility in a read-only transaction. No contact values leave Postgres.
-- Approved includes scheduled and retryable work. In-flight is a subset of approved.
select
  (select count(*) from public.plans where allowances ? 'review_requests') as plans,
  (select count(*) from public.organizations o left join public.plans p on p.key = o.plan_key
   where (o.allowances -> 'review_requests') is distinct from (p.allowances -> 'review_requests')
  ) as overrides,
  (select count(distinct s.location_id) from public.review_request_settings s
   join public.connections c on c.id = s.connection_id
   where c.status = 'working' and s.released_at is null) as enabled_locations,
  (select count(*) from public.review_request_settings where released_at is null) as receipt_routes,
  (select count(*) from public.customer_contacts where not sample_data) as real_contacts,
  count(*) filter (where status = 'proposed') as proposed,
  count(*) filter (where status = 'approved') as approved,
  count(*) filter (where status = 'approved' and carrying_since is not null) as in_flight
from public.actions
where kind = 'review_request';
