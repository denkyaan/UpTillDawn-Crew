import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {nativeOriginalAuth} from '../src/api/native-auth.ts'
import {NativeCookies,withNativeAuth,cookies,nativeEnvironment} from '../src/api/native-auth-context.ts'
import {mainAuthRuntimeConfiguration,MAIN_QA_PROJECT} from '../../lib/migration/main-auth-runtime-config.ts'
const origin='https://uptilldawn-main.uptilldawn.workers.dev',key='sb_publishable_native-auth-fixture'
const binding={runtimeConfiguration:async()=>mainAuthRuntimeConfiguration({})}
const uid='00000000-0000-4000-8000-000000000001'
const jwt=[{alg:'HS256',typ:'JWT'},{sub:uid,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600}].map(x=>Buffer.from(JSON.stringify(x)).toString('base64url')).join('.')+'.c3ludGhldGlj'
function request(path='/api/auth/portal-login',fields={portal:'staff',email:'fixture@example.invalid',password:'synthetic-password'}){const body=new FormData();for(const [name,value]of Object.entries(fields))body.set(name,value);return new Request(origin+path,{method:'POST',headers:{Origin:origin,'Sec-Fetch-Site':'same-origin'},body})}
test('native signup separates a mail transport outage from an explicit test-mode rejection',async t=>{
 for(const [msg,expected] of [
  ['SMTP service temporarily unavailable','signup_auth_error'],
  ['You can only send testing emails to your own address. Verify a domain.','email_delivery_test_mode'],
 ]){
  await t.test(expected,async t=>{
   const calls=[]
   t.mock.method(globalThis,'fetch',async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,MAIN_QA_PROJECT)
    assert.equal(url.pathname,'/auth/v1/signup')
    assert.equal(req.method,'POST')
    calls.push(url.pathname)
    return Response.json({code:'unexpected_failure',msg},{status:500,headers:{'x-supabase-api-version':'2024-01-01'}})
   })
   const result=await nativeOriginalAuth(request('/api/auth/account-action',{
    _action:'signUp',email:'new-fixture@example.invalid',password:'Only-Fixture-Password!59',
   }),binding,key)
   assert.equal(result.status,200)
   const payload=await result.json()
   assert.equal(payload.code,expected)
   assert.equal(payload.success,undefined)
   assert.ok(!payload.error.includes(msg))
   assert.deepEqual(calls,['/auth/v1/signup'])
  })
 }
})
test('native authentication compiles the original bounded routes without a Next or React runtime',async()=>{
 const code=readFileSync(new URL('../src/api/native-auth.generated.mjs',import.meta.url),'utf8')
 assert.doesNotMatch(code,/(?:from|import\s*\()\s*['"](?:next(?:\/|['"])|react|server-only)|process\.env/)
 const result=await nativeOriginalAuth(request(undefined,{portal:'staff',email:'',password:''}),binding,key)
 assert.equal(result.status,200);assert.equal(result.headers.get('x-uptilldawn-auth-runtime'),'native-original-source')
 assert.deepEqual(await result.json(),{error:'E-mail en wachtwoord zijn verplicht.'})
 const invalid=await nativeOriginalAuth(request('/api/auth/account-action',{_action:'executeSql'}),binding,key)
 assert.equal(invalid.status,400)
 const foreign=request();foreign.headers.set('Origin','https://foreign.invalid')
 assert.equal((await nativeOriginalAuth(foreign,binding,key)).status,403)
 const callback=await nativeOriginalAuth(new Request(origin+'/auth/callback?error=denied'),binding,key)
 assert.equal(callback.status,307);assert.match(callback.headers.get('location'),/\/verify-email\?/)
})
test('native invalid email links remain on the matching recovery flow without a network or cookie write',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('an incomplete link needs no authentication request'))
 for(const [suffix,pathname] of [
  ['', '/verify-email'],
  ['?token_hash=fixture&type=unknown', '/verify-email'],
  ['?error=denied&type=recovery', '/forgot-password'],
  ['?error=&code=fictional-recovery-code&next=%2Fauth%2Freset-password', '/forgot-password'],
 ]){
  const result=await nativeOriginalAuth(new Request(origin+'/auth/callback'+suffix),binding,key)
  assert.equal(result.status,307)
  const target=new URL(result.headers.get('location'))
  assert.equal(target.origin,origin)
  assert.equal(target.pathname,pathname)
  assert.ok(target.searchParams.get('error'))
  assert.equal(result.headers.get('set-cookie'),null)
 }
 assert.equal(network.mock.callCount(),0)
})

test('private auth configuration excludes DB/production/provider/deployment authority and rejects the wrong project',()=>{
 const config=mainAuthRuntimeConfiguration({RESEND_API_KEY:'synthetic-private-mail-value',SUPABASE_SERVICE_ROLE_KEY:'not-allowed',CLOUDFLARE_API_TOKEN:'not-allowed',UPT_INTEGRATION_ENCRYPTION_KEY:'not-allowed'})
 assert.deepEqual(Object.keys(config.values),['RESEND_API_KEY'])
 assert.equal(config.projectUrl,MAIN_QA_PROJECT)
 assert.throws(()=>mainAuthRuntimeConfiguration({NEXT_PUBLIC_SUPABASE_URL:'https://production.invalid'}))
})
test('concurrent auth requests keep cookies and environment isolated across awaited work',async()=>{
 const gate=[]
 const read=(name)=>withNativeAuth(new Request(origin,{headers:{Cookie:'actor='+name}}),{actor:name},async()=>{
  await new Promise(resolve=>{gate.push(resolve);if(gate.length===2)for(const next of gate)next()})
  assert.equal((await cookies()).get('actor').value,name);assert.equal(nativeEnvironment().actor,name)
  ;(await cookies()).set('result',name,{httpOnly:true,secure:true,sameSite:'lax'})
  const headers=new Headers();(await cookies()).appendTo(headers);return headers.getSetCookie()
 })
 const [a,b]=await Promise.all([read('one'),read('two')])
 assert.match(a[0],/result=one/);assert.match(b[0],/result=two/)
 assert.throws(()=>nativeEnvironment(),/scope missing/)
 const jar=new NativeCookies('preference=account%3Apromotion');assert.equal(jar.get('preference').value,'account:promotion');jar.delete('preference');assert.equal(jar.get('preference'),undefined)
})
test('all five native login paths use password authentication, verified profile/owner/role RPCs and original cookies',async()=>{
 const previous=globalThis.fetch,originalError=console.error
 console.error=(...args)=>{if(args[0]!=='[security-email] RESEND_API_KEY ontbreekt')originalError(...args)}
 try{
  for(const portal of ['staff','responsible','admin','promotion','administration']){
   const calls=[],role=portal==='admin'?'admin':portal==='responsible'?'responsible_lead':'staff'
   globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url);assert.equal(url.origin,MAIN_QA_PROJECT);calls.push(url.pathname)
    if(url.pathname==='/auth/v1/token')return Response.json({access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',expires_in:3600,user:{id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}})
    assert.equal(req.headers.get('authorization'),'Bearer '+jwt)
    if(url.pathname.endsWith('/upt_current_profile'))return Response.json([{id:uid,full_name:'Fixture',approved:true,account_blocked:false,role}])
    if(url.pathname.endsWith('/upt_current_is_owner'))return Response.json(false)
    if(url.pathname.endsWith('/upt_my_portal_assignments'))return Response.json([{portal,role:portal==='promotion'?'promoter':'administrative_staff',approved:true,revoked_at:null}])
    if(url.pathname.endsWith('/upt_set_admin_role_mode'))return Response.json('admin')
    if(url.pathname.endsWith('/upt_admin_login_success'))return Response.json(true)
    throw Error('Unexpected native authentication request '+url.pathname)
   }
   const result=await nativeOriginalAuth(request(undefined,{portal,email:'fixture@example.invalid',password:'synthetic-password'}),binding,key)
   assert.equal(result.status,200);assert.equal((await result.json()).success,true,portal)
   assert.ok(calls.includes('/auth/v1/token'));assert.ok(calls.includes('/rest/v1/rpc/upt_current_profile'));assert.ok(calls.includes('/rest/v1/rpc/upt_current_is_owner'))
   const chunks=result.headers.getSetCookie();assert.ok(chunks.some(c=>c.startsWith('sb-npbjrtiolqperdgljnhi-auth-token')));assert.ok(chunks.some(c=>c.startsWith('uptilldawn-last-workspace=')))
  }
 }finally{globalThis.fetch=previous;console.error=originalError}
})
test('native auth denies missing portal rights and blocked accounts, and clears each failed session',async()=>{
 const previous=globalThis.fetch,originalError=console.error
 console.error=(...args)=>{if(args[0]!=='[security-email] RESEND_API_KEY ontbreekt')originalError(...args)}
 try{
  for(const [portal,blocked,expected]of [['admin',false,'wrong_portal'],['responsible',false,'wrong_portal'],['promotion',false,'wrong_portal'],['administration',false,'wrong_portal'],['staff',true,'account_blocked']]){
   let signouts=0
   globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url);assert.equal(url.origin,MAIN_QA_PROJECT)
    if(url.pathname==='/auth/v1/token')return Response.json({access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',expires_in:3600,user:{id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}})
    if(url.pathname==='/auth/v1/logout'){signouts++;return new Response(null,{status:204})}
    if(url.pathname.endsWith('/upt_current_profile'))return Response.json([{id:uid,full_name:'Fixture',approved:true,account_blocked:blocked,role:'staff'}])
    if(url.pathname.endsWith('/upt_current_is_owner'))return Response.json(false)
    if(url.pathname.endsWith('/upt_my_portal_assignments'))return Response.json([])
    throw Error('Unexpected denied authentication request '+url.pathname)
   }
   const result=await nativeOriginalAuth(request(undefined,{portal,email:'fixture@example.invalid',password:'synthetic-password'}),binding,key)
   assert.equal((await result.json()).code,expected,portal);assert.equal(signouts,1)
   assert.ok(result.headers.getSetCookie().some(c=>c.startsWith('sb-npbjrtiolqperdgljnhi-auth-token=;')&&c.includes('Max-Age=0')))
   assert.ok(result.headers.getSetCookie().every(c=>!c.startsWith('uptilldawn-last-workspace=')))
  }
 }finally{globalThis.fetch=previous;console.error=originalError}
})

test('native Maker sign-in keeps owner authority separate from the permanent staff role across five portals, four languages and two device profiles',async()=>{
 const previous=globalThis.fetch,originalError=console.error
 console.error=(...args)=>{if(args[0]!=='[security-email] RESEND_API_KEY ontbreekt')originalError(...args)}
 try{
  for(const portal of ['staff','responsible','admin','promotion','administration'])
  for(const locale of ['nl','fr','en','de'])
  for(const device of ['mobile','desktop']){
   const roles=[]
   globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,MAIN_QA_PROJECT)
    if(url.pathname==='/auth/v1/token')return Response.json({access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',expires_in:3600,user:{id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}})
    assert.equal(req.headers.get('authorization'),'Bearer '+jwt)
    if(url.pathname.endsWith('/upt_current_profile'))return Response.json([{id:uid,full_name:'Maker fixture',approved:true,account_blocked:false,role:'staff'}])
    if(url.pathname.endsWith('/upt_current_is_owner'))return Response.json(true)
    if(url.pathname.endsWith('/upt_set_admin_role_mode')){
     const {p_role}=await req.json();roles.push(p_role);return Response.json(p_role)
    }
    if(url.pathname.endsWith('/upt_admin_login_success'))return Response.json(true)
    throw Error('Unexpected Maker login request '+url.pathname)
   }
   const login=request(undefined,{portal,email:'fixture@example.invalid',password:'synthetic-password'})
   login.headers.set('Cookie','uptilldawn-language='+locale)
   login.headers.set('Accept-Language',locale)
   login.headers.set('User-Agent',device==='mobile'?'Synthetic iPhone Mobile':'Synthetic Desktop Browser')
   const result=await nativeOriginalAuth(login,binding,key)
   assert.equal(result.status,200)
   const destination='/maker-mode?portal='+portal
   assert.deepEqual(await result.json(),{success:true,redirectTo:destination})
   assert.deepEqual(roles,[['admin','administration'].includes(portal)?'admin':portal==='responsible'?'responsible_lead':'staff'])
   assert.ok(result.headers.getSetCookie().some(c=>c.startsWith('sb-npbjrtiolqperdgljnhi-auth-token')))
   // God authority is issued only after the separate Maker action, never by
   // the normal portal login. No role assignment or real account mutation.
   assert.ok(!result.headers.getSetCookie().some(c=>c.startsWith('uptilldawn-god-session=')))
  }
 }finally{globalThis.fetch=previous;console.error=originalError}
})

test('native auth denies forged Host and cross-site requests before authentication',async()=>{
 const allowed=request(undefined,{portal:'staff',email:'',password:''})
 allowed.headers.set('Host',new URL(origin).host)
 assert.equal((await nativeOriginalAuth(allowed,binding,key)).status,200)
 for(const [host,requestOrigin,site] of [['foreign.invalid','https://foreign.invalid','same-origin'],['foreign.invalid',origin,'same-origin'],[new URL(origin).host,origin,'cross-site']]){
  const wrong=request()
  wrong.headers.set('Host',host);wrong.headers.set('Origin',requestOrigin);wrong.headers.set('Sec-Fetch-Site',site)
  assert.equal((await nativeOriginalAuth(wrong,binding,key)).status,403)
 }
})

test('the verified email callback reads only the signed profile RPC before routing',async()=>{
 const previous=globalThis.fetch
 try{
  for(const [profile,target] of [
   [{id:uid,approved:false,account_blocked:false},'/pending-approval'],
   [[{id:uid,approved:true,account_blocked:false}],'/portals/staff'],
   [[{id:uid,approved:true,account_blocked:true}],'/disabled'],
   [[],'/pending-approval'],
   [[null],'/pending-approval'],
   [[{}],'/pending-approval'],
   [{length:1},'/pending-approval']
  ]){
   const paths=[]
   const user={id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}
   globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,MAIN_QA_PROJECT)
    paths.push(url.pathname)
    if(url.pathname==='/auth/v1/verify')return Response.json({
     access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',
     expires_in:3600,user
    })
    if(url.pathname==='/auth/v1/user')return Response.json(user)
    if(url.pathname==='/rest/v1/rpc/upt_current_profile'){
     assert.equal(req.headers.get('authorization'),'Bearer '+jwt)
     return Response.json(profile)
    }
    if(url.pathname==='/rest/v1/profiles')return Response.json({code:'42501'},{status:403})
    throw Error('Unexpected non-fixture auth path')
   }
   const result=await nativeOriginalAuth(new Request(origin+'/auth/callback?token_hash=local-fixture-confirmation&type=signup&next=%2Fportals%2Fstaff'),binding,key)
   assert.equal(new URL(result.headers.get('location')).pathname,target)
   assert.ok(result.headers.get('set-cookie'),'the confirmed callback forwards the session cookies')
   assert.equal(result.headers.get('cache-control'),'private, no-store')
   assert.equal(result.headers.get('referrer-policy'),'no-referrer')
   assert.ok(paths.includes('/rest/v1/rpc/upt_current_profile'))
   assert.ok(!paths.includes('/rest/v1/profiles'))
  }
 }finally{globalThis.fetch=previous}
})

