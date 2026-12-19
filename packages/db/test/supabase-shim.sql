-- The parts of a Supabase project the migrations assume already exist: its API roles, the auth
-- schema, auth.uid(), and its habit of granting everything in public to every API role by
-- default. Test-only; never run against a real project.

do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
  -- The role PostgREST connects as before switching to the role named in the request's token.
  if not exists (select from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit login password 'postgres';
  end if;
end
$$;

grant anon, authenticated, service_role to authenticator;
-- Only connections to the disposable PostgREST fixture get this test capability.
do $$
begin
  execute format('alter role authenticator set app.review_stop_digest = %L',
    encode(sha256(convert_to(repeat('s',64),'UTF8')),'hex'));
end;
$$;
grant usage on schema public to anon, authenticated, service_role;

-- Supabase's defaults. The migrations must stay safe on top of these, so the tests keep them.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

create table auth.users (
  id uuid primary key,
  email text,
  -- As in Supabase's own table: when the account was made, and when it last signed in.
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);

-- Same definition Supabase ships: PostgREST sets request.jwt.claims; older versions set claim.sub.
create function auth.uid()
returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;
