-- Run after all migrations in a Supabase test project with psql or the SQL editor.
do $test$
declare
  subs_rls boolean;
  deliveries_rls boolean;
begin
  select relrowsecurity into subs_rls from pg_class where oid='public.push_subscriptions'::regclass;
  select relrowsecurity into deliveries_rls from pg_class where oid='public.push_deliveries'::regclass;
  if not subs_rls or not deliveries_rls then raise exception 'Push tables must have RLS enabled'; end if;
  if has_table_privilege('anon','public.push_subscriptions','select') or has_table_privilege('authenticated','public.push_subscriptions','select') then
    raise exception 'Push subscription rows must not be client-readable';
  end if;
  if has_table_privilege('anon','public.push_deliveries','select') or has_table_privilege('authenticated','public.push_deliveries','select') then
    raise exception 'Push delivery rows must not be client-readable';
  end if;
  if not has_function_privilege('service_role','public.register_push_subscription(uuid,text,text,text,text,timestamptz,timestamptz)','execute') then
    raise exception 'Server role must be able to register authenticated device subscriptions';
  end if;
  if has_function_privilege('authenticated','public.register_push_subscription(uuid,text,text,text,text,timestamptz,timestamptz)','execute') then
    raise exception 'Client roles must not be able to invoke privileged subscription registration';
  end if;
  if not exists(select 1 from pg_indexes where schemaname='public' and tablename='push_deliveries' and indexdef ilike '%UNIQUE%call_id%recipient_device_id%') then
    raise exception 'A call/device unique index must prevent duplicate push delivery';
  end if;
end;
$test$;
