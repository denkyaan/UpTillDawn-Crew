import {INACTIVE_PREVIEW_FLAG} from '../src/api/native-preview-read-only.ts'
import {sha256Bytes} from '../scripts/main-standalone-asset-evidence.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {inspectMainReadOnlyCloudComparison} from '../scripts/main-standalone-readonly-cloud-proof.mjs'
import {releaseTopology} from '../scripts/standalone-release-plan.mjs'
const t=releaseTopology()
const U=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111'
const legacy=U(1),candidate=U(2),id=U(3)
const key='safe-synthetic-cloudflare-token'
const h=(s,n=64)=>s.repeat(n)
const html='<div id="root"></div><script src="/assets/isolated.js"></script>'
const assetManifest=[['index.html',sha256Bytes(html)],['assets/isolated.js',sha256Bytes('fixture')]]
const plan={worker:t.mainExistingName,origin:t.mainOrigin,deploymentPlanOnly:true,allowCutover:false,
 productionTouched:false,validatedSha:h('a',40),legacy:{versionId:legacy,codeHash:h('c'),percentage:100},
 candidate:{bundleSha256:h('d'),assetsSha256:sha256Bytes(JSON.stringify(assetManifest)),assetManifest,percentage:0}}
const receipt={worker:plan.worker,validatedSha:plan.validatedSha,candidateVersionId:candidate,
 bundleSha256:plan.candidate.bundleSha256,assetsSha256:plan.candidate.assetsSha256,cloudVersionHash:h('f')}
function fixture({wrongSplit=false,wrongHost=false,writeFlag=false,legacyService=false,wrongEdge=false,drift=false,wrongHtml=false,wrongJs=false}={}){
 const edges=[],control=[]
 const fetchImpl=async(raw,input)=>{
  const url=new URL(raw)
  assert.equal(input.method,'GET')
  assert.equal(input.redirect,'error')
  if(url.origin==='https://api.cloudflare.com'){
   assert.equal(input.headers.Authorization,'Bearer '+key)
   assert.ok(url.pathname.includes('/workers/scripts/uptilldawn-main/'))
   const respond=result=>Response.json({success:true,result})
   control.push(url.pathname)
   if(url.pathname.endsWith('/deployments'))return respond({deployments:[{
    id:drift&&control.length>1?U(4):id,strategy:'percentage',
    versions:[{version_id:legacy,percentage:wrongSplit?98:100},{version_id:candidate,percentage:wrongSplit?2:0}]
   }]})
   const selected=url.pathname.split('/').at(-1)
   if(selected===legacy)return respond({id:legacy,resources:{script:{etag:h('c')}}})
   assert.equal(selected,candidate)
   const vars={...t.main.vars,[INACTIVE_PREVIEW_FLAG]:'true'}
   if(writeFlag)vars.UPT_MIGRATION_ALLOW_WRITES='true'
   if(wrongHost)vars.SUPABASE_URL=t.production.vars.SUPABASE_URL
   const bindings=Object.entries(vars).map(([name,text])=>({name,text,type:'plain_text'}))
   if(legacyService)bindings.push({name:'MAIN_AUTH_RUNTIME',type:'service'})
   return respond({id:selected,resources:{script:{etag:h('f')},bindings}})
  }
  assert.equal(url.origin,t.mainOrigin)
  assert.ok(!JSON.stringify(input.headers).includes(key))
  const override=input.headers['Cloudflare-Workers-Version-Overrides']
  edges.push([url.pathname,override??null])
  if(!override)return new Response('Not found',{status:404})
  assert.equal(override,'uptilldawn-main="'+candidate+'"')
  if(url.pathname==='/api/v1/health')return Response.json({service:'uptilldawn-local-first-api'},
   {headers:{'X-UpTillDawn-Auth-Protocol':wrongEdge?'main-auth-native-v1':'native-direct-v1','X-UpTillDawn-Backend-Protocol':'native-http-v1','X-UpTillDawn-Preview-Policy':'native-read-only-v1'}})
  if(url.pathname==='/login')return new Response(wrongHtml?html+' ':html,{headers:{'Content-Type':'text/html'}})
  if(url.pathname==='/assets/isolated.js')return new Response(wrongJs?'stale': 'fixture',{headers:{'Content-Type':'text/javascript'}})
  assert.equal(url.pathname,'/api/v1/session')
  return Response.json({error:'authentication_required'},{status:401})
 }
 return {edges,control,run:()=>inspectMainReadOnlyCloudComparison({plan,receipt,account:h('0',32),token:key,fetchImpl})}
}
test('checks verified default legacy and override-only read paths without any changes',async()=>{
 const x=fixture()
 const result=await x.run()
 assert.equal(result.normalTrafficStayedOnLegacy,true)
 assert.equal(result.standaloneReadOnlyBindingsVerified,true)
 assert.equal(result.allowCutover,false)
 assert.equal(result.authenticatedBehaviorVerified,false)
 assert.equal(x.edges.length,5)
 assert.equal(x.edges[0][1],null)
 assert.ok(x.edges.slice(1).every(e=>e[1]))
 assert.equal(x.control.length,4)
 assert.ok(!JSON.stringify(result).includes(key))
})
test('refuses split other than 100/0 and all unsafe preview binding variants before edge traffic',async()=>{
 for(const option of ['wrongSplit','wrongHost','writeFlag','legacyService']){
  const x=fixture({[option]:true})
  await assert.rejects(x.run(),/MAIN_CLOUD_PREVIEW_/)
  assert.equal(x.edges.length,0)
 }
})
test('a stale edge or deployment drift cannot produce acceptance',async()=>{
 await assert.rejects(fixture({wrongEdge:true}).run(),/DIRECT_EDGE_NOT_SELECTED/)
 await assert.rejects(fixture({drift:true}).run(),/SPLIT_CHANGED_DURING_TEST/)
})

test('rejects a stale login shell or asset even when route and MIME are correct',async()=>{
 await assert.rejects(fixture({wrongHtml:true}).run(),/LOGIN_HTML_HASH/)
 await assert.rejects(fixture({wrongJs:true}).run(),/LOGIN_ASSET_HASH/)
})