test('native recovery stops one held verification and never attaches an unconfirmed session cookie',async t=>{
 const requestAbort=new AbortController()
 const user={id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}
 let entered,release,signal,calls=0
 const started=new Promise(resolve=>{entered=resolve})
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,MAIN_QA_PROJECT)
  assert.equal(url.pathname,'/auth/v1/verify')
  calls++
  signal=req.signal
  await new Promise(resolve=>{release=resolve;entered()})
  return Response.json({access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',expires_in:3600,user})
 })
 const pending=nativeOriginalAuth(new Request(origin+'/auth/callback?token_hash=local-fixture-recovery&type=recovery',{signal:requestAbort.signal}),binding,key)
 await started
 requestAbort.abort()
 const result=await pending
 assert.equal(signal.aborted,true)
 assert.equal(result.headers.has('set-cookie'),false)
 const location=new URL(result.headers.get('location'))
 assert.equal(location.pathname,'/forgot-password')
 assert.equal(location.searchParams.get('error'),'temporarily_unavailable')
 release()
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(calls,1)
})

test('native Administration and Promotion login cleanly recover from an unusable permission lookup',async()=>{
 const previous=globalThis.fetch,originalError=console.error
 console.error=(...args)=>{if(args[0]!=='[security-email] RESEND_API_KEY ontbreekt')originalError(...args)}
 try{
  for(const portal of ['administration','promotion'])for(const locale of ['nl','fr','en','de'])
  for(const payload of [null,[null]]){
   const calls=[]
   globalThis.fetch=async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,MAIN_QA_PROJECT)
    calls.push(url.pathname)
    if(url.pathname==='/auth/v1/token')return Response.json({access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',expires_in:3600,user:{id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}})
    if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204})
    if(url.pathname.endsWith('/upt_current_profile'))return Response.json([{id:uid,full_name:'Fixture',approved:true,account_blocked:false,role:'staff'}])
    if(url.pathname.endsWith('/upt_current_is_owner'))return Response.json(false)
    if(url.pathname.endsWith('/upt_my_portal_assignments'))return Response.json(payload)
    throw Error('Unexpected fixture request '+url.pathname)
   }
   const req=request(undefined,{portal,email:'fixture@example.invalid',password:'synthetic-password'})
   req.headers.set('Accept-Language',locale)
   const result=await nativeOriginalAuth(req,binding,key)
   assert.equal((await result.json()).code,'portal_access_unavailable')
   assert.equal(calls.filter(x=>x==='/auth/v1/logout').length,1)
   assert.equal(calls.filter(x=>x.endsWith('/upt_my_portal_assignments')).length,1)
   assert.ok(result.headers.getSetCookie().some(c=>c.startsWith('sb-npbjrtiolqperdgljnhi-auth-token=;')&&c.includes('Max-Age=0')))
   assert.ok(result.headers.getSetCookie().every(c=>!c.startsWith('uptilldawn-last-workspace=')))
  }
 }finally{globalThis.fetch=previous;console.error=originalError}
})

