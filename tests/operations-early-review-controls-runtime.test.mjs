import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'

const root=new URL('../',import.meta.url)
const file=new URL('app/(app)/operations/operations-client.tsx',root).href
const slot=Symbol.for('upt.operations.early-review.fixture')
const state='globalThis[Symbol.for("upt.operations.early-review.fixture")]'
const fixtures={
 // The live Chromium suite separately covers React and DOM integration.
 // Record only hook state here so Node can execute the same JSX callbacks,
 // account for their source decisions, and deterministically rerender.
 react:`export const useState=(...args)=>${state}.hooks.state(...args);
 export const useRef=value=>useState({current:value})[0];
 export const useMemo=create=>useState(create)[0];
 export const useEffect=()=>{};`,
 'next/link':'export default function Link(){return null}',
 'next/navigation':'export const useRouter=()=>'+state+'.router',
 '@/lib/supabase/crew-client':'export const createClient=()=>'+state+'.db',
 '@/lib/crew-queue':'export function enqueue(){throw Error("unexpected queue")}',
 '@/lib/crew-offline-snapshot':'export function saveOperationsSnapshot(){throw Error("unexpected save")}',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file&&Object.hasOwn(fixtures,id))return {
   url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:Operations}=await import(file).finally(()=>hook.deregister())

const review={id:'fixture-review',user_id:'fixture-crew',shift_id:'fixture-shift',work_session_id:'fixture-work',
 requested_start:'2030-01-03T19:00:00.001001Z',scheduled_start:'2030-01-03T20:00:00.000001Z',
 status:'pending',adjusted_start:null,reason:'Soundcheck'}
