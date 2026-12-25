-- Spec 009 (platform admin) and amendment 1, task A1 of plan 009 (009b1).
--
--   * private.platform_admins: the operators who may use /admin. Written only by migration, seed or SQL
--     run by the project owner; no client grant, RLS on with no policy.
--   * private.is_platform_admin() / public.is_platform_admin(): definer checks for auth.uid() only.
--   * public.admin_list_tenants(): every tenant with its plan and money format; no operational tables.
--   * public.set_tenant_currency(tenant, currency): the only writer of tenants.currency. Takes the same
--     per-tenant lock as pos_open_order, is refused while an order is open, updates tenants.currency, resets
--     currency_symbol to the ISO code (amendment 1 point 3, Q-E), then relabels menu_items.currency. No
--     price is converted; order_lines (history) are never touched.
--   * private.admin_audit: log of admin actions (no client access) (set_tenant_currency writes it; 009b2 reuses it).
--     tenant_id has no foreign key on purpose: a row must outlive a deleted tenant.
--   * private.iso_currencies: the ISO 4217 allow-list that set_tenant_currency validates against (active
--     codes in December 2026; no funds, metals, test or "no currency" codes). A later migration adds codes.
--
-- A platform admin is NOT a tenant member, so no RLS policy on orders, order_lines, payments, payment_lines,
-- tables, ... lets them in. Nothing here adds such a policy.
--
-- ERROR CODES (raised with `raise exception '<code>'`, stable message, SQLSTATE, hint; same shape as pos_raise):
--
--   message           SQLSTATE  meaning
--   forbidden         42501     the caller is not a platform admin (also anon: no execute grant -> 42501)
--   invalid_input     22023     null argument, not ^[A-Z]{3}$, or not an ISO 4217 code (detail: tenant_id|currency)
--   not_found         AD001     no such tenant
--   open_orders       AD002     the tenant has an open order; close or cancel it first
--
-- set_tenant_currency to the tenant's current currency is a no-op (checked before open orders, so it never
-- raises open_orders): it returns the format, changes nothing (a manager's own symbol is kept), no audit row.

-- ============================================================ error helper
create function private.admin_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'not_found' then 'AD001'
        when 'open_orders' then 'AD002'
        end,
      hint = case p_code
        when 'forbidden' then 'Not allowed'
        when 'open_orders' then 'Close or cancel the open orders first'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.admin_raise(text, text) from public, anon, authenticated;

-- ============================================================ platform admins
create table private.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
revoke all on private.platform_admins from public, anon, authenticated;
alter table private.platform_admins enable row level security;  -- no policies: nobody but the owner

create function private.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.platform_admins where user_id = (select auth.uid()));
$$;
revoke all on function private.is_platform_admin() from public, anon, authenticated;

-- The proxy and the server guard call this one. No argument: it answers for the caller only.
create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin();
$$;
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

-- ============================================================ audit log
create table private.admin_audit (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid not null,
  action text not null check (length(btrim(action)) between 1 and 80),
  tenant_id uuid,
  at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb
);
create index admin_audit_tenant_idx on private.admin_audit (tenant_id, at desc);
create index admin_audit_at_idx on private.admin_audit (at desc);
revoke all on private.admin_audit from public, anon, authenticated;
alter table private.admin_audit enable row level security;  -- no policies

-- ============================================================ ISO 4217 allow-list
create table private.iso_currencies (code text primary key check (code ~ '^[A-Z]{3}$'));
revoke all on private.iso_currencies from public, anon, authenticated;
alter table private.iso_currencies enable row level security;  -- no policies
insert into private.iso_currencies (code)
select unnest(string_to_array(
  'AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP '
  || 'CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL '
  || 'HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD '
  || 'MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR '
  || 'PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND '
  || 'TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VED VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW ZWG', ' '));

-- ============================================================ admin_list_tenants
create function public.admin_list_tenants()
returns table (
  id uuid, name text, slug text, timezone text, plan_code text, is_demo boolean,
  currency text, currency_symbol text, symbol_position text, symbol_space boolean,
  decimal_separator text, thousands_separator text, created_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  return query
    select t.id, t.name, t.slug, t.timezone, t.plan_code::text, t.is_demo,
           t.currency, t.currency_symbol, t.symbol_position, t.symbol_space,
           t.decimal_separator, t.thousands_separator, t.created_at
    from public.tenants t
    order by t.created_at, t.id;
end $$;
revoke all on function public.admin_list_tenants() from public, anon;
grant execute on function public.admin_list_tenants() to authenticated;

-- ============================================================ set_tenant_currency
create function public.set_tenant_currency(p_tenant_id uuid, p_currency text)
returns table (
  currency text, currency_symbol text, symbol_position text, symbol_space boolean,
  decimal_separator text, thousands_separator text
)
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.tenants;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or not exists (select 1 from private.iso_currencies c where c.code = p_currency) then
    perform private.admin_raise('invalid_input', 'currency');
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then
    perform private.admin_raise('not_found');
  end if;

  -- The same per-tenant lock as pos_open_order (create the counter row if missing, hold its row lock until
  -- the end of the transaction). An opener that got in first has committed its order before we look below;
  -- one that comes later waits here for us and then sees the new currency.
  insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)
  on conflict (tenant_id) do update set last_number = private.order_counters.last_number;

  select * into v_old from public.tenants where id = p_tenant_id for update;
  if v_old.currency <> p_currency then
    if exists (select 1 from public.orders where tenant_id = p_tenant_id and status = 'open') then
      perform private.admin_raise('open_orders');
    end if;

    -- tenants first, so the currency trigger on menu_items accepts the relabel
    update public.tenants t set currency = p_currency, currency_symbol = p_currency where t.id = p_tenant_id;
    update public.menu_items m set currency = p_currency where m.tenant_id = p_tenant_id and m.currency <> p_currency;

    insert into private.admin_audit (admin_user_id, action, tenant_id, details)
    values ((select auth.uid()), 'set_tenant_currency', p_tenant_id, jsonb_build_object(
      'from', v_old.currency, 'to', p_currency, 'previous_symbol', v_old.currency_symbol));
  end if;

  return query
    select t.currency, t.currency_symbol, t.symbol_position, t.symbol_space, t.decimal_separator, t.thousands_separator
    from public.tenants t where t.id = p_tenant_id;
end $$;
revoke all on function public.set_tenant_currency(uuid, text) from public, anon;
grant execute on function public.set_tenant_currency(uuid, text) to authenticated;

-- The tenant row is locked `for update` above. Item and line writers now read it `for share`, so an insert of
-- a menu item or order line that races with a currency change waits for it and then sees the new currency
-- (without this, an item could commit in the old currency just after the relabel). Same function as in
-- 20261227000000, one clause added.
create or replace function private.enforce_tenant_currency() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_currency text;
begin
  select currency into v_currency from public.tenants where id = new.tenant_id for share;
  -- an unknown tenant is left to the foreign key
  if v_currency is not null and new.currency is distinct from v_currency then
    raise exception 'currency_mismatch' using errcode = '23514', hint = 'currency mismatch', detail = 'expected=' || v_currency;
  end if;
  return new;
end $$;