test('the native login alert omits blank map coordinates and does not read a rejected mail payload',async t=>{
 const key='synthetic-resend-local-fixture'
 const alertBinding={runtimeConfiguration:async()=>mainAuthRuntimeConfiguration({
  RESEND_API_KEY:key,SECURITY_ALERT_EMAIL:'alert@example.invalid',SECURITY_FROM_EMAIL:'Test <sender@example.invalid>',
 })}
 const cases=[
  {ua:'iPhone Safari/42',device:'iPhone',browser:'Safari',latitude:'50.85',longitude:'4.35',map:true},
  {ua:'iPad Firefox/42',device:'iPad',browser:'Mozilla Firefox',latitude:'',longitude:'4.35',map:false},
  {ua:'Android Mobile Chrome/42',device:'Android telefoon',browser:'Google Chrome',latitude:'91',longitude:'4.35',map:false},
  {ua:'Android OPR/42 Chrome/42',device:'Android toestel',browser:'Opera',latitude:'unknown',longitude:'4.35',map:false},
  {ua:'Windows NT Edg/42 Chrome/42',device:'Windows-pc',browser:'Microsoft Edge',latitude:'0',longitude:'0',map:true},
  {ua:'Macintosh',device:'Mac',browser:'Onbekende browser',latitude:'50.85',longitude:'-181',map:false},
  {ua:'Linux',device:'Linux-computer',browser:'Onbekende browser',latitude:'50.85',longitude:'4.35',map:true},
 ]
 const alerts=[],logs=[]
 let responseBodyReads=0,mode='ok'
 t.mock.method(console,'error',(...values)=>logs.push(values))
 t.mock.method(console,'info',()=>{})
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(req.method,'POST')
  if(url.origin===MAIN_QA_PROJECT){
   assert.equal(url.pathname,'/auth/v1/token')
   return Response.json({code:'invalid_credentials',msg:'Fixture invalid credentials'},{status:400})
  }
  assert.equal(url.href,'https://api.resend.com/emails')
  assert.equal(req.headers.get('authorization'),'Bearer '+key)
  alerts.push(await req.json())
  if(mode==='reject')return {ok:false,status:429,text:async()=>{responseBodyReads++;return 'protected fixture response'}}
  if(mode==='throw')throw Error('private fixture transport details')
  return new Response(null,{status:202})
 })
 async function login(input){
  const req=request('/api/auth/admin-login',{email:'fixture@example.invalid',password:'synthetic-password'})
  for(const [name,value] of Object.entries({
   'user-agent':input.ua,'cf-iplatitude':input.latitude,'cf-iplongitude':input.longitude,
   'cf-ipcity':'Fixture <stad>',
  }))req.headers.set(name,value)
  const response=await nativeOriginalAuth(req,alertBinding,'sb_publishable_native-auth-fixture')
  assert.ok([303,307].includes(response.status))
  assert.match(response.headers.get('location'),/\/login\/admin|\/admin\/login|\/login\?/)
  assert.equal(response.headers.getSetCookie().filter(cookie=>cookie.includes('synthetic-refresh')).length,0)
 }
 for(const entry of cases){
  await login(entry)
  const alert=alerts.at(-1)
  assert.ok(alert)
  assert.deepEqual(alert.to,['alert@example.invalid'])
  assert.match(alert.subject,/MISLUKT/)
  assert.ok(alert.text.includes('Toestel: '+entry.device))
  assert.ok(alert.text.includes('Browser: '+entry.browser))
  assert.equal(alert.html.includes('maps?q='),entry.map)
  assert.ok(alert.html.includes('Fixture &lt;stad&gt;'))
  assert.ok(!JSON.stringify(alert).includes('synthetic-password'))
 }
 mode='reject'
 await login(cases[0])
 assert.equal(responseBodyReads,0)
 assert.ok(logs.some(([,context])=>context?.status===429))
 mode='throw'
 await login(cases[0])
 assert.equal(alerts.length,cases.length+2)
 assert.doesNotMatch(JSON.stringify(logs),/protected fixture response|private fixture transport details/)
})

