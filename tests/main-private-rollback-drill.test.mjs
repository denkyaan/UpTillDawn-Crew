import test from 'node:test'
import assert from 'node:assert/strict'
import {drillConfig,rehearse} from '../scripts/main-private-rollback-drill.mjs'

const options={repository:'denkyaan/UpTillDawn-Crew',runId:'1122334455',attempt:'1',
 account:'a'.repeat(32),token:'local-fixture-private-token'}
const uuid=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111'
const version={a:uuid(1),b:uuid(2)}
const hash={a:'a'.repeat(64),b:'b'.repeat(64)}

function control({initial=false,publicPreview=false,staleRestore=false}={}){
 let present=initial,active=version.a,id=3
 const calls=[],operations=[]
 const accountPath='/client/v4/accounts/'+options.account+'/workers/scripts/utd-private-rollback-1122334455-1'
 const fetchImpl=async(raw,input)=>{
  const url=new URL(raw)
  assert.equal(url.origin,'https://api.cloudflare.com')
  assert.equal(input.redirect,'error')
  assert.ok(url.pathname===accountPath||url.pathname.startsWith(accountPath+'/'))
  const route=url.pathname.slice(accountPath.length)
  calls.push([input.method,route])
  const respond=result=>Response.json({success:true,result})
  if(input.method==='DELETE'){
   assert.equal(route,'')
   present=false
   return respond(null)
  }
  assert.equal(input.method,'GET')
  if(!present)return new Response(null,{status:404})
  if(route==='/settings')return respond({})
  if(route==='/subdomain')return respond({enabled:false,previews_enabled:publicPreview})
  if(route==='/deployments')return respond({deployments:[{id:uuid(id),strategy:'percentage',versions:[{version_id:active,percentage:100}]}]})
  if(route.startsWith('/versions/')){
   const v=route.split('/').at(-1)
   return respond({id:v,resources:{script:{etag:v===version.a?hash.a:hash.b}}})
  }
  throw Error('unexpected path')
 }
 const apply=(config,operation,value)=>{
  assert.deepEqual(config,drillConfig(options))
  operations.push([operation,value])
  present=true
  id++
  if(operation==='deploy')active=version[value]
  else{assert.equal(value,version.a);if(!staleRestore)active=version.a}
 }
 return {calls,operations,run:()=>rehearse({...options,fetchImpl,apply})}
}

test('drill cannot target deployed applications or expose a public route',()=>{
 const config=drillConfig({...options,name:'uptilldawn-main'})
 assert.equal(config.name,'utd-private-rollback-1122334455-1')
 assert.deepEqual(config.routes,[])
 assert.equal(config.workers_dev,false)
 assert.equal(config.preview_urls,false)
 assert.throws(()=>drillConfig({...options,runId:'../uptilldawn-main'}),/SCOPE/)
 assert.throws(()=>drillConfig({...options,repository:'fork/UpTillDawn-Crew'}),/SCOPE/)
})

test('verified private rollback reapplies only the exact old immutable version and removes fixture',async()=>{
 const x=control()
 const done=await x.run()
 assert.deepEqual(x.operations,[['deploy','a'],['deploy','b'],['rollback',version.a]])
 assert.deepEqual(x.calls.slice(-2),[['DELETE',''],['GET','/settings']])
 assert.equal(done.versionRollbackVerified,true)
 assert.equal(done.mainRollbackRehearsed,false)
 assert.equal(done.fixtureRemoved,true)
})
test('no deletion on collision, private check or stale version aborts safely',async()=>{
 const inUse=control({initial:true})
 await assert.rejects(inUse.run(),/NAME_COLLISION/)
 assert.deepEqual(inUse.calls,[['GET','/settings']])
 const publicFixture=control({publicPreview:true})
 await assert.rejects(publicFixture.run(),/PUBLIC_ROUTE_FLAG/)
 assert.deepEqual(publicFixture.operations,[['deploy','a']])
 assert.deepEqual(publicFixture.calls.slice(-2),[['DELETE',''],['GET','/settings']])
 const stale=control({staleRestore:true})
 await assert.rejects(stale.run(),/ROLLBACK_MISMATCH/)
 assert.deepEqual(stale.calls.slice(-2),[['DELETE',''],['GET','/settings']])
})
