import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {extname,resolve} from 'node:path'
import {chromium} from 'playwright'
import {nativeOriginalAuth} from '../src/api/native-auth.ts'
import {mainAuthRuntimeConfiguration,MAIN_QA_PROJECT} from '../../lib/migration/main-auth-runtime-config.ts'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||resolve(root,'modern/dist'))
const origin='http://127.0.0.1:39193'
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'}
const evidence=builtBrowserChunkEvidence({root,dist,origin,fixture:'public-signup-receipt',
 tracked:['app/(auth)/signup/page.tsx','modern/src/compat/account-action-transport.ts']})
const unavailable={
 nl:'De aanmeldservice is tijdelijk niet bereikbaar. Probeer opnieuw.',
 en:'The sign-in service is temporarily unavailable. Please try again.',
 fr:'Le service de connexion est temporairement indisponible. Réessayez.',
 de:'Der Anmeldedienst ist vorübergehend nicht erreichbar. Bitte erneut versuchen.',
}
const signupOrigin='https://uptilldawn-main.uptilldawn.workers.dev'
async function providerReceipt(route,confirmed){
 const raw=route.request()
 const request=new Request(signupOrigin+'/api/auth/account-action',{method:'POST',
  headers:{origin:signupOrigin,'content-type':raw.headers()['content-type']},body:raw.postDataBuffer()})
 const originalFetch=globalThis.fetch
 let calls=0
 globalThis.fetch=async (input,init)=>{
  const outbound=new Request(input,init),url=new URL(outbound.url)
  assert.equal(url.origin,MAIN_QA_PROJECT)
  assert.equal(url.pathname,'/auth/v1/signup')
  assert.equal(outbound.method,'POST')
  assert.equal((await outbound.json()).email,'signup@example.invalid')
  calls++
  return Response.json(confirmed?{user:{id:'00000000-0000-4000-8000-000000000001',email:'signup@example.invalid'}}:{})
 }
 try{
  const result=await nativeOriginalAuth(request,{runtimeConfiguration:async()=>mainAuthRuntimeConfiguration({})},
   'sb_publishable_loopback_fixture')
  assert.equal(result.status,200)
  assert.equal(calls,1)
  return await result.json()
 }finally{globalThis.fetch=originalFetch}
}

const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,copy] of Object.entries(unavailable))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',
   viewport:{width:mobile?390:1280,height:844}})
  try{
   await context.addCookies([
    {name:'uptilldawn-language',value:locale,url:origin},
    {name:'uptilldawn-language-source',value:'account',url:origin},
   ])
   await context.addInitScript(()=>{
    const real=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>real(fn,ms===12_000?500:ms,...args)
   })
   const posts=[]
   let delayed
   await context.route('**/*',async route=>{
    const loc=new URL(route.request().url()),method=route.request().method()
    if(loc.origin!==origin)return route.abort()
    if(loc.pathname==='/api/auth/account-action'&&method==='POST'){
     posts.push(route.request().postData())
     assert.match(posts.at(-1),/name="_action"\r\n\r\nsignUp/)
     if(posts.length===1)return route.fulfill({json:{success:true}})
     if(posts.length===2)return route.fulfill({json:{success:true,redirectTo:'//unapproved.example.invalid'}})
     if(posts.length===3){delayed=route;return}
     if(posts.length===4||posts.length===5)return route.fulfill({json:await providerReceipt(route,posts.length===5)})
     throw Error('Unexpected signup replay')
    }
    if(loc.pathname.startsWith('/api')||method!=='GET')return route.abort()
    const file=loc.pathname.startsWith('/assets/')||extname(loc.pathname)?loc.pathname:'/index.html'
    try{
     return await route.fulfill({contentType:mime[extname(file)]??'application/octet-stream',
      body:await readFile(resolve(dist,'.'+file))})
    }catch{return route.fulfill({status:404})}
   })
   const page=await context.newPage()
   await evidence?.start(page)
   await page.goto(origin+'/signup')
   const form=page.locator('form').filter({has:page.locator('[name=confirm_password]')})
   const data={full_name:'Synthetic person',email:'signup@example.invalid',password:'Synthet1c!Test24',confirm_password:'Synthet1c!Test24'}
   for(const [field,value] of Object.entries(data))await form.locator('[name='+field+']').fill(value)
   const submit=form.locator('button[type=submit]')
   const activate=()=>mobile?submit.tap():submit.click()
   for(let attempt=1;attempt<=3;attempt++){
    await Promise.all([page.waitForRequest(req=>req.url()===origin+'/api/auth/account-action'),activate()])
    await page.getByRole('alert').getByText(copy,{exact:true}).waitFor({timeout:2600})
    assert.equal(posts.length,attempt)
    assert.equal(new URL(page.url()).pathname,'/signup')
    for(const [field,value] of Object.entries(data))assert.equal(await form.locator('[name='+field+']').inputValue(),value)
    assert.equal(await submit.isEnabled(),true)
   }
   assert.ok(delayed)
   await delayed.fulfill({json:{success:true,redirectTo:'/pending-approval'}}).catch(()=>{})
   assert.equal(new URL(page.url()).pathname,'/signup')
   await activate()
   await page.getByRole('alert').getByText('signup_auth_error',{exact:true}).waitFor()
   assert.equal(posts.length,4)
   assert.equal(new URL(page.url()).pathname,'/signup')
   for(const [field,value] of Object.entries(data))assert.equal(await form.locator('[name='+field+']').inputValue(),value)
   assert.equal(await submit.isEnabled(),true)
   await activate()
   await page.waitForURL(origin+'/verify-email')
   assert.equal(posts.length,5)
   await evidence?.finish(page)
   console.log('PASS signup confirmations preserve the form and ignore late responses',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser.close()}