test('native Admin login distinguishes a verified role, missing access and an unconfirmed role switch',async t=>{
 const alertBinding={runtimeConfiguration:async()=>mainAuthRuntimeConfiguration({
  RESEND_API_KEY:'synthetic-fixture',SECURITY_ALERT_EMAIL:'alert@example.invalid',
 })}
 const seen=[]
 let outcome,alerts=[]
 t.mock.method(console,'error',()=>{})
 t.mock.method(console,'info',()=>{})
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(req.method,'POST')
  if(url.origin==='https://api.resend.com'){
   assert.equal(url.pathname,'/emails')
   alerts.push(await req.json())
   return new Response(null,{status:202})
  }
  assert.equal(url.origin,MAIN_QA_PROJECT)
  seen.push(url.pathname)
  if(url.pathname==='/auth/v1/token')return Response.json({
   access_token:jwt,token_type:'bearer',refresh_token:'native-fixture-refresh',expires_in:3600,
   user:{id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}},
  })
  assert.equal(req.headers.get('authorization'),'Bearer '+jwt)
  if(url.pathname==='/auth/v1/logout'){
   if(outcome==='denied-logout-unavailable')return Response.json({message:'fixture logout refused'},{status:422})
   return new Response(null,{status:204})
  }
  if(url.pathname.endsWith('/upt_current_profile'))return Response.json([{
   id:uid,approved:true,role:outcome.startsWith('denied')||outcome==='maker'?'staff':'admin',
  }])
  if(url.pathname.endsWith('/upt_current_is_owner'))return Response.json(outcome==='maker')
  if(url.pathname.endsWith('/upt_set_admin_role_mode'))return Response.json(outcome==='unconfirmed'?'staff':'admin')
  if(url.pathname.endsWith('/upt_admin_login_success'))return Response.json(true)
  throw new Error('Unexpected mocked request '+url.pathname)
 })
 for(const [name,path,label,reason] of [
  ['admin','/admin','GESLAAGD','login_success'],
  ['maker','/maker-mode','GESLAAGD','login_success'],
  ['denied','/login/admin','GEWEIGERD','wrong_portal'],
  ['denied-logout-unavailable','/login/admin','GEWEIGERD','wrong_portal'],
  ['unconfirmed','/login/admin','GEWEIGERD','role_mode_error'],
 ]){
  outcome=name
  seen.length=0
  alerts=[]
  const req=request('/api/auth/admin-login',{email:'fixture@example.invalid',password:'synthetic-password'})
  const result=await nativeOriginalAuth(req,alertBinding,'sb_publishable_native-auth-fixture')
  const destination=new URL(result.headers.get('location'))
  assert.equal(destination.pathname,path,name)
  if(name==='maker')assert.equal(destination.searchParams.get('portal'),'admin')
  assert.equal(alerts.length,1)
  assert.match(alerts[0].subject,new RegExp(label))
  assert.ok(alerts[0].text.includes('Reden: '+reason))
  assert.equal(seen.some(route=>route.endsWith('/upt_admin_login_success')),path!=='/login/admin')
  assert.equal(seen.includes('/auth/v1/logout'),path==='/login/admin')
  const cookies=result.headers.getSetCookie().filter(cookie=>cookie.startsWith('sb-'))
  if(name==='denied-logout-unavailable')assert.ok(cookies.every(cookie=>/^sb-[^=]+=;/.test(cookie)&&cookie.includes('Max-Age=0')))
  else assert.ok(cookies.length>0)
  assert.ok(cookies.every(cookie=>cookie.includes('Path=/')))
  if(path==='/login/admin')assert.ok(cookies.every(cookie=>/^sb-[^=]+=;/.test(cookie)&&cookie.includes('Max-Age=0')))
  else assert.ok(cookies.some(cookie=>cookie.includes('Max-Age=')&&!cookie.includes('Max-Age=0')))

 }
})

