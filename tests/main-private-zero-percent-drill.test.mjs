import test from 'node:test'
import assert from 'node:assert/strict'
import {drillConfig,rehearse} from '../scripts/main-private-zero-percent-drill.mjs'

const repository='denkyaan/UpTillDawn-Crew',runId='101',attempt='1'
const fixture=drillConfig({repository,runId,attempt})
const uid=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111'
const prior=uid(1),inactive=uid(2)
function fake({collision=false,normalize=false,proveTransport}={}){
 let state,exists=collision,deletes=0,applies=0
 const fetchImpl=async(raw,input)=>{
  const path=new URL(raw).pathname
  assert.ok(path.includes('/workers/scripts/'+fixture.name))
  assert.equal(input.redirect,'error')
  const respond=result=>Response.json({success:true,result})
  if(path.endsWith('/settings'))return exists?respond({}):new Response(null,{status:404})
  if(input.method==='DELETE'){assert.ok(path.endsWith(fixture.name));exists=false;deletes++;return respond({})}
  if(path.endsWith('/subdomain'))return respond({enabled:false,previews_enabled:false})
  if(path.endsWith('/deployments')){
   if(input.method==='GET')return respond({deployments:[state]})
   const body=JSON.parse(input.body)
   assert.deepEqual(body.versions,[{version_id:prior,percentage:100},{version_id:inactive,percentage:0}])
   state={id:uid(5),...body,...(normalize?{versions:[{version_id:prior,percentage:99.99},{version_id:inactive,percentage:0.01}]}:{})}
   return respond(state)
  }
  const id=path.split('/').at(-1)
  assert.ok([prior,inactive].includes(id))
  return respond({id,resources:{script:{etag:(id===prior?'a':'b').repeat(64)}}})
 }
 const apply=async(config,op,value)=>{
  assert.deepEqual(config,fixture)
  assert.equal(op,'deploy')
  applies++;exists=true
  state={id:uid(value==='a'?3:4),strategy:'percentage',versions:[{version_id:value==='a'?prior:inactive,percentage:100}]}
 }
 const run=()=>rehearse({repository,runId,attempt,account:'0'.repeat(32),token:'safe-synthetic-cloudflare-token',apply,proveTransport,fetchImpl})
 return {run,deletes:()=>deletes,applies:()=>applies}
}
test('inert unique fixture confirms exact 0% and never becomes publicly routed',async()=>{
 const x=fake(),r=await x.run()
 assert.equal(r.literalZeroPercentAccepted,true)
 assert.equal(r.fixtureRemoved,true)
 assert.equal(r.mainAndProductionUntouched,true)
 assert.equal(fixture.workers_dev,false)
 assert.equal(fixture.preview_urls,false)
 assert.deepEqual(fixture.routes,[])
 assert.equal(x.deletes(),1)
})
test('unverified zero is a hard failure, and only the disposable fixture is cleaned up',async()=>{
 const x=fake({normalize:true})
 await assert.rejects(x.run(),/EXACT_ZERO_NOT_SUPPORTED/)
 assert.equal(x.deletes(),1)
})
test('no change or deletion if the proposed fixture name already exists',async()=>{
 const x=fake({collision:true})
 await assert.rejects(x.run(),/NAME_COLLISION/)
 assert.equal(x.deletes(),0)
 assert.equal(x.applies(),0)
})

test('private transport failure still cleans up the fixture',async()=>{
 const x=fake({proveTransport:async config=>{assert.equal(config.name,fixture.name);throw Error('BAD_REMOTE_TRANSPORT')}})
 await assert.rejects(x.run(),/BAD_REMOTE_TRANSPORT/)
 assert.equal(x.deletes(),1)
})
