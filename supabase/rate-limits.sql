-- Shared rate limits for sign-in endpoints.
-- The app runs on several Vercel instances, so counters kept in memory reset per
-- instance and on every deploy. These counters live in the database instead.
-- Only the server (service role) can use them. Safe to run more than once.

create table if not exists public.rate_limit_hits (
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);

alter table public.rate_limit_hits enable row level security;
-- No policies: signed-in users and visitors cannot read or write this table.

-- Counts one request for a bucket (for example 'login-ip:1.2.3.4') in the current
-- fixed window and says whether it is still within the limit.
create or replace function public.rate_limit_hit(p_bucket text, p_window_seconds integer, p_max integer)
returns table (allowed boolean, hits integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into public.rate_limit_hits as r (bucket, window_start, hits)
  values (p_bucket, v_window, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;

  -- Occasional cleanup of old windows
  if random() < 0.01 then
    delete from public.rate_limit_hits where window_start < now() - interval '1 day';
  end if;

  return query select v_hits <= p_max, v_hits, v_window + make_interval(secs => p_window_seconds);
end;
$$;

revoke all on function public.rate_limit_hit(text, integer, integer) from public;
revoke all on function public.rate_limit_hit(text, integer, integer) from anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
