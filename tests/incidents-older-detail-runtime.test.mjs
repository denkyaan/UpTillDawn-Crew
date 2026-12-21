import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'
import {renderToStaticMarkup} from 'react-dom/server'

const file=new URL('../app/(app)/incidents/page.tsx',import.meta.url)
const slot=Symbol.for('upt.older.incident.fixture')
const state='globalThis[Symbol.for("upt.older.incident.fixture")]'
const fixtures={
 '@/lib/supabase/crew-server':'export const createClient=async()=>'+state+'.db',
 '@/lib/actions/auth':'export const getCurrentUser=async()=>'+state+'.actor',
 '@/lib/server-locale':'export const requestUiLocale=async()=>"fr"',
 'next/navigation':'export const redirect=path=>{throw Error("REDIRECT:"+path)}',
 '@/components/responsible/responsible-notification-focus':'export function ResponsibleNotificationFocus(){return null}',
 '@/components/crew/incident-form':'export function IncidentForm(){return null}',
 '@/components/crew/incident-controls':'export function IncidentControls(){return null}',
 '@/components/crew/emergency-information-panel':'export function EmergencyInformationPanel(){return null}',
}
const hooks=registerHooks({
 resolve(id,context,next){
  if(context.parentURL!==file.href)return next(id,context)
  if(Object.hasOwn(fixtures,id))return {url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file.href)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:IncidentPage}=await import(file.href).finally(()=>hooks.deregister())

const id=n=>'6ebe57fe-949f-4e31-bb5f-'+String(n).padStart(12,'0')
const [event,workplace,older,actor]=[1,2,3,4].map(id)
const row=(identity,message)=>({id:identity,event_id:event,workplace_id:workplace,message,
 status:'open',created_at:'2034-01-02T18:35:00Z',category:'safety',urgency:'normal'})
const recent=row(id(5),'Synthetic recent report'),selected=row(older,'Synthetic older report')
const complete=Array.from({length:500},(_,index)=>row(id(index+100),'Filler report'))
const reply=(data,count=null)=>({data,count,error:null})
function render(hold){
 const pages=[]
 const db={
  rpc(name){assert.equal(name,'upt_current_work_context');return {abortSignal:async()=>reply([])}},
  from(table){
   let signal
   const q={select:()=>q,neq:()=>q,limit:()=>q,order:()=>q,lte:()=>q,gte:()=>q,
    eq:()=>q,retry(value){assert.equal(value,false);return q},
    abortSignal(value){signal=value;return q},
    range(from,to){
     assert.equal(table,'incidents');assert.equal(to,from+499)
     pages.push({from,signal})
     if(from===0)return Promise.resolve(reply(complete,501))
     assert.equal(from,500)
     return hold?hold(signal):Promise.resolve(reply([selected],501))
    },
    then(resolve,reject){
     const result=table==='events'?reply([{id:event,name:'Synthetic event'}]):
      table==='incidents'?reply([recent],501):reply([])
     return Promise.resolve(result).then(resolve,reject)
    },
   }
   return q
  },
 }
 globalThis[slot]={db,actor:{id:actor,role:'admin'}}
 const output=IncidentPage({searchParams:Promise.resolve({event,workplace,scope:'dossier',incident:older})})
  .then(renderToStaticMarkup).finally(()=>delete globalThis[slot])
 return {output,pages}
}

test('older incident recovery aborts its held second page, renders the recent report and permits the same dossier to reload',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const entered=Promise.withResolvers(),transport=Promise.withResolvers()
 try{
  const stalled=render(signal=>{entered.resolve(signal);return transport.promise})
  const signal=await entered.promise
  assert.ok(signal instanceof AbortSignal)
  assert.equal(signal.aborted,false)
  t.mock.timers.tick(4200)
  const html=await stalled.output
  assert.equal(signal.aborted,true)
  assert.deepEqual(stalled.pages.map(page=>page.from),[0,500])
  assert.match(html,/Synthetic recent report/)
  assert.match(html,/data-incident-target-retry/)
  assert.match(html,/Impossible de charger le signalement sélectionné/)
  assert.match(html,/href=""[^>]*>Réessayer/)
  assert.doesNotMatch(html,/Synthetic older report/)
  transport.resolve(reply([selected],501))

  const restored=render()
  const fresh=await restored.output
  assert.deepEqual(restored.pages.map(page=>page.from),[0,500])
  assert.match(fresh,/Synthetic recent report/)
  assert.match(fresh,/Synthetic older report/)
  assert.doesNotMatch(fresh,/data-incident-target-retry/)
 }finally{transport.resolve(reply([selected],501));t.mock.timers.reset()}
})