test('native Admin login releases a stalled optional audit and keeps the approved session',async t=>{
 const started=Promise.withResolvers(),release=Promise.withResolvers(),calls=[]
 t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,MAIN_QA_PROJECT,'only the mocked authentication transport is allowed')
  calls.push(url.pathname)
  if(url.pathname==='/auth/v1/token')return Response.json({access_token:jwt,token_type:'bearer',refresh_token:'fixture-refresh',expires_in:3600,user:{id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}})
  assert.equal(req.headers.get('authorization'),'Bearer '+jwt)
  if(url.pathname.endsWith('/upt_current_profile'))return Response.json([{id:uid,approved:true,role:'admin'}])
  if(url.pathname.endsWith('/upt_current_is_owner'))return Response.json(false)
  if(url.pathname.endsWith('/upt_set_admin_role_mode'))return Response.json('admin')
  if(url.pathname.endsWith('/upt_admin_login_success')){
   started.resolve(req.signal)
   await release.promise
   return Response.json(null)
  }
  throw Error('Unexpected mocked route '+url.pathname)
 })
 t.mock.timers.enable({apis:['setTimeout']})
 try{
  const result=nativeOriginalAuth(request('/api/auth/admin-login',{
   email:'fixture@example.invalid',password:'synthetic-password',
  }),binding,key)
  const transport=await started.promise
  t.mock.timers.tick(2000)
  const response=await result
  assert.equal(response.status,303)
  assert.equal(new URL(response.headers.get('location')).pathname,'/admin')
  assert.ok(response.headers.getSetCookie().some(cookie=>cookie.startsWith('sb-npbjrtiolqperdgljnhi-auth-token=')))
  assert.equal(transport.aborted,true)
  release.resolve()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(calls.filter(path=>path.endsWith('/upt_admin_login_success')).length,1)
  assert.ok(!calls.includes('/auth/v1/logout'))
 }finally{release.resolve();t.mock.timers.reset()}
})

