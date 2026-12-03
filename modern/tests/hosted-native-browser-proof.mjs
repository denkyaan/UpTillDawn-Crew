import {MAIN_ORIGIN,MAIN_QA_DATABASE} from '../src/api/runtime-scope.ts'
import {hostedStaffFixtureEmail,standalonePortal} from './hosted-native-staff-proof.mjs'
import {classifyHostedFormStall,classifyHostedClientContext,classifyHostedStaffLogin,expectedSessionCookieState,hostedShellSignal,hostedShellFailure} from './hosted-native-browser-shell-diagnostics.mjs'
import {hostedBrowserStage as step} from './hosted-native-browser-stage.mjs'
import {allowHostedBrowserNativeRead,forwardHostedBrowserRequest,hostedBrowserRoute} from './hosted-native-browser-transport.mjs'

const keyPrefix='sb-'+new URL(MAIN_QA_DATABASE).hostname.split('.')[0]+'-auth-token'
const check=(x,tag)=>{if(!x)throw Error('HOSTED_NATIVE_BROWSER_'+tag)}
export async function inspectHostedStaffBrowser({browser,privateApp,run,attempt,id,password,readIssuedToken,mobile=false,runnerReload=false,portal='staff',afterSignedBrowser}){
 const spec=standalonePortal(portal)
 const email=hostedStaffFixtureEmail(run,attempt,portal)
 check(typeof password==='string'&&password.length>=32&&typeof readIssuedToken==='function'&&
  typeof id==='string'&&/^[-0-9a-f]{36}$/i.test(id),'FIXTURE')
 check(afterSignedBrowser===undefined||typeof afterSignedBrowser==='function'&&runnerReload&&portal==='staff'&&!mobile,'EXTRA_SCOPE')
 const context=await step('CONTEXT',()=>browser.newContext({locale:'nl-BE',serviceWorkers:'block',
  viewport:mobile?{width:390,height:844}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile}))
 let dispatchErrors=0,browserErrors=0,privateReads=0
 let proofFailed=false,documentStatus=null,assetFailed=false,sessionStatus=null
 const loginTransport=[]
 let sessionSetCookie=null,formRequestSeen=false,formFulfilled=false
 const nativeFormUrl=MAIN_ORIGIN+'/api/auth/portal-login'
 let clientContext=null,clientContextFailed=false
 const authCookies=async()=> (await step('BROWSER_COOKIE',()=>context.cookies(MAIN_ORIGIN)))
  .filter(c=>c.name===keyPrefix||c.name.startsWith(keyPrefix+'.'))
 const validateCookies=issued=>issued.length>0&&issued.length<=10&&issued.every(c=>
  c.domain===new URL(MAIN_ORIGIN).hostname&&c.path==='/'&&Boolean(c.value))
 try{
  // Fail closed rather than let Chromium make an unobserved WebSocket
  // connection. Realtime behavior is outside this sign-in smoke.
  check(typeof context.routeWebSocket==='function','WEBSOCKET_GUARD')
  await step('ROUTES',()=>context.routeWebSocket('**/*',socket=>socket.close()))
  await step('ROUTES',()=>context.route('**/*',async route=>{
   try{
    const original=route.request()
    const isFormPost=original.url()===nativeFormUrl&&original.method()==='POST'
    if(isFormPost)formRequestSeen=true
    const headers=new Headers(await original.allHeaders())
    const destination=hostedBrowserRoute(original.url(),original.method())
    if(destination==='main-qa-read'){
     if(!allowHostedBrowserNativeRead({url:original.url(),method:original.method(),headers,redirected:!!original.redirectedFrom()})){
      await route.abort('blockedbyclient');return
     }
     // Let Chromium itself perform HTTPS/CORS with the exact QA database.
     // Main requests NEVER take this path; the guardrail blocks real Main.
     await route.continue()
     return
    }
    const req=new Request(original.url(),{method:original.method(),headers,
     body:original.postDataBuffer()??undefined,redirect:'manual'})
    const r=await forwardHostedBrowserRequest(req,{privateApp})
    // Inspect the binding response before fulfilling Chromium's request.
    // The form immediately changes document on success; asking Chromium for
    // its old response body after that navigation is not reliable.
    if(isFormPost){
     if(loginTransport.length===1)loginTransport.push('FORM_DUPLICATE')
     if(loginTransport.length===0){
      loginTransport.push(classifyHostedStaffLogin(r,portal))
      sessionSetCookie=r?.headers?.['set-cookie']??null
     }
    }
    const signal=hostedShellSignal(original.url(),original.method(),original.resourceType())
    if(signal==='document')documentStatus=r?.status??0
    if(signal==='asset'&&(!r||r.status>=400))assetFailed=true
    if(!r){await route.abort('blockedbyclient');return}
    const u=new URL(original.url())
    if(u.origin===MAIN_ORIGIN&&u.pathname==='/api/migration/view-data'&&r.status===200)privateReads++
    await route.fulfill(r)
    if(isFormPost)formFulfilled=true
   }catch{dispatchErrors++;await route.abort('failed').catch(()=>{})}
  }))
  const page=await step('PAGE',()=>context.newPage())
  page.on('pageerror',()=>browserErrors++)
  page.on('response',async response=>{
   const request=response.request()
   if(hostedShellSignal(request.url(),request.method(),request.resourceType())!=='session')return
   sessionStatus=response.status()
   // Only reduce the real response to a label and never log browser payloads.
   try{
    const body=sessionStatus===200?await response.body():undefined
    clientContext=classifyHostedClientContext(await request.headerValue('authorization'),{status:sessionStatus,body},id,portal)
   }catch{/* navigation can retire response bodies */}
  })
  page.on('requestfailed',request=>{
   if(hostedShellSignal(request.url(),request.method(),request.resourceType())==='session')clientContextFailed=true
  })
  await step('NAVIGATION',()=>page.goto(MAIN_ORIGIN+'/login/'+portal,{waitUntil:'domcontentloaded',timeout:12000}))
  const form=page.locator('form[data-login-hydrated="true"]')
  await step('FORM_HYDRATION',()=>form.waitFor({timeout:8000}))
  await step('FORM_FILL',()=>form.locator('input[name="email"]').fill(email))
  await step('FORM_FILL',()=>form.locator('input[name="password"]').fill(password))
  const submit=form.locator('button[type="submit"]')
  await step('FORM_SUBMIT_VISIBLE',()=>submit.waitFor({state:'visible',timeout:8000}))
  await step('FORM_PRESUBMIT',()=>form.evaluate((element,lengths)=>{
   const email=element.querySelector('input[name="email"]'),password=element.querySelector('input[name="password"]')
   if(email?.value.length!==lengths.email||password?.value.length!==lengths.password)throw Error('HOSTED_NATIVE_BROWSER_FORM_VALUES_LOST')
   if(lengths.mobile&&document.activeElement!==password)throw Error('HOSTED_NATIVE_BROWSER_MOBILE_PASSWORD_NOT_FOCUSED')
   const flags={activation:false,invalid:false,submit:false}
   Object.defineProperty(globalThis,'__uptQaStaffFormFlags',{value:flags,configurable:true})
   element.addEventListener('click',event=>{if(event.target.closest('button[type="submit"]'))flags.activation=true},true)
   element.addEventListener('invalid',()=>{flags.invalid=true},true)
   element.addEventListener('submit',()=>{flags.submit=true},true)
  },{email:email.length,password:password.length,mobile}))
  // A fast navigation may dispose of Playwright's Response event. Observe
  // the genuine browser POST, exact binding reply and fulfillment instead;
  // no programmatic submission or fake response is allowed.
  if(mobile)await step('MOBILE_FORM_TAP',()=>submit.tap({timeout:8000}))
  else await step('DESKTOP_FORM_CLICK',()=>submit.click({timeout:8000}))
  for(let i=0;i<60&&!formFulfilled;i++)await new Promise(resolve=>setTimeout(resolve,200))
  if(!formFulfilled){
   const flags=await page.evaluate(()=>globalThis.__uptQaStaffFormFlags??null).catch(()=>null)
   check(false,classifyHostedFormStall({requestSeen:formRequestSeen,responseSeen:loginTransport.length>0,form:flags}))
  }
  check(loginTransport.length===1,loginTransport.length===0?'FORM_TRANSPORT_MISSING':'FORM_DUPLICATE')
  check(loginTransport[0]==='FORM_ACCEPTED',loginTransport[0])
  // Do not mistake HTTP 200 for a successful login or let a bounce back to
  // /login get misreported as an ordinary hydration wait.
  // A response notification can precede the cookie jar update in remote
  // Chromium. Allow only a short bounded handoff; no cookie is injected.
  let preNavigationCookies=await authCookies()
  for(let i=0;i<8&&!validateCookies(preNavigationCookies);i++){
   await new Promise(resolve=>setTimeout(resolve,250))
   preNavigationCookies=await authCookies()
  }
  check(validateCookies(preNavigationCookies),'COOKIE_AFTER_FORM')
  const exactCookie=expectedSessionCookieState(sessionSetCookie,preNavigationCookies,keyPrefix)
  check(exactCookie==='BROWSER_SESSION_COOKIE_MATCH',exactCookie)
  sessionSetCookie=null
  // Independently decode and verify the actual browser-issued session before
  // trusting any visual result; never copy it back into Chromium or allow a
  // browser request to bypass its native cookie/auth flow.
  const verifyCurrentStaff=async issued=>{
   const cookie=issued.map(x=>x.name+'='+encodeURIComponent(x.value)).join('; ')
   const token=await step('COOKIE_DECODE',()=>readIssuedToken(cookie))
   check(typeof token==='string'&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)&&token.length<=8192,'TOKEN_SHAPE')
   const session=await step('ACTOR',()=>privateApp.fetch(new Request(MAIN_ORIGIN+'/api/v1/session',{headers:{Authorization:'Bearer '+token}})))
   check(session.status===200,'SESSION_STATUS')
   const actor=await step('ACTOR',()=>session.json())
   check(actor?.id===id&&actor.role===spec.dbRole&&actor.effectiveRole==='staff'&&actor.owner===false,'EXACT_ACTOR')
   return token
  }
  await verifyCurrentStaff(preNavigationCookies)
  const shell=page.locator('[data-app-shell-ready="true"]')
  const waitForSignedShell=async(prefix='')=>{try{await shell.waitFor({timeout:15000})}
  catch{
   const savedNames=preNavigationCookies.map(({name})=>name)
   const flags=await page.evaluate(names=>({
    domError:!!document.querySelector('[data-app-error="true"]'),
    loading:!!document.querySelector('[data-route-loading="true"]'),
    browserStorage:names.every(name=>document.cookie.split(';').some(part=>part.trimStart().startsWith(name+'='))),
   }),savedNames).catch(()=>({domError:false,loading:false,browserStorage:null}))
   check(false,prefix+hostedShellFailure({current:page.url(),cookiePresent:validateCookies(await authCookies()),
    pageError:browserErrors>0,...flags,documentStatus,assetFailed,sessionStatus,clientContext,clientContextFailed,dispatchError:dispatchErrors>0}))
  }}
  await waitForSignedShell()
  const destination=new URL(page.url())
  check(destination.origin===MAIN_ORIGIN&&!/^\/(login|pending-approval|disabled|unauthorized)(\/|$)/.test(destination.pathname),'SIGNED_DESTINATION')
  if(spec.grant)check(destination.pathname===spec.redirect||destination.pathname.startsWith(spec.redirect+'/'),'PORTAL_DESTINATION')
  // A real reload has to commit a document on the same origin. Do not
  // wait twice on DOMContentLoaded as a proxy for the React shell.
  documentStatus=null;assetFailed=false;sessionStatus=null;clientContext=null;clientContextFailed=false
  const beforeReload=await step('REFRESH_DOCUMENT_CLOCK',()=>page.evaluate(()=>performance.timeOrigin))
  check(Number.isFinite(beforeReload),'REFRESH_DOCUMENT_CLOCK')
  // The remote Playwright response event can miss a Context-routed
  // document. Check the actual binding response (recorded by the router),
  // Chromium's independent document clock, and the same authenticated UI.
  if(runnerReload){
   const response=await step('REFRESH_NAVIGATION',()=>page.reload({waitUntil:'domcontentloaded',timeout:12000}))
   check(response?.status()===200,'REFRESH_DOCUMENT_HTTP')
  }else await step('REFRESH_BROWSER_COMMAND',()=>page.evaluate(()=>{
   setTimeout(()=>window.location.reload(),50)
  }))
  await step('REFRESH_NEW_DOCUMENT',()=>page.waitForFunction(previous=>performance.timeOrigin>previous,beforeReload,{timeout:15000}))
  check(documentStatus===200,'REFRESH_DOCUMENT_HTTP')
  check(validateCookies(await authCookies()),'REFRESH_COOKIE_MISSING')
  await waitForSignedShell('REFRESH_')
  const refreshed=new URL(page.url())
  check(refreshed.origin===destination.origin&&refreshed.pathname===destination.pathname,'REFRESH_DESTINATION')
  const read=await step('SIGNED_READ',()=>page.evaluate(async()=>{
   const r=await fetch('/api/migration/view-data',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id:'portal-preference',args:[]})})
   return r.ok&&Object.hasOwn((await r.json()).value??{},'lastPortal')
  }))
  check(read&&privateReads>0&&dispatchErrors===0&&browserErrors===0,'SIGNED_COOKIE_READ')
  const issued=await authCookies()
  check(validateCookies(issued),'BROWSER_COOKIE')
  const token=await verifyCurrentStaff(issued)
  if(afterSignedBrowser)await step('EXTRA_FUNCTIONAL_PROOF',()=>afterSignedBrowser({token,context,page}))
  const loggedOut=await step('LOGOUT',()=>page.evaluate(async()=>{
   const form=new FormData();form.set('_action','signOut')
   const response=await fetch('/api/auth/account-action',{method:'POST',body:form})
   return response.ok&&(await response.json()).success===true
  }))
  check(loggedOut,'BROWSER_LOGOUT')
  return {realChromium:true,standaloneForm:true,browserCookie:true,signedRefresh:true,device:mobile?'mobile':'desktop'}
 }catch(error){proofFailed=true;throw error}
 finally{if(proofFailed)await context.close().catch(()=>{});else await step('CONTEXT_CLOSE',()=>context.close())}
}
