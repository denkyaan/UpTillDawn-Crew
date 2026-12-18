import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {existsSync} from 'node:fs'

const root=new URL('../',import.meta.url)
const lib=new URL('../lib/',import.meta.url).href
const slot=Symbol.for('upt.confirmed-admin.fixture')
const state='globalThis[Symbol.for("upt.confirmed-admin.fixture")]'
const bridge=(script)=>({url:'data:text/javascript,'+encodeURIComponent(script),shortCircuit:true})
const paths=['lib/actions/platform.ts','lib/actions/events.ts','lib/actions/workplace-catalog.ts',
 'app/api/facebook-event/route.ts','app/api/guestlist/import/route.ts']
const targets=paths.map(path=>new URL(path,root).href)
const hooks=registerHooks({resolve(id,context,next){
 const parent=context.parentURL??''
 if(targets.includes(parent)||parent.startsWith(lib)){
  if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>'+state+'.db')
  if(id==='@/lib/save-success')return bridge('export const revalidatePath=async()=>{};export const markSaveSuccess=async()=>{}')
  if(id==='next/navigation')return bridge('export const redirect=()=>{throw Error("unexpected redirect")}')
  if(id==='@opennextjs/cloudflare')return bridge('export const getCloudflareContext=()=>{throw Error("provider disabled in fixture")}')
  if(id==='@/lib/facebook-event')return bridge('export const fetchFacebookEventInfo=(...args)=>'+state+'.facebook(...args)')
  if(id==='@/lib/upload-security')return bridge('export const validateUploadSecurity=()=>{throw Error("fixture never parses a file")}')
  if(id.startsWith('@/lib/'))return next(new URL(id.slice(6)+'.ts',lib).href,context)
  if(id.startsWith('@/modern/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)){
   const candidate=new URL(id+'.ts',parent)
   if(existsSync(candidate))return next(candidate.href,context)
  }
 }
 return next(id,context)
}})
const [platform,events,catalog,facebook,guestlist]=await Promise.all(targets.map(url=>import(url))).finally(()=>hooks.deregister())

const id='10000000-0000-4000-8000-000000000001'
const scope='https://crew.fixture.invalid'
const fields=new FormData()
fields.set('event_id',id)
fields.set('name','Synthetic catalog workplace')
const commands=[
 ['planning',()=>platform.generatePlanningRecommendations(fields)],
 ['event archive',()=>events.archiveEvent(fields)],
 ['catalog',()=>catalog.createCatalogWorkplace(fields)],
 ['external event lookup',()=>facebook.GET(new Request(scope+'/api/facebook-event?url=https://fixture.invalid')),true],
 ['guest list import',()=>guestlist.POST(new Request(scope+'/api/guestlist/import',{method:'POST',body:fields})),true],
]
const confirmed={data:true,error:null}
function fixture(t,opts){
 const writes=[],reads=[]
 globalThis[slot]={
  db:{
   auth:{getUser:async()=>opts.auth??{data:{user:{id}},error:null}},
   rpc:async(name,args)=>{
    if(name==='upt_is_approved')return opts.approved??confirmed
    if(name==='upt_is_admin')return opts.admin??confirmed
    writes.push([name,args]);return {data:null,error:{message:'fictional fixture will not perform a write'}}
   },
  },
  facebook(...args){reads.push(args);return {name:'Synthetic imported event'}},
 }
 t.after(()=>delete globalThis[slot])
 return {writes,reads}
}

for(const [label,opts,status] of [
 ['a failed session check',{auth:{data:{user:{id}},error:{message:'unavailable'}}},401],
 ['a failed membership check',{approved:{data:true,error:{message:'unavailable'}}},403],
 ['an unconfirmed admin result',{admin:{data:'true',error:null}},403],
 ['a confirmed denial',{admin:{data:false,error:null}},403],
]){
 test('admin operations keep all downstream calls blocked after '+label,async t=>{
  const result=fixture(t,opts)
  for(const [command,invoke,api] of commands){
   if(api){
    const guestlistAccessUnavailable=command==='guest list import'&&
     (Boolean(opts.approved?.error)||typeof (opts.admin??confirmed).data!=='boolean')
    const response=await invoke()
    assert.equal(response.status,guestlistAccessUnavailable?503:status,command)
    if(guestlistAccessUnavailable)assert.equal((await response.json()).code,'guestlist_access_unavailable')
   }
   else await assert.rejects(invoke(),status===401?/Aanmelden vereist/:/Geen toegang/,command)
  }
  assert.deepEqual(result.writes,[])
  assert.deepEqual(result.reads,[])
 })
}

test('with confirmed approval existing planning scope is preserved without retrying a refused operation',async t=>{
 const result=fixture(t,{})
 assert.deepEqual(await platform.generatePlanningRecommendations(fields),{code:'platform_operation_unknown'})
 assert.deepEqual(result.writes,[['upt_generate_planning_recommendations',{p_event:id}]])
 assert.deepEqual(result.reads,[])
})
