-- Spec 005 (queue), task Q1, part 1 of 3: the schema.
--
--   * queue_settings, queue_entries, queue_entry_secrets, queue_events.
--   * notifications (the spec 004 outbox) gains the channel 'push', the template 'queue_called' and
--     queue_entry_id; exactly one of reservation_id and queue_entry_id is set. The row never holds the push
--     endpoint (recipient is the literal 'push').
--   * RLS: members with the roles owner, manager, host or waiter read, and only while the plan has the feature
--     `queue`. Nobody writes directly: no insert/update/delete grant and no write policy. Every write is a security
--     definer function (migration 20270104000100). The kitchen/bar role of spec 006 sees nothing.
--   * queue_entry_secrets holds the hash of the guest's private token and the Web Push subscription. RLS is on and
--     there is NO policy: clients get nothing. service_role (the server-only `deliver` job) may select the
--     subscription (and the two key columns needed to filter on it), nothing else; it clears a dead subscription
--     through private-by-grant function queue_clear_push_subscription. It has no delete privilege on purpose: the
--     row also holds the token hash, so deleting it would break the guest's live link (spec AC 4, AC 9).
--
-- Notes for readers of the data model
--   * queue_settings has no row until a manager saves one; private.qu_settings(tenant) returns the defaults then.
--   * queue_entries.position is only an ordering key (max + 1 at join, swapped by "move"); the position a person
--     sees is the rank among waiting entries, computed by the read functions.
--   * queue_entries.expires_at is the end of the opening-hours row the entry joined in (spec 004 AC 2 service-day
--     rule: 18:00-02:00 ends at 02:00), or, on a demo tenant, the earlier of that and joined_at + 30 minutes. Reads
--     report a waiting or called entry past expires_at as 'expired' without writing; the next writer persists it.
--   * Foreign keys to dining_tables are `on delete restrict`, like orders and reservations. The area preference is
--     set to null when its area is deleted.
--   * queue_events has `at` instead of created_at/updated_at: it is append-only.

-- ============================================================ queue_settings
create table public.queue_settings (
  tenant_id uuid primary key references public.tenants(id) on delete restrict,
  accepting boolean not null default true,
  max_waiting int not null default 30 check (max_waiting between 1 and 200),
  max_party int not null default 8 check (max_party between 1 and 50),
  avg_turn_minutes int not null default 60 check (avg_turn_minutes between 5 and 240),
  call_timeout_minutes int not null default 10 check (call_timeout_minutes between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on public.queue_settings
  for each row execute function private.set_updated_at();

-- ============================================================ queue_entries
create table public.queue_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  -- the guest's first name (spec AC 3: 1 to 30 characters)
  name text not null check (name = btrim(name) and length(name) between 1 and 30 and name !~ '[[:cntrl:]]'),
  party int not null check (party between 1 and 99),
  -- E.164, normalised by private.normalize_phone; visible to staff only (spec Q-B)
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  area_id uuid,
  source text not null check (source in ('online', 'door')),
  status text not null default 'waiting' check (status in (
    'waiting', 'called', 'seated', 'no_show', 'left', 'removed', 'expired')),
  -- ordering key, see the notes above
  position bigint not null,
  table_id uuid,
  joined_at timestamptz not null default now(),
  called_at timestamptz,
  closed_at timestamptz,
  expires_at timestamptz not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, area_id) references public.areas (tenant_id, id) on delete set null (area_id),
  foreign key (tenant_id, table_id) references public.dining_tables (tenant_id, id) on delete restrict,
  constraint queue_entries_expires_after_join check (expires_at > joined_at),
  -- called and no_show need the call time, seated its table, the closed statuses their end time (and only they)
  constraint queue_entries_called_has_time check (status not in ('called', 'no_show') or called_at is not null),
  constraint queue_entries_seated_has_table check (status <> 'seated' or table_id is not null),
  constraint queue_entries_closed_at_matches_status check (
    (status in ('seated', 'no_show', 'left', 'removed', 'expired')) = (closed_at is not null)),
  constraint queue_entries_waiting_has_no_call check (status <> 'waiting' or (called_at is null and table_id is null))
);
create index queue_entries_tenant_status_idx on public.queue_entries (tenant_id, status, position);
-- the abuse cap of queue_join counts recent online joins per tenant, whatever their status
create index queue_entries_tenant_online_joined_idx on public.queue_entries (tenant_id, joined_at) where source = 'online';
create index queue_entries_tenant_table_idx on public.queue_entries (tenant_id, table_id) where table_id is not null;
-- Backstop of the lock: one active entry per phone per tenant (spec AC 6).
create unique index queue_entries_one_active_per_phone_idx on public.queue_entries (tenant_id, phone)
  where phone is not null and status in ('waiting', 'called');
