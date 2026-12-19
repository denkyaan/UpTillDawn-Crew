import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
test('health RPC remains privacy-safe admin-only backend infrastructure',async()=>{
 const source=await readFile(new URL('../supabase/migrations/20260927122752_admin_system_health_snapshot.sql',import.meta.url),'utf8')
 assert.match(source,/not public\.upt_is_admin\(v_actor\)/);assert.match(source,/offline_stale/);assert.match(source,/enabled_push_subscriptions/);assert.doesNotMatch(source,/endpoint|p256dh|auth_key|full_name/)
})
test('retired system-health UI cannot be opened or reached from admin',async()=>{
 const [page,admin]=await Promise.all([readFile(new URL('../app/(app)/admin/health/page.tsx',import.meta.url),'utf8'),readFile(new URL('../app/(app)/admin/page.tsx',import.meta.url),'utf8')])
 assert.match(page,/redirect\('\/admin'\)/);assert.doesNotMatch(page,/Systeemgezondheid|upt_admin_system_health|RealtimeRefresh/);assert.doesNotMatch(admin,/href="\/admin\/health"|Systeemgezondheid/)
})
