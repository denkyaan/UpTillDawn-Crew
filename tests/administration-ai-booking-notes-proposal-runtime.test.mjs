import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const route=new URL('../app/api/administration/assistant/booking-notes/propose/route.ts',import.meta.url).href
const deps=Symbol.for('upt.booking-proposal-runtime-test')
const mocks={
 '@/lib/actions/auth':'export const getCurrentUser=()=>globalThis[Symbol.for("upt.booking-proposal-runtime-test")].auth()',
 '@/lib/supabase/crew-server':'export const createClient=()=>globalThis[Symbol.for("upt.booking-proposal-runtime-test")].client()',
 '@opennextjs/cloudflare':'export const getCloudflareContext=()=>{const f=globalThis[Symbol.for("upt.booking-proposal-runtime-test")];return f.context?f.context():{env:{AI:f.ai}}}',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route&&Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {POST}=await import(route).finally(()=>hook.deregister())
const bookingId='babe0000-1111-4111-8111-111111111111'
const make=(signal,fields={},headers={})=>new Request('https://fixture.invalid/api/administration/assistant/booking-notes/propose',{
 method:'POST',headers:{'Content-Type':'application/json',...headers},signal,
 body:JSON.stringify({bookingId,expectedNotes:null,instruction:'Summarize the access instructions',locale:'en',...fields}),
})
const user={approved:true,isAdmin:true,account_blocked:false,isOwner:false}
function fixture(rows,setup={},membership=()=>({data:[],error:null})){
 let reads=0,model=0,memberships=0
 const db={rpc(name){
  assert.equal(name,'upt_my_portal_assignments')
  let signal
  const q={retry(enabled){assert.equal(enabled,false);return q},
   abortSignal(value){signal=value;return q},
   then(resolve,reject){memberships++;return Promise.resolve().then(()=>membership(signal)).then(resolve,reject)}}
  return q
 },from(table){
  assert.equal(table,'admin_artist_bookings')
  const q={select:()=>q,eq:(key,v)=>{assert.deepEqual([key,v],['id',bookingId]);return q},
   retry:(v)=>{assert.equal(v,false);return q},
   abortSignal:signal=>{assert.equal(signal.aborted,false);return q},
   async maybeSingle(){return {data:rows[reads++],error:null}},
  }
  return q
 }}
 globalThis[deps]={auth:()=>user,client:()=>db,ai:{async run(){
  model++
  return {response:JSON.stringify({notes:'New note for local test'})}
 }},...setup}
 return {reads:()=>reads,model:()=>model,memberships:()=>memberships}
}
const row=(status,internal_notes=null)=>({id:bookingId,status,internal_notes})
test('booking proposal requires confirmed valid booking data before and after the model',async()=>{
 try{
  for(const [data,status,calls] of [
   [[row('bad')],500,0],[[row(undefined)],500,0],[[row('confirmed',[])],500,0],
   [[row('cancelled')],409,0],[[row('enquiry'),row('bad')],500,1],
   [[row('confirmed'),row('cancelled')],409,1],[[row('confirmed'),row('confirmed',42)],500,1],
   [[row('negotiating'),row('negotiating')],200,1],
  ]){
   const f=fixture(data)
   const result=await POST(make())
   assert.equal(result.status,status)
   assert.equal(f.model(),calls)
   assert.equal(f.reads(),calls+1)
   const body=await result.json()
   if(status===200)assert.deepEqual(body,{notes:'New note for local test',bookingId,expectedNotes:null,unchanged:false})
   else assert.equal(Object.hasOwn(body,'notes'),false)
  }
 }finally{delete globalThis[deps]}
})
test('booking proposal abandons pending authentication or client setup without reading the booking',async()=>{
 try{
  for(const step of ['auth','client']){
   const controller=new AbortController()
   let start,finish
   const started=new Promise(resolve=>{start=resolve})
   const held=new Promise(resolve=>{finish=resolve})
   const f=fixture([],{[step]:()=>{start();return held}})
   const result=POST(make(controller.signal))
   await started
   controller.abort()
   const settled=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve(null)))])
   finish(user)
   await result
   assert.equal(settled?.status,503)
   assert.equal(settled.headers.get('cache-control'),'no-store')
   assert.equal(f.reads(),0)
   assert.equal(f.model(),0)
  }
 }finally{delete globalThis[deps]}
})