create trigger set_updated_at before update on public.queue_entries
  for each row execute function private.set_updated_at();

-- ============================================================ queue_entry_secrets
create table public.queue_entry_secrets (
  entry_id uuid primary key,
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  -- sha256 of the guest's private token; the token itself is never stored
  access_token_hash bytea not null check (octet_length(access_token_hash) = 32),
  -- {endpoint, p256dh, auth}; set by queue_subscribe_push, nulled when the entry closes
  push_subscription jsonb check (jsonb_typeof(push_subscription) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, access_token_hash),
  foreign key (tenant_id, entry_id) references public.queue_entries (tenant_id, id) on delete cascade
);
create trigger set_updated_at before update on public.queue_entry_secrets
  for each row execute function private.set_updated_at();

-- ============================================================ queue_events
create table public.queue_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  entry_id uuid not null,
  -- the user id of the staff member, 'guest', or 'system' (lazy expiry)
  actor text not null check (actor in ('guest', 'system')
    or actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  action text not null check (action in (
    'joined', 'called', 'seated', 'no_show', 'left', 'removed', 'expired', 'moved')),
  -- never the guest's name, phone or subscription
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  at timestamptz not null default now(),
  foreign key (tenant_id, entry_id) references public.queue_entries (tenant_id, id) on delete restrict
);
create index queue_events_entry_idx on public.queue_events (tenant_id, entry_id, at);

-- ============================================================ notifications: push rows for the queue
alter table public.notifications drop constraint notifications_channel_check;
alter table public.notifications drop constraint notifications_template_check;
alter table public.notifications alter column reservation_id drop not null;
alter table public.notifications add column queue_entry_id uuid;
alter table public.notifications
  add constraint notifications_channel_check check (channel in ('email', 'phone', 'push')),
  add constraint notifications_template_check check (template in (
    'reservation_confirmed', 'reservation_requested', 'reservation_declined',
    'reservation_cancelled', 'reservation_changed', 'queue_called')),
  add foreign key (tenant_id, queue_entry_id) references public.queue_entries (tenant_id, id) on delete restrict,
  -- exactly one subject
  add constraint notifications_one_subject check ((reservation_id is null) <> (queue_entry_id is null)),
  -- a queue row is a push row with the queue template and no address: the subscription lives in
  -- queue_entry_secrets and is read by `deliver` only
  add constraint notifications_queue_shape check (
    (queue_entry_id is null and channel <> 'push' and template <> 'queue_called')
    or (queue_entry_id is not null and channel = 'push' and recipient = 'push' and template = 'queue_called'));
create index notifications_queue_entry_idx on public.notifications (tenant_id, queue_entry_id) where queue_entry_id is not null;

-- ============================================================ grants and RLS
revoke all on public.queue_settings, public.queue_entries, public.queue_entry_secrets, public.queue_events
  from anon, authenticated, service_role;

-- every column of these three is safe for the four roles (no hash, no subscription)
grant select on public.queue_settings, public.queue_entries, public.queue_events to authenticated;

-- service_role (`deliver`): the subscription, and the two key columns it filters by. Never the token hash.
grant select (entry_id, tenant_id, push_subscription) on public.queue_entry_secrets to service_role;

alter table public.queue_settings enable row level security;
alter table public.queue_entries enable row level security;
alter table public.queue_entry_secrets enable row level security;  -- NO policy: only definer functions and `deliver`
alter table public.queue_events enable row level security;

-- Select only: owner, manager, host and waiter of the tenant, while its plan has `queue` (spec AC 11).
create policy queue_settings_select on public.queue_settings for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'queue')));
create policy queue_entries_select on public.queue_entries for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'queue')));
create policy queue_events_select on public.queue_events for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'queue')));

-- notifications: a reservation row needs the feature `reservations`, a queue row the feature `queue`.
drop policy notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and ((reservation_id is not null and (select private.tenant_has_feature(tenant_id, 'reservations')))
    or (queue_entry_id is not null and (select private.tenant_has_feature(tenant_id, 'queue')))));
