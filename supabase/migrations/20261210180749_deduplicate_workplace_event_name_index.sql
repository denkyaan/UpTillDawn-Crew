-- Remove only the independently duplicated btree. The unique constraint,
-- all data and the index which backs the constraint remain unchanged.
do $audit$
declare redundant oid:=to_regclass('public.idx_upt_workplaces_event_name');
 canonical oid:=to_regclass('public.workplaces_event_id_name_key');
begin
 if redundant is null then return; end if;
 if not exists(
  select 1 from pg_index a join pg_index b on a.indrelid=b.indrelid
  join pg_class ia on ia.oid=a.indexrelid join pg_class ib on ib.oid=b.indexrelid
  join pg_am am on am.oid=ia.relam and am.oid=ib.relam
  where a.indexrelid=redundant and b.indexrelid=canonical and a.indrelid='public.workplaces'::regclass
   and am.amname='btree' and a.indisvalid and a.indisready and b.indisvalid and b.indisready
   and a.indisunique and b.indisunique and not a.indisreplident and not a.indisclustered
   and a.indnatts=b.indnatts and a.indnkeyatts=b.indnkeyatts and a.indkey=b.indkey
   and a.indclass=b.indclass and a.indcollation=b.indcollation and a.indoption=b.indoption
   and a.indnullsnotdistinct=b.indnullsnotdistinct
   and a.indpred is null and b.indpred is null and a.indexprs is null and b.indexprs is null
   and exists(select 1 from pg_constraint c where c.conindid=canonical and c.contype='u')
   and not exists(select 1 from pg_constraint c where c.conindid=redundant)
   and not exists(select 1 from pg_depend d where d.refclassid='pg_class'::regclass and d.refobjid=redundant)
 ) then raise exception 'Unexpected workplace index metadata; no index removed'; end if;
 perform set_config('lock_timeout','2s',true);
 drop index public.idx_upt_workplaces_event_name restrict;
end
$audit$;
