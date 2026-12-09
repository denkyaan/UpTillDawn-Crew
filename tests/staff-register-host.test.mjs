import test from 'node:test'
import assert from 'node:assert/strict'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'
import {signedStaffRegisterHost,staffRegisterHostOrigin} from '../lib/venue/staff-register-host.ts'

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={enableFor:'main',supabaseUrl:GOD_ENVIRONMENTS.main.supabaseUrl,publishableKey:'sb_publishable_fake',
 writesAllowed:true,testEvent:id(1),testOperator:id(2)}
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
