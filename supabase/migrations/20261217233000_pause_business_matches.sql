-- An unresolved ownership match retires the prior account's approval. Its
-- approval must never revive merely because the other location changes or closes.
-- business_review holds the reference lock and records the new decision. The
-- operator can then verify the rightful claimant with a fresh review.
create function public.pause_business_matches() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.business_reviews
     set current_review = false
   where business_key = new.business_key and current_review
     and organization_id <> new.organization_id;
  return null;
end;
$$;
revoke execute on function public.pause_business_matches() from public, anon, authenticated, service_role;
create trigger pause_business_matches after insert on public.business_reviews
  for each row when (new.status <> 'verified') execute function public.pause_business_matches();
