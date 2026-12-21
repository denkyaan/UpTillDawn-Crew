import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'

const actor='10000000-0000-4000-8000-000000000001'
const another='10000000-0000-4000-8000-000000000002'
const event='20000000-0000-4000-8000-000000000001'
const desk='30000000-0000-4000-8000-000000000001'
const otherDesk='30000000-0000-4000-8000-000000000002'
const portal='app/(app)/portals/promotion/'
const plugin={name:'promotion-self-service-fixture',setup(b){
 b.onResolve({filter:/^@\/lib\/(?:actions\/auth|supabase\/crew-server|server-locale)$/},args=>({path:args.path,namespace:'promotion-fixture'}))
 b.onResolve({filter:/^@\/components\//},args=>({path:args.path,namespace:'promotion-fixture'}))
 b.onLoad({filter:/.*/,namespace:'promotion-fixture'},({path})=>{
  const c=path.split('/').at(-1)
  if(c==='auth')return {contents:'export const getCurrentUser=async()=>globalThis.__promotion.user'}
  if(c==='crew-server')return {contents:'export const createClient=async()=>globalThis.__promotion.db'}
  if(c==='server-locale')return {contents:'export const requestUiLocale=async()=>globalThis.__promotion.locale'}
  const name=c.split('-').map(x=>x[0].toUpperCase()+x.slice(1)).join('')
  return {contents:`export function ${name}(){return null}`}
 })
}}
async function entry(path){
 const r=await build({entryPoints:[portal+path+'/page.tsx'],bundle:true,format:'cjs',platform:'node',jsx:'automatic',
  external:['next/navigation','react','react/jsx-runtime'],write:false,plugins:[plugin]})
 const mod={exports:{}}
 new Function('module','exports','require',r.outputFiles[0].text)(mod,mod.exports,createRequire(import.meta.url))
 return mod.exports.default
}
function fixture({user={},assignment='allowed',shift='ongoing',locale='nl'}={}){
 const calls=[]
 const access={approved:true,account_blocked:false,isOwner:false,realIsAdmin:false,role:'staff',realRole:'staff',id:actor,...user}
 const report=(message,user_id=actor,workplace_id=desk)=>({id:message,user_id,reporter_id:user_id,
  workplace_id,event_id:event,message,status:'open',created_at:'2026-12-09T01:00:00Z'})
 const data={
  upt_my_portal_assignments:assignment==='allowed'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}]:
   assignment==='revoked'?[{portal:'promotion',role:'promoter',approved:true,revoked_at:'2026-12-08'}]:[],
  upt_own_profile_details:[{id:actor,full_name:'Own profile',profile_photo_url:null,email:'fixture@example.invalid',
   home_address:null,phone_number:null,date_of_birth:null,national_register_number:null,iban:null}],
  upt_own_workplace_preference:null,
  upt_profile_workplace_options:[{id:desk,name:'Own desk'}],
  upt_current_work_context:shift==='ongoing'?[{event_id:event,workplace_id:desk,event_name:'Own event',workplace_name:'Own desk'}]:[],
  shifts:[],
  events:[{id:event,name:'Own event',address:'Fixture'}],
  incidents:[report('Own incident'),report('Foreign incident',another),report('Own but outside shift',actor,otherDesk)],
  event_emergency_information:[],
 }
 function query(name){
  const filters=[]
  let signal
  const q={retry(){return q},abortSignal(value){signal=value;return q},then(resolve,reject){
   calls.push({name,filters,signal})
   const error=(name==='upt_my_portal_assignments'&&assignment==='error')||(name==='upt_current_work_context'&&shift==='error')
   let rows=data[name]??null
   let count
   if(name==='incidents'){
    const selected=filters.find(([method,column])=>method==='in'&&column==='event_id')?.[2]
    const personal=filters.find(([method])=>method==='or')?.[1]
    if(selected)rows=rows.filter(row=>selected.includes(row.event_id))
    if(personal===`reporter_id.eq.${actor},user_id.eq.${actor}`)rows=rows.filter(row=>row.reporter_id===actor||row.user_id===actor)
    if(filters.some(([method,,options])=>method==='select'&&options?.count==='exact'))count=rows.length
   }
   return Promise.resolve({data:rows,error:error?{message:'Fixture unavailable'}:null,count}).then(resolve,reject)
  }}
  for(const method of ['select','neq','eq','lte','gte','order','limit','in','or'])q[method]=(...args)=>{filters.push([method,...args]);return q}
  return q
 }
 globalThis.__promotion={user:access,locale,db:{from:query,rpc:query}}
 return calls
}
const all=node=>Array.isArray(node)?node.flatMap(all):node&&typeof node==='object'?[node,...all(node.props?.children)]:[]
const content=node=>Array.isArray(node)?node.map(content).join(' '):
 node&&typeof node==='object'?content(node.props?.children):typeof node==='string'?node:''

