import test,{after,before} from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {sealIntegrationSecrets,openIntegrationSecrets} from '../lib/administration/integration-crypto.ts'

const source=new URL('../lib/administration/integration-store.ts',import.meta.url).href
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
  if(id==='@/lib/supabase/crew-server')return {url:'data:text/javascript,export%20const%20createClient=()=>{}',shortCircuit:true}
  if(id==='@/lib/request-deadline'||id.startsWith('@/lib/administration/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const store=await import(source).finally(()=>hook.deregister())
const key=Buffer.alloc(32,7).toString('base64')
const keyName='UPT_INTEGRATION_ENCRYPTION_KEY'
const originalKey=process.env[keyName]
before(()=>{process.env[keyName]=key})
after(()=>{if(originalKey===undefined)delete process.env[keyName];else process.env[keyName]=originalKey})
const stamp='2026-03-16T18:00:00Z'
const event='10000000-0000-4000-8000-000000000001',post='10000000-0000-4000-8000-000000000002',claim='10000000-0000-4000-8000-000000000003'
const sumup={SUMUP_API_KEY:'synthetic-sumup-key',SUMUP_MERCHANT_CODE:'fixture-merchant'}
const weeztix={
 WEEZTIX_ACCESS_TOKEN:'fixture-current-token',WEEZTIX_ACTIVE_EVENT_ID:event,WEEZTIX_SCANNING_ENABLED:'true',
 WEEZTIX_CLIENT_ID:'fixture-client-id',WEEZTIX_CLIENT_SECRET:'fixture-client-secret',
}
const rotated={...weeztix,WEEZTIX_REFRESH_TOKEN:'fixture-refresh-token',WEEZTIX_TOKEN_EXPIRES_AT:'1790000000'}
const ok=data=>({data,error:null}), err={data:null,error:{message:'fixture unavailable'}}
function rpcFixture(...responses){
 const calls=[]
 return {calls,db:{async rpc(name,args){
  calls.push({name,args})
  assert.ok(responses.length,`Unexpected fixture RPC ${name}`)
  return responses.shift()
 }}}
}
const requests=(f)=>f.calls.map(call=>call.args.p_action)
const sealed=(provider,fields)=>sealIntegrationSecrets(provider,fields,key)

test('integration overview returns only connection metadata, not internal values',async()=>{
 const rows=[
  {provider:'sumup',updated_at:stamp,updated_by:'owner',ciphertext:'fixture-not-returned',credential:'fixture-hidden'},
  {provider:'weeztix',updated_at:stamp,updated_by:null},
 ]
 const f=rpcFixture(ok(rows))
 assert.deepEqual(await store.listIntegrationSummaries(f.db),[
  {provider:'sumup',updated_at:stamp,updated_by:'owner'},
  {provider:'weeztix',updated_at:stamp,updated_by:null},
 ])
 assert.deepEqual(f.calls,[{name:'upt_integration_credentials',args:{p_action:'list',p_provider:null,p_ciphertext:null}}])
 assert.deepEqual(store.managedProviderIds(),['sumup','documenso','banking','weeztix','peppol'])
})

test('failed or incomplete integration summaries do not look like unconfigured providers',async()=>{
 for(const data of [null,[null],[{provider:'unknown',updated_at:stamp}],[{provider:'sumup',updated_at:null}]]){
  await assert.rejects(store.listIntegrationSummaries(rpcFixture(ok(data)).db),/integration_storage_unavailable/)
 }
 await assert.rejects(store.listIntegrationSummaries(rpcFixture(err).db),/integration_storage_unavailable/)
 assert.deepEqual(await store.listIntegrationSummaries(rpcFixture(ok([])).db),[])
})

test('fixture settings are encrypted for storage and success requires a write receipt',async()=>{
 const f=rpcFixture(ok({configured:true}))
 await store.saveIntegrationCredentials(f.db,'sumup',sumup)
 assert.deepEqual(requests(f),['save'])
 const saved=f.calls[0].args
 assert.equal(saved.p_provider,'sumup')
 assert.match(saved.p_ciphertext,/^v1:/)
 assert.ok(!saved.p_ciphertext.includes(sumup.SUMUP_API_KEY))
 assert.deepEqual(await openIntegrationSecrets('sumup',saved.p_ciphertext,key),sumup)
 for(const outcome of [err,ok(null),ok({configured:false}),ok({})]){
  const rejected=rpcFixture(outcome)
  await assert.rejects(store.saveIntegrationCredentials(rejected.db,'sumup',sumup),/integration_storage_unavailable/)
  assert.deepEqual(requests(rejected),['save'])
 }
 const none=rpcFixture()
 await assert.rejects(store.saveIntegrationCredentials(none.db,'sumup',{SUMUP_MERCHANT_CODE:'fixture-merchant'}),/integration_invalid_configuration/)
 assert.deepEqual(none.calls,[])
})

test('changing a Weeztix event preserves a confirmed refresh pair only for the same client',async()=>{
 const previous=await sealed('weeztix',rotated)
 const newEvent=post
 for(const [changes,shouldRetain] of [[{WEEZTIX_ACTIVE_EVENT_ID:newEvent},true],
  [{WEEZTIX_CLIENT_ID:'replacement-client',WEEZTIX_ACTIVE_EVENT_ID:newEvent},false],
  [{WEEZTIX_ACCESS_TOKEN:'replacement-token',WEEZTIX_ACTIVE_EVENT_ID:newEvent},false],
 ]){
  const f=rpcFixture(ok({configured:true,ciphertext:previous}),ok({configured:true}))
  await store.saveIntegrationCredentials(f.db,'weeztix',{...weeztix,...changes})
  assert.deepEqual(requests(f),['read','save'])
  const decoded=await openIntegrationSecrets('weeztix',f.calls[1].args.p_ciphertext,key)
  assert.equal(decoded.WEEZTIX_ACTIVE_EVENT_ID,newEvent)
  assert.equal(decoded.WEEZTIX_REFRESH_TOKEN,shouldRetain?rotated.WEEZTIX_REFRESH_TOKEN:undefined)
  assert.equal(decoded.WEEZTIX_TOKEN_EXPIRES_AT,shouldRetain?rotated.WEEZTIX_TOKEN_EXPIRES_AT:undefined)
 }
 const refused=rpcFixture(err)
 await assert.rejects(store.saveIntegrationCredentials(refused.db,'weeztix',weeztix),/integration_storage_unavailable/)
 assert.deepEqual(requests(refused),['read'])
})

test('the disconnect action requires an explicit confirmation; it does not silently succeed',async()=>{
 for(const bad of [err,ok(null),ok({configured:true})]){
  const f=rpcFixture(bad)
  await assert.rejects(store.disconnectIntegration(f.db,'sumup'),/integration_storage_unavailable/)
  assert.deepEqual(requests(f),['disconnect'])
 }
 const f=rpcFixture(ok({configured:false}))
 await store.disconnectIntegration(f.db,'sumup')
 assert.deepEqual(f.calls[0].args,{p_action:'disconnect',p_provider:'sumup',p_ciphertext:null})
})

test('configuration reads distinguish an unset integration from unavailable or invalid data',async()=>{
 assert.equal(await store.getManagedIntegrationConfig(rpcFixture(ok({configured:false})).db,'sumup'),null)
 const config=rpcFixture(ok({configured:true,ciphertext:await sealed('sumup',sumup)}))
 assert.deepEqual(await store.getManagedIntegrationConfig(config.db,'sumup'),sumup)
 for(const bad of [err,ok(null),ok({configured:true})])
  await assert.rejects(store.getManagedIntegrationConfig(rpcFixture(bad).db,'sumup'),/integration_storage_unavailable/)
 const invalid=rpcFixture(ok({configured:true,ciphertext:await sealed('sumup',{SUMUP_API_KEY:'fixture'})}))
 await assert.rejects(store.getManagedIntegrationConfig(invalid.db,'sumup'),/integration_invalid_configuration/)
 const ready=rpcFixture(ok({configured:true,ciphertext:await sealed('weeztix',weeztix)}))
 assert.equal(await store.weeztixOAuthReadiness(ready.db),true)
 assert.equal(await store.weeztixOAuthReadiness(rpcFixture(ok({configured:false})).db),false)
})

test('the integration audit keeps only supported metadata and cannot imply a usable feed on failure',async()=>{
 const entry={provider:'weeztix',action:'updated',actor_name:'fixture owner',occurred_at:stamp}
 const f=rpcFixture(ok([{...entry,ignored:'fixture-confidential'}]))
 assert.deepEqual(await store.listRecentIntegrationAudit(f.db),[entry])
 assert.deepEqual(f.calls,[{name:'upt_integration_audit_recent',args:{p_limit:15}}])
 for(const response of [err,ok(null),ok([null]),ok([{...entry,action:'other'}]),ok([{...entry,actor_name:null}])])
  await assert.rejects(store.listRecentIntegrationAudit(rpcFixture(response).db),/integration_audit_unavailable/)
})

test('the scoped Weeztix lookup returns only the independently requested event and workplace connection',async()=>{
 const cipher=await sealed('weeztix',rotated)
 const f=rpcFixture(ok({configured:true,ciphertext:cipher}))
 assert.deepEqual(await store.getScopedWeeztixConnection(f.db,event,post),{config:rotated,ciphertext:cipher})
 assert.deepEqual(f.calls,[{name:'upt_weeztix_scan_secrets',args:{p_event_id:event,p_workplace_id:post}}])
 assert.equal(await store.getScopedWeeztixScanConfig(rpcFixture(ok({configured:false})).db,event,post),null)
 const denied=rpcFixture(err)
 await assert.rejects(store.getScopedWeeztixConnection(denied.db,event,post),/weeztix_credentials_forbidden/)
 for(const bad of [null,{configured:true},{configured:true,ciphertext:await sealed('weeztix',{WEEZTIX_ACCESS_TOKEN:'incomplete'})}])
  await assert.rejects(store.getScopedWeeztixConnection(rpcFixture(ok(bad)).db,event,post),/weeztix_credentials_unavailable/)
})

test('the scoped fixture refresh records a claim and replaces an exact prior encrypted record only',async()=>{
 const previous=await sealed('weeztix',weeztix)
 const f=rpcFixture(ok(claim),ok(true),ok(null))
 assert.equal(await store.claimScopedWeeztixRefresh(f.db,event,post),claim)
 assert.equal(await store.commitScopedWeeztixRefresh(f.db,event,post,claim,previous,rotated),true)
 await store.releaseScopedWeeztixRefresh(f.db,event,post,claim)
 assert.deepEqual(f.calls.map(x=>x.name),['upt_weeztix_claim_refresh','upt_weeztix_commit_refresh','upt_weeztix_release_refresh'])
 assert.equal(f.calls[1].args.p_previous_ciphertext,previous)
 assert.deepEqual(await openIntegrationSecrets('weeztix',f.calls[1].args.p_new_ciphertext,key),rotated)
 assert.deepEqual(f.calls[2].args,{p_event_id:event,p_workplace_id:post,p_claim_id:claim})
 assert.equal(await store.claimScopedWeeztixRefresh(rpcFixture(ok(null)).db,event,post),null)
 assert.equal(await store.commitScopedWeeztixRefresh(rpcFixture(ok(false)).db,event,post,claim,previous,rotated),false)
 await assert.rejects(store.claimScopedWeeztixRefresh(rpcFixture(err).db,event,post),/weeztix_refresh_unavailable/)
 await assert.rejects(store.commitScopedWeeztixRefresh(rpcFixture(err).db,event,post,claim,previous,rotated),/weeztix_refresh_unavailable/)
 await assert.rejects(store.commitScopedWeeztixRefresh(rpcFixture().db,event,post,claim,previous,{}),/weeztix_invalid_rotation/)
})

test('signed scanner lease uses one abortable, scoped database attempt',async()=>{
 const signal=new AbortController().signal
 const seen=[]
 const db={rpc(name,args){
  seen.push([name,args])
  return {retry(enabled){seen.push(['retry',enabled]);return this},abortSignal(transport){
   seen.push(['signal',transport])
   return Promise.resolve(ok(claim))
  }}
 }}
 assert.equal(await store.claimScopedWeeztixRefresh(db,event,post,signal),claim)
 assert.deepEqual(seen,[['upt_weeztix_claim_refresh',{p_event_id:event,p_workplace_id:post}],['retry',false],['signal',signal]])
 await assert.rejects(store.claimScopedWeeztixRefresh(db,event,post,AbortSignal.abort()),{name:'AbortError'})
 assert.equal(seen.length,3)
})

test('the original connection list requires one confirmed metadata row per provider',async()=>{
 const row={provider:'sumup',updated_at:stamp}
 for(const receipt of [
  {data:[row]},{error:null},{data:[row,{...row,updated_by:'other fixture'}],error:null},
  {data:[{...row,updated_at:'   '}],error:null},
  {data:Array(101).fill(row),error:null},
 ]){
  const f=rpcFixture(receipt)
  await assert.rejects(store.listIntegrationSummaries(f.db),/integration_storage_unavailable/)
  assert.deepEqual(requests(f),['list'])
 }
})
