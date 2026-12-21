import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'

const route=new URL('../app/api/god/source/route.ts',import.meta.url).href
const stub='data:text/javascript,'+encodeURIComponent(`
export class StudioError extends Error{
 constructor(message,status=400){super(message);this.status=status}
}
const fixture=()=>globalThis.__godSourceReadFixture
export const studioResponse=(data,status=200)=>Response.json(data,{status})
export const studioFailure=error=>studioResponse({error:error.message},error.status||503)
export const studioBody=()=>{throw new Error('Unexpected write in read-only fixture')}
export const github=()=>{throw new Error('Unexpected GitHub call outside read fixture')}
export const studioManagedGitHubEnv=()=>({})
export const repositoryCredential=async()=>fixture().proposalKey
export async function authorizeStudio(){
 const f=fixture()
 if(!f.session)throw new StudioError('Fixture session required',403)
 return {client:f.db,token:'fixture-owner-session'}
}
export function studioPublicRepositoryReader(credential,allowFallback){
 fixture().initializations.push({credential,allowFallback})
 return {degraded:fixture().degraded,read:fixture().read}
}
`)
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route&&id==='@/lib/god-studio-server')return {url:stub,shortCircuit:true}
 if(context.parentURL===route&&id.startsWith('@/lib/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {GET}=await import(route).finally(()=>hook.deregister())
const head='a'.repeat(40),blob='b'.repeat(40),different='c'.repeat(40)
const key='fixture-personal-repository-credential'
const path='docs/Test document.md'
const content='Uitvoering: élève – Prüfen.'
const bytes=Buffer.from(content)
const goodFile={path,sha:blob,size:bytes.length,encoding:'base64',content:bytes.toString('base64')}
const check={id:1001,name:'CI main',path:'.github/workflows/fast-change-validation.yml',head_sha:head,status:'completed',
 conclusion:'success',html_url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/1001',run_attempt:1}
const treeHead='/git/ref/heads/main',treeRecord=sha=>'/git/trees/'+sha+'?recursive=1'
const fileRecord='/contents/docs/Test%20document.md?ref='+head

function fixture(t,{session=true,responses={},personal={data:null,error:null},degraded=false}={}){
 const requests=[],dbReads=[],initializations=[]
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network use forbidden in this fixture')})
 globalThis.__godSourceReadFixture={session,proposalKey:key,initializations,degraded,
  db:{rpc(name,args){dbReads.push({name,args});return typeof personal==='function'?personal():personal}},
  async read(id){requests.push(id);assert.ok(Object.hasOwn(responses,id),id);return responses[id]},
 }
 t.after(()=>{delete globalThis.__godSourceReadFixture})
 return {requests,dbReads,initializations,get:(props,signal)=>{
  const url=new URL('http://127.0.0.1/api/god/source')
  for(const [field,value] of Object.entries(props??{}))url.searchParams.set(field,value)
  return GET(new Request(url,{signal}))
 }}
}

test('God source stops before credential or provider reads when Maker is absent',async t=>{
 const f=fixture(t,{session:false})
 assert.equal((await f.get({action:'tree'})).status,403)
 assert.deepEqual(f.requests,[]);assert.deepEqual(f.dbReads,[])
})

test('God source status separates absent from uncertain credentials without exposing them',async t=>{
 const f=fixture(t,{personal:{data:key,error:{message:'fixture database error'}}})
 const r=await f.get({action:'connection-status'})
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{credentialStored:null,managedReadStatus:'not-configured'})
 assert.deepEqual(f.requests,[])
 assert.deepEqual(f.dbReads,[{name:'upt_god_repository_secret',args:{p_token:'fixture-owner-session'}}])
})

test('God source tree accepts only editable blob entries and reports degraded connectivity honestly',async t=>{
 const f=fixture(t,{personal:{data:key,error:null},degraded:true,responses:{
  [treeHead]:{object:{sha:head}},[treeRecord(head)]:{sha:head,tree:[
   {path:'docs/a.md',type:'blob',mode:'100644',sha:blob},
   {path:'.env.local',type:'blob',mode:'100644',sha:blob},
   {path:'docs/arbitrary.md',type:'tree',mode:'040000',sha:blob},
   {path:'docs/media.png',type:'blob',mode:'100644',sha:blob},
  ]},
 }})
 const r=await f.get();assert.equal(r.status,200)
 const body=await r.json()
 assert.equal(body.head,head)
 assert.deepEqual(body.files.map(file=>file.path),['docs/a.md'])
 assert.equal(body.connected,false)
 assert.equal(body.credentialStored,true)
 assert.deepEqual(f.requests,[treeHead,treeRecord(head)])
 assert.deepEqual(f.initializations,[{credential:key,allowFallback:true}])
})

test('God source refuses an incomplete tree and does not mistake it for empty',async t=>{
 const f=fixture(t,{responses:{[treeHead]:{object:{sha:head}},[treeRecord(head)]:{truncated:true,tree:[]}}})
 assert.equal((await f.get({action:'tree'})).status,413)
})

test('God source proposal honors the exact pinned revision and never uses anonymous fallback',async t=>{
 const f=fixture(t,{responses:{[treeRecord(head)]:{sha:head,tree:[]}}})
 const r=await f.get({action:'tree',purpose:'proposal',ref:head})
 assert.equal(r.status,200);assert.equal((await r.json()).head,head)
 assert.deepEqual(f.requests,[treeRecord(head)])
 assert.deepEqual(f.dbReads,[])
 assert.deepEqual(f.initializations,[{credential:key,allowFallback:false}])
})

test('God source refuses unsupported or unconfirmed files and returns trusted bytes for the same path',async t=>{
 const responses={[fileRecord]:goodFile}
 const f=fixture(t,{responses})
 const bad=await f.get({action:'file',path,ref:'not-a-revision'})
 assert.equal(bad.status,400);assert.deepEqual(f.requests,[])
 const r=await f.get({action:'file',path,ref:head})
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{path,sha:blob,content})
 responses[fileRecord]={...goodFile,encoding:'none'}
 assert.equal((await f.get({action:'file',path,ref:head})).status,413)
 responses[fileRecord]={...goodFile,path:'docs/other.md'}
 assert.equal((await f.get({action:'file',path,ref:head})).status,503)
 assert.deepEqual(f.requests,[fileRecord,fileRecord,fileRecord])
})

test('God source distinguishes exact CI results, verified empty history and wrong-revision receipts',async t=>{
 const route='/actions/runs?head_sha='+head+'&per_page=100'
 const responses={[route]:{total_count:1,workflow_runs:[check]},
  '/commits?sha=main&per_page=30':[],'/pulls?state=open&per_page=100':[],
 }
 const f=fixture(t,{responses})
 const r=await f.get({action:'checks',sha:head})
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{runs:[check]})
 for(const response of [
  {total_count:1,workflow_runs:[{...check,head_sha:different}]},
  {total_count:101,workflow_runs:[check]},
  {total_count:1,workflow_runs:[]},
  {total_count:0,workflow_runs:[check]},
  {total_count:'1',workflow_runs:[check]},
  {workflow_runs:[]},
  null,
 ]){
  responses[route]=response
  const incomplete=await f.get({action:'checks',sha:head})
  assert.equal(incomplete.status,503)
  assert.equal(Object.hasOwn(await incomplete.json(),'runs'),false)
 }
 responses[route]={total_count:0,workflow_runs:[]}
 const noRuns=await f.get({action:'checks',sha:head})
 assert.equal(noRuns.status,200)
 assert.deepEqual(await noRuns.json(),{runs:[]})
 const empty=await f.get({action:'history'})
 assert.equal(empty.status,200);assert.deepEqual(await empty.json(),{commits:[],pulls:[]})
 responses['/pulls?state=open&per_page=100']=null
 assert.equal((await f.get({action:'history'})).status,503)
 assert.equal((await f.get({action:'invalid'})).status,400)
})

test('God source on the Next runtime does not treat an interrupted credential read as permission to use public GitHub',async t=>{
 const cancel=new AbortController()
 let ready,finish,readSignal,retry
 const started=new Promise(resolve=>{ready=resolve})
 const f=fixture(t,{responses:{[treeHead]:{object:{sha:head}},[treeRecord(head)]:{sha:head,tree:[]}},personal:()=>{
  const read=new Promise(resolve=>{finish=resolve})
  const query={then:read.then.bind(read),retry(value){retry=value;return query},
   abortSignal(signal){readSignal=signal;return query}}
  queueMicrotask(ready)
  return query
 }})
 const response=f.get({action:'tree'},cancel.signal)
 await started
 cancel.abort()
 try{
  // Resolve the stale result even with the older handler, so the baseline fails without a real timeout.
  finish({data:null,error:null})
  assert.equal((await response).status,503)
  assert.equal(retry,false)
  assert.equal(readSignal.aborted,true)
  assert.deepEqual(f.requests,[])
  assert.deepEqual(f.initializations,[])
 }finally{finish({data:null,error:null})}
})
