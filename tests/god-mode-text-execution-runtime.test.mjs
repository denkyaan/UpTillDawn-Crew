import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const context='globalThis.godProposalRuntimeFixture'
const mocked={
 '@opennextjs/cloudflare':'export const getCloudflareContext=()=>({env:{AI:'+context+'.ai}})',
 '@/lib/god-source-index.json':'export default [{file:"app/layout.tsx",label:"Layout page",handler:"Layout",kind:"view",line:1}]',
 '@/lib/god-managed-github-read':'export const godProposalReadCredential=async get=>({credential:await get()})',
 '@/lib/god-studio-server':`
 export class StudioError extends Error{constructor(message,status=400){super(message);this.status=status}}
 export async function authorizeStudio(request){return ${context}.authorize(request)}
 export function studioResponse(body,status=200){return Response.json(body,{status,headers:{'Cache-Control':'no-store'}})}
 export function studioFailure(error){return error instanceof StudioError?studioResponse({error:error.message},error.status):studioResponse({error:'generic'},500)}
 export const studioManagedGitHubEnv=()=>({})
 export const repositoryCredential=async()=> 'synthetic read-only credential'
 export const github=(...args)=>${context}.github(...args)
 export const studioBody=request=>request.json()
 `,
}
const hook=registerHooks({resolve(id,s,next){
 if(mocked[id])return {url:'data:text/javascript,'+encodeURIComponent(mocked[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,s)
 return next(id,s)
}})
const {POST}=await import('../app/api/god/text-execution/route.ts').finally(()=>hook.deregister())

const file='app/layout.tsx'
const unrelated='docs/fixture-notes.md'
const version='a'.repeat(40)
const report='10000000-0000-4000-8000-000000000001'
const draft={path:file,content:'export const label = "Updated layout"'}
const route='https://fixture.invalid/api/god/text-execution'
const input=(body,signal)=>new Request(route,{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({message:'Pas de titel in layout aan',errorReportId:report,...body}),signal})
function fixture(t,{
 paths=[file],changes=[draft],sha=version,treeTruncated=false,source='export const label = "Layout"',
 encodedSize,sourceEncoding='base64',markError=null,ready=true,abortOnSecond,
}={}){
 const reads=[],prompts=[],writes=[]
 globalThis.godProposalRuntimeFixture={
  authorize:async()=>{
   if(!ready)throw Error('fixture denial')
   return {token:'fixture actor',client:{rpc:async(...args)=>{writes.push(args);return {data:null,error:markError}}}}
  },
  github:async(path,credential,method,_body,signal)=>{
   assert.equal(credential,'synthetic read-only credential')
   assert.equal(method,'GET')
   assert.equal(signal.aborted,false)
   reads.push(path)
   if(path==='/git/ref/heads/main')return {object:{sha}}
   if(path==='/git/trees/'+version+'?recursive=1')return {truncated:treeTruncated,tree:[file,unrelated,'supabase/migrations/20260101010101_example.sql'].map(path=>({path,type:'blob'}))}
   if(path==='/contents/app/layout.tsx?ref='+version)
    return {encoding:sourceEncoding,size:encodedSize??Buffer.byteLength(source),content:Buffer.from(source).toString('base64')}
   assert.fail('Unexpected signed source read '+path)
  },
  ai:{run:async(_,args)=>{
   prompts.push(args)
   if(prompts.length===1)return {response:JSON.stringify({answer:'Fixture selected layout',paths})}
   abortOnSecond?.abort()
   return {response:{title:'Fixture proposal',answer:'Not published.',changes}}
  }},
 }
 t.after(()=>delete globalThis.godProposalRuntimeFixture)
 return {reads,prompts,writes}
}
test('Next text proposal binds exact Main revision and only marks a validated synthetic incident',async t=>{
 const f=fixture(t)
 const result=await POST(input())
 assert.equal(result.status,200)
 assert.equal(result.headers.get('cache-control'),'no-store')
 assert.deepEqual(await result.json(),{base:version,title:'Fixture proposal',answer:'Not published.',changes:[draft],
  selectedFiles:[file],sourceSelection:'Fixture selected layout'})
 assert.deepEqual(f.reads,['/git/ref/heads/main','/git/trees/'+version+'?recursive=1','/contents/app/layout.tsx?ref='+version])
 assert.equal(f.prompts.length,2)
 assert.deepEqual(f.writes,[['upt_god_error_report_mark_working',{p_token:'fixture actor',p_report:report}]])
})
test('Next rejects malformed revision or incomplete tree before source selection',async t=>{
 for(const [options,status,reads] of [[{sha:'unknown'},503,1],[{treeTruncated:true},409,2]]){
  const f=fixture(t,options)
  assert.equal((await POST(input())).status,status)
  assert.equal(f.reads.length,reads)
  assert.deepEqual(f.prompts,[])
  assert.deepEqual(f.writes,[])
 }
})
test('Next never passes malformed source or a file outside the offered set to the model',async t=>{
 for(const [options,status,expectedReads] of [[{paths:[file,unrelated]},409,2],
  [{encodedSize:500001},413,3],[{encodedSize:1},502,3],[{sourceEncoding:'unsupported'},413,3]]){
  const f=fixture(t,options)
  assert.equal((await POST(input())).status,status)
  assert.equal(f.reads.length,expectedReads)
  assert.equal(f.prompts.length,1)
  assert.deepEqual(f.writes,[])
 }
})
test('Next rejects duplicate, unread, unknown deleted and historical source changes',async t=>{
 for(const changes of [[draft,draft],[{path:unrelated,content:'Text'}],
  [{path:'docs/missing.md',content:null}],[{path:'supabase/migrations/20260101010101_example.sql',content:'-- fixture'}],
  [{path:'supabase/migrations/20260101010101_new.sql',content:'-- fixture'}]]){
  const f=fixture(t,{changes})
  assert.equal((await POST(input())).status,409)
  assert.deepEqual(f.writes,[])
 }
})
test('Next yields a safe result on user cancellation instead of accepting a late valid AI reply',async t=>{
 const abortOnSecond=new AbortController()
 const f=fixture(t,{abortOnSecond})
 const result=await POST(input({},abortOnSecond.signal))
 assert.equal(result.status,408)
 assert.equal(f.prompts.length,2)
 assert.deepEqual(f.writes,[])
})
test('Next never returns apparent success on a failed status write',async t=>{
 const f=fixture(t,{markError:{message:'fictional private diagnostic'}})
 const result=await POST(input())
 assert.equal(result.status,503)
 assert.equal(f.writes.length,1)
 assert.doesNotMatch(JSON.stringify(await result.json()),/private diagnostic/)
})
