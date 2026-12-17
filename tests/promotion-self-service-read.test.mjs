import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const route=new URL('../app/(app)/portals/promotion/self-service-access.ts',import.meta.url).href
const key=Symbol.for('upt.promotion.self.service.read')
const state='globalThis[Symbol.for("upt.promotion.self.service.read")]'
const stub=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const hooks=registerHooks({resolve(specifier,context,next){
 if(context.parentURL!==route)return next(specifier,context)
 if(specifier==='@/lib/actions/auth')return stub('export const getCurrentUser=async()=>'+state+'.user')
 if(specifier==='@/lib/portal-access-server')return stub('export const currentPortalAssignments=async()=>{const s='+state+';s.reads++;return s.assignments}')
 if(specifier==='@/lib/supabase/crew-server')return stub('export const createClient=async()=>{const s='+state+';s.clients++;return s.db}')
 if(specifier==='@/lib/portal-access')return next(new URL('../lib/portal-access.ts',import.meta.url).href,context)
 return next(specifier,context)
}})
const {promotionSelfServiceAccess}=await import(route).finally(()=>hooks.deregister())

const actor={approved:true,account_blocked:false,isOwner:false,realIsAdmin:false}
const confirmed={data:[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}],error:null}
function fixture(t,user=actor,assignments=confirmed){
 const state={user,assignments,db:{fixture:true},reads:0,clients:0}
 globalThis[key]=state
 t.after(()=>delete globalThis[key])
 return state
}
test('confirmed promotion assignment enables self-service and only then creates the page client',async t=>{
 const s=fixture(t)
 assert.deepEqual(await promotionSelfServiceAccess(),{ok:true,db:s.db,user:actor})
 assert.deepEqual([s.reads,s.clients],[1,1])
})
test('unavailable assignment reads stop page access without creating the page client',async t=>{
 const s=fixture(t,actor,{data:[],error:true})
 assert.deepEqual(await promotionSelfServiceAccess(),{ok:false,unavailable:true})
 assert.deepEqual([s.reads,s.clients],[1,0])
})
test('a confirmed missing assignment is different from a temporarily unavailable read',async t=>{
 const s=fixture(t,actor,{data:[],error:null})
 assert.deepEqual(await promotionSelfServiceAccess(),{ok:false,unavailable:false})
 assert.deepEqual([s.reads,s.clients],[1,0])
})
test('a session outside active self-service needs neither an assignment read nor a page client',async t=>{
 const s=fixture(t,{...actor,approved:false})
 assert.deepEqual(await promotionSelfServiceAccess(),{ok:false,unavailable:false})
 assert.deepEqual([s.reads,s.clients],[0,0])
})
test('an active administrator keeps existing rights when the membership read is unavailable',async t=>{
 const user={...actor,realIsAdmin:true}
 const s=fixture(t,user,{data:[],error:true})
 assert.deepEqual(await promotionSelfServiceAccess(),{ok:true,db:s.db,user})
 assert.deepEqual([s.reads,s.clients],[0,1])
})