test('signup distinguishes account, provider, rate-limit and verification outcomes without promising delivery',async t=>{
 const email='new-fixture@example.invalid',password='Only-Fixture-Password!59'
 const cases=[
  [{code:'user_already_exists',msg:'already registered'},422,'account_exists'],
  [{code:'email_exists',msg:'existing account'},422,'account_exists'],
  [{msg:'already been registered'},422,'account_exists'],
  [{code:'over_email_send_rate_limit',msg:'mail capacity'},429,'email_rate_limit'],
  [{msg:'rate limit from mail gateway'},422,'email_rate_limit'],
  [{code:'email_address_invalid',msg:'invalid address'},422,'invalid_email'],
  [{code:'validation_failed',msg:'address rejected'},422,'invalid_email'],
  [{msg:'invalid email'},422,'invalid_email'],
  [{code:'weak_password',msg:'not accepted'},422,'weak_password'],
  [{msg:'password rejected'},422,'weak_password'],
  [{code:'signup_disabled',msg:'closed'},422,'signup_disabled'],
  [{msg:'signups not allowed'},422,'signup_disabled'],
  [{msg:'signup is disabled'},422,'signup_disabled'],
  [{code:'captcha_failed',msg:'verification incomplete'},422,'captcha_failed'],
  [{msg:'captcha required'},422,'captcha_failed'],
  [{code:'unknown_fixture_failure',msg:'provider returned an unexpected response'},422,'unknown_fixture_failure'],
  [{msg:'temporary provider outage'},503,'signup_auth_error'],
 ]
 for(const [reply,status,code] of cases)await t.test(code+': '+reply.msg,async t=>{
  const spy=t.mock.method(globalThis,'fetch',async(input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,MAIN_QA_PROJECT)
   assert.equal(url.pathname,'/auth/v1/signup')
   assert.equal(req.method,'POST')
   assert.equal((await req.json()).email,email)
   return Response.json(reply,{status,headers:{'x-supabase-api-version':'2024-01-01'}})
  })
  const response=await nativeOriginalAuth(request('/api/auth/account-action',{_action:'signUp',email,password}),binding,key)
  const data=await response.json()
  assert.equal(response.status,200)
  assert.equal(data.code,code)
  assert.equal(data.success,undefined)
  assert.ok(!response.headers.getSetCookie().some(cookie=>/^sb-[a-z]+-auth-token(?:\.\d+)?=/.test(cookie)))
  assert.equal(spy.mock.callCount(),1)
 })
})

test('signup verifies that the provider acknowledged an account before opening the verification page',async t=>{
 const email='new-fixture@example.invalid',password='Only-Fixture-Password!59'
 for(const [label,payload,expected] of [
  ['empty body',{},false],
  ['missing identifier',{user:{email}},false],
  ['blank identifier',{user:{id:' ',email}},false],
  ['account waiting for email',{user:{id:uid,email}},true],
 ])await t.test(label,async t=>{
  const spy=t.mock.method(globalThis,'fetch',async(input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,MAIN_QA_PROJECT)
   assert.equal(url.pathname,'/auth/v1/signup')
   assert.equal(req.method,'POST')
   const sent=await req.json()
   assert.equal(sent.email,email)
   assert.equal(sent.data.full_name,'Voorbeeld')
   assert.equal(sent.data.pwa_install_prompt_pending,true)
   return Response.json(payload)
  })
  const response=await nativeOriginalAuth(request('/api/auth/account-action',
   {_action:'signUp',email,password,full_name:' Voorbeeld '}),binding,key)
  const data=await response.json()
  if(expected)assert.deepEqual(data,{success:true,redirectTo:'/verify-email',userId:uid})
  else assert.deepEqual(data,{
   code:'signup_not_confirmed',
   error:'Registratie kon niet worden bevestigd. Controleer eerst je inbox en spammap op de verificatiemail voordat je opnieuw probeert.',
  })
  assert.ok(!response.headers.getSetCookie().some(cookie=>/^sb-[a-z]+-auth-token(?:\.\d+)?=/.test(cookie)))
  assert.equal(spy.mock.callCount(),1)
 })
})

