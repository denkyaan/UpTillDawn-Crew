import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/actions/auth.ts',import.meta.url).href
const slot=Symbol.for('upt.account.recovery.fixture')
const state='globalThis[Symbol.for("upt.account.recovery.fixture")]'
const aliases={
 '@/lib/supabase/crew-server':'createClient',
 '@/lib/security-login-email':'sendSecurityLoginEmail',
 '@/lib/save-success':'markSaveSuccess',
 'next/headers':'cookies,headers',
}
const hook=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='next/navigation')return next('next/navigation.js',ctx)
  if(aliases[id])return {shortCircuit:true,url:'data:text/javascript,'+
   encodeURIComponent(aliases[id].split(',').map(name=>
    'export const '+name+'=(...args)=>'+state+'.'+name+'(...args)').join(';'))}
  if(id.startsWith('@/'))return next(new URL('../'+id.slice(2)+'.ts',import.meta.url).href,ctx)
 }
 return next(id,ctx)
}})
const {forgotPassword,resendVerificationEmail,updatePassword,signUp}=await import(source).finally(()=>hook.deregister())

const origin='https://crew.fixture.invalid'
const account='regular.member@example.test'
const password='Only-A-Fixture-Password-96!'
const user={id:'a3000000-0000-4000-8000-000000000001'}
const genericRecovery='De herstelmail kon niet worden verstuurd. Probeer het later opnieuw.'
const genericVerification='De verificatiemail kon niet worden verstuurd. Probeer opnieuw.'
const form=(entries={})=>{
 const f=new FormData()
 for(const [key,value] of Object.entries(entries)) f.set(key,value)
 return f
}
const emailForm=(extra={})=>form({email:' REGULAR.Member@Example.TEST ',...extra})
const passwordForm=(extra={})=>form({password,confirm_password:password,...extra})

function fixture(t,opts={}){
 const previous=process.env.NEXT_PUBLIC_APP_URL
 if(opts.unconfigured)delete process.env.NEXT_PUBLIC_APP_URL
 else process.env.NEXT_PUBLIC_APP_URL=origin+'/login'
 t.after(()=>{if(previous===undefined)delete process.env.NEXT_PUBLIC_APP_URL;else process.env.NEXT_PUBLIC_APP_URL=previous})
 t.mock.method(globalThis,'fetch',()=>assert.fail('account fixture must never use live network'))
 const log=[]
 function call(name,defaultValue){
  return async (...args)=>{
   log.push([name,...args])
   const v=Object.hasOwn(opts,name)?opts[name]:defaultValue
   if(v instanceof Error)throw v
   if(typeof v==='function')return v(...args)
   return v
  }
 }
 const db={auth:{
  resetPasswordForEmail:call('reset',{error:null}),
  resend:call('resend',{error:null}),
  getUser:call('getUser',{data:{user},error:null}),
  updateUser:call('update',{error:null}),
  signOut:call('signOut',{error:null}),
  signUp:call('signUp',{data:{session:null,user},error:null}),
 }}
 globalThis[slot]={
  createClient:call('create',db),
  markSaveSuccess:call('success',undefined),
  cookies:call('cookies',{delete:name=>log.push(['delete',name])}),
  headers:()=>new Headers(),
  sendSecurityLoginEmail:()=>assert.fail('account fixture must never send email'),
 }
 t.after(()=>delete globalThis[slot])
 return log
}

