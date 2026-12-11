import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const component=readFileSync(new URL('../components/crew/staff-events-client.tsx',import.meta.url),'utf8')
const sql=readFileSync(new URL('../supabase/migrations/20261211135000_staff_event_capacity_read.sql',import.meta.url),'utf8')

test('staff capacity is not computed from their personal membership rows',()=>{
 assert.match(component,/from\("event_members"\).select\("event_id"\).eq\("user_id",userId\)/)
 assert.match(component,/visible.filter\(e=>e.max_joiners!==null\).map\(e=>e.id\)/)
 assert.match(component,/rpc\("upt_event_staff_capacity",\{p_event_ids:limited\}\)/)
 assert.match(component,/confirmed===undefined\?t.capacityLimit/)
 assert.match(component,/confirmed!==undefined&&confirmed>=event.max_joiners/)
})
test('staff capacity returns only aggregate totals in the existing authenticated event window',()=>{
 assert.match(sql,/returns table\(event_id uuid, confirmed integer\)/i)
 assert.match(sql,/auth.uid\(\) is not null and public.upt_is_approved\(\)/)
 assert.match(sql,/cardinality\(p_event_ids\) between 1 and 1000/)
 assert.match(sql,/e.status<>'archived'/)
 assert.match(sql,/actor.current_time between e.start_at and e.end_at/)
 assert.match(sql,/public.upt_feature_visible\('shifts',e.id,sh.workplace_id\)/)
 assert.match(sql,/revoke all on function public.upt_event_staff_capacity\(uuid\[\]\) from public, anon, authenticated/i)
 assert.match(sql,/grant execute on function public.upt_event_staff_capacity\(uuid\[\]\) to authenticated/i)
})
