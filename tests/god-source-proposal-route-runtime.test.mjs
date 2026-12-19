import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const route=new URL('../app/api/god/source/route.ts',import.meta.url).href
const stub='data:text/javascript,'+encodeURIComponent(`
const fixture=()=>globalThis.__studioSourceProposalFixture
export class StudioError extends Error{
 constructor(message,status=400){super(message);this.status=status}
}
export const studioResponse=(body,status=200)=>Response.json(body,{status})
export const studioFailure=err=>err instanceof StudioError
 ?studioResponse({error:err.message},err.status):studioResponse({error:'Temporarily unavailable'},503)
export async function authorizeStudio(){
 const f=fixture()
 if(!f.session)throw new StudioError('Maker session missing',401)
 return {token:'synthetic-owner-session'}
}
export async function repositoryCredential(){return 'synthetic-inert-github-key-not-valid'}
export const studioBody=request=>request.json()
export const github=(path,key,method='GET',body)=>fixture().github(path,key,method,body)
export const studioManagedGitHubEnv=()=>({})
export const studioPublicRepositoryReader=()=>{throw new Error('Unsupported in proposal fixture')}
`)
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route&&id==='@/lib/god-studio-server')return {url:stub,shortCircuit:true}
 if(context.parentURL===route&&id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {POST}=await import(route).finally(()=>hook.deregister())
const repository='denkyaan/UpTillDawn-Crew',main='a'.repeat(40),tree='b'.repeat(40),commit='c'.repeat(40),target='d'.repeat(40)
const save={action:'save',base:main,title:'Fixture change',changes:[{path:'app/page.tsx',content:'synthetic'}]}
const restore={action:'restore',base:main,target}
const publish={action:'publish',number:449,sha:commit}
const publicationBranch='god-mode/local-rehearsal'

function fixture(t,{failure='',session=true}={}){
 const reads=[],writes=[]
 let branch
 globalThis.__studioSourceProposalFixture={session,async github(path,key,method,body){
  assert.equal(key,'synthetic-inert-github-key-not-valid')
  if(method==='GET')reads.push(path)
  else {
   assert.ok(method==='POST'||method==='PUT','fixture is memory-only')
   writes.push(path)
  }
  if(path==='/git/ref/heads/main')return {object:{sha:failure==='base-changed'?target:main}}
  if(path==='/git/commits/'+main||path==='/git/commits/'+target)return {tree:{sha:failure==='restore-tree'?null:tree}}
  if(path==='/git/trees/'+main+'?recursive=1')return {truncated:failure==='partial-tree',tree:[]}
  if(path==='/git/trees'){
   assert.deepEqual(body,{base_tree:tree,tree:[{path:'app/page.tsx',mode:'100644',type:'blob',content:'synthetic'}]})
   return {sha:failure==='new-tree'?'undefined':tree}
  }
  if(path==='/git/commits'){
   assert.equal(body.tree,tree)
   assert.deepEqual(body.parents,[main])
   return {sha:failure==='new-commit'?null:commit}
  }
  if(path==='/git/refs'){
   assert.equal(body.sha,commit)
   assert.match(body.ref,/^refs\/heads\/god-mode\/\d+-[a-f0-9]{8}$/)
   branch=body.ref.slice('refs/heads/'.length)
   return {ref:body.ref,object:{sha:failure==='ref-sha'?target:commit}}
  }
  if(path==='/pulls'){
   assert.equal(body.head,branch)
   assert.equal(body.base,'main')
   return {number:449,state:failure==='closed'?'closed':'open',
    html_url:failure==='untrusted-url'?'https://unrelated.invalid/pull/449':'https://github.com/'+repository+'/pull/449',
    head:{ref:branch,sha:failure==='head-sha'?target:commit,repo:{full_name:repository}},
    base:{ref:failure==='wrong-base'?'other':'main',repo:{full_name:repository}},
   }
  }
  if(path==='/pulls/449')return {
   number:failure==='wrong-number'?448:449,state:failure==='already-closed'?'closed':'open',
   head:{ref:publicationBranch,sha:failure==='newer-head'?target:commit,repo:{full_name:repository}},
   base:{ref:'main',repo:{full_name:failure==='wrong-base-repo'?'rehearsal/other':repository}},
  }
  if(path==='/actions/workflows/fast-change-validation.yml/runs?head_sha='+commit+'&per_page=100'){
   const ok={id:81,head_sha:commit,head_branch:publicationBranch,event:'pull_request',status:'completed',conclusion:'success'}
   return {workflow_runs:[
    ok,
    {...ok,id:83,head_sha:target,conclusion:'failure'},
    {...ok,id:84,event:'push',conclusion:'failure'},
    ...(failure==='latest-failed'?[{...ok,id:82,conclusion:'failure'}]:[]),
    ...(failure==='latest-pending'?[{...ok,id:82,status:'in_progress',conclusion:null}]:[]),
   ]}
  }
  if(path==='/compare/main...'+commit)return failure==='unknown-comparison'?{}:{behind_by:failure==='behind'?1:0}
  if(path==='/pulls/449/merge'){
   assert.equal(method,'PUT')
   assert.deepEqual(body,{sha:commit,merge_method:'squash'})
   return {merged:true,sha:failure==='unknown-merge'?null:target}
  }
  throw Error('Unexpected mocked route '+path)
 }}
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network disabled for this test')})
 t.after(()=>delete globalThis.__studioSourceProposalFixture)
 return {reads,writes,post:body=>POST(new Request('http://127.0.0.1/api/god/source',{
  method:'POST',body:JSON.stringify(body),
 }))}
}

test('Next source proposals validate input and Main revision before writing any object',async t=>{
 const f=fixture(t,{failure:'base-changed'})
 assert.equal((await f.post({...save,changes:[]})).status,400)
 assert.deepEqual(f.reads,[])
 assert.equal((await f.post(save)).status,409)
 assert.equal((await f.post(restore)).status,409)
 assert.deepEqual(f.writes,[])
})

test('Next source proposals work for saving and restoring on a proposal branch only',async t=>{
 const f=fixture(t)
 for(const body of [save,restore]){
  const r=await f.post(body)
  assert.equal(r.status,200)
  const result=await r.json()
  assert.equal(result.ok,true)
  assert.equal(result.proposal.sha,commit)
  assert.equal(result.proposal.url,'https://github.com/'+repository+'/pull/449')
  assert.match(result.proposal.branch,/^god-mode\//)
 }
 assert.deepEqual(f.writes,['/git/trees','/git/commits','/git/refs','/pulls','/git/commits','/git/refs','/pulls'])
})

for(const [failure,status,steps] of [
 ['partial-tree',409,0],['new-tree',503,1],['new-commit',503,2],['ref-sha',503,3],
 ['untrusted-url',503,4],['head-sha',503,4],['wrong-base',503,4],['closed',503,4],
]){
 test('Next source save does not report success for '+failure,async t=>{
  const f=fixture(t,{failure})
  const r=await f.post(save)
  assert.equal(r.status,status)
  const body=await r.json()
  assert.equal(body.ok,undefined)
  assert.equal(body.proposal,undefined)
  assert.deepEqual(f.writes,['/git/trees','/git/commits','/git/refs','/pulls'].slice(0,steps))
 })
}

test('Next source restore rejects a missing source tree without writing',async t=>{
 const f=fixture(t,{failure:'restore-tree'})
 assert.equal((await f.post(restore)).status,409)
 assert.deepEqual(f.writes,[])
})


for(const [failure,status,readCount] of [
 ['wrong-number',503,1],['wrong-base-repo',409,1],['already-closed',409,1],['newer-head',409,1],
 ['latest-failed',409,2],['latest-pending',409,2],['behind',409,3],['unknown-comparison',503,3],
]){
 test('Next source publication stops when '+failure,async t=>{
  const f=fixture(t,{failure})
  const result=await f.post(publish)
  assert.equal(result.status,status)
  assert.equal((await result.json()).ok,undefined)
  assert.equal(f.reads.length,readCount)
  assert.deepEqual(f.writes,[])
 })
}

test('Next source publication reports an unconfirmed receipt without retrying the write',async t=>{
 const f=fixture(t,{failure:'unknown-merge'})
 const result=await f.post(publish)
 assert.equal(result.status,503)
 assert.equal((await result.json()).ok,undefined)
 assert.deepEqual(f.writes,['/pulls/449/merge'])
})

test('Next source publication accepts only matching proposal, latest exact CI and confirmed receipt',async t=>{
 const anonymous=fixture(t,{session:false})
 assert.equal((await anonymous.post(publish)).status,401)
 assert.deepEqual(anonymous.writes,[])
 globalThis.__studioSourceProposalFixture.session=true
 const result=await anonymous.post(publish)
 assert.equal(result.status,200)
 assert.equal((await result.json()).sha,target)
 assert.deepEqual(anonymous.writes,['/pulls/449/merge'])
})