test('native recovery reports a password change only on a matching user receipt',async t=>{
 const password='Synthetic-Password-Only!42'
 const member={id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}
 const session={access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',
  expires_at:Math.floor(Date.now()/1000)+3600,user:member}
 for(const [label,payload,confirmed] of [
  ['incomplete response',{},false],
  ['mismatched account',{user:{...member,id:'00000000-0000-4000-8000-000000000002'}},false],
  ['matching account',{user:member},true],
 ])await t.test(label,async t=>{
  const calls=[]
  t.mock.method(globalThis,'fetch',async(input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,MAIN_QA_PROJECT)
   calls.push([req.method,url.pathname])
   if(url.pathname==='/auth/v1/user'&&req.method==='GET')return Response.json(member)
   if(url.pathname==='/auth/v1/user'&&req.method==='PUT'){
    assert.equal((await req.json()).password,password)
    return Response.json(payload)
   }
   if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204})
   assert.fail('Unexpected recovery fixture call')
  })
  const req=request('/api/auth/account-action',{_action:'updatePassword',password,confirm_password:password})
  req.headers.set('Cookie','sb-npbjrtiolqperdgljnhi-auth-token=base64-'+Buffer.from(JSON.stringify(session)).toString('base64url'))
  const result=await nativeOriginalAuth(req,binding,key),body=await result.json()
  assert.equal(result.status,200)
  assert.equal(body.success,confirmed?true:undefined)
  assert.equal(body.code,confirmed?undefined:'password_update_unconfirmed')
  assert.deepEqual(calls,[
   ['GET','/auth/v1/user'],['PUT','/auth/v1/user'],...(confirmed?[['POST','/auth/v1/logout']]:[]),
  ])
 })
})

test('ordinary password recovery separates verification, validation and logout receipts without repeating a change',async t=>{
 const password='Synthetic-Password-Only!42'
 const member={id:uid,email:'fixture@example.invalid',app_metadata:{},user_metadata:{}}
 const session={access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',
  expires_at:Math.floor(Date.now()/1000)+3600,user:member}
 const base={verification:200,update:200,global:204,local:204,
  steps:['verify','update','logout:global'],expected:{success:true}}
 const scenarios=[
  ['different confirmation',{fields:{confirm_password:'Other-Fixture-Password!42'},steps:[],expected:{error:/niet overeen/}}],
  ['invalid local password',{fields:{password:'Short!9Aa',confirm_password:'Short!9Aa'},steps:[],expected:{error:/minstens/}}],
  ['temporary verification outage',{verification:503,steps:['verify'],expected:{error:/kon niet worden gecontroleerd/}}],
  ['expired recovery link',{verification:401,steps:['verify'],expected:{error:/ongeldig of verlopen/}}],
  ['same password',{update:422,code:'same_password',steps:['verify','update'],expected:{error:/moet verschillen/}}],
  ['same password legacy text',{update:422,message:'New password must be different from the old password.',steps:['verify','update'],expected:{error:/moet verschillen/}}],
  ['password rejected by provider policy',{update:422,code:'weak_password',steps:['verify','update'],expected:{error:/sterker en uniek/}}],
  ['unconfirmed provider update',{update:503,code:'service_unavailable',steps:['verify','update'],expected:{error:/kon niet worden bevestigd/,code:'password_update_unconfirmed'}}],
  ['account changed with other-device logout unconfirmed',{global:503,steps:['verify','update','logout:global','logout:local'],expected:{success:true,sessionWarning:'other_devices'}}],
  ['account changed with logout unconfirmed on this device',{global:503,local:503,steps:['verify','update','logout:global','logout:local'],expected:{success:true,sessionWarning:'this_device'}}],
 ]
 for(const [name,overrides] of scenarios)await t.test(name,async t=>{
  const fixture={...base,...overrides}
  const calls=[]
  const rejected=(status,code='ordinary_fixture_failure',msg='Temporary fixture failure')=>
   Response.json({code,msg},{status,headers:{'x-supabase-api-version':'2024-01-01'}})
  t.mock.method(globalThis,'fetch',async(input,init)=>{
   const req=new Request(input,init),url=new URL(req.url)
   assert.equal(url.origin,MAIN_QA_PROJECT)
   if(url.pathname==='/auth/v1/user'&&req.method==='GET'){
    calls.push('verify')
    return fixture.verification===200?Response.json(member):rejected(fixture.verification)
   }
   if(url.pathname==='/auth/v1/user'&&req.method==='PUT'){
    calls.push('update')
    assert.equal((await req.json()).password,password)
    return fixture.update===200?Response.json({user:member}):rejected(fixture.update,fixture.code,fixture.message)
   }
   if(url.pathname==='/auth/v1/logout'&&req.method==='POST'){
    const scope=url.searchParams.get('scope')
    assert.ok(['global','local'].includes(scope))
    calls.push('logout:'+scope)
    const status=fixture[scope]
    return status===204?new Response(null,{status}):rejected(status)
   }
   assert.fail('Unexpected ordinary recovery fixture call')
  })
  const req=request('/api/auth/account-action',{_action:'updatePassword',password,confirm_password:password,...fixture.fields})
  req.headers.set('Cookie','sb-npbjrtiolqperdgljnhi-auth-token=base64-'+Buffer.from(JSON.stringify(session)).toString('base64url'))
  const response=await nativeOriginalAuth(req,binding,key)
  assert.equal(response.status,200)
  const result=await response.json()
  for(const [key,value] of Object.entries(fixture.expected)){
   if(value instanceof RegExp)assert.match(result[key],value)
   else assert.equal(result[key],value)
  }
  assert.equal(result.success,fixture.expected.success)
  assert.deepEqual(calls,fixture.steps)
 })
})

