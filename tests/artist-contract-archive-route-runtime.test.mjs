import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {ContractArchiveReadUnavailable} from '../lib/administration/contract-archive.ts'

const source=new URL('../app/(app)/portals/administration/modules/artists/[id]/agreement/archive/[versionId]/route.ts',import.meta.url).href
const deps={
 'next/navigation':`export function redirect(path){throw Object.assign(Error('redirect'),{path})} export function notFound(){throw Error('notFound')}`,
 '@/lib/actions/auth':"export const getCurrentUser=()=>globalThis.artistArchiveFixture.identity()",
 '@/lib/supabase/crew-server':"export const createClient=()=>globalThis.artistArchiveFixture.client()",
 '@/lib/administration/contract-archive-server':"export const downloadContractArchive=(...args)=>globalThis.artistArchiveFixture.download(...args)",
}
const hooks=registerHooks({resolve(id,context,next){
 if(decodeURI(context.parentURL??'')!==decodeURI(source))return next(id,context)
 if(Object.hasOwn(deps,id))return {url:'data:text/javascript,'+encodeURIComponent(deps[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {GET}=await import(source).finally(()=>hooks.deregister())

const id='7ab3784b-5727-4759-acde-0729a3e52ca6'
const versionId='1c5768e2-4139-495a-878d-a10cb12d923d'
const version={id:versionId,version_number:3,approved_at:'2026-03-05T05:23:00Z'}
const allowed={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const path='artist/'+versionId+'/v3/draft-'+'c'.repeat(64)+'.pdf'
const actor={approved:true,isOwner:false,isAdmin:false,account_blocked:false}

async function fixture(options,verify){
 const steps=[]
 const signals={}
 const db={
  rpc(name){assert.equal(name,'upt_my_portal_assignments');return query('assignment',{data:[allowed],error:null})},
  from(name){assert.equal(name,'admin_artist_agreement_versions');return query('version',{data:version,error:null})}
 }
 function query(key,response){
  steps.push(key)
  const q={
   select(columns){assert.equal(columns,'id,version_number,approved_at');return q},
   eq(col,val){assert.equal(val,{id:versionId,booking_id:id}[col]);return q},
   retry(value){assert.equal(value,false);return q},
   abortSignal(signal){assert.ok(signal instanceof AbortSignal);signals[key]=signal;return q},
   maybeSingle(){return q},
   then(resolve,reject){return Promise.resolve(key===options.stall?new Promise(()=>{}):options[key]??response).then(resolve,reject)}
  }
  return q
 }
 globalThis.artistArchiveFixture={
  identity(){steps.push('identity');return options.stall==='identity'?new Promise(()=>{}):options.actor===undefined?actor:options.actor},
  client(){steps.push('client');return options.client?options.client(db):db},
  download(actual,client,signal){
   assert.equal(actual,path);assert.equal(client,db);signals.download=signal;steps.push('download')
   return options.stall==='download'?new Promise(()=>{}):options.download?options.download(signal):Uint8Array.from([1,2,3])
  }
 }
 const controller=new AbortController()
 const request=new Request('https://fixture.invalid/?path='+encodeURIComponent(options.path??path),{signal:controller.signal})
 try{await verify({run:()=>GET(request,{params:Promise.resolve(options.params??{id,versionId})}),steps,signals,controller})}
 finally{delete globalThis.artistArchiveFixture}
}

test('Artist archive finishes on navigation cancellation without reading the next stage',async()=>{
 for(const [stall,expected] of [
  ['identity',['identity']],
  ['assignment',['identity','client','assignment']],
  ['version',['identity','client','assignment','version']],
  ['download',['identity','client','assignment','version','download']],
 ]){
  await fixture({stall},async({run,steps,signals,controller})=>{
   const pending=run()
   await new Promise(resolve=>setImmediate(resolve))
   assert.deepEqual(steps,expected)
   controller.abort()
   let timer
   try{
    const response=await Promise.race([pending,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('download did not finish on navigation cancellation')),150)})])
    assert.equal(response.status,503)
    assert.equal(response.headers.get('Cache-Control'),'private, no-store')
    assert.deepEqual(steps,expected)
    for(const signal of Object.values(signals))assert.equal(signal.aborted,true)
   }finally{clearTimeout(timer)}
  })
 }
})

test('Artist archive preserves private approved downloads and distinguishes unavailable records from missing',async()=>{
 await fixture({},async({run,steps,signals})=>{
  const response=await run()
  assert.equal(response.status,200)
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  assert.equal(response.headers.get('Content-Disposition'),'attachment; filename="agreement-3.pdf"')
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[1,2,3])
  assert.deepEqual(steps,['identity','client','assignment','version','download'])
  assert.equal(signals.version,signals.assignment)
  assert.equal(signals.download,signals.version)
 })
 for(const [options,error,stepsExpected] of [
  [{assignment:{data:{},error:null}},'access_unavailable',['identity','client','assignment']],
  [{version:{data:{...version,version_number:0},error:null}},'contract_read_unavailable',['identity','client','assignment','version']],
  [{version:{data:null,error:{code:'PGRST000'}}},'contract_read_unavailable',['identity','client','assignment','version']],
 ]){
  await fixture(options,async({run,steps})=>{
   const response=await run()
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{error})
   assert.deepEqual(steps,stepsExpected)
  })
 }
 for(const config of [{assignment:{data:[],error:null}},{actor:null},{version:{data:null,error:null}},{path:''}]){
  await fixture(config,async({run,steps})=>{
   await assert.rejects(run(),{message:('assignment'in config||'actor'in config)?'redirect':'notFound'})
   assert.ok(!steps.includes('download'))
  })
 }
})

test('Artist archive times out a stalled approved record read and cancels that transport',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 await fixture({stall:'version'},async({run,steps,signals})=>{
  const pending=run()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(steps,['identity','client','assignment','version'])
  t.mock.timers.tick(7000)
  const response=await pending
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'contract_read_unavailable'})
  assert.deepEqual(steps,['identity','client','assignment','version'])
  assert.equal(signals.version.aborted,true)
 })
})

