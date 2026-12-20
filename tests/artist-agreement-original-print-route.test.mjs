import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const route=new URL('../app/(app)/portals/administration/modules/artists/[id]/agreement/print/[versionId]/route.ts',import.meta.url)
const aliases={
 'next/navigation':`export const redirect=path=>{throw Error('REDIRECT:'+path)};export const notFound=()=>{throw Error('NOT_FOUND')}`,
 '@/lib/actions/auth':'export const getCurrentUser=async()=>globalThis.artistPrintOriginal.user()',
 '@/lib/supabase/crew-server':'export const createClient=async()=>globalThis.artistPrintOriginal.db',
}
const hook=registerHooks({resolve(id,context,next){
 if(decodeURI(context.parentURL??'')!==decodeURI(route.href))return next(id,context)
 if(Object.hasOwn(aliases,id))return {url:'data:text/javascript,'+encodeURIComponent(aliases[id]),shortCircuit:true}
 if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,context)
 return next(id,context)
}})
const {GET}=await import(route.href).finally(()=>hook.deregister())

const id=n=>'d8600000-0000-4000-8000-'+String(n).padStart(12,'0')
const [booking,version,other]=[1,2,3].map(id)
const admin={id:'fixture-admin',isAdmin:true,isOwner:false,approved:true,account_blocked:false}
const employee={...admin,id:'fixture-office-operator',isAdmin:false}
const grant={portal:'administration',role:'administrative_staff',approved:true,revoked_at:null}
const snapshot={
 agreement_payment_terms:'After the show',agreement_cancellation_terms:'Seven days',agreement_liability_terms:'As agreed',
 agreement_governing_law:'BE',agency_name:'Fictieve agency',agency_email:'info@agency.example.invalid',
 event_name:'Fictieve crew evening',event_start_at:'2026-03-01T22:00:00Z',currency:'EUR',fee_amount:300,
}
const approved={id:version,version_number:7,approved_at:'2026-02-20T14:00:00Z',snapshot}
const ok=data=>({data,error:null})

function fixture({user=admin,assignments=ok([grant]),record=ok(approved)}={}){
 const calls=[]
 const db={
  rpc(name){
   assert.equal(name,'upt_my_portal_assignments')
   calls.push(['grants'])
   return {retry(flag){assert.equal(flag,false);return this},async abortSignal(signal){
    assert.equal(signal.aborted,false)
    return typeof assignments==='function'?assignments(signal):assignments
   }}
  },
  from(table){
   assert.equal(table,'admin_artist_agreement_versions')
   const filters={}
   let active,columns
   const q={
    select(value){columns=value;return q},
    eq(key,value){filters[key]=value;return q},
    retry(flag){assert.equal(flag,false);return q},
    abortSignal(signal){active=signal;return q},
    async maybeSingle(){
     calls.push(['version',columns,filters])
     assert.equal(active.aborted,false)
     return typeof record==='function'?record(active):record
    },
   }
   return q
  },
 }
 return {db,calls,user(){calls.push(['session']);return typeof user==='function'?user():user}}
}
const expectedVersion=['version','id,version_number,snapshot,approved_at',{id:version,booking_id:booking}]
async function load(f,params={id:booking,versionId:version},signal){
 globalThis.artistPrintOriginal=f
 try{return await GET(new Request('https://crew.fixture.invalid/artist-contract',{signal}),{params:Promise.resolve(params)})}
 finally{delete globalThis.artistPrintOriginal}
}
async function unavailable(response,error){
 assert.equal(response.status,503)
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('content-disposition'),null)
 assert.deepEqual(await response.json(),{error})
}

test('Original print route preserves the same approved agreement for Admin and signed Administration users',async()=>{
 for(const user of [admin,employee]){
  for(const [fee,printed] of [[300,true],[null,false],[0,true]]){
   const f=fixture({user,record:ok({...approved,snapshot:{...snapshot,fee_amount:fee}})})
   const r=await load(f)
   assert.equal(r.status,200)
   assert.equal(r.headers.get('content-disposition'),'inline; filename="agreement-7.html"')
   assert.equal(r.headers.get('cache-control'),'private, no-store')
   const html=await r.text()
   assert.match(html,/Fictieve crew evening/)
   assert.match(html,/Fictieve agency/)
   assert.match(html,/After the show/)
   if(printed)assert.match(html,new RegExp('Agreed fee: '+fee+' EUR'))
   else assert.doesNotMatch(html,/Agreed fee:/)
   assert.deepEqual(f.calls,[['session'],...(user===employee?[['grants']]:[]),expectedVersion])
  }
 }
})

test('Original print route reports normal sign-in, approval and permission interruptions before reading a document',async()=>{
 for(const params of [{id:'draft',versionId:version},{id:booking,versionId:'draft'}]){
  const f=fixture()
  await assert.rejects(load(f,params),{message:'NOT_FOUND'})
  assert.deepEqual(f.calls,[])
 }
 for(const [options,error,reads] of [
  [{user:null},'REDIRECT:/login',[['session']]],
  [{user:{...admin,approved:false}},'REDIRECT:/portals',[['session']]],
  [{user:{...admin,account_blocked:true}},'REDIRECT:/portals',[['session']]],
  [{user:employee,assignments:ok([])},'REDIRECT:/portals',[['session'],['grants']]],
  [{user:employee,assignments:ok([{...grant,revoked_at:'2026-02-20'}])},'REDIRECT:/portals',[['session'],['grants']]],
 ]){
  const f=fixture(options)
  await assert.rejects(load(f),{message:error})
  assert.deepEqual(f.calls,reads)
 }
 for(const assignments of [ok(null),{data:[],error:{code:'PGRST000'}},()=>{throw new Error('Temporary directory outage')}]) {
  const f=fixture({user:employee,assignments})
  await unavailable(await load(f),'access_unavailable')
  assert.deepEqual(f.calls,[['session'],['grants']])
 }
})

test('Original print route withholds missing, changed or invalid approved proof and discards a late read when leaving',async()=>{
 for(const data of [
  null,{...approved,id:other},{...approved,approved_at:null},{...approved,snapshot:null},
  {...approved,snapshot:[]},{...approved,snapshot:{...snapshot,agreement_liability_terms:' '}},
  {...approved,snapshot:{...snapshot,event_start_at:'2026-02-31'}},
 ]){
  const f=fixture({record:ok(data)})
  await assert.rejects(load(f),{message:'NOT_FOUND'})
  assert.deepEqual(f.calls,[['session'],expectedVersion])
 }
 for(const record of [
  ok({...approved,version_number:0}),ok({...approved,version_number:'7'}),{data:null,error:{code:'57014'}},
 ]){
  const f=fixture({record})
  await unavailable(await load(f),'contract_read_unavailable')
  assert.deepEqual(f.calls,[['session'],expectedVersion])
 }
 for(const stage of ['session','version']){
  const view=new AbortController(),started=Promise.withResolvers(),pending=Promise.withResolvers()
  const wait=()=>{started.resolve();return pending.promise}
  const f=fixture(stage==='session'?{user:wait}:{record:wait})
  const result=load(f,undefined,view.signal)
  await started.promise
  view.abort()
  try{await unavailable(await result,stage==='session'?'access_unavailable':'contract_read_unavailable')}
  finally{pending.resolve(stage==='session'?admin:ok(approved))}
  await new Promise(setImmediate)
  assert.deepEqual(f.calls,[['session'],...(stage==='session'?[]:[expectedVersion])])
 }
})