test('Promotion Profile remains in the portal and reads only the signed profile',async()=>{
 const profile=await entry('profile')
 try{
  let calls=fixture({assignment:'revoked'})
  assert.equal(await profile(),null)
  assert.deepEqual(calls.map(c=>c.name),['upt_my_portal_assignments'])
  calls=fixture({locale:'fr'})
  const result=await profile()
  assert.match(content(result),/Mon profil/)
  const form=all(result).find(n=>n.type?.name==='ProfileForm')
  assert.equal(form?.props.id,actor)
  assert.equal(form?.props.initial.full_name,'Own profile')
  assert.equal(all(result).some(n=>n.props?.href?.startsWith('/admin')),false)
  assert.ok(calls.every(c=>c.name.startsWith('upt_')))
  assert.match(readFileSync('components/layout/topbar.tsx','utf8'),/promotion\?"\/portals\/promotion\/profile"/)
 }finally{delete globalThis.__promotion}
})

test('Promotion Help verifies membership and active scope, even for an account that also manages another portal',async()=>{
 const help=await entry('help')
 const open=async()=>{const result=await help();return typeof result?.type==='function'?result.type(result.props):result}
 try{
  let calls=fixture({assignment:'revoked'})
  assert.equal(await help(),null)
  assert.deepEqual(calls.map(c=>c.name),['upt_my_portal_assignments'])
  calls=fixture({shift:'none',locale:'de'})
  assert.match(content(await open()),/Keine aktive Schicht/)
  assert.equal(calls.some(c=>c.name==='incidents'),false)
  calls=fixture({shift:'error',locale:'en'})
  assert.match(content(await open()),/Unable to load your current work context/)
  assert.equal(calls.some(c=>c.name==='incidents'),false)
  calls=fixture({user:{role:'responsible_lead',realRole:'responsible_lead'},locale:'fr'})
  const result=await open()
  assert.match(content(result),/Demander de l’aide.*Own incident/s)
  assert.doesNotMatch(content(result),/Foreign incident|Own but outside shift/)
  const form=all(result).find(n=>n.type?.name==='IncidentForm')
  assert.equal(form?.props.userId,actor)
  assert.deepEqual(form?.props.events.map(row=>row.id),[event])
  assert.equal(form?.props.defaultWorkplaceId,desk)
  assert.equal(all(result).some(n=>n.type?.name==='IncidentControls'),false)
  assert.equal(calls.some(c=>c.name==='responsible_assignments'),false)
  const incidentRead=calls.find(c=>c.name==='incidents')
  assert.ok(incidentRead?.signal instanceof AbortSignal)
  assert.ok(incidentRead.filters.some(([method,,options])=>method==='select'&&options?.count==='exact'))
  assert.deepEqual(incidentRead?.filters.slice(-2),[
   ['in','event_id',[event]],['or','reporter_id.eq.'+actor+',user_id.eq.'+actor],
  ])
  const layout=readFileSync('components/layout/app-layout.tsx','utf8')
  assert.match(layout,/const promotionHelp="\/portals\/promotion\/help"/)
  assert.match(layout,/inDedicatedPortal\?promotionHelp:"\/incidents"/)
 }finally{delete globalThis.__promotion}
})