test('Original archive requires the exact selected booking version, and invalid or closed documents do not open storage',async()=>{
 for(const [options,stepsExpected] of [
  [{params:{id:'booking not selected',versionId}},[]],
  [{params:{id,versionId:'version not yet assigned'}},[]],
  [{version:{data:{...version,id},error:null}},['identity','client','assignment','version']],
  [{version:{data:{...version,approved_at:null},error:null}},['identity','client','assignment','version']],
  [{version:{data:null,error:{code:'42501'}}},['identity','client','assignment','version']],
  [{path:path.replace('/v3/','/v2/')},['identity','client','assignment','version']],
  [{path:path.replace(versionId,id)},['identity','client','assignment','version']],
  [{path:path.replace(/\.pdf$/,'.xml')},['identity','client','assignment','version']],
 ]){
  await fixture(options,async({run,steps})=>{
   await assert.rejects(run(),{message:'notFound'})
   assert.deepEqual(steps,stepsExpected)
  })
 }
})

test('Original archived contracts handle routine expired account state and unavailable office access without querying the dossier',async()=>{
 for(const [options,location,stepsExpected] of [
  [{actor:null},'/login',['identity']],
  [{actor:{...actor,approved:false}},'/portals',['identity']],
  [{actor:{...actor,account_blocked:true}},'/portals',['identity']],
  [{assignment:{data:[{...allowed,approved:false}],error:null}},'/portals',['identity','client','assignment']],
  [{assignment:{data:[{...allowed,revoked_at:'2026-03-01T10:00:00Z'}],error:null}},'/portals',['identity','client','assignment']],
 ]){
  await fixture(options,async({run,steps})=>{
   await assert.rejects(run(),{message:'redirect',path:location})
   assert.deepEqual(steps,stepsExpected)
  })
 }
 await fixture({assignment:{data:[allowed],error:{code:'PGRST000'}}},async({run,steps})=>{
  const response=await run()
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{error:'access_unavailable'})
  assert.deepEqual(steps,['identity','client','assignment'])
 })
})

test('Original archive represents failed downloads without a public URL and ignores late local setup or storage after navigation',async()=>{
 for(const [read,status,text] of [
  [()=>{throw new ContractArchiveReadUnavailable()},503,'Contract archive temporarily unavailable'],
  [()=>{throw new Error('Storage object no longer exists')},404,'Contract archive unavailable'],
 ]){
  await fixture({download:read},async({run,steps})=>{
   const response=await run()
   assert.equal(response.status,status)
   assert.equal(await response.text(),text)
   assert.equal(response.headers.get('content-disposition'),null)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(steps,['identity','client','assignment','version','download'])
  })
 }
 for(const stage of ['client','download']){
  const entered=Promise.withResolvers(),pending=Promise.withResolvers()
  let captured
  const pause=value=>{captured=value;entered.resolve();return pending.promise}
  await fixture({[stage]:pause},async({run,steps,controller})=>{
   const report=run()
   await entered.promise
   controller.abort()
   try{
    const response=await report
    assert.equal(response.status,503)
    assert.equal(response.headers.get('content-disposition'),null)
    assert.deepEqual(await response.json(),{error:stage==='client'?'access_unavailable':'contract_read_unavailable'})
   }finally{pending.resolve(stage==='client'?captured:new Uint8Array([1,2,3]))}
   await new Promise(setImmediate)
   assert.deepEqual(steps,stage==='client'?['identity','client']:['identity','client','assignment','version','download'])
  })
 }
})
