import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {encode} from '../lib/migration/wire.ts'
import {getRedirectError} from 'next/dist/client/components/redirect.js'
import {ChecklistItemMutationUnconfirmed} from '../lib/crew/checklist-item-mutation.ts'
import {TaskRemovalUnconfirmed} from '../lib/crew/task-assignment-confirmation.ts'
import {EventDocumentArchiveUnconfirmed,EventDocumentUnconfirmed} from '../lib/crew/event-document-write-confirmation.ts'

const path=name=>new URL('../app/api/migration/'+name+'/route.ts',import.meta.url).href
const calls=[]
let actionFailure=null,blocked=false,failure=null,user={isOwner:true},hasMakerSession=true,pageAccess={ok:true}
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
 fixtureAction:async()=>{const result=contacted('action',{ok:true});if(actionFailure)throw actionFailure;return result},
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
const boundaryPath=new URL('../lib/migration/main-qa-boundary.ts',import.meta.url).href
const boundaryHook=registerHooks({resolve(id,ctx,next){
 if(id==='server-only'&&ctx.parentURL===boundaryPath)return {url:'data:text/javascript,export{}',shortCircuit:true}
 return next(id,ctx)
}})
const {migrationMainQa,migrationRequestAllowed}=await import(boundaryPath).finally(()=>boundaryHook.deregister())

const url='https://fixture.invalid/api/migration'
function lookup(id,args=[]){
 return new Request(url+'/view-data',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id,args})})
}
function command(headers){
 const form=new FormData()
 form.set('_id','fixture')
 form.set('_args',JSON.stringify(encode([],form)))
 return new Request(url+'/actions',{method:'POST',body:form,headers})
}
function reset(){
 calls.length=0
 actionFailure=null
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


test('Next action handoff reports uncertain document and checklist writes in the active language, without replay',async()=>{
 for(const [fixtureError,status,code,lang,copy] of [
  [new ChecklistItemMutationUnconfirmed('read'),503,'checklist_item_read_unconfirmed','de',/Checklistenpunkt/],
  [new ChecklistItemMutationUnconfirmed('cleanup'),409,'checklist_item_cleanup_unconfirmed','en',/Do not repeat/],
  [new TaskRemovalUnconfirmed(),409,'task_removal_unconfirmed','fr',/Vérifiez les tâches/],
  [new EventDocumentArchiveUnconfirmed('cleanup'),409,'document_cleanup_unconfirmed','nl',/Archiveer het niet opnieuw/],
  [new EventDocumentUnconfirmed(),409,'document_unconfirmed','en',/Reload the documents/],
 ]){
  reset();actionFailure=fixtureError
  const body=await expectStatus(await action(command({cookie:'uptilldawn-language='+lang,'accept-language':'nl'})),status)
  assert.equal(body.code,code)
  assert.match(body.error,copy)
  assert.equal(body.refresh,undefined)
  assert.equal(body.redirect,undefined)
  assert.deepEqual(calls,['gate','session','action'])
 }
})

test('Next action handoff preserves valid same-origin navigation and reports invalid destinations as JSON',async()=>{
 for(const [target,expected] of [
  ['/administration/events?view=active#upcoming','/administration/events?view=active#upcoming'],
  ['https://uptilldawn-main.uptilldawn.workers.dev/administration/contracts?tab=overview','/administration/contracts?tab=overview'],
  ['https://service.invalid/finish',null],
  ['https://',null],
  ['',null],
 ]){
  reset();actionFailure=getRedirectError(target,'replace')
  const result=await expectStatus(await action(command()),expected===null?422:200)
  if(expected===null){assert.equal(result.code,'action_failed');assert.equal(result.redirect,undefined)}
  else assert.deepEqual(result,{redirect:expected})
  assert.deepEqual(calls,['gate','session','action'])
 }
})


test('Next migration boundary recognizes only the exact existing Main and database pairing with a same-origin request',t=>{
 for(const key of ['NEXT_PUBLIC_APP_URL','NEXT_PUBLIC_SUPABASE_URL']){
  const prior=process.env[key]
  t.after(()=>{if(prior===undefined)delete process.env[key];else process.env[key]=prior})
 }
 const main='https://uptilldawn-main.uptilldawn.workers.dev'
 const database='https://npbjrtiolqperdgljnhi.supabase.co'
 const endpoint='/api/migration/actions'
 const call=(target,headers)=>migrationRequestAllowed(new Request(target,{method:'POST',headers}))
 process.env.NEXT_PUBLIC_APP_URL=main
 process.env.NEXT_PUBLIC_SUPABASE_URL=database
 assert.equal(migrationMainQa(),true)
 assert.equal(call(main+endpoint,{origin:main,'sec-fetch-site':'same-origin'}),true)
 assert.equal(call(main+endpoint,{origin:main}),true)
 assert.equal(call(main+endpoint,{origin:main,'sec-fetch-site':'same-site'}),false)
 assert.equal(call(main+endpoint,{'sec-fetch-site':'same-origin'}),false)
 assert.equal(call('https://fixture.invalid'+endpoint,{origin:main}),false)
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://database.fixture.invalid'
 assert.equal(migrationMainQa(),false)
 assert.equal(call(main+endpoint,{origin:main}),false)
 process.env.NEXT_PUBLIC_SUPABASE_URL=database
 process.env.NEXT_PUBLIC_APP_URL='https://fixture.invalid'
 assert.equal(migrationMainQa(),false)
})
