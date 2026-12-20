import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {portalRoleWriteReceipt} from '../lib/portal-role-write-receipt.ts'

const route=new URL('../lib/actions/portal-roles.ts',import.meta.url).href
const inline=source=>'data:text/javascript,'+encodeURIComponent(source)
const f='globalThis.__portalRoleReceiptFixture'
const stubs={
 'next/cache':inline('export const revalidatePath=path=>'+f+'.paths.push(path)'),
 '@/lib/actions/auth':inline('export const getCurrentUser=()=>'+f+'.actor'),
 '@/lib/supabase/crew-server':inline('export const createClient=()=>'+f+'.db'),
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===route&&Object.hasOwn(stubs,id))return {shortCircuit:true,url:stubs[id]}
 if(ctx.parentURL===route&&id==='@/lib/portal-role-write-receipt')return next(new URL('../lib/portal-role-write-receipt.ts',import.meta.url).href,ctx)
 return next(id,ctx)
}})
const {changePortalRole}=await import(route).finally(()=>hook.deregister())
const actorId='01234567-89ab-4cde-89ab-012345678901'
const target='01234567-89ab-4cde-89ab-012345678902'
const receipt='01234567-89ab-4cde-89ab-012345678903'
const active={id:actorId,realIsAdmin:true,approved:true,account_blocked:false}
const fields={user_id:target,portal:'administration',role:'administrative_staff',action:'assign_approved'}

function fixture(t,{actor=active,reply={data:receipt,error:null}}={}){
 const paths=[],calls=[]
 t.mock.method(globalThis,'fetch',()=>{throw Error('Network forbidden in this fixture')})
 globalThis.__portalRoleReceiptFixture={actor,paths,db:{rpc(name,args){
  calls.push(['rpc',name,args])
  return {retry(value){calls.push(['retry',value]);return this},async abortSignal(signal){
   assert.equal(signal.aborted,false)
   calls.push(['signal'])
   if(reply instanceof Error)throw reply
   return reply
  }}
 }}}
 t.after(()=>delete globalThis.__portalRoleReceiptFixture)
 return {paths,calls,submit:opts=>{
  const body=new FormData()
  for(const [key,value] of Object.entries({...fields,...opts}))body.set(key,value)
  return changePortalRole(body)
 }}
}

test('portal role receipt validates the confirmed assignment and updates existing views once',async t=>{
 const a=fixture(t)
 assert.equal(await a.submit(),undefined)
 assert.deepEqual(a.calls,[['rpc','upt_admin_set_portal_role',{
  p_user_id:target,p_portal:'administration',p_role:'administrative_staff',p_action:'assign_approved',
 }],['retry',false],['signal']])
 assert.deepEqual(a.paths,['/crew','/portals/administration/personnel','/portals/roles','/portals'])
})

for(const [label,reply] of [
 ['missing',{data:null,error:null}],['unexpected value',{data:'saved',error:null}],['missing error field',{data:receipt}],
 ['interrupted',new Error('fixture network interruption')],['transport error',{data:null,error:{code:'FETCH_ERROR'}}],
]){
 test('portal role change remains unconfirmed for a '+label+' receipt and never replays',async t=>{
  const a=fixture(t,{reply})
  assert.equal(await a.submit(),false)
  assert.deepEqual(a.calls.map(x=>x[0]),['rpc','retry','signal'])
  assert.deepEqual(a.paths,[])
 })
}

test('portal role change keeps an authoritative rejection separate from uncertainty',async t=>{
 const a=fixture(t,{reply:{data:null,error:{code:'22023',message:'fixture role state changed'}}})
 await assert.rejects(a.submit(),/Rolwijziging niet uitgevoerd/)
 assert.equal(a.calls.filter(x=>x[0]==='rpc').length,1)
 assert.deepEqual(a.paths,[])
})

for(const [label,actor] of [['signed out',null],['inactive',{...active,approved:false}],['non-admin',{...active,realIsAdmin:false}]]){
 test('portal role change stops before writing when '+label,async t=>{
  const a=fixture(t,{actor})
  await assert.rejects(a.submit(),/Geen toegang/)
  assert.deepEqual(a.calls,[])
 })
}

test('portal role change rejects an unavailable portal selection or non-matching role',async t=>{
 const a=fixture(t)
 await assert.rejects(a.submit({portal:'disabled-portal'}),/Ongeldige rolwijziging/)
 await assert.rejects(a.submit({role:'promoter'}),/Ongeldige rolwijziging/)
 assert.deepEqual(a.calls,[])
})

test('portal role deadline aborts an interrupted request without replaying it',async()=>{
 let calls=0, request
 assert.equal(await portalRoleWriteReceipt(signal=>{
  calls++;request=signal
  return new Promise(()=>{})
 },{budget:10}),'unconfirmed')
 assert.equal(calls,1)
 assert.equal(request.aborted,true)
})
