import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {encode} from '../lib/migration/wire.ts'

const path=name=>new URL('../app/api/migration/'+name+'/route.ts',import.meta.url).href
const calls=[]
let blocked=false,failure=null,user={isOwner:true},hasMakerSession=true,pageAccess={ok:true}
function contacted(name,result){
 calls.push(name)
 if(failure===name)throw Error('Local service interruption')
 return result
}
globalThis.__migrationReadFixture={
 migrationRequestAllowed:()=>contacted('gate',!blocked),
 getCurrentUser:async()=>contacted('session',user),
 cookies:async()=>contacted('cookies',new Map([['uptilldawn-god-session',hasMakerSession?{value:'fixture-session'}:undefined],['uptilldawn-last-portal',{value:'administration'}]])),
 createClient:async()=>contacted('client',{rpc:async()=>contacted('rpc',{data:true,error:null})}),
 administrationPageAccess:async()=>contacted('page',pageAccess),
 externalServicesReadiness:()=>[{id:'sumup'},{id:'eventpay'},{id:'documenso'}],
 integrationServicesForWorkspace:(workspace,services)=>contacted('workspace',{workspace,services}),
 loadExternalServicesView:async services=>contacted('integrations',{services}),
 checkSigningConnection:async()=>contacted('signing',{status:'disconnected'}),
 getArtistSigningDispatchPreflight:async input=>contacted('preflight',{ready:false,...input}),
 fixtureAction:async()=>contacted('action',{ok:true}),
}
const mocked={
 '@/lib/migration/main-qa-boundary':['migrationRequestAllowed'],'@/lib/actions/auth':['getCurrentUser'],
 '@/lib/supabase/crew-server':['createClient'],'next/headers':['cookies'],
 '@/lib/administration/page-access':['administrationPageAccess'],
 '@/lib/administration/integration-placement':['integrationServicesForWorkspace'],
 '@/lib/administration/external-services-view-data':['loadExternalServicesView'],
 '@/lib/administration/external-services-readiness':['externalServicesReadiness'],
 '@/lib/administration/documenso':['checkSigningConnection'],
 '@/lib/administration/contract-signing-operator-preflight':['getArtistSigningDispatchPreflight'],
}
const hook=registerHooks({resolve(id,ctx,next){
 if([path('view-data'),path('actions')].includes(ctx.parentURL)){
  const shim=mocked[id]?.map(n=>'export const '+n+'=(...args)=>globalThis.__migrationReadFixture.'+n+'(...args)').join('\n')
  if(shim||id==='@/lib/migration/original-action-registry')return {url:'data:text/javascript,'+encodeURIComponent(shim||
   'export const originalActions={fixture:async()=>globalThis.__migrationReadFixture.fixtureAction}'),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
  if(id==='next/dist/client/components/redirect-error'||id==='next/server')return next(id+'.js',ctx)
 }
 return next(id,ctx)
}})
const {POST:read}=await import(path('view-data'))
const {POST:action}=await import(path('actions')).finally(()=>hook.deregister())

const url='https://fixture.invalid/api/migration'
function lookup(id,args=[]){
 return new Request(url+'/view-data',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,args})})
}
function command(){
 const form=new FormData()
 form.set('_id','fixture')
 form.set('_args',JSON.stringify(encode([],form)))
 return new Request(url+'/actions',{method:'POST',body:form})
}
function reset(){
 calls.length=0
 blocked=false
 failure=null
 user={isOwner:true}
 hasMakerSession=true
 pageAccess={ok:true}
}
async function expectStatus(response,status){
 assert.equal(response.status,status)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 return response.json()
}
test('both original migration routes distinguish unavailable sessions from denied and signed-out sessions',async()=>{
 for(const invoke of [()=>read(lookup('portal-preference')),()=>action(command())]){
  reset();blocked=true
  await expectStatus(await invoke(),403)
  assert.deepEqual(calls,['gate'])
  reset();user=null
  await expectStatus(await invoke(),401)
  assert.deepEqual(calls,['gate','session'])
  reset();failure='session'
  await expectStatus(await invoke(),503)
  assert.deepEqual(calls,['gate','session'])
 }
 reset()
 assert.deepEqual(await expectStatus(await action(command()),200),{value:encode({ok:true},new FormData()),refresh:true})
 assert.deepEqual(calls,['gate','session','action'])
})
test('unavailable Next portal or Maker reads return JSON and preserve explicit denials',async()=>{
 reset();failure='cookies'
 await expectStatus(await read(lookup('portal-preference')),503)
 assert.deepEqual(calls,['gate','session','cookies'])
 reset()
 assert.deepEqual(await expectStatus(await read(lookup('portal-preference')),200),{value:{lastPortal:'administration'}})
 for(const location of ['cookies','client','rpc']){
  reset();failure=location
  await expectStatus(await read(lookup('god-session-rpc',['upt_god_session_valid'])),503)
  assert.equal(calls.at(-1),location)
 }
 reset();user={isOwner:false}
 await expectStatus(await read(lookup('god-session-rpc',['upt_god_session_valid'])),403)
 assert.deepEqual(calls,['gate','session'])
 reset();failure='page'
 await expectStatus(await read(lookup('signing-connection')),503)
 assert.deepEqual(calls,['gate','session','page'])
})

test('existing Next Maker session outcomes keep their exact status without extra reads',async()=>{
 reset();hasMakerSession=false
 for(const [operation,data] of [['upt_god_session_valid',false],['upt_god_upload_security_audit',[]]]){
  assert.deepEqual(await expectStatus(await read(lookup('god-session-rpc',[operation])),200),{value:{data,error:null}})
 }
 assert.deepEqual(calls,['gate','session','cookies','gate','session','cookies'])
 reset()
 assert.deepEqual(await expectStatus(await read(lookup('god-session-rpc',['upt_god_session_valid'])),200),{value:{data:true,error:null}})
 assert.deepEqual(calls,['gate','session','cookies','client','rpc'])
 reset();pageAccess={ok:false,status:403}
 await expectStatus(await read(lookup('signing-connection')),403)
 assert.deepEqual(calls,['gate','session','page'])
})

test('Next integration and signing panels retain their allowed scope and recover independently',async()=>{
 reset();pageAccess={ok:false,status:403}
 assert.equal((await expectStatus(await read(lookup('external-services',['sales'])),200)).value.workspace,'sales')
 assert.deepEqual(calls,['gate','session','page','workspace'])
 reset();pageAccess={ok:false,status:403}
 const ownServices=await expectStatus(await read(lookup('external-services-view',[[{id:'sumup'},{id:'eventpay'}]])),200)
 assert.deepEqual(ownServices.value.services,[{id:'sumup'},{id:'eventpay'}])
 assert.deepEqual(calls,['gate','session','page','integrations'])
 reset();pageAccess={ok:false,status:403}
 await expectStatus(await read(lookup('signing-connection')),403)
 assert.deepEqual(calls,['gate','session','page'])
 reset();failure='signing'
 await expectStatus(await read(lookup('signing-connection')),503)
 reset()
 assert.deepEqual(await expectStatus(await read(lookup('signing-connection')),200),{value:{status:'disconnected'}})
 const dossier={bookingId:'10000000-0000-4000-8000-000000000001',agreementVersionId:'10000000-0000-4000-8000-000000000002'}
 reset()
 await expectStatus(await read(lookup('artist-signing-preflight',[{bookingId:dossier.bookingId}])),400)
 assert.deepEqual(calls,['gate','session','page'])
 assert.deepEqual(await expectStatus(await read(lookup('artist-signing-preflight',[dossier])),200),{value:{ready:false,...dossier}})
})
