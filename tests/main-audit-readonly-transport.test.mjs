import test from 'node:test'
import assert from 'node:assert/strict'
import {mainAuditRequestAllowed} from '../scripts/main-audit-readonly-transport.mjs'
const main='https://uptilldawn-main.uptilldawn.workers.dev'
const database='https://npbjrtiolqperdgljnhi.supabase.co'
const session='/rest/v1/rpc/upt_current_session_context'
const check=(url,method='POST',data='{}',signed=true)=>mainAuditRequestAllowed({
 url:()=>url,method:()=>method,postData:()=>data,headers:()=>signed?{authorization:'Bearer '+('x'.repeat(40))}:{},
})
test('published Main UI can load its authenticated read-only RPC context',()=>{
 assert.ok(check(database+session))
 assert.ok(check(database+'/rest/v1/rpc/upt_my_portal_assignments'))
 assert.ok(check(main+'/api/auth/portal-login'))
 assert.ok(check(main+'/api/migration/view-data'))
 assert.ok(check(main+'/events','GET'))
})
test('published Main browser does not permit provider or business writes',()=>{
 assert.equal(check(database+session,'POST','{}',false),false)
 assert.equal(check(database+session,'POST','{"user":"other"}'),false)
 assert.equal(check(database+session+'?id=other'),false)
 assert.equal(check(database+'/rest/v1/rpc/upt_set_admin_role_mode'),false)
 assert.equal(check(database+'/rest/v1/profiles','PATCH'),false)
 assert.equal(check(main+'/api/migration/actions'),false)
 assert.equal(check('https://crew.uptilldawn.workers.dev/events','GET'),false)
 assert.equal(check('https://provider.invalid'+session),false)
})
