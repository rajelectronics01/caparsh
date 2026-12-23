-- Parsh CA Tracker: tell friends when someone studies.
-- Whenever a new study session is saved, the database calls the `notify-friends` Edge Function, which sends a push
-- notification to the saver's linked friends. Run after supabase/schema.sql and supabase/reminders.sql
-- (it reuses the Vault secret 'cron_secret' created there).

create table if not exists public.notify_log (
  sender_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (sender_id, recipient_id)
);
-- Only the Edge Function (service role) touches this table.
alter table public.notify_log enable row level security;

create or replace function public.notify_friends_on_session() returns trigger
language plpgsql security definer set search_path = public, extensions, vault, net as $fn$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'cron_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url := 'https://ektelxzuktmnbihwaglx.supabase.co/functions/v1/notify-friends',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    body := jsonb_build_object('user_id', new.user_id, 'data', new.data)
  );
  return new;
exception when others then
  return new; -- an alert problem must never stop a study session from saving
end
$fn$;

drop trigger if exists notify_friends_after_session on public.records;
create trigger notify_friends_after_session
  after insert on public.records
  for each row when (new.collection = 'sessions')
  execute function public.notify_friends_on_session();

-- Ticking lectures in the Lecture Tracker saves a chapter, not a session, so it needs its own alert.
-- Only lectures ticked by hand count (they carry a "doneAt" date); "Fix my progress" syncs carry none, so catching up
-- the tracker never announces lectures you watched weeks ago.
create or replace function public.ticked_lectures(d jsonb) returns int
language sql immutable as $f$
  select count(*)::int from jsonb_array_elements(coalesce(d->'lectures', '[]'::jsonb)) l
  where l->>'done' = 'true' and l->>'doneAt' is not null
$f$;

create or replace function public.notify_friends_on_ticks() returns trigger
language plpgsql security definer set search_path = public, extensions, vault, net as $fn$
declare
  secret text;
  gained int;
  latest text;
begin
  gained := public.ticked_lectures(new.data) - case when tg_op = 'UPDATE' then public.ticked_lectures(old.data) else 0 end;
  if gained <= 0 then return new; end if;
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'cron_secret';
  if secret is null then return new; end if;
  select max(l->>'doneAt') into latest from jsonb_array_elements(new.data->'lectures') l where l->>'done' = 'true';
  perform net.http_post(
    url := 'https://ektelxzuktmnbihwaglx.supabase.co/functions/v1/notify-friends',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || secret),
    body := jsonb_build_object('user_id', new.user_id, 'data', jsonb_build_object(
      'subjectId', new.data->>'subjectId', 'durationMin', 0, 'lecturesCompleted', gained, 'date', latest, 'activity', 'lecture', 'topic', ''))
  );
  return new;
exception when others then
  return new;
end
$fn$;

drop trigger if exists notify_friends_after_ticks on public.records;
create trigger notify_friends_after_ticks
  after insert or update on public.records
  for each row when (new.collection = 'chapters')
  execute function public.notify_friends_on_ticks();
