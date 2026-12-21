import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'

const root=new URL('../',import.meta.url)
const file=new URL('app/(app)/portals/administration/rosters/page.tsx',root).href
const adminFile=new URL('app/(app)/admin/management/rosters/page.tsx',root).href
const state='globalThis[Symbol.for("upt.roster.page.fixture")]'
const slot=Symbol.for('upt.roster.page.fixture')
const mocks={
 'next/link':'export default function Link(){return null}',
 'next/cache':'export function revalidatePath(){throw Error("unexpected local write")}',
 'next/navigation':'export function redirect(path){throw Error("Unexpected redirect: "+path)}',
 '@/lib/administration/page-access':'export const administrationPageAccess=async()=>'+state+'.access',
 '@/lib/server-locale':'export const requestUiLocale=async()=>'+state+'.locale',
 '@/components/administration/administration-unavailable':'export function AdministrationUnavailable(){return null}',
}
const files=new Set([file,adminFile])
const hook=registerHooks({
 resolve(id,context,next){
  if(files.has(context.parentURL)&&Object.hasOwn(mocks,id))return {
   url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true,
  }
  if(id.startsWith('@/')){
   const path=new URL(id.slice(2),root),tsx=path.href+'.tsx'
   return next(files.has(tsx)?tsx:path.href+'.ts',context)
  }
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(!files.has(url))return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const [{default:OriginalRoster},{default:AdminRoster}]=await Promise.all([import(file),import(adminFile)]).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [actor,event,work,shift,crew,otherEvent]=[1,2,3,4,5,6].map(id)
const row=(n,changes={})=>({id:id(n+100),event_id:event,title:'Fixture roster '+n,status:'draft',
 proposed_start:'2034-01-03T19:00:00.001001Z',proposed_end:'2034-01-03T22:00:00.001002+01:00',
 created_by:id(88),target_shift_id:shift,plan_kind:'update',...changes})
const ok=(data,count=data.length)=>({data,count,error:null})
const standard={
 events:ok([{id:event,name:'Fixture event'}]),admin_roster_proposals:ok([row(1)]),
 upt_admin_roster_shift_options:ok([{id:shift,event_id:event,scheduled_start:'2034-01-03T19:30:00Z',scheduled_end:'2034-01-03T22:00:00Z'}]),
 upt_admin_roster_staff_options:ok([{user_id:crew,event_id:event,full_name:'Fixture crew'}]),
 upt_admin_roster_workplace_options:ok([{workplace_id:work,event_id:event,name:'Fixture bar'}]),
}
async function render({admin=false,locale='en',page,overrides={},clerk=false}={}){
 const receipts={...standard,...overrides},reads=[]
 const db={from(table){
  assert.ok(Object.hasOwn(receipts,table),table)
  const filters=[]
  let signal
  const b={select(...args){filters.push(['select',...args]);return b},order(...args){filters.push(['order',...args]);return b},
   range(...args){filters.push(['range',...args]);return b},retry(value){assert.equal(value,false);return b},
   abortSignal(value){signal=value;return b},
   then(resolve,reject){
    assert.ok(signal instanceof AbortSignal)
    reads.push({table,filters})
    return Promise.resolve(receipts[table]).then(resolve,reject)
   }}
  return b
 },rpc(table){return this.from(table)}}
 globalThis[slot]={locale,access:{ok:true,db,user:{id:actor,role:clerk?'staff':'admin',approved:true,isAdmin:!clerk,realIsAdmin:!clerk,isOwner:false}}}
 try{return {tree:await (admin?AdminRoster:OriginalRoster)({searchParams:Promise.resolve({page})}),reads}}
 finally{delete globalThis[slot]}
}
function elements(tree,predicate){
 if(Array.isArray(tree))return tree.flatMap(item=>elements(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...elements(tree.props?.children,predicate)]
}
const links=tree=>elements(tree,element=>typeof element.props?.href==='string').map(element=>element.props.href)
const forms=(tree,action)=>elements(tree,element=>element.type==='form'&&element.props.action.name===action)
const articles=tree=>elements(tree,element=>element.type==='article')
const actionNames=article=>elements(article,element=>element.type==='button'&&element.props.name==='action').map(element=>element.props.value)
const labels={
 nl:['Roostervoorstellen konden niet worden geladen.','Evenementen konden niet worden geladen.','Geen voorstellen op deze pagina.'],
 fr:['Impossible de charger les propositions de planning.','Impossible de charger les événements.','Aucune proposition sur cette page.'],
 en:['Could not load roster proposals.','Unable to load events.','No proposals on this page.'],
 de:['Dienstplanvorschläge konnten nicht geladen werden.','Veranstaltungen konnten nicht geladen werden.','Keine Vorschläge auf dieser Seite.'],
}

test('actual Original roster pages distinguish short or missing receipts from confirmed empty pages and recover near the last proposal',async()=>{
 const first=Array.from({length:100},(_,n)=>row(n))
 for(const admin of [false,true])for(const [locale,[proposalError,eventError,empty]] of Object.entries(labels)){
  const path=admin?'/admin/management/rosters':'/portals/administration/rosters'
  const view=(overrides,page)=>render({admin,locale,page,overrides})
  for(const receipt of [ok([],2),ok([row(1)],2),ok([row(1)],null),ok(first,99),
   ok([row(1),row(1)]),{data:[],count:0},
   ok([row(1,{proposed_end:'2034-01-01T22:00:00Z'})]),
   ok([row(1,{proposed_start:'2034-02-31T19:00:00Z'})]),
  ]){
   const {tree}=await view({admin_roster_proposals:receipt})
   assert.ok(JSON.stringify(tree).includes(proposalError))
   assert.deepEqual(articles(tree),[])
   assert.ok(links(tree).includes(''))
   assert.ok(!links(tree).includes(path+'?page=2'))
   assert.equal(forms(tree,'createProposal').length,1)
  }
  const available=await view({admin_roster_proposals:ok(first,105)})
  assert.equal(articles(available.tree).length,100)
  assert.ok(links(available.tree).includes(path+'?page=2'))
  assert.ok(available.reads.find(read=>read.table==='admin_roster_proposals').filters.some(q=>q.join('|')==='range|0|99'))
  const end=await view({admin_roster_proposals:ok(Array.from({length:5},(_,n)=>row(n+100)),105)},'2')
  assert.equal(articles(end.tree).length,5)
  assert.ok(links(end.tree).includes(path))
  assert.ok(!links(end.tree).includes(path+'?page=3'))
  const vanished=await view({admin_roster_proposals:ok([],105)},'999999')
  assert.ok(JSON.stringify(vanished.tree).includes(empty))
  assert.ok(links(vanished.tree).includes(path+'?page=2'))
  assert.ok(!JSON.stringify(vanished.tree).includes(proposalError))
  const confirmedNoEvent=await view({events:ok([]),admin_roster_proposals:ok([])})
  assert.ok(!JSON.stringify(confirmedNoEvent.tree).includes(eventError))
  const lostEvent=await view({events:{data:[{id:event,name:'Fixture event'}],count:1}})
  assert.ok(JSON.stringify(lostEvent.tree).includes(eventError))
  assert.equal(elements(forms(lostEvent.tree,'createProposal')[0],item=>item.type==='button')[0].props.disabled,true)
  assert.equal(articles(lostEvent.tree).length,1)
 }
})

test('actual Original staffing forms retain confirmed proposal rows while independent shift/recipient data is unavailable',async()=>{
 const creating={plan_kind:'create',target_shift_id:null,planned_user_id:crew,planned_workplace_id:work,planned_role_name:'Fixture role',planned_shift_kind:'setup',planned_overlap_allowed:true}
 const drafts=[row(1),row(2,creating),row(3,{...creating,planned_user_id:id(90)}),row(4,{status:'submitted'}),
  row(5,{...creating,status:'approved'}),row(6,{...creating,status:'approved',applied_at:'2034-01-03T20:00:00Z',created_shift_id:shift})]
 const operators={
  admin_roster_proposals:ok(drafts),
  upt_admin_roster_staff_options:ok([...standard.upt_admin_roster_staff_options.data,{event_id:otherEvent,user_id:id(90),full_name:'Unrelated crew'}]),
 }
 for(const admin of [false,true]){
  const open=async overrides=>(await render({admin,overrides:{...operators,...overrides}})).tree
  const baseline=articles(await open({}))
  assert.deepEqual(baseline.map(actionNames),[['target','submit'],['target','submit'],['target'],['approve','reject'],['apply'],[]])
  assert.match(JSON.stringify(baseline[2]),/no longer available/)
  assert.doesNotMatch(JSON.stringify(baseline),/Unrelated crew/)
  const candidateForm=forms(baseline[1],'planNewShift')[0]
  assert.equal(elements(candidateForm,item=>item.props?.name==='role')[0].props.defaultValue,'Fixture role')
  assert.equal(elements(candidateForm,item=>item.props?.name==='overlap')[0].props.defaultChecked,true)
  const lostCandidates=articles(await open({upt_admin_roster_staff_options:{data:standard.upt_admin_roster_staff_options.data}}))
  assert.deepEqual(lostCandidates.map(actionNames),[['target','submit'],['target'],['target'],['approve','reject'],['apply'],[]])
  assert.equal(forms(lostCandidates,'planNewShift').length,0)
  assert.doesNotMatch(JSON.stringify(lostCandidates[2]),/no longer available/)
  const lostShifts=articles(await open({upt_admin_roster_shift_options:{data:[]}}))
  assert.deepEqual(lostShifts.map(actionNames),[[],['submit'],[],['approve','reject'],['apply'],[]])
  assert.equal(forms(lostShifts,'planNewShift').length,3)
 }
 const clerk=await render({clerk:true,overrides:operators})
 assert.deepEqual(articles(clerk.tree).map(actionNames),[['target','submit'],['target','submit'],['target'],[],[],[]])
})

test('Original roster option duplicates never become ambiguous draft choices or hide independent review work',async()=>{
 const creating={plan_kind:'create',target_shift_id:null,planned_user_id:crew,planned_workplace_id:work,planned_role_name:'Fixture role',planned_shift_kind:'setup'}
 for(const admin of [false,true])for(const locale of ['nl','fr','en','de']){
  const overrides={admin_roster_proposals:ok([row(1),row(2,creating),row(3,{status:'submitted'})])}
  const show=async(table,rows)=>(await render({admin,locale,overrides:{...overrides,[table]:ok(rows)}})).tree
  const stopCases=[
   ['upt_admin_roster_shift_options',{scheduled_start:'2034-01-03T19:45:00Z'},[[],['submit'],['approve','reject']]],
   ['upt_admin_roster_staff_options',{full_name:'Conflicting crew'},[['target','submit'],['target'],['approve','reject']]],
   ['upt_admin_roster_workplace_options',{name:'Conflicting workplace'},[['target','submit'],['target'],['approve','reject']]],
  ]
  for(const [table,conflict,buttons] of stopCases){
   const [valid]=standard[table].data
   const uncertain=await show(table,[valid,{...valid,...conflict}])
   assert.deepEqual(articles(uncertain).map(actionNames),buttons,table)
   assert.ok(links(uncertain).includes(''),locale)
   assert.doesNotMatch(JSON.stringify(uncertain),/Conflicting crew|Conflicting workplace/)
   const recovered=await show(table,[valid])
   assert.deepEqual(articles(recovered).map(actionNames),[['target','submit'],['target','submit'],['approve','reject']])
   assert.ok(!links(recovered).includes(''),locale)
   if(table==='upt_admin_roster_staff_options'){
    const legitimate=await show(table,[valid,{...valid,event_id:otherEvent,full_name:'Other event crew'}])
    assert.deepEqual(articles(legitimate).map(actionNames),articles(recovered).map(actionNames))
    assert.doesNotMatch(JSON.stringify(legitimate),/Other event crew/)
   }
  }
 }
})
