import test from 'node:test'
import assert from 'node:assert/strict'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'
import {signedStaffRegisterHost,staffRegisterHostOrigin} from '../lib/venue/staff-register-host.ts'

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={enableFor:'main',supabaseUrl:GOD_ENVIRONMENTS.main.supabaseUrl,publishableKey:'sb_publishable_fake',
 writesAllowed:true,testEvent:id(1),testOperator:id(2),expiresAt:new Date(Date.now()+3600_000).toISOString()}
const on=origin=>new Request(origin+'/api/crew/register/active-register')

test('a Main test register cannot open on the canonical production host under any copied switch',async()=>{
 const prod=on(GOD_ENVIRONMENTS.production.origin)
 for(const enableFor of ['main','production']){
  for(const supabaseUrl of [scope.supabaseUrl,GOD_ENVIRONMENTS.production.supabaseUrl]){
   const config={...scope,enableFor,supabaseUrl}
   assert.equal(staffRegisterHostOrigin(prod,config),null)
   const result=await signedStaffRegisterHost(prod,config,async()=>assert.fail('production must not resolve identity'))
   assert.equal(result.status,404)
  }
 }
 assert.equal(staffRegisterHostOrigin(on(GOD_ENVIRONMENTS.main.origin),scope),GOD_ENVIRONMENTS.main.origin)
 for(const change of [{testOperator:undefined},{testEvent:'all'},{publishableKey:'service-key'},{writesAllowed:false}]){
  const result=await signedStaffRegisterHost(on(GOD_ENVIRONMENTS.main.origin),{...scope,...change},async()=>assert.fail('incomplete config must not resolve identity'))
  assert.equal(result.status,404)
 }
})

test('pilot cutoff is mandatory, UTC and no more than eight hours away',async(t)=>{
 const now=Date.parse('2026-12-10T18:00:00.000Z')
 t.mock.method(Date,'now',()=>now)
 const request=on(GOD_ENVIRONMENTS.main.origin)
 for(const expiresAt of [undefined,'2026-12-10T18:00:00Z','2026-12-11T02:00:00.001Z',
  '2026-12-10T18:30:00+00:00','2026-12-10T18:60:00Z','infinity']){
  assert.equal((await signedStaffRegisterHost(request,{...scope,expiresAt},async()=>assert.fail('closed window must not look up identity'))).status,404)
 }
 assert.equal(staffRegisterHostOrigin(request,{...scope,expiresAt:'2026-12-11T02:00:00Z'}),GOD_ENVIRONMENTS.main.origin)
})

test('an authorization that straddles the deadline cannot reach the register database',async(t)=>{
 const end=Date.parse('2026-12-10T18:00:00Z')
 let now=end-1
 t.mock.method(Date,'now',()=>now)
 const response=await signedStaffRegisterHost(on(GOD_ENVIRONMENTS.main.origin),{...scope,expiresAt:new Date(end).toISOString()},async()=>{
  now=end
  return {id:scope.testOperator,role:'staff',effectiveRole:'staff',owner:false,approved:true,blocked:false,
   rpc:async()=>assert.fail('expired session must not reach register database')}
 })
 assert.equal(response.status,401)
})
