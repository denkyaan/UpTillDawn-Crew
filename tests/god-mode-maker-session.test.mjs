import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const route=new URL('../lib/actions/god-mode.ts',import.meta.url)
const bridge=source=>({url:'data:text/javascript,'+encodeURIComponent(source),shortCircuit:true})
const key=Symbol.for('upt.fixture.godSession')
const state='globalThis[Symbol.for("upt.fixture.godSession")]'
const hooks=registerHooks({resolve(id,context,next){
 if(context.parentURL!==route.href)return next(id,context)
 if(id==='next/headers')return bridge('export const cookies=async()=>'+state+'.cookies')
 if(id==='next/navigation')return bridge('export function redirect(path){const e=new Error("fixture redirect");e.path=path;throw e}')
 if(id==='@/lib/supabase/crew-server')return bridge('export const createClient=async()=>'+state+'.db')
 return next(id,context)
}})
const {enterGodModeFromMakerSession:enter,returnToNormalAppFromGodMode:leave,godModeLogout:logout}
 =await import(route.href).finally(()=>hooks.deregister())

const actor='10000000-0000-4000-8000-000000000001'
const token='a'.repeat(64)
const god='uptilldawn-god-session', last='uptilldawn-last-workspace'
const redirectTo=(call,path)=>assert.rejects(call,error=>error.message==='fixture redirect'&&error.path===path)
function fixture(t,opts={}){
 const changes=[],rpcs=[]
 globalThis[key]={
  cookies:{
   get(name){return name===god&&opts.hasCookie?{value:token}:undefined},
   set(name,value,settings){changes.push({method:'set',name,value,settings})},
   delete(name){changes.push({method:'delete',name})},
  },
  db:{
   auth:{getUser:async()=>opts.session??{data:{user:{id:actor}},error:null}},
   async rpc(name,input){
    rpcs.push([name,input])
    if(name==='upt_current_is_owner')return opts.owner??{data:true,error:null}
    if(name==='upt_god_login_owner')return opts.token??{data:token,error:null}
    if(name==='upt_set_admin_role_mode')return opts.role??{data:'admin',error:null}
    assert.equal(name,'upt_god_logout')
    if(opts.offline)throw Error('fictional transport unavailable')
    return {data:null,error:null}
   },
  },
 }
 t.after(()=>delete globalThis[key])
 return {changes,rpcs}
}
test('Maker entry and return require a confirmed signed session',async t=>{
 const result=fixture(t,{session:{data:{user:{id:actor}},error:{code:'unavailable'}}})
 for(const run of [enter,leave])await redirectTo(run,'/login/admin')
 assert.deepEqual(result.rpcs,[]);assert.deepEqual(result.changes,[])
})
test('an inconclusive owner response does not create Maker cookies',async t=>{
 const result=fixture(t,{owner:{data:true,error:{code:'unavailable'}}})
 for(const run of [enter,leave])await redirectTo(run,'/unauthorized')
 assert.deepEqual(result.rpcs,[['upt_current_is_owner',undefined],['upt_current_is_owner',undefined]])
 assert.deepEqual(result.changes,[])
})
test('God Mode never writes non-string token data into a cookie',async t=>{
 const result=fixture(t,{token:{data:{state:'unexpected'},error:null}})
 const old=console.error;console.error=()=>{}
 try{await redirectTo(enter,'/maker-mode?error=god-mode')}finally{console.error=old}
 assert.deepEqual(result.changes,[])
})
test('confirmed entry keeps the short-lived God Mode cookie and relaunch choice',async t=>{
 const result=fixture(t)
 await redirectTo(enter,'/god-mode')
 assert.deepEqual(result.changes[0],{method:'set',name:god,value:token,settings:{
  httpOnly:true,secure:true,sameSite:'strict',path:'/',maxAge:7200,
 }})
 assert.equal(result.changes[1].name,last)
 assert.equal(result.changes[1].value,actor+':god-mode')
})
test('logout still clears both local cookies if remote revocation transport fails',async t=>{
 const result=fixture(t,{hasCookie:true,offline:true})
 await redirectTo(logout,'/login/admin')
 assert.deepEqual(result.rpcs,[['upt_god_logout',{p_token:token}]])
 assert.deepEqual(result.changes,[{method:'delete',name:god},{method:'delete',name:last}])
})
test('explicit return to Admin clears God Mode locally after remote revocation fails',async t=>{
 const result=fixture(t,{hasCookie:true,offline:true})
 await redirectTo(leave,'/admin')
 assert.deepEqual(result.rpcs,[['upt_current_is_owner',undefined],['upt_set_admin_role_mode',{p_role:'admin'}],
  ['upt_god_logout',{p_token:token}]])
 assert.equal(result.changes[0].method,'delete');assert.equal(result.changes[0].name,god)
 assert.equal(result.changes[1].name,last);assert.equal(result.changes[1].value,actor+':admin')
})
test('a refused switch preserves God Mode state and does not revoke the existing session',async t=>{
 const result=fixture(t,{hasCookie:true,role:{data:null,error:{code:'unavailable'}}})
 await redirectTo(leave,'/maker-mode?portal=admin&error=role-mode')
 assert.deepEqual(result.rpcs,[['upt_current_is_owner',undefined],['upt_set_admin_role_mode',{p_role:'admin'}]])
 assert.deepEqual(result.changes,[])
})
