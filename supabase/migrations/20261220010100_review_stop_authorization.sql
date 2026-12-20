-- Only the function owner reads the provisioned digest. An empty table denies every write.
create policy no_direct_access on public.review_stop_config for all using (false) with check (false);

create or replace function public.record_review_stop(capability text, message jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare c public.review_mail_choices;
begin
  if length(coalesce(capability,''))<32 or
    not exists (select 1 from public.review_stop_config
      where digest = encode(sha256(convert_to(capability,'UTF8')),'hex')) then
    raise exception 'denied' using errcode='42501';
  end if;
  if message ? 'stopped' then
    perform public.stop_address(message#>>'{stopped,fingerprint}',message#>>'{stopped,reason}');
  elsif message ? 'opt_out' then
    perform public.opt_out_address((message#>>'{opt_out,organization_id}')::uuid,message#>>'{opt_out,fingerprint}');
  else
    select * into c from public.review_mail_choices where receipt=(message->>'choice')::uuid
      and expires_at>now() and (not message ? 'sender' or fingerprint=message->>'sender');
    if not found then raise exception 'unavailable'; end if;
    if message->>'scope'='cancel' then
      perform public.withdraw_review(c.fingerprint,c.organization_id,c.receipt,null);
    elsif message->>'scope'='business' then
      -- Only legacy links name an entire organization. A signed receipt
      -- follows its verified identity, even if a location changes hands.
      insert into public.business_review_stops values(c.business_key,c.fingerprint) on conflict do nothing;
      perform public.withdraw_review(c.fingerprint,c.organization_id,null,c.business_key);
    else raise exception 'invalid choice'; end if;
  end if;
end;
$$;
revoke execute on function public.record_review_stop(text,jsonb) from public,authenticated,service_role;
grant execute on function public.record_review_stop(text,jsonb) to anon;
