import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../src/compat/auth-actions.ts',import.meta.url).href
const localeModule=new URL('../../lib/locale-preferences.ts',import.meta.url).href
const slot=Symbol.for('upt.compat-account-actions.fixture')
const delegates={
 './account-action-transport':'postAccountAction',
 './crew-client':'createClient',
 '../original/transport':'invokeOriginalAction',
}
const hook=registerHooks({resolve(id,context,next){
 if(context.parentURL===source&&id==='@/lib/locale-preferences')return {shortCircuit:true,url:localeModule}
 const name=context.parentURL===source?delegates[id]:null
 if(!name)return next(id,context)
 return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
  'export const '+name+'=(...args)=>globalThis[Symbol.for("upt.compat-account-actions.fixture")].'+name+'(...args)')}
}})
// These adapters lazily import the original transports. Keep the narrowly scoped
// resolver for this test process; no other module has its resolution intercepted.
const routes=await import(source)
test.after(()=>hook.deregister())

const id='bb100000-0000-4000-8000-000000000001'
const signed={id,role:'staff',approved:true,account_blocked:false,is_owner:false,
 effective_role:'staff',verified_email:'crew@example.invalid',full_name:'Fictieve medewerker'}
function fixture(t,opts={}){
 const calls=[]
 globalThis[slot]={
  postAccountAction:async (action,form)=>{
   calls.push([action,form])
   if(opts.offline)throw new Error('fixture transport disconnected')
   return opts.transportResult??{success:true}
  },
  createClient:()=>({
   auth:{getSession:async()=>{
    calls.push(['session'])
    return opts.session??{data:{session:{user:{id}}},error:null}
   }},
   rpc:async (...args)=>{
    calls.push(['rpc',...args])
    return opts.profile??{data:[signed],error:null}
   },
  }),
  invokeOriginalAction:async (...args)=>{calls.push(args);return {success:true}},
 }
 t.after(()=>delete globalThis[slot])
 return calls
}

test('the four account actions forward the original form once and return the exact receipt',async t=>{
 const receipt={success:true,next:'/login'}
 const calls=fixture(t,{transportResult:receipt})
 const form=new FormData()
 for(const name of ['signUp','forgotPassword','updatePassword','resendVerificationEmail']){
  assert.equal(await routes[name](form),receipt)
 }
 assert.deepEqual(calls,['signUp','forgotPassword','updatePassword','resendVerificationEmail'].map(name=>[name,form]))
})

for(const [locale,pattern] of Object.entries({nl:/tijdelijk niet bereikbaar/,fr:/temporairement indisponible/,en:/temporarily unavailable/,de:/vorübergehend nicht erreichbar/})){
 test('account transport interruption is localised without replay: '+locale,async t=>{
  const calls=fixture(t,{offline:true})
  const prior=Object.fromEntries(['window','document','navigator'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
  Object.defineProperties(globalThis,{
   window:{configurable:true,value:{localStorage:{getItem:()=>null}}},
   document:{configurable:true,value:{documentElement:{lang:locale}}},
   navigator:{configurable:true,value:{language:locale==='en'?'fr-BE':'en-GB',languages:[]}},
  })
  t.after(()=>{for(const [key,value] of Object.entries(prior))if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key]})
  const form=new FormData()
  const response=await routes.forgotPassword(form)
  assert.equal(response.code,'auth_temporarily_unavailable')
  assert.match(response.error,pattern)
  assert.deepEqual(calls,[['forgotPassword',form]])
 })
}

test('sign out navigates only when the original transport confirms success',async t=>{
 const calls=fixture(t)
 const old=Object.getOwnPropertyDescriptor(globalThis,'window')
 const paths=[]
 Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{assign:path=>paths.push(path)}}})
 t.after(()=>old?Object.defineProperty(globalThis,'window',old):delete globalThis.window)
 await routes.signOut()
 globalThis[slot].postAccountAction=async()=>({success:false,code:'temporary'})
 await assert.rejects(routes.signOut(),{message:'temporary'})
 globalThis[slot].postAccountAction=async()=>({success:false})
 await assert.rejects(routes.signOut(),{message:'signout_failed'})
 assert.deepEqual(paths,['/login'])
 assert.equal(calls[0][0],'signOut')
 assert.ok(calls[0][1] instanceof FormData)
})

test('normal app handoff preserves the user action without manufacturing a role',async t=>{
 const calls=fixture(t)
 const form=new FormData()
 assert.deepEqual(await routes.enterNormalAppFromMakerSession(form),{success:true})
 assert.deepEqual(calls,[['lib/actions/auth.ts#enterNormalAppFromMakerSession',[form]]])
})

for(const [label,opts] of [
 ['no session',{session:{data:{session:null},error:null}}],
 ['session error',{session:{data:{session:{user:{id}}},error:new Error('fixture unavailable')}}],
 ['missing signed profile',{profile:{data:[],error:null}}],
 ['unavailable profile',{profile:{data:[signed],error:new Error('fixture unavailable')}}],
 ['non-approved account',{profile:{data:[{...signed,approved:false}],error:null}}],
 ['blocked account',{profile:{data:[{...signed,account_blocked:true}],error:null}}],
]){
 test('normal portal login does not continue with '+label,async t=>{
  const calls=fixture(t,opts)
  assert.equal(await routes.getCurrentUser(),null)
  assert.deepEqual(calls,opts.session?[['session']]:[['session'],['rpc','upt_current_session_context']])
 })
}

for(const [label,profile,expected] of [
 ['staff portal',signed,{role:'staff',isAdmin:false,realIsAdmin:false,isOwner:false,approved:true,roles:['employee']}],
 ['responsible portal',{...signed,role:'responsible_lead',effective_role:null},{role:'responsible_lead',isAdmin:false,realIsAdmin:false,isOwner:false,approved:true,roles:['responsible_lead']}],
 ['admin previewing staff',{...signed,role:'admin',effective_role:'staff'},{role:'staff',isAdmin:false,realIsAdmin:true,isOwner:false,approved:true,roles:['employee']}],
 ['Maker returning to admin',{...signed,role:'admin',effective_role:null,is_owner:true,approved:false,verified_email:null},{role:'admin',isAdmin:true,realIsAdmin:true,isOwner:true,approved:true,roles:['admin']}],
]){
 test('session-backed '+label,async t=>{
  const calls=fixture(t,{profile:{data:[profile],error:null}})
  const user=await routes.getCurrentUser()
  for(const [key,value] of Object.entries(expected))assert.deepEqual(user[key],value,key)
  assert.equal(user.id,id)
  assert.equal(user.email,profile.verified_email??'')
  assert.equal(user.realRole,profile.role)
  assert.equal(user.roleMode,expected.role)
  assert.deepEqual(calls,[['session'],['rpc','upt_current_session_context']])
 })
}
