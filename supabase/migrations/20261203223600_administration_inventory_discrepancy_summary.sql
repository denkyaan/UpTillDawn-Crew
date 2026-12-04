-- Exact aggregate of inventory rows already visible to the Administration user.
-- The result is one JSON value, not a rowset subject to PostgREST's row cap.
create function public.upt_administration_inventory_discrepancy_summary(p_event uuid default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if auth.uid() is null or public.upt_can_manage_administration() is not true then
    raise exception 'Administration access required' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
      'total_items', coalesce(sum(stock.items), 0)::text,
      'groups', coalesce(jsonb_agg(jsonb_build_object(
        'event_id', stock.event_id,
        'event_name', event.name,
        'items', stock.items::text,
        'missing', stock.missing::text,
        'damaged', stock.damaged::text
      ) order by stock.event_id nulls last), '[]'::jsonb)
    )
    from (
      select i.event_id, count(*) as items,
        coalesce(sum(i.missing_quantity), 0) as missing,
        coalesce(sum(i.damaged_quantity), 0) as damaged
      from public.inventory_items i
      where p_event is null or i.event_id = p_event
      group by i.event_id
    ) stock
    left join public.events event on event.id = stock.event_id
  );
end;
$$;

revoke all on function public.upt_administration_inventory_discrepancy_summary(uuid)
from public, anon, service_role;
grant execute on function public.upt_administration_inventory_discrepancy_summary(uuid)
to authenticated;
