import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../lib/actions/auth.ts',import.meta.url).href
const slot=Symbol.for('upt.account.recovery.fixture')
const state='globalThis[Symbol.for("upt.account.recovery.fixture")]'
const aliases={
 '@/lib/supabase/crew-server':'createClient,createLogoutClient',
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
const {forgotPassword,resendVerificationEmail,updatePassword,signUp,signIn,signInAdmin,signOut,enterNormalAppFromMakerSession,getCurrentUser}=await import(source).finally(()=>hook.deregister())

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
 t.mock.method(globalThis,'fetch',opts.fixtureFetch??(()=>assert.fail('account fixture must never use live network')))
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
  signInWithPassword:call('signIn',{data:{user},error:null}),
  resetPasswordForEmail:call('reset',{error:null}),
  resend:call('resend',{error:null}),
  getUser:call('getUser',{data:{user},error:null}),
  updateUser:call('update',{data:{user},error:null}),
  signOut:call('signOut',{error:null}),
  signUp:call('signUp',{data:{session:null,user},error:null}),
 },rpc:async(name,args)=>call(name,{
  upt_current_session_context:{data:[],error:null},
  upt_current_profile:{data:[{approved:true,account_blocked:false,role:'staff'}],error:null},
  upt_current_is_owner:{data:false,error:null},
  upt_my_portal_assignments:{data:[],error:null},
  upt_set_admin_role_mode:{data:args?.p_role,error:null},
  upt_admin_login_success:{data:null,error:null},
 }[name])(args)}
 globalThis[slot]={
  createClient:call('create',db),
  createLogoutClient:signal=>{assert.ok(signal instanceof AbortSignal);return call('createLogout',db)()},
  markSaveSuccess:call('success',undefined),
  cookies:call('cookies',{getAll:()=>opts.cookieJar??[],delete:name=>log.push(['delete',name]),set:(name,value)=>log.push(['set',name,value])}),
  headers:()=>new Headers(opts.requestHeaders),
  sendSecurityLoginEmail:opts.loginAudit?call('audit',true):()=>assert.fail('account fixture must never send email'),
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
for(const [name,fn,operation,message] of [
 ['recovery',forgotPassword,'reset',genericRecovery],
 ['verification',resendVerificationEmail,'resend',genericVerification],
]){
 for(const [label,response] of [['no response',undefined],['missing error field',{}],['ambiguous error values',{error:false}]]){
  test(name+' rejects incomplete service acknowledgements: '+label,async t=>{
   const log=fixture(t,{[operation]:response})
   assert.deepEqual(await fn(emailForm()),{error:message})
   assert.equal(log.filter(([action])=>action===operation).length,1)
   assert.equal(fetch.mock.callCount(),0)
  })
 }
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
])test('password update preserves the existing session and draft on '+code,async t=>{
 const log=fixture(t,{update:{error:{code,message:'synthetic provider rejection'}}})
 assert.deepEqual(await updatePassword(passwordForm()),{error:expected})
 assert.deepEqual(log,[['create'],['getUser'],['update',{password}]])
})
const unknownPasswordUpdate={error:'De wijziging van je wachtwoord kon niet worden bevestigd.',code:'password_update_unconfirmed'}
for(const [name,update] of [
 ['a receipt without a user',{error:null}],
 ['a receipt with another user',{data:{user:{id:'another-user'}},error:null}],
 ['a receipt with missing result status',{data:{user}}],
 ['an unavailable upstream',{error:{code:'temporary',message:'fixture unavailable'}}],
 ['a lost response',new Error('fixture connection lost')],
])test('password update reports uncertainty without a second write after '+name,async t=>{
 const log=fixture(t,{update})
 assert.deepEqual(await updatePassword(passwordForm()),unknownPasswordUpdate)
 assert.deepEqual(log,[['create'],['getUser'],['update',{password}]])
})
test('unavailable account verification does not make the user repeat password recovery',async t=>{
 const log=fixture(t,{getUser:{data:{user:null},error:{status:503}}})
 assert.match((await updatePassword(passwordForm())).error,/kon niet worden gecontroleerd/)
 assert.deepEqual(log,[['create'],['getUser']])
})
test('timed out password updates do not replay or sign out when the reply is late',async t=>{
 const reached=Promise.withResolvers(),release=Promise.withResolvers()
 const log=fixture(t,{update:()=>{reached.resolve();return release.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=updatePassword(passwordForm())
  await reached.promise
  t.mock.timers.tick(3500)
  assert.deepEqual(await result,unknownPasswordUpdate)
  release.resolve({data:{user},error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(log,[['create'],['getUser'],['update',{password}]])
 }finally{release.resolve();t.mock.timers.reset()}
})
test('confirmed password update keeps the existing global then local sign-out fallback',async t=>{
 const log=fixture(t,{signOut:({scope})=>({error:scope==='global'?{code:'unavailable'}:null})})
 assert.deepEqual(await updatePassword(passwordForm()),{success:true,sessionWarning:'other_devices'})
 assert.deepEqual(log,[['create'],['getUser'],['update',{password}],['signOut',{scope:'global'}],
  ['signOut',{scope:'local'}],['cookies'],['delete','uptilldawn-admin-edit-mode'],['delete','uptilldawn-admin-edit-role']])
})
test('a confirmed password change remains successful when session cleanup never acknowledges',async t=>{
 const reached={global:Promise.withResolvers(),local:Promise.withResolvers()}
 const release={global:Promise.withResolvers(),local:Promise.withResolvers()}
 const log=fixture(t,{signOut:({scope})=>{reached[scope].resolve();return release[scope].promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 let result
 const request=updatePassword(passwordForm()).then(value=>{result=value})
 try{
  await reached.global.promise
  t.mock.timers.tick(2500)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(log.some(([step,opts])=>step==='signOut'&&opts.scope==='local'),true,'local cleanup starts after the global deadline')
  await reached.local.promise
  t.mock.timers.tick(2500)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(result,{success:true,sessionWarning:'this_device'})
  assert.equal(log.filter(([step])=>step==='update').length,1)
  assert.equal(log.filter(([step])=>step==='signOut').length,2)
 }finally{
  for(const scope of ['global','local'])release[scope].resolve({error:{code:'unavailable'}})
  await request
  t.mock.timers.reset()
 }
})
test('signup uses trusted callback and keeps ordinary email verification flow intact',async t=>{
 const log=fixture(t)
 assert.deepEqual(await signUp(emailForm({password,confirm_password:password})),{success:true,redirectTo:'/verify-email',userId:user.id})
 assert.deepEqual(log,[['create'],['signUp',{email:account,password,options:{
  emailRedirectTo:origin+'/auth/callback',data:{full_name:'Regular Member',pwa_install_prompt_pending:true},
 }}]])
})
const unknownSignup={
 error:'Registratie kon niet worden bevestigd. Controleer eerst je inbox en spammap op de verificatiemail voordat je opnieuw probeert.',
 code:'signup_not_confirmed',
}
for(const [name,opts,operations] of [
 ['initialization failure',{create:new Error('fixture initialization unavailable')},['create']],
 ['lost submission response',{signUp:new Error('fixture lost response')},['create','signUp']],
 ['incomplete submission response',{signUp:{data:{user:{id:' '},session:null},error:null}},['create','signUp']],
])test('signup reports uncertainty without replay after '+name,async t=>{
 const log=fixture(t,opts)
 assert.deepEqual(await signUp(emailForm({password,confirm_password:password})),unknownSignup)
 assert.deepEqual(log.map(([op])=>op),operations)
})
for(const operation of ['create','signUp'])test('signup releases the form at the deadline during '+operation,async t=>{
 const reached=Promise.withResolvers(),release=Promise.withResolvers()
 const log=fixture(t,{[operation]:()=>{reached.resolve();return release.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=signUp(emailForm({password,confirm_password:password}))
  await reached.promise
  t.mock.timers.tick(10000)
  assert.deepEqual(await result,unknownSignup)
  release.resolve({data:{session:null,user},error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(log.map(([op])=>op),operation==='create'?['create']:['create','signUp'])
 }finally{release.resolve();t.mock.timers.reset()}
})
for(const [code,message,expected] of [
 ['user_already_exists','fixture','account_exists'],
 ['over_email_send_rate_limit','fixture','email_rate_limit'],
 ['unexpected_failure','SMTP is unavailable','signup_auth_error'],
 ['unexpected_failure','Error sending confirmation email through gomail','signup_auth_error'],
 ['unexpected_failure','You can only send testing emails to your own email address. Verify a domain.','email_delivery_test_mode'],
 ['email_address_invalid','fixture','invalid_email'],
 ['weak_password','fixture','weak_password'],
 ['signup_disabled','fixture','signup_disabled'],
 ['captcha_failed','fixture','captcha_failed'],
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

const loginForm=portal=>emailForm({password,portal})
for(const [error,expected] of [
 [{status:429,message:'Fixture rate limit'},'auth_rate_limited'],
 [{status:503,message:'Fixture origin unavailable'},'auth_temporarily_unavailable'],
 [{message:'fetch failed'},'auth_temporarily_unavailable'],
 [{message:'Email not confirmed'},'email_not_confirmed'],
 [{message:'Invalid login credentials'},'invalid_credentials'],
 [{message:'Fixture generic rejection'},undefined],
])test('normal sign-in does not proceed past an unavailable or rejected session: '+error.message,async t=>{
 const log=fixture(t,{loginAudit:true,signIn:{data:{user:null},error}})
 const result=await signIn(loginForm('staff'))
 assert.equal(result.code,expected)
 assert.equal(result.success,undefined)
 assert.equal(log.filter(([op])=>op==='signIn').length,1)
 assert.ok(!log.some(([op])=>op==='upt_current_profile'||op==='set'))
 assert.equal(log.filter(([op])=>op==='audit').length,['auth_rate_limited','auth_temporarily_unavailable'].includes(expected)?0:1)
})
for(const portal of ['staff','responsible','admin','promotion','administration'])test('unapproved profile remains pending when entering '+portal,async t=>{
 const log=fixture(t,{loginAudit:true,upt_current_profile:{data:[{approved:false,role:'staff'}],error:null}})
 const result=await signIn(loginForm(portal))
 assert.equal(result.code,'account_not_approved')
 assert.equal(result.redirectTo,portal==='staff'?'/pending-approval':undefined)
 assert.equal(log.filter(([op])=>op==='signOut').length,portal==='staff'?0:1)
 assert.equal(log.filter(([op])=>op==='set').length,0)
 assert.equal(log.filter(([op])=>op==='audit').length,1)
})
test('original staff and responsible sign-in remember an authorized events workspace',async t=>{
 const log=fixture(t,{loginAudit:true,upt_current_profile:{data:[{approved:true,account_blocked:false,role:'responsible_lead'}],error:null}})
 for(const portal of ['staff','responsible'])assert.deepEqual(await signIn(loginForm(portal)),{success:true,redirectTo:'/'})
 assert.deepEqual(log.filter(x=>x[0]==='set'),Array.from({length:2},()=>['set','uptilldawn-last-workspace',user.id+':events']))
 assert.equal(fetch.mock.callCount(),0)
})
test('original owner chooses God Mode or a normal portal after verified sign-in',async t=>{
 const log=fixture(t,{loginAudit:true,upt_current_is_owner:{data:true,error:null}})
 for(const portal of ['staff','responsible','admin','promotion','administration']){
  assert.deepEqual(await signIn(loginForm(portal)),{success:true,redirectTo:'/maker-mode?portal='+portal})
 }
 assert.deepEqual(log.filter(x=>x[0]==='upt_set_admin_role_mode').map(x=>x[1].p_role),['staff','responsible_lead','admin','staff','admin'])
 await assert.rejects(enterNormalAppFromMakerSession(loginForm('administration')),error=>error.digest?.includes(';/portals/administration;'))
 assert.equal(fetch.mock.callCount(),0)
})
test('login handles another portal service returning an unusable reply without a dead-end',async t=>{
 const log=fixture(t,{loginAudit:true,upt_my_portal_assignments:{data:[null],error:null}})
 assert.equal((await signIn(loginForm('administration'))).code,'portal_access_unavailable')
 assert.equal(log.filter(x=>x[0]==='signOut').length,1)
 assert.equal(log.filter(x=>x[0]==='set').length,0)
})

for(const [label,reply,code,allowed] of [
 ['ordinary empty list',{data:[],error:null},'wrong_portal',false],
 ['missing response',{data:null,error:null},'portal_access_unavailable',false],
 ['unavailable service',new Error('synthetic interruption'), 'portal_access_unavailable',false],
 ['valid recent permission',{data:[{portal:'promotion',role:'promoter',approved:true,revoked_at:null}],error:null},null,true],
 ['previously revoked permission',{data:[{portal:'promotion',role:'promoter',approved:true,revoked_at:'2026-01-01'}],error:null},'wrong_portal',false],
])test('original Promotion login distinguishes '+label,async t=>{
 const log=fixture(t,{loginAudit:true,upt_my_portal_assignments:reply})
 const result=await signIn(loginForm('promotion'))
 if(allowed)assert.deepEqual(result,{success:true,redirectTo:'/portals/promotion'})
 else assert.equal(result.code,code)
 assert.equal(log.filter(x=>x[0]==='signOut').length,allowed?0:1)
 assert.equal(log.filter(x=>x[0]==='set').length,allowed?1:0)
 assert.equal(log.filter(x=>x[0]==='upt_my_portal_assignments').length,1)
 assert.equal(fetch.mock.callCount(),0)
})

test('a permanent Admin signs into Administration without requiring a second assignment',async t=>{
 const log=fixture(t,{loginAudit:true,
  upt_current_profile:{data:[{approved:true,account_blocked:false,role:'admin'}],error:null},
  upt_my_portal_assignments:new Error('fixture: should not be called'),
 })
 assert.deepEqual(await signIn(loginForm('administration')),{success:true,redirectTo:'/portals/administration'})
 assert.equal(log.some(x=>x[0]==='upt_my_portal_assignments'),false)
 assert.deepEqual(log.filter(x=>x[0]==='set'),[['set','uptilldawn-last-workspace',user.id+':administration']])
})

const ctxProfile={
 id:user.id,full_name:'Private fixture',phone_number:null,profile_photo_url:null,approved:true,role:'staff',
 account_blocked:false,verified_email:'signed@example.test',is_owner:false,effective_role:'staff',
}
const currentCookie=[{name:'sb-fixture-auth-token.0',value:'synthetic signed-session marker'}]
for(const [kind,name,value] of [
 ['absent','arbitrary','value'],['PKCE only','sb-fixture-auth-token-code-verifier','pending-verification'],
 ['empty session marker','sb-fixture-auth-token',''],
])test('original current-user lookup avoids any session request for '+kind,async t=>{
 const log=fixture(t,{cookieJar:[{name,value}]})
 assert.equal(await getCurrentUser(),null)
 assert.deepEqual(log,[['cookies']])
})
for(const [label,profile,error] of [
 ['no profile',null,null],['unavailable profile',ctxProfile,{code:'503'}],
 ['unknown role',{...ctxProfile,role:'unknown'},null],['pending approval',{...ctxProfile,approved:false},null],
 ['blocked account',{...ctxProfile,account_blocked:true},null],
])test('original verified context does not project a user for '+label,async t=>{
 const log=fixture(t,{cookieJar:currentCookie,upt_current_session_context:{data:profile?[profile]:[],error}})
 assert.equal(await getCurrentUser(),null)
 assert.deepEqual(log.map(([op])=>op),['cookies','create','upt_current_session_context'])
})
for(const [label,profile,expected] of [
 ['crew remains staff',{...ctxProfile,effective_role:'admin'},['staff','staff','employee',false,false,false]],
 ['admin preview stays in staff mode',{...ctxProfile,role:'admin'},['staff','admin','employee',false,true,false]],
 ['admin active role',{...ctxProfile,role:'admin',effective_role:'admin'},['admin','admin','admin',true,true,false]],
 ['admin unknown preview remains in regular role',{...ctxProfile,role:'admin',effective_role:null},['admin','admin','admin',true,true,false]],
 ['responsible remains responsible',{...ctxProfile,role:'responsible_lead',effective_role:null},['responsible_lead','responsible_lead','responsible_lead',false,false,false]],
 ['maker preview retains separate identity',{...ctxProfile,is_owner:true,approved:false,effective_role:'responsible_lead'},['responsible_lead','staff','responsible_lead',false,true,true]],
])test('original verified context preserves '+label,async t=>{
 const log=fixture(t,{cookieJar:currentCookie,upt_current_session_context:{data:[profile],error:null}})
 const result=await getCurrentUser()
 assert.deepEqual([result.role,result.realRole,result.roles[0],result.isAdmin,result.realIsAdmin,result.isOwner],expected)
 assert.equal(result.id,user.id)
 assert.equal(result.email,'signed@example.test')
 assert.equal(result.approved,true)
 assert.equal(result.roleMode,result.role)
 for(const privateKey of ['is_owner','verified_email','effective_role'])assert.equal(Object.hasOwn(result,privateKey),false)
 assert.deepEqual(log.map(([op])=>op),['cookies','create','upt_current_session_context'])
})
test('original Maker portal transition requires a confirmed current session before role mode',async t=>{
 const log=fixture(t,{
  getUser:{data:{user},error:{code:'503'}},upt_current_is_owner:{data:true,error:null},
 })
 await assert.rejects(enterNormalAppFromMakerSession(loginForm('administration')),error=>error.digest?.includes(';/login/administration;'))
 assert.deepEqual(log.map(([op])=>op),['create','getUser'])
})

test('the Admin entry uses its own login route and never forwards an unverified workspace choice',async t=>{
 const log=fixture(t,{loginAudit:true,signIn:{data:{user:null},error:{message:'Invalid login credentials'}}})
 await assert.rejects(signInAdmin(loginForm('administration')),error=>{
  const [kind,,url]=error.digest?.split(';')??[]
  if(kind!=='NEXT_REDIRECT')return false
  const next=new URL(url,origin)
  return next.pathname==='/login/admin'&&!!next.searchParams.get('error')
 })
 assert.equal(log.some(([op])=>op==='set'),false)
 assert.equal(log.filter(([op])=>op==='signIn').length,1)
})

test('verified owner entering via Admin lands in the Maker decision before a normal portal',async t=>{
 const log=fixture(t,{loginAudit:true,upt_current_is_owner:{data:true,error:null}})
 await assert.rejects(signInAdmin(loginForm('promotion')),error=>error.digest?.includes(';/maker-mode?portal=admin;'))
 assert.deepEqual(log.filter(([action])=>action==='upt_set_admin_role_mode').map(([,args])=>args.p_role),['admin'])
 assert.equal(fetch.mock.callCount(),0)
})

for(const [label,overrides,path,expectedRPCs] of [
 ['unconfirmed owner status',{upt_current_is_owner:{data:true,error:{code:'503'}}},'/unauthorized',['upt_current_is_owner']],
 ['ordinary account',{upt_current_is_owner:{data:false,error:null}},'/unauthorized',['upt_current_is_owner']],
 ['wrong activated role',{upt_current_is_owner:{data:true,error:null},upt_set_admin_role_mode:{data:'staff',error:null}},
  '/maker-mode?portal=administration&error=role-mode',['upt_current_is_owner','upt_set_admin_role_mode']],
])test('Maker portal switch keeps local navigation blocked for '+label,async t=>{
 const log=fixture(t,overrides)
 await assert.rejects(enterNormalAppFromMakerSession(loginForm('administration')),error=>error.digest?.includes(';'+path+';'))
 assert.deepEqual(log.map(([action])=>action),['create','getUser',...expectedRPCs])
})

test('ordinary sign-out clears four workspace preferences and returns to login',async t=>{
 const log=fixture(t)
 await assert.rejects(signOut(),error=>error.digest?.includes(';/login;'))
 assert.deepEqual(log,[['cookies'],['createLogout'],['signOut'],['delete','uptilldawn-admin-edit-mode'],
  ['delete','uptilldawn-admin-edit-role'],['delete','uptilldawn-last-workspace'],['delete','uptilldawn-last-portal']])
})

for(const [label,reply] of [
 ['confirmed provider sign-out',{error:null}],
 ['returned provider error',{error:{status:503}}],
 ['thrown transport failure',new Error('fixture unavailable')],
])test('ordinary logout clears only the configured project cookies after '+label,async t=>{
 const previous=process.env.NEXT_PUBLIC_SUPABASE_URL
 process.env.NEXT_PUBLIC_SUPABASE_URL='https://crew-auth.fixture.invalid'
 t.after(()=>{if(previous===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=previous})
 const project='sb-crew-auth-auth-token'
 const cleared=[project,project+'.0',project+'.12',project+'-code-verifier',project+'-code-verifier.1']
 const preserved=['sb-neighbour-auth-token',project+'.fake',project+'-other','uptilldawn-language']
 const log=fixture(t,{signOut:reply,cookieJar:[...cleared,...preserved].map(name=>({name,value:'synthetic marker'}))})
 await assert.rejects(signOut(),error=>error.digest?.includes(';/login;'))
 assert.equal(log.filter(([action])=>action==='signOut').length,1)
 const removed=log.filter(([action])=>action==='delete').map(([,name])=>name)
 assert.deepEqual(removed.slice(0,cleared.length),cleared)
 assert.ok(preserved.every(name=>!removed.includes(name)))
})

test('ordinary logout stops waiting for an unresponsive transport and returns to login',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let start
 const submitted=new Promise(resolve=>{start=resolve})
 let finish
 const log=fixture(t,{signOut:()=>{
  start()
  return new Promise(resolve=>{finish=resolve})
 }})
 const redirect=assert.rejects(signOut(),error=>error.digest?.includes(';/login;'))
 await submitted
 t.mock.timers.tick(3500)
 await redirect
 assert.equal(log.filter(([action])=>action==='signOut').length,1)
 assert.ok(log.some(([action,name])=>action==='delete'&&name==='uptilldawn-last-portal'))
 finish({error:null})
})

function fixtureLocationKey(t){
 const previous=process.env.GEOAPIFY_API_KEY
 process.env.GEOAPIFY_API_KEY='fixture-only-key'
 t.after(()=>{if(previous===undefined)delete process.env.GEOAPIFY_API_KEY;else process.env.GEOAPIFY_API_KEY=previous})
}
test('ordinary login remains available when optional location response never completes',async t=>{
 fixtureLocationKey(t)
 t.mock.timers.enable({apis:['setTimeout']})
 let signal,finish,bodyStarted
 const body=new Promise(resolve=>{bodyStarted=resolve})
 const log=fixture(t,{loginAudit:true,requestHeaders:{'cf-connecting-ip':'192.0.2.3'},
  fixtureFetch:async(url,request)=>{
   assert.equal(new URL(url).pathname,'/v1/ipinfo')
   signal=request.signal
   return {ok:true,json:()=>{bodyStarted();return new Promise(resolve=>{finish=resolve})}}
  }})
 const signInResult=signIn(loginForm('staff'))
 await body
 assert.equal(log.some(([step])=>step==='signIn'),false)
 t.mock.timers.tick(2000)
 assert.deepEqual(await signInResult,{success:true,redirectTo:'/'})
 assert.equal(signal.aborted,true)
 assert.equal(log.filter(([step])=>step==='signIn').length,1)
 assert.equal(log.find(([step])=>step==='audit')[1].approximateLocation,null)
 finish({city:{name:'Late location'}})
 assert.equal(log.filter(([step])=>step==='audit').length,1)
})

test('normal sign-in prefers confirmed edge location and only accepts useful fallback label strings',async t=>{
 fixtureLocationKey(t)
 const log=fixture(t,{loginAudit:true,requestHeaders:{'cf-connecting-ip':'192.0.2.3','cf-ipcity':'Fictieve stad'},
  fixtureFetch:async()=>assert.fail('edge location should not fetch')})
 assert.deepEqual(await signIn(loginForm('staff')),{success:true,redirectTo:'/'})
 assert.equal(log.find(([step])=>step==='audit')[1].approximateLocation,'Fictieve stad')
 assert.equal(fetch.mock.callCount(),0)
 globalThis[slot].headers=()=>new Headers({'cf-connecting-ip':'192.0.2.3'})
 fetch.mock.mockImplementation(async()=>({ok:true,json:async()=>({
  city:{name:'  Fictieve stad  '},postcode:1234,state:{name:{}},country:{name:' Belgie '},
 })}))
 assert.deepEqual(await signIn(loginForm('staff')),{success:true,redirectTo:'/'})
 assert.equal(log.filter(([step])=>step==='audit').at(-1)[1].approximateLocation,'Fictieve stad, Belgie')
 for(const fallback of [{ok:false},{ok:true,json:async()=>null}]){
  fetch.mock.mockImplementation(async()=>fallback)
  assert.deepEqual(await signIn(loginForm('staff')),{success:true,redirectTo:'/'})
  assert.equal(log.filter(([step])=>step==='audit').at(-1)[1].approximateLocation,null)
 }
})

for(const [action,provider] of [[forgotPassword,'reset'],[resendVerificationEmail,'resend']]){
 test(action.name+' releases busy state at the delivery deadline and never sends again automatically',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let finish
  const log=fixture(t,{[provider]:()=>new Promise(resolve=>{finish=resolve})})
  const request=action(emailForm())
  await new Promise(setImmediate)
  assert.equal(log.filter(([step])=>step===provider).length,1)
  t.mock.timers.tick(10000)
  assert.deepEqual(await request,{code:'mail_delivery_unconfirmed',
   error:'Verzending niet bevestigd. Controleer je inbox en spammap voordat je opnieuw probeert.'})
  finish({error:null})
  await new Promise(setImmediate)
  assert.equal(log.filter(([step])=>step===provider).length,1)
 })
 test(action.name+' does not start delivery when client setup finishes after the deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let finish
  const log=fixture(t,{create:()=>new Promise(resolve=>{finish=resolve})})
  const request=action(emailForm())
  await new Promise(setImmediate)
  t.mock.timers.tick(10000)
  assert.equal((await request).code,'mail_delivery_unconfirmed')
  finish({auth:{resetPasswordForEmail:()=>assert.fail('late recovery'),resend:()=>assert.fail('late verification')}})
  await new Promise(setImmediate)
  assert.deepEqual(log,[['create']])
 })
}

for(const [label,setup,attempts] of [
 ['account service could not start',{create:new Error('fixture initialization interruption')},0],
 ['connection interrupted while signing in',{signIn:new Error('fixture transport interruption')},1],
 ['incomplete empty user receipt',{signIn:{data:null,error:null}},1],
 ['signed user lacks an account identifier',{signIn:{data:{user:{id:''}},error:null}},1],
 ['incomplete positive receipt without a status',{signIn:{data:{user}}},1],
])test('normal sign-in keeps the form retryable when '+label,async t=>{
 const log=fixture(t,{loginAudit:true,...setup})
 assert.deepEqual(await signIn(loginForm('staff')),{
  error:'De aanmeldservice is tijdelijk niet bereikbaar. Probeer opnieuw zodra de verbinding hersteld is.',
  code:'auth_temporarily_unavailable',
 })
 assert.equal(log.filter(([op])=>op==='signIn').length,attempts)
 assert.ok(!log.some(([op])=>['upt_current_profile','set','audit'].includes(op)))
 assert.equal(fetch.mock.callCount(),0)
})

test('a late sign-in receipt cannot resume a timed-out form or set a workspace preference',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let complete
 const log=fixture(t,{loginAudit:true,signIn:()=>new Promise(resolve=>{complete=resolve})})
 const result=signIn(loginForm('staff'))
 for(let i=0;i<30&&!complete;i++)await Promise.resolve()
 assert.equal(typeof complete,'function')
 t.mock.timers.tick(10000)
 assert.equal((await result).code,'auth_temporarily_unavailable')
 complete({data:{user},error:null})
 for(let i=0;i<8;i++)await Promise.resolve()
 assert.deepEqual(log.map(([op])=>op),['create','signIn'])
})

test('sign-in keeps the form retryable when the service omits ordinary rejection details',async t=>{
 const log=fixture(t,{loginAudit:true,signIn:{data:{user:null},error:{status:400}}})
 assert.equal((await signIn(loginForm('staff'))).code,'auth_temporarily_unavailable')
 assert.deepEqual(log.map(([action])=>action),['create','signIn'])
 assert.equal(fetch.mock.callCount(),0)
})

for(const [label,details] of [
 ['a verified provider code',{code:'over_email_send_rate_limit'}],
 ['the ordinary provider response text',{message:'Email rate limit exceeded'}],
])test('recovery gives wait instructions without replay for '+label,async t=>{
 const log=fixture(t,{reset:{error:details}})
 assert.match((await forgotPassword(emailForm())).error,/Wacht even/)
 assert.deepEqual(log.map(([op])=>op),['create','reset'])
})

test('verified account recovery distinguishes an expired link from unavailable verification',async t=>{
 const log=fixture(t,{getUser:{data:{user:null},error:{status:401}}})
 assert.match((await updatePassword(passwordForm())).error,/ongeldig of verlopen/)
 assert.deepEqual(log.map(([op])=>op),['create','getUser'])
})

test('password update retains the existing session when the provider says the password is unchanged',async t=>{
 const log=fixture(t,{update:{error:{message:'New password should be different from the old password.'}}})
 assert.match((await updatePassword(passwordForm())).error,/moet verschillen/)
 assert.deepEqual(log.map(([op])=>op),['create','getUser','update'])
})

test('Original Maker keeps the selected portal when role activation loses its response',async t=>{
 const log=fixture(t,{upt_current_is_owner:{data:true,error:null},
  upt_set_admin_role_mode:new TypeError('fixture role transport was interrupted')})
 await assert.rejects(enterNormalAppFromMakerSession(loginForm('promotion')),
  error=>error.digest?.includes(';/maker-mode?portal=promotion&error=role-mode;'))
 assert.deepEqual(log.map(([step])=>step),['create','getUser','upt_current_is_owner','upt_set_admin_role_mode'])
})

test('Original Maker role activation has a deadline and a late reply never picks a workspace',async t=>{
 const reached=Promise.withResolvers(),release=Promise.withResolvers()
 const log=fixture(t,{upt_current_is_owner:{data:true,error:null},
  upt_set_admin_role_mode:()=>{reached.resolve();return release.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const transitioning=assert.rejects(enterNormalAppFromMakerSession(loginForm('responsible')),
   error=>error.digest?.includes(';/maker-mode?portal=responsible&error=role-mode;'))
  await reached.promise
  t.mock.timers.tick(5000)
  await Promise.resolve()
  const check=await Promise.race([transitioning.then(()=>true),new Promise(resolve=>setImmediate(()=>resolve(false)))])
  assert.equal(check,true,'a stalled RPC must not leave the Maker choice stuck')
  release.resolve({data:'responsible_lead',error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(log.map(([step])=>step),['create','getUser','upt_current_is_owner','upt_set_admin_role_mode'])
 }finally{release.resolve({data:'responsible_lead',error:null});t.mock.timers.reset()}
})

test('Original Maker lands in every confirmed normal workspace with the matching role and launch preference',async t=>{
 const log=fixture(t,{upt_current_is_owner:{data:true,error:null}})
 for(const [portal,mode,location,workspace] of [
  ['staff','staff','/','events'],['responsible','responsible_lead','/','events'],['admin','admin','/admin','admin'],
  ['promotion','staff','/portals/promotion','promotion'],['administration','admin','/portals/administration','administration'],
  ['','admin','/admin','admin'],['unsupported','admin','/admin','admin'],
 ]){
  log.length=0
  await assert.rejects(enterNormalAppFromMakerSession(loginForm(portal)),error=>error.digest?.includes(';'+location+';'))
  assert.deepEqual(log.slice(3),[['upt_set_admin_role_mode',{p_role:mode}],['cookies'],['set','uptilldawn-last-workspace',user.id+':'+workspace]])
 }
})

test('signup validates a complete form before creating an auth client',async t=>{
 const log=fixture(t)
 for(const [input,error] of [
  [emailForm(),'E-mail en wachtwoord zijn verplicht.'],
  [passwordForm(),'E-mail en wachtwoord zijn verplicht.'],
  [emailForm({password,full_name:'x'.repeat(201)}),'Volledige naam moet tussen 1 en 200 tekens bevatten.'],
  [emailForm({password,confirm_password:'Other-Fixture-Password!42'}),'Wachtwoorden komen niet overeen.'],
 ]){
  assert.deepEqual(await signUp(input),{error})
 }
 assert.match((await signUp(emailForm({password:'a'}))).error,/wachtwoord/i)
 assert.deepEqual(log,[])
})

test('signup without a callback cannot dispatch verification for a valid form',async t=>{
 const log=fixture(t,{unconfigured:true})
 assert.deepEqual(await signUp(emailForm({password})),{error:'De applicatieconfiguratie is onvolledig. Neem contact op met de beheerder.'})
 assert.deepEqual(log,[])
})

test('signup with a valid signed-in registration receipt opens pending approval, not email verification',async t=>{
 const log=fixture(t,{signUp:{data:{user,session:{user}},error:null}})
 assert.deepEqual(await signUp(emailForm({password,full_name:'  Nieuwe Medewerker  '})),{success:true,redirectTo:'/pending-approval',userId:user.id})
 assert.equal(log[1][1].options.data.full_name,'Nieuwe Medewerker')
})

for(const [error,expected] of [
 [{message:'This email has already been registered'},'account_exists'],
 [{code:'EMAIL_EXISTS'},'account_exists'],
 [{status:429},'email_rate_limit'],
 [{message:'Email rate limit exceeded'},'email_rate_limit'],
 [{code:'unexpected_failure',message:'Please verify a domain first'},'email_delivery_test_mode'],
 [{code:'validation_failed'},'invalid_email'],
 [{message:'Invalid email value'},'invalid_email'],
 [{message:'Password needs more length'},'weak_password'],
 [{message:'Signups not allowed'},'signup_disabled'],
 [{message:'New signup is disabled'},'signup_disabled'],
 [{message:'Captcha verification is required'},'captcha_failed'],
 [{},'signup_auth_error'],
])test('signup shows '+expected+' from a legacy service receipt without replay',async t=>{
 const log=fixture(t,{signUp:{data:null,error}})
 const result=await signUp(emailForm({password}))
 assert.equal(result.code,expected)
 assert.equal(result.success,undefined)
 assert.deepEqual(log.map(([step])=>step),['create','signUp'])
})

test('normal sign-in does not replace the selected portal on incomplete local input',async t=>{
 const log=fixture(t)
 for(const [input,code] of [
  [loginForm('unknown'),'invalid_portal'],
  [passwordForm({portal:'administration'}),undefined],
  [emailForm({portal:'promotion'}),undefined],
 ]){
  const result=await signIn(input)
  assert.equal(result.code,code)
  assert.equal(typeof result.error,'string')
  assert.equal(result.redirectTo,undefined)
 }
 assert.deepEqual(log,[])
})

test('sign-in keeps the current portal retryable after a profile or role check loses its response',async t=>{
 let fail='profile'
 const log=fixture(t,{loginAudit:true,
  upt_current_profile:()=>{if(fail==='profile')throw new Error('fixture profile transport interrupted');return {data:[{approved:true,role:'admin'}],error:null}},
  upt_set_admin_role_mode:()=>{throw new Error('fixture role transport interrupted')},
 })
 for(const [stage,code] of [['profile','auth_temporarily_unavailable'],['role','role_mode_error']]){
  fail=stage
  log.length=0
  const result=await signIn(loginForm('administration'))
  assert.equal(result.code,code)
  assert.equal(result.redirectTo,undefined)
  assert.equal(log.some(([step])=>step==='set'||step==='cookies'),false)
  assert.equal(log.filter(([step])=>step==='signIn').length,1)
  assert.deepEqual(log.filter(([step])=>step==='signOut'),[['signOut',{scope:'local'}]])
  assert.equal(log.filter(([step])=>step==='upt_set_admin_role_mode').length,stage==='role'?1:0)
 }
})

test('sign-in ignores a successful profile that arrives after its verification deadline',async t=>{
 const reached=Promise.withResolvers(),release=Promise.withResolvers()
 const log=fixture(t,{loginAudit:true,upt_current_profile:()=>{reached.resolve();return release.promise}})
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const checking=signIn(loginForm('administration'))
  await reached.promise
  t.mock.timers.tick(4500)
  const result=await Promise.race([checking,new Promise(resolve=>setImmediate(()=>resolve(null)))])
  assert.equal(result?.code,'auth_temporarily_unavailable')
  release.resolve({data:[{approved:true,role:'admin'}],error:null})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(log.filter(([step])=>step==='signIn').length,1)
  assert.deepEqual(log.filter(([step])=>step==='signOut'),[['signOut',{scope:'local'}]])
  assert.equal(log.some(([step])=>step==='set'||step==='upt_set_admin_role_mode'),false)
 }finally{release.resolve({data:[],error:null});t.mock.timers.reset()}
})
