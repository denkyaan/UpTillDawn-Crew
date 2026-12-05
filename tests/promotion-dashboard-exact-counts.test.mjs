import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../app/(app)/portals/promotion/page.tsx',import.meta.url),'utf8')
test('promotion dashboard uses exact filtered server-side counts, not a capped sample',()=>{
 const migration=readFileSync(new URL('../supabase/migrations/20261205131000_distinguish_new_promotion_task_assignments.sql',import.meta.url),'utf8')
 assert.match(source,/db\.rpc\("upt_my_promotion_assignment_summary"\)/)
 assert.match(source,/summary\?\.unclassified/)
 assert.match(migration,/where a\.user_id=auth\.uid\(\)/)
 assert.match(migration,/a\.portal_scope='promotion' or t\.promotion_only/)
 assert.match(migration,/a\.portal_scope is null and not t\.promotion_only/)
 assert.match(migration,/a\.status='NOT STARTED'/)
 assert.match(migration,/a\.status='IN PROGRESS'/)
 assert.doesNotMatch(migration.split('create function public.upt_my_promotion_assignment_summary()')[1],/\blimit\b/i)
 assert.doesNotMatch(source,/\.limit\(500\)/)
 assert.doesNotMatch(source,/countIsPartial/)
})