test('signup validates each form field before creating an account',async t=>{
 const email='new-fixture@example.invalid',password='Only-Fixture-Password!59'
 const network=t.mock.method(globalThis,'fetch',async()=>assert.fail('an invalid signup must not call the auth service'))
 for(const [fields,message] of [
  [{email:''},'E-mail en wachtwoord zijn verplicht.'],
  [{password:''},'E-mail en wachtwoord zijn verplicht.'],
  [{full_name:'x'.repeat(201)},'Volledige naam moet tussen 1 en 200 tekens bevatten.'],
  [{password:'Short!9Aa'},'minstens'],
  [{password:'ONLY-UPPERCASE-FIXTURE-97!'},'een kleine letter'],
  [{password:'only-lowercase-fixture-97!'},'een hoofdletter'],
  [{password:'NoDigitsForThisFixture!'},'een cijfer'],
  [{password:'NoSymbolForThisFixture59'},'een symbool'],
  [{confirm_password:'Other-Fixture-Password!59'},'Wachtwoorden komen niet overeen.'],
 ]){
  const res=await nativeOriginalAuth(request('/api/auth/account-action',{_action:'signUp',email,password,...fields}),binding,key)
  assert.equal(res.status,200)
  const data=await res.json()
  assert.ok(data.error.includes(message),message)
  assert.equal(data.success,undefined)
 }
 assert.equal(network.mock.callCount(),0)
})

test('native verification and recovery retain the correct callback and do not replay delivery',async t=>{
 const email='fixture@example.invalid'
 for(const [action,path] of [['forgotPassword','recover'],['resendVerificationEmail','resend']]){
  for(const [scenario,status,payload] of [
   ['accepted',200,{}],
   ['mail throttled',429,{code:'over_email_send_rate_limit',msg:'mail capacity'}],
   ['mail gateway mentioned rate limit',422,{msg:'downstream rate limit'}],
   ['unavailable',503,{code:'unexpected_failure',msg:'internal fixture failure'}],
  ])await t.test(`${action} ${scenario}`,async t=>{
   const network=t.mock.method(globalThis,'fetch',async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url)
    assert.equal(url.origin,MAIN_QA_PROJECT)
    assert.equal(url.pathname,'/auth/v1/'+path)
    assert.equal(req.method,'POST')
    const sent=await req.json()
    assert.equal(sent.email,email)
    const expected=origin+'/auth/callback'+(path==='recover'?'?next=/auth/reset-password':'')
    assert.equal(url.searchParams.get('redirect_to'),expected)
    if(path==='resend')assert.equal(sent.type,'signup')
    return Response.json(payload,{status,headers:{'x-supabase-api-version':'2024-01-01'}})
   })
   const result=await nativeOriginalAuth(request('/api/auth/account-action',{_action:action,email:' Fixture@Example.Invalid '}),binding,key)
   const body=await result.json()
   assert.equal(result.status,200)
   if(scenario==='accepted')assert.equal(body.success,true)
   else{
    assert.equal(body.success,undefined)
    assert.doesNotMatch(body.error,/internal fixture failure|downstream rate limit|mail capacity/)
    if(path==='recover'&&scenario.includes('throttled'))assert.match(body.error,/meest recente herstelmail/)
   }
   assert.equal(network.mock.callCount(),1)
  })
 }
})

test('native signup with a confirmed session proceeds to pending approval',async t=>{
 const email='fixture@example.invalid',password='Only-Fixture-Password!59'
 const member={id:uid,email,app_metadata:{},user_metadata:{}}
 const network=t.mock.method(globalThis,'fetch',async(input,init)=>{
  const req=new Request(input,init),url=new URL(req.url)
  assert.equal(url.origin,MAIN_QA_PROJECT)
  assert.equal(url.pathname,'/auth/v1/signup')
  assert.equal((await req.json()).email,email)
  return Response.json({access_token:jwt,token_type:'bearer',refresh_token:'synthetic-refresh',expires_in:3600,user:member})
 })
 const response=await nativeOriginalAuth(request('/api/auth/account-action',{_action:'signUp',email,password}),binding,key)
 assert.deepEqual(await response.json(),{success:true,redirectTo:'/pending-approval',userId:uid})
 assert.equal(network.mock.callCount(),1)
})

for(const [action,path] of [['forgotPassword','recover'],['resendVerificationEmail','resend']]){
 test('Worker '+action+' does not replay a pending email request after the UI deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let start,finish
  const started=new Promise(resolve=>{start=resolve})
  const network=t.mock.method(globalThis,'fetch',(input,init)=>{
   const req=new Request(input,init)
   const url=new URL(req.url)
   assert.equal(url.origin,MAIN_QA_PROJECT)
   assert.equal(url.pathname,'/auth/v1/'+path)
   assert.equal(req.method,'POST')
   return new Promise(resolve=>{finish=resolve;start()})
  })
  const pending=nativeOriginalAuth(request('/api/auth/account-action',
   {_action:action,email:'fixture@example.invalid'}),binding,key)
  await started
  t.mock.timers.tick(10000)
  const response=await pending
  assert.equal(response.status,200)
  assert.deepEqual(await response.json(),{code:'mail_delivery_unconfirmed',
   error:'Verzending niet bevestigd. Controleer je inbox en spammap voordat je opnieuw probeert.'})
  finish(Response.json({}))
  await new Promise(setImmediate)
  assert.equal(network.mock.callCount(),1)
 })
}
