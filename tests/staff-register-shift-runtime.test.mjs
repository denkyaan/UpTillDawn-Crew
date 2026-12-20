import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {GOD_ENVIRONMENTS} from '../lib/god-mode-environments.ts'
import {formatRegisterEuroCents} from '../lib/venue/staff-register-shift.ts'

const source=new URL('../app/api/crew/register/[command]/route.ts',import.meta.url).href
const doubles={'@/lib/actions/auth':'getCurrentUser','@/lib/supabase/crew-server':'createClient'}
const hook=registerHooks({resolve(id,ctx,next){
 if(decodeURIComponent(ctx.parentURL??'')===source){
  if(doubles[id])return {
   url:'data:text/javascript,'+encodeURIComponent('export const '+doubles[id]+'=(...args)=>globalThis.__registerShiftFixture.'+doubles[id]+'(...args)'),
   shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {GET}=await import(source).finally(()=>hook.deregister())

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const [eventId,workplaceId,workSessionId,actorId]=[1,2,3,4].map(id)
const worker={id:actorId,realRole:'staff',role:'staff',isOwner:false,approved:true,account_blocked:false}

const configKeys=['UPT_PRODUCTION_OWN_REGISTER_ENABLED','UPT_STAFF_REGISTER_HTTP_ENABLED','UPT_STAFF_REGISTER_RUNTIME',
 'UPT_STAFF_REGISTER_MAIN_TEST_EVENT','UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR','UPT_STAFF_REGISTER_PILOT_EXPIRES_AT',
 'NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY']
function configuration(runtime){
 const production=runtime==='production'
 return {
  UPT_PRODUCTION_OWN_REGISTER_ENABLED:production?'true':'false',
  UPT_STAFF_REGISTER_HTTP_ENABLED:production?'false':'true',
  UPT_STAFF_REGISTER_RUNTIME:production?undefined:'main',
  UPT_STAFF_REGISTER_MAIN_TEST_EVENT:production?undefined:eventId,
  UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR:production?undefined:actorId,
  UPT_STAFF_REGISTER_PILOT_EXPIRES_AT:production?undefined:new Date(Date.now()+1_800_000).toISOString(),
  NEXT_PUBLIC_SUPABASE_URL:GOD_ENVIRONMENTS[runtime].supabaseUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_local_fixture_only',
 }
}
function totals(station){
 const [originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits]={
  bar:[0,0,0,7],tokens:[2000,2000,20,0],merch:[1238,1240,0,0],
 }[station]
 return {receiptCount:1,originalCashSalesCents,bookedCashCents,issuedHalfUnits,redeemedHalfUnits}
}
async function request(runtime,station,{interruption,replacement,workerIdentity=worker,scopeChanges}={}){
 const scope={station,eventId,workplaceId,workSessionId}
 const config=configuration(runtime),original=configKeys.map(k=>[k,process.env[k]])
 const calls=[]
 globalThis.__registerShiftFixture={
  async getCurrentUser(){
   if(interruption==='session')throw new Error('Local session disconnected')
   return workerIdentity
  },
  async createClient(){
   return {rpc(name,args){return {retry(on){assert.equal(on,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    calls.push({name,args})
    if(interruption==='database')return {data:null,error:{message:'Local read failed'}}
    return {data:{...scope,...scopeChanges,totals:replacement??totals(station)},error:null}
   }}}}
  },
 }
 try{
  for(const key of configKeys){if(config[key]===undefined)delete process.env[key];else process.env[key]=config[key]}
  const origin=GOD_ENVIRONMENTS[runtime].origin
  const res=await GET(new Request(origin+'/api/crew/register/shift-summary?'+new URLSearchParams(scope)))
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  return {status:res.status,result:await res.json(),calls,scope}
 }finally{
  delete globalThis.__registerShiftFixture
  for(const [key,value] of original){if(value===undefined)delete process.env[key];else process.env[key]=value}
 }
}

for(const runtime of ['main','production']){
 test('Next '+runtime+' returns only the current read-only kiosk total in its own station',async()=>{
  for(const station of ['bar','tokens','merch']){
   const {status,result,calls,scope}=await request(runtime,station)
   assert.equal(status,200)
   assert.deepEqual(result,{...scope,totals:totals(station)})
   assert.deepEqual(calls,[{name:runtime==='main'?'upt_own_register_staff_transport':'upt_own_register_staff_operational',
    args:{p_command:'shift-summary',p_station:station,p_event:eventId,p_workplace:workplaceId,p_session:workSessionId}}])
  }
 })
 test('Next '+runtime+' never displays an incomplete or different shift as a verified total',async()=>{
  for(const options of [
   {interruption:'session'},{interruption:'database'},{scopeChanges:{workSessionId:id(9)}},
   {replacement:{receiptCount:1}},{replacement:{...totals('tokens'),receiptCount:0}},
   {replacement:{...totals('tokens'),issuedHalfUnits:0}},
   {replacement:{...totals('tokens'),bookedCashCents:2005}},
  ]){
   const {status,result}=await request(runtime,'tokens',options)
   assert.equal(status,503)
   assert.deepEqual(result,{status:'unavailable'})
  }
  const recovered=await request(runtime,'tokens')
  assert.equal(recovered.status,200)
  assert.deepEqual(recovered.result.totals,totals('tokens'))
 })
}

test('shift cash retains currency placement, grouping and exact minor units in the four app languages',()=>{
 for(const locale of ['nl-BE','en-GB','fr-BE','de-DE']){
  const formatter=new Intl.NumberFormat(locale,{style:'currency',currency:'EUR'})
  for(const cents of [0,1,7,100,1238,1240,100001])assert.equal(formatRegisterEuroCents(cents,locale),formatter.format(cents/100))
  const exact=fraction=>formatter.formatToParts(90071992547409).map(p=>p.type==='fraction'?fraction:p.value).join('')
  for(const [cents,fraction] of [[9007199254740976,'76'],[9007199254740987,'87'],[Number.MAX_SAFE_INTEGER,'91']]){
   assert.equal(formatRegisterEuroCents(cents,locale),exact(fraction))
  }
 }
})