const staff={...user,isAdmin:false}
const authorizedAssignment={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
test('artist-note AI distinguishes confirmed lack of Administration access from an unreadable membership receipt',async()=>{
 try{
  for(const [data,error,status] of [
   [[authorizedAssignment],null,200], [[],null,403],
   [[{...authorizedAssignment,approved:false}],null,403],
   [[{...authorizedAssignment,revoked_at:'2026-01-02T00:00:00Z'}],null,403],
   [[{...authorizedAssignment,portal:'promotion',role:'promoter'}],null,403],
   [[{...authorizedAssignment,approved:'true'}],null,503],
   [[authorizedAssignment,null],null,503],
   [{assignments:[authorizedAssignment]},null,503],
   [null,null,503], [[authorizedAssignment],{message:'fixture unavailable'},503],
  ]){
   const f=fixture([row('confirmed'),row('confirmed')],{auth:()=>staff},signal=>{
    assert.equal(signal.aborted,false)
    return {data,error}
   })
   const result=await POST(make())
   assert.equal(result.status,status)
   assert.equal(f.memberships(),1)
   assert.equal(f.reads(),status===200?2:0)
   assert.equal(f.model(),status===200?1:0)
   if(status===503)assert.equal(result.headers.get('cache-control'),'no-store')
  }
 }finally{delete globalThis[deps]}
})

test('leaving during the Administration membership lookup stops proposal work and never uses a late grant',async()=>{
 try{
  const controller=new AbortController(),start=Promise.withResolvers(),hold=Promise.withResolvers()
  const f=fixture([],{auth:()=>staff},signal=>{start.resolve(signal);return hold.promise})
  const result=POST(make(controller.signal))
  const signal=await start.promise
  controller.abort()
  const settled=await Promise.race([result,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  hold.resolve({data:[authorizedAssignment],error:null})
  await result
  assert.equal(settled?.status,503)
  assert.equal(signal.aborted,true)
  assert.equal(f.memberships(),1)
  assert.equal(f.reads(),0)
  assert.equal(f.model(),0)
 }finally{delete globalThis[deps]}
})

test('Original booking note suggestions remain editable when the model gives no change, and never write notes',async()=>{
 const audit='[2030-01-03T19:00:00Z] [follow_up] [babe0000-1111-4111-8111-111111111111] Confirm load-in'
 const editable='Entrée par les coulisses.'
 const original=editable+'\n'+audit
 try{
  for(const [response,expected,unchanged] of [
   [{response:JSON.stringify({notes:editable})},editable,true],
   [{response:'```json\n'+JSON.stringify({notes:'Arrivée des artistes à 18 h.'})+'\n```'},'Arrivée des artistes à 18 h.',false],
  ]){
   let proposals=0
   const f=fixture([row('confirmed',original),row('confirmed',original)],{ai:{async run(_name,input){
    proposals++
    assert.deepEqual(JSON.parse(input.messages.at(-1).content),
     {locale:'fr',instruction:'Clarifier les consignes',currentNotes:editable})
    return response
   }}})
   const result=await POST(make(undefined,{instruction:'Clarifier les consignes',locale:'fr',expectedNotes:original}))
   assert.equal(result.status,200)
   assert.deepEqual(await result.json(),{notes:expected,unchanged,expectedNotes:original,bookingId})
   assert.equal(f.reads(),2)
   assert.equal(proposals,1)
  }
 }finally{delete globalThis[deps]}
})

test('Original booking note suggestion rejects empty source, stale notes and inconsistent local model responses without reading again prematurely',async()=>{
 try{
  for(const [rows,ai,expected,error,reads] of [
   [[null],null,404,'Not found',1],
   [[row('confirmed','Updated backstage note')],null,409,'Booking notes changed; reload before generating',1],
   [[row('confirmed')],undefined,503,'AI unavailable',1],
   [[row('confirmed')],{run:async()=>({response:null})},502,'Invalid AI output',1],
   [[row('confirmed')],{run:async()=>({response:'Timed response without a complete result'})},502,'AI proposal failed',1],
   [[row('confirmed')],{run:async()=>({response:JSON.stringify({notes:'x'.repeat(5001)})})},502,'Invalid AI proposal',1],
   [[row('confirmed'),null],{run:async()=>({response:JSON.stringify({notes:'Use the loading entrance.'})})},409,'Booking changed during AI generation',2],
   [[row('confirmed'),row('confirmed','New stage manager note')],{run:async()=>({response:JSON.stringify({notes:'Use the loading entrance.'})})},409,'Booking changed during AI generation',2],
 ]){
   const f=fixture(rows,{ai})
   const result=await POST(make())
   assert.equal(result.status,expected)
   assert.deepEqual(await result.json(),{error})
   assert.equal(f.reads(),reads)
  }
 }finally{delete globalThis[deps]}
})

test('Original artists note editor distinguishes ordinary signed access and form bounds before any local model runs',async()=>{
 try{
  for(const [request,setup,want,message] of [
   [make(undefined,{}, {Origin:'https://stale.preview.invalid'}),{},403,'Forbidden'],
   [make(undefined,{}, {'Sec-Fetch-Site':'cross-site'}),{},403,'Forbidden'],
   [make(),{auth:()=>null},401,'Unauthorized'],
   [make(),{auth:()=>({...user,approved:false})},403,'Forbidden'],
   [make(),{auth:()=>({...user,account_blocked:true})},403,'Forbidden'],
   [make(undefined,{instruction:'ok'}),{},400,'Invalid request'],
   [make(undefined,{instruction:'N'.repeat(1001)}),{},400,'Invalid request'],
   [make(undefined,{expectedNotes:'N'.repeat(5001)}),{},400,'Invalid request'],
   [make(undefined,{locale:'es'}),{},400,'Invalid request'],
   [make(undefined,{instruction:'Update the invoice due date'}),{},422,'Sensitive booking changes require manual review outside AI notes'],
   [make(),{context:()=>{throw new Error('Local conversion adapter unavailable')}},503,'AI unavailable'],
  ]){
   const f=fixture([row('negotiating')],setup)
   const result=await POST(request)
   assert.equal(result.status,want)
   assert.deepEqual(await result.json(),{error:message})
   assert.equal(f.model(),0)
   assert.equal(f.reads(),want===422||want===503?1:0)
  }
 }finally{delete globalThis[deps]}
})

test('Original booking note assistant preserves the selected language and bounded instructions without writing editorial or audit content',async()=>{
 const audit='[2026-03-01T22:00:00Z] [email_sent] [babe0000-1111-4111-8111-111111111111] Confirm load-in'
 const original='Fictieve toegang: laadpoort.\n'+audit
 try{
  for(const [locale,notes] of [
   ['nl','Neem de laadpoort.'],['fr','Emprunter la porte de service.'],
   ['en','Use the service entrance.'],['de','Bitte den Lieferanteneingang nutzen.'],
  ]){
   let calls=0
   const f=fixture([row('negotiating',original),row('negotiating',original)],{ai:{async run(_model,input){
    calls++
    assert.deepEqual(JSON.parse(input.messages.at(-1).content),{
     locale,instruction:'Z'.repeat(1000),currentNotes:'Fictieve toegang: laadpoort.',
    })
    return {response:JSON.stringify({notes})}
   }}})
   const result=await POST(make(undefined,{instruction:' '+('Z'.repeat(1000))+' ',locale,expectedNotes:original}))
   assert.equal(result.status,200)
   assert.deepEqual(await result.json(),{bookingId,notes,expectedNotes:original,unchanged:false})
   assert.equal(calls,1)
   assert.equal(f.reads(),2)
  }
  for(const [payload,message] of [
   [{notes:'Note\n'+audit},'Invalid AI proposal'],
   [{notes:'bankrekening: verify manually'},'Invalid AI proposal'],
   [{notes:'Note',status:'saved'},'Invalid AI proposal'],
   [{notes:null},'Invalid AI proposal'],
   [['Note'],'Invalid AI proposal'],
  ]){
   const f=fixture([row('negotiating',original)],{ai:{async run(){return {response:JSON.stringify(payload)}}}})
   const result=await POST(make(undefined,{expectedNotes:original}))
   assert.equal(result.status,502)
   assert.deepEqual(await result.json(),{error:message})
   assert.equal(f.reads(),1)
  }
 }finally{delete globalThis[deps]}
})

test('Original notes proposal ignores late editable text when the pending generation is closed and no second booking read begins',async()=>{
 try{
  const view=new AbortController(),started=Promise.withResolvers(),pending=Promise.withResolvers()
  const f=fixture([row('negotiating')],{ai:{run(){started.resolve();return pending.promise}}})
  const result=POST(make(view.signal))
  await started.promise
  view.abort()
  try{
   const response=await result
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{error:'AI unavailable'})
  }finally{pending.resolve({response:JSON.stringify({notes:'Completed after the editor closed'})})}
  await new Promise(setImmediate)
  assert.equal(f.reads(),1)
  const fresh=fixture([row('negotiating'),row('negotiating')])
  const ready=await POST(make())
  assert.equal(ready.status,200)
  assert.equal(fresh.reads(),2)
 }finally{delete globalThis[deps]}
})