test('recovery validates the input first and uses the configured callback for one delivery',async t=>{
 const log=fixture(t)
 assert.deepEqual(await forgotPassword(form()),{error:'Vul je e-mailadres in.'})
 const result=await forgotPassword(emailForm({_callback_origin:'https://frontend.fixture.invalid'}))
 assert.deepEqual(result,{success:true,message:'Als dit account bestaat, is een herstel-link naar het e-mailadres verstuurd.'})
 assert.deepEqual(log,[['create'],['reset',account,{redirectTo:origin+'/auth/callback?next=/auth/reset-password'}]])
})
test('verification preserves ordinary confirmation and uses one scoped signup email request',async t=>{
 const log=fixture(t)
 assert.deepEqual(await resendVerificationEmail(form()),{error:'Vul je e-mailadres in.'})
 assert.deepEqual(await resendVerificationEmail(emailForm()),{success:true,message:'Verificatiemail opnieuw verstuurd.'})
 assert.deepEqual(log,[['create'],['resend',{type:'signup',email:account,options:{emailRedirectTo:origin+'/auth/callback'}}]])
})
test('recovery and verification do not call the auth service without a configured callback',async t=>{
 const log=fixture(t,{unconfigured:true})
 const expected={error:'De applicatieconfiguratie is onvolledig. Neem contact op met de beheerder.'}
 assert.deepEqual(await forgotPassword(emailForm()),expected)
 assert.deepEqual(await resendVerificationEmail(emailForm()),expected)
 assert.deepEqual(log,[])
})
for(const [name,fn,operation,message] of [
 ['recovery',forgotPassword,'reset',genericRecovery],
 ['verification',resendVerificationEmail,'resend',genericVerification],
]){
 test(name+' returns a recoverable failure after a transport interruption without replay',async t=>{
  const log=fixture(t,{[operation]:new Error('synthetic unreadable connection')})
  assert.deepEqual(await fn(emailForm()),{error:message})
  assert.equal(log.filter(([action])=>action===operation).length,1)
  assert.equal(fetch.mock.callCount(),0)
 })
 test(name+' returns an actionable failure when its client cannot initialize',async t=>{
  const log=fixture(t,{create:new Error('synthetic service unavailable')})
  assert.deepEqual(await fn(emailForm()),{error:message})
  assert.deepEqual(log,[['create']])
 })
 test(name+' neither claims delivery success nor repeats a returned service error',async t=>{
  const log=fixture(t,{[operation]:{error:{status:503,message:'service unavailable'}}})
  assert.deepEqual(await fn(emailForm()),{error:message})
  assert.equal(log.filter(([action])=>action===operation).length,1)
 })
}
test('recovery retains its specific rate-limit feedback without a second send',async t=>{
 const log=fixture(t,{reset:{error:{status:429,message:'rate limit'}}})
 assert.deepEqual(await forgotPassword(emailForm()),{error:'Er is zojuist al een herstelmail verstuurd. Wacht even en gebruik de meest recente herstelmail in je inbox.'})
 assert.equal(log.filter(([action])=>action==='reset').length,1)
})
test('password update validates matching passwords before calling auth',async t=>{
 const log=fixture(t)
 assert.deepEqual(await updatePassword(passwordForm({confirm_password:'different'})),{error:'Wachtwoorden komen niet overeen.'})
 assert.match((await updatePassword(passwordForm({password:'short',confirm_password:'short'}))).error,/Wachtwoord moet/)
 assert.deepEqual(log,[])
})
test('password update leaves an expired recovery link unchanged',async t=>{
 const log=fixture(t,{getUser:{data:{user:null},error:null}})
 assert.match((await updatePassword(passwordForm())).error,/herstel-link is ongeldig of verlopen/)
 assert.deepEqual(log,[['create'],['getUser']])
})
for(const [code,expected] of [
 ['same_password','Je nieuwe wachtwoord moet verschillen van je huidige wachtwoord.'],
 ['weak_password','Dit wachtwoord wordt door de beveiligingsregels geweigerd. Kies een sterker en uniek wachtwoord.'],
 ['temporary','Het wachtwoord kon niet worden gewijzigd. Probeer opnieuw.'],
])test('password update preserves the existing session and draft on '+code,async t=>{
 const log=fixture(t,{update:{error:{code,message:'synthetic provider rejection'}}})
 assert.deepEqual(await updatePassword(passwordForm()),{error:expected})
 assert.deepEqual(log,[['create'],['getUser'],['update',{password}]])
})
test('confirmed password update keeps the existing global then local sign-out fallback',async t=>{
 const log=fixture(t,{signOut:({scope})=>({error:scope==='global'?{code:'unavailable'}:null})})
 assert.deepEqual(await updatePassword(passwordForm()),{success:true,sessionWarning:'other_devices'})
 assert.deepEqual(log,[['create'],['getUser'],['update',{password}],['signOut',{scope:'global'}],
  ['signOut',{scope:'local'}],['cookies'],['delete','uptilldawn-admin-edit-mode'],['delete','uptilldawn-admin-edit-role']])
})
test('signup uses trusted callback and keeps ordinary email verification flow intact',async t=>{
 const log=fixture(t)
 assert.deepEqual(await signUp(emailForm({password,confirm_password:password})),{success:true,redirectTo:'/verify-email',userId:user.id})
 assert.deepEqual(log,[['create'],['signUp',{email:account,password,options:{
  emailRedirectTo:origin+'/auth/callback',data:{full_name:'Regular Member',pwa_install_prompt_pending:true},
 }}]])
})
for(const [code,message,expected] of [
 ['user_already_exists','fixture','account_exists'],
 ['over_email_send_rate_limit','fixture','email_rate_limit'],
 ['unexpected_failure','SMTP is unavailable','email_delivery_test_mode'],
 ['email_address_invalid','fixture','invalid_email'],
 ['weak_password','fixture','weak_password'],
 ['signup_disabled','fixture','signup_disabled'],
 ['service_unavailable','fixture','service_unavailable'],
])test('signup reports '+expected+' without repeating registration',async t=>{
 const log=fixture(t,{signUp:{data:null,error:{code,message}}})
 assert.equal((await signUp(emailForm({password,confirm_password:password}))).code,expected)
 assert.equal(log.filter(([operation])=>operation==='signUp').length,1)
})


test('a sign-out transport failure after a confirmed password change still attempts local sign-out',async t=>{
 const log=fixture(t,{signOut:({scope})=>{
  if(scope==='global')throw Error('fixture dropped reply')
  return {error:null}
 }})
 assert.deepEqual(await updatePassword(passwordForm()),{success:true,sessionWarning:'other_devices'})
 assert.equal(log.filter(([op])=>op==='update').length,1)
 assert.deepEqual(log.filter(([op])=>op==='signOut').map(([,args])=>args.scope),['global','local'])
})
test('unconfirmed local sign-out remains explicit even when preferences cannot be cleaned up',async t=>{
 const log=fixture(t,{signOut:new Error('fixture failed'),cookies:new Error('fixture failed')})
 assert.deepEqual(await updatePassword(passwordForm()),{success:true,sessionWarning:'this_device'})
 assert.equal(log.filter(([op])=>op==='update').length,1)
 assert.equal(log.some(([op])=>op==='success'),false)
})
test('confirmed global sign-out skips local cleanup and preserves the login outcome',async t=>{
 const log=fixture(t)
 assert.deepEqual(await updatePassword(passwordForm()),{success:true,message:'Wachtwoord is bijgewerkt. Log opnieuw in.'})
 assert.deepEqual(log.filter(([op])=>op==='signOut').map(([,args])=>args.scope),['global'])
})