const ok=data=>({data,error:null})
const walk=(tree,predicate)=>{
 if(Array.isArray(tree))return tree.flatMap(item=>walk(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...walk(tree.props?.children,predicate)]
}
const control=(tree,type,selector)=>walk(tree,element=>element.type===type&&selector(element.props))[0]
const copy={
 nl:['GOEDKEUREN','TIJD AANPASSEN','Status controleren','Dit uur bestaat niet','Dit uur komt twee keer voor','Niet bevestigd','Status niet beschikbaar','Nog open','Kies een geldige tijd','Vroegstart verwerkt','als verwerkt geregistreerd'],
 en:['APPROVE','ADJUST TIME','Check status','This time does not exist','This time occurs twice','Not confirmed','Status unavailable','Still pending','Choose a valid time','Early start reviewed','recorded as reviewed'],
 fr:['APPROUVER','AJUSTER L’HEURE','Vérifier le statut','Cette heure n’existe pas','Cette heure existe deux fois','Non confirmé','Statut indisponible','Toujours en attente','Choisissez une heure valide','Début anticipé traité','enregistré comme traité'],
 de:['GENEHMIGEN','ZEIT ANPASSEN','Status prüfen','Diese Uhrzeit gibt es bei der Umstellung','Diese Uhrzeit kommt zweimal vor','Nicht bestätigt','Status nicht verfügbar','Noch offen','Wähle eine gültige Uhrzeit','Frühstart bearbeitet','als bearbeitet erfasst'],
}

async function fixture(options,check){
 const {locale='nl',held=false}=options
 const rootSlots=[],reviewSlots=[]
 let slots,cursor
 const draw=(values,component,props)=>{
  slots=values;cursor=0
  return component(props)
 }
 const state=(initial)=>{
  const values=slots,index=cursor++
  if(index===values.length)values.push(typeof initial==='function'?initial():initial)
  return [values[index],value=>{values[index]=typeof value==='function'?value(values[index]):value}]
 }
 const calls=[],reads=[]
 const ctx={writes:ok(review.id),reads:ok(review),refreshes:0}
 globalThis[slot]={hooks:{state},router:{refresh(){ctx.refreshes++}},db:{
  rpc(name,args){
   calls.push([name,args])
   return {abortSignal(signal){assert.ok(signal instanceof AbortSignal)
    return Promise.resolve().then(()=>typeof ctx.writes==='function'?ctx.writes():ctx.writes)}}
  },
  from(table){
   const q={select(fields){reads.push([table,fields]);return q},
    eq(column,value){assert.deepEqual([column,value],['id',review.id]);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    maybeSingle(){return Promise.resolve().then(()=>typeof ctx.reads==='function'?ctx.reads():ctx.reads)},
   }
   return q
  },
 }}
 const view=()=>{
  const shell=draw(rootSlots,Operations,{
   workspace:'admin',userId:'fixture-admin',isAdmin:true,manager:true,personalWork:false,
   summary:null,summaryAsOf:0,activeSession:null,activeBreak:null,timeReviews:[review],
   crewDirectory:held?[]:[{id:review.user_id,full_name:'Fixture crew'}],crewDirectoryUnavailable:held,
   shifts:[],events:[],workplaces:[],checkins:[],checkouts:[],operationalAlerts:[],liveSessions:[],liveBreaks:[],
  })
  const component=walk(shell,element=>element.props?.review===review)[0]
  assert.equal(typeof component.type,'function')
  assert.equal(Boolean(component.props.held),held)
  return draw(reviewSlots,component.type,{...component.props,locale})
 }
 const [approval,adjustment,status]=copy[locale]
 const button=label=>control(view(),'button',props=>props.children===label)
 const input=()=>control(view(),'input',props=>props.type==='datetime-local')
 const select=()=>control(view(),'select',()=>true)
 const message=()=>control(view(),'p',props=>props.role==='status')?.props.children??''
 const click=label=>button(label).props.onClick()
 try{await check({ctx,calls,reads,button,input,select,message,click,approval,adjustment,status})}
 finally{delete globalThis[slot]}
}

test('actual Original Early Review handles DST gaps and folds, exact rejection, unknown writes and explicit same-page retry',async t=>{
 for(const locale of Object.keys(copy))await t.test(locale,()=>fixture({locale},async f=>{
  const [,,,missing,ambiguous,uncertain,unavailable,pending,invalid,saved]=copy[locale]
  const {ctx,calls,reads,button,input,select,message,click,approval,adjustment,status}=f
  const enter=value=>input().props.onChange({target:{value}})
  const choose=value=>select().props.onChange({target:{value}})
  assert.equal(button(adjustment).props.disabled,true)
  enter('2030-03-31T02:30')
  await click(adjustment)
  assert.ok(message().includes(missing))
  assert.deepEqual(calls,[])
  enter('2030-10-27T02:30')
  await click(adjustment)
  assert.ok(message().includes(ambiguous))
  assert.equal(button(adjustment).props.disabled,true)
  assert.equal(select().props.value,'')
  choose('invalid')
  assert.equal(button(adjustment).props.disabled,true)
  choose('earlier')
  ctx.writes={error:{code:'P0001',message:'Starttijd kan niet na de eindtijd liggen.'}}
  await click(adjustment)
  assert.ok(message().includes(invalid))
  assert.equal(button(adjustment).props.disabled,false)
  assert.deepEqual(calls,[['upt_admin_review_early_start',{p_review:review.id,p_start:'2030-10-27T00:30:00.000Z'}]])

  choose('later')
  ctx.writes=()=>{throw Error('fixture connection lost')}
  const pendingWrite=click(adjustment)
  assert.equal(button(adjustment).props.disabled,true)
  await click(approval)
  await pendingWrite
  assert.ok(message().includes(uncertain))
  assert.equal(button(approval).props.disabled,true)
  assert.equal(button(adjustment).props.disabled,true)
  assert.equal(input().props.value,'2030-10-27T02:30')
  assert.equal(select().props.value,'later')
  assert.deepEqual(calls.at(-1),['upt_admin_review_early_start',{p_review:review.id,p_start:'2030-10-27T01:30:00.000Z'}])
  assert.deepEqual(reads,[])
  assert.equal(calls.length,2)
  assert.equal(ctx.refreshes,0)
  for(const receipt of [{data:review},{error:Error('fixture unreadable')},()=>{throw Error('fixture dropped read')}]){
   ctx.reads=receipt
   await click(status)
   assert.ok(message().includes(unavailable))
   assert.equal(button(status).props.disabled,false)
   assert.equal(button(approval).props.disabled,true)
   assert.equal(calls.length,2)
  }
  ctx.reads=ok({...review,requested_start:'2030-01-03T20:00:00.001001+01:00'})
  await click(status)
  assert.ok(message().includes(pending))
  assert.equal(button(status),undefined)
  assert.equal(button(adjustment).props.disabled,false)
  assert.equal(select().props.value,'later')
  ctx.writes=ok(review.id)
  await click(adjustment)
  assert.equal(message(),saved+'.')
  assert.equal(ctx.refreshes,1)
  assert.equal(calls.length,3)
  assert.deepEqual(calls[2],calls[1])
  assert.equal(button(approval).props.disabled,true)
 }))
})

test('actual Original Early Review handles closed reads and does not offer actions without identified staff',async t=>{
 for(const locale of Object.keys(copy))await t.test(locale,async()=>{
  for(const recorded of [ok({...review,status:'approved'}),ok({...review,status:'adjusted',adjusted_start:'2030-01-03T19:30:00Z'})]){
   await fixture({locale},async({ctx,calls,reads,button,input,message,click,approval,adjustment,status})=>{
    ctx.writes={data:review.id}
    await click(approval)
    assert.equal(button(approval).props.disabled,true)
    ctx.reads=recorded
    await click(status)
    assert.ok(message().includes(copy[locale][10]))
    assert.equal(button(status),undefined)
    assert.equal(input().props.disabled,true)
    assert.equal(button(adjustment).props.disabled,true)
    assert.equal(calls.length,1)
    assert.equal(reads.length,1)
    assert.equal(ctx.refreshes,0)
   })
  }
  await fixture({locale,held:true},async({calls,reads,input,button,click,approval,adjustment,status})=>{
   assert.equal(input().props.disabled,true)
   assert.equal(button(approval).props.disabled,true)
   assert.equal(button(adjustment).props.disabled,true)
   await click(approval)
   assert.equal(button(status),undefined)
   assert.deepEqual(calls,[])
   assert.deepEqual(reads,[])
  })
 })
})
