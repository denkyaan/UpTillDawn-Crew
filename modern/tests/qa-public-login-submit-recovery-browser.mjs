import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {extname,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||resolve(root,'modern/dist'))
const origin='http://127.0.0.1:39193'
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'}
const evidence=builtBrowserChunkEvidence({root,dist,origin,fixture:'public-login-submit-recovery',
 tracked:['components/auth/login-form.tsx','lib/auth-return-path.ts','lib/request-deadline.ts']})
const unavailable={
 nl:'De aanmeldservice is tijdelijk niet bereikbaar. Probeer opnieuw.',
 en:'The sign-in service is temporarily unavailable. Please try again.',
 fr:'Le service de connexion est temporairement indisponible. Réessayez.',
 de:'Der Anmeldedienst ist vorübergehend nicht erreichbar. Bitte erneut versuchen.',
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
    window.loginDeadlinesFired=0
    window.setTimeout=(fn,ms,...args)=>ms===12_000?real((...args)=>{
     window.loginDeadlinesFired++
     fn(...args)
    },500,...args):real(fn,ms,...args)
    const actual=Storage.prototype.setItem
    Storage.prototype.setItem=function(key,value){
     if(key==='uptilldawn-return-after-login'&&window.loginStorageBlocked)throw new DOMException('Fixture storage disabled','SecurityError')
     return actual.call(this,key,value)
    }
   })
   const posts=[]
   let delayedRoute
   await context.route('**/*',async route=>{
    const loc=new URL(route.request().url())
    if(loc.origin!==origin)return route.abort()
    if(loc.pathname==='/api/auth/portal-login'){
     if(route.request().method()!=='POST')return route.abort()
     posts.push(route.request().postData())
     if(posts.length===1)return route.fulfill({json:{success:true}})
     if(posts.length===2)return route.fulfill({json:{success:true,redirectTo:'//unapproved.example.test'}})
     if(posts.length===3){delayedRoute=route;return}
     if(posts.length===4)return route.fulfill({json:{code:'auth_temporarily_unavailable',
      error:'De aanmeldservice is tijdelijk niet bereikbaar. Probeer opnieuw zodra de verbinding hersteld is.'}})
     if(posts.length===5)return route.fulfill({json:{code:'login_temporarily_unavailable',
      error:'Aanmelden kon niet worden verwerkt.'}})
     if(posts.length===6)return route.fulfill({json:{success:true,redirectTo:'/pending-approval'}})
     throw Error('Unexpected login replay')
    }
    if(loc.pathname.startsWith('/api')||route.request().method()!=='GET')return route.abort()
    const file=loc.pathname.startsWith('/assets/')||extname(loc.pathname)?loc.pathname:'/index.html'
    try{
     return await route.fulfill({contentType:mime[extname(file)]??'application/octet-stream',
      body:await readFile(resolve(dist,'.'+file))})
    }catch{return route.fulfill({status:404})}
   })
   const page=await context.newPage()
   await evidence?.start(page)
   await page.goto(origin+'/login/staff')
   const form=page.locator('form[data-login-hydrated=true]')
   await form.waitFor()
   await page.evaluate(()=>sessionStorage.setItem('uptilldawn-return-after-login','/stale-fixture'))
   const email=form.locator('[name=email]'),password=form.locator('[name=password]')
   await email.fill('fixture@example.invalid')
   await password.fill('synthetic-password')
   const submit=form.locator('button[type=submit]')
   const activate=()=>mobile?submit.tap():submit.click()
   for(let attempt=1;attempt<=5;attempt++){
    if(attempt===3)await page.evaluate(()=>{
     history.replaceState(null,'','/login/staff?next=%2Fpersonnel')
     window.loginStorageBlocked=true
    })
    await Promise.all([
     page.waitForRequest(req=>req.url()===origin+'/api/auth/portal-login',{timeout:3000}),
     activate(),
    ])
    await page.getByRole('alert').getByText(copy,{exact:true}).waitFor({timeout:4000})
    assert.equal(posts.length,attempt)
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('uptilldawn-return-after-login')),null,'stale return target cleared when no next path was selected')
    assert.equal(await page.evaluate(()=>window.loginDeadlinesFired),attempt>=3?1:0)
    assert.equal(new URL(page.url()).pathname,'/login/staff')
    assert.equal(await email.inputValue(),'fixture@example.invalid')
    assert.equal(await password.inputValue(),'synthetic-password')
    assert.equal(await submit.isEnabled(),true)
   }
   assert.ok(delayedRoute,'timeout profile made exactly one request')
   assert.match(posts[2],/name="next"\r\n\r\n\/personnel/,'blocked browser storage did not remove the submitted intended page')
   await delayedRoute.fulfill({json:{success:true,redirectTo:'/signup'}}).catch(()=>{})
   assert.equal(new URL(page.url()).pathname,'/login/staff','late response must be ignored')
   await activate()
   await page.waitForURL(origin+'/pending-approval')
   assert.equal(posts.length,6)
   await evidence?.finish(page)
   console.log('PASS stalled, incomplete and conflicting login receipts',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser.close()}
