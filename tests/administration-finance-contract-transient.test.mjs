import * as financeWorkspace from '../lib/administration/finance-workspace.ts'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import * as artistWorkspace from '../lib/events/event-artist-workspace.ts'

const root='app/(app)/portals/administration/'
const uuid='00000000-0000-4000-8000-000000000001'
const transient={data:null,error:{code:'PGRST000'}}
const staff={id:uuid,approved:true,account_blocked:false,isOwner:false,isAdmin:false,realIsAdmin:false}
const protectedPaths=new Set()
function extract(path,grants=transient,role=staff,additionalExport='',overrides={}){
 const source=readFileSync(root+path,'utf8')+additionalExport
 const js=ts.transpileModule(source,{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,
 }}).outputText
 const db={
  rpc:async name=>{assert.equal(name,'upt_my_portal_assignments');return grants},
  from:table=>{protectedPaths.add(table);assert.fail('protected table was queried')},
  storage:{from:()=>assert.fail('private contract archive was opened')},
 }
 const unavailable=()=>null
 const bindings={
  '@/lib/administration/finance-workspace':financeWorkspace,
  '@/lib/events/event-artist-workspace':artistWorkspace,
  '@/lib/actions/auth':{getCurrentUser:async()=>role},
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/portal-access-server':{currentPortalAssignments:async()=>grants},
  '@/lib/portal-access':{canOpenPortal:(_portal,rows)=>rows.some(row=>row.approved&&!row.revoked_at)},
  '@/components/administration/administration-unavailable':{AdministrationUnavailable:unavailable},
  '@/lib/server-locale':{requestUiLocale:async()=> 'fr'},
  'next/navigation':{redirect:path=>{throw Error('REDIRECT:'+path)},notFound:()=>{throw Error('NOT_FOUND')}},
  'react/jsx-runtime':{jsx:(type,props)=>({type,props})},
 }
 const exports={}
 runInNewContext(js,{exports,require:name=>overrides[name]??bindings[name]??{},Response,URL,FormData})
 return {exports,unavailable}
}

test('finance and agreement views stay on their selected portal after signed role transport failure',async()=>{
 for(const page of ['finance/page.tsx','modules/artists/[id]/agreement/page.tsx']){
  const {exports,unavailable}=extract(page)
  const rendered=await exports.default({params:Promise.resolve({id:uuid}),searchParams:Promise.resolve({})})
  assert.equal(rendered.type,unavailable)
  assert.equal(rendered.props.locale,'fr')
 }
 assert.equal(protectedPaths.size,0)
})

test('legacy finance and agreement actions fail closed on transient authorization before writes or provider calls',async()=>{
 for(const [path,name] of [
  ['finance/page.tsx','createCounterparty'],
  ['modules/artists/[id]/agreement/page.tsx','saveTerms'],
  ['modules/artists/[id]/agreement/page.tsx','refreshSigning'],
 ]){
  const {exports}=extract(path,transient,staff,'\nexport { '+name+' }\n')
  const form=new FormData()
  for(const name of ['id','booking_id','version_id'])form.set(name,uuid)
  form.set('version','1')
  await assert.rejects(exports[name](form),{message:'Administration access temporarily unavailable'})
 }
 assert.equal(protectedPaths.size,0)
})

test('private print and archive do not expose data or redirect on a temporary backend error, but still deny revoked access',async()=>{
 for(const path of ['print','archive']){
  const file='modules/artists/[id]/agreement/'+path+'/[versionId]/route.ts'
  const args=[new Request('https://example.invalid'),{params:Promise.resolve({id:uuid,versionId:uuid})}]
  const res=await extract(file).exports.GET(...args)
  assert.equal(res.status,503)
  assert.equal(res.headers.get('Location'),null)
  assert.equal(res.headers.get('Cache-Control'),'private, no-store')
  assert.deepEqual(await res.json(),{error:'access_unavailable'})
  const revoked={data:[{portal:'administration',approved:true,revoked_at:'2026-01-01'}],error:null}
  await assert.rejects(extract(file,revoked).exports.GET(...args),{message:'REDIRECT:/portals'})
  await assert.rejects(extract(file,transient,null).exports.GET(...args),{message:'REDIRECT:/login'})
 }
 assert.equal(protectedPaths.size,0)
})

test('original signed agreement action returns its observed state to the current form without redirect or revalidation',async()=>{
 const booking='00000000-0000-4000-8000-000000000033'
 const versionId='00000000-0000-4000-8000-000000000044'
 const filter=[],reads=[]
 const db={
  from:table=>{
   assert.equal(table,'admin_artist_agreement_versions')
   const query={
    select:(...args)=>{filter.push(['select',...args]);return query},
    eq:(...args)=>{filter.push(['eq',...args]);return query},
    not:(...args)=>{filter.push(['not',...args]);return query},
    maybeSingle:async()=>({data:{id:versionId},error:null}),
   }
   return query
  },
 }
 const {exports}=extract('modules/artists/[id]/agreement/page.tsx',transient,{...staff,isAdmin:true,realIsAdmin:true},'\nexport { refreshSigning }\n',{
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/administration/contract-signing-refresh':{refreshContractSigningStatus:async input=>{
   reads.push({...input});return {state:'sent',remoteState:'completed',requiresReconciliation:true}
  }},
  'next/cache':{revalidatePath:()=>assert.fail('read-only observation should not revalidate the route')},
 })
 const form=new FormData()
 form.set('booking_id',booking);form.set('version_id',versionId);form.set('version','2')
 assert.deepEqual({...await exports.refreshSigning(form)},
  {bookingId:booking,versionId,version:2,state:'sent',remoteState:'completed',requiresReconciliation:true})
 assert.deepEqual(filter,[['select','id'],['eq','id',versionId],['eq','booking_id',booking],
  ['eq','version_number',2],['not','approved_at','is',null]])
 assert.deepEqual(reads,[{documentType:'artist',documentId:versionId,version:2}])
})
