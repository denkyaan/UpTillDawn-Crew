import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const route=new URL('../app/api/administration/assistant/booking-notes/propose/route.ts',import.meta.url).href
const deps=Symbol.for('upt.booking-proposal-runtime-test')
const mocks={
 '@/lib/actions/auth':'export const getCurrentUser=()=>globalThis[Symbol.for("upt.booking-proposal-runtime-test")].auth()',
 '@/lib/supabase/crew-server':'export const createClient=()=>globalThis[Symbol.for("upt.booking-proposal-runtime-test")].client()',
 '@opennextjs/cloudflare':'export const getCloudflareContext=()=>({env:{AI:globalThis[Symbol.for("upt.booking-proposal-runtime-test")].ai}})',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===route&&Object.hasOwn(mocks,id))return {url:'data:text/javascript,'+encodeURIComponent(mocks[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {POST}=await import(route).finally(()=>hook.deregister())
const bookingId='babe0000-1111-4111-8111-111111111111'
const make=(signal)=>new Request('https://fixture.invalid/api/administration/assistant/booking-notes/propose',{
 method:'POST',headers:{'Content-Type':'application/json'},signal,
 body:JSON.stringify({bookingId,expectedNotes:null,instruction:'Summarize the access instructions',locale:'en'}),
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
