// Compiled recovery screens with synthetic form values and loopback responses only.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||resolve(root,'modern/dist'))
const mime={html:'text/html',css:'text/css',js:'application/javascript',json:'application/json'}
let origin,browser
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,origin).pathname
 const asset=path.startsWith('/assets/')||path.includes('.')?path:'/index.html'
 try{
  res.setHeader('content-type',mime[asset.split('.').at(-1)]||'application/octet-stream')
  res.end(await readFile(resolve(dist,'.'+asset)))
 }catch{res.statusCode=404;res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
origin='http://127.0.0.1:'+server.address().port
const labels={
 nl:'De aanmeldservice is tijdelijk niet bereikbaar. Probeer opnieuw.',
 fr:'Le service de connexion est temporairement indisponible. Réessayez.',
 en:'The sign-in service is temporarily unavailable. Please try again.',
 de:'Der Anmeldedienst ist vorübergehend nicht erreichbar. Bitte erneut versuchen.',
}
const pages=[
 ['/forgot-password','forgotPassword'],['/verify-email','resendVerificationEmail'],
 ['/auth/reset-password','updatePassword'],['/signup','signUp'],
]
const signupFailure='Registratie is mislukt door een technische fout bij de authenticatieservice. Probeer opnieuw; blijft dit gebeuren, meld foutcode signup_auth_error aan de beheerder.'
const signupPhrases={
 nl:'technische fout bij de authenticatieservice',fr:'erreur technique du service d’authentification',
 en:'technical error in the authentication service',de:'technischen Fehlers im Authentifizierungsdienst',
}
try{
 const evidence=process.env.UPT_BROWSER_EVIDENCE_ALL==='1'?builtBrowserChunkEvidence({
  root,dist,fixture:'account-recovery-routed',origin,allSources:true,
 }):null
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [language,unavailable] of Object.entries(labels))for(const mobile of [false,true]){
  const context=await browser.newContext({locale:language,serviceWorkers:'block',
   viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   await context.addCookies([{name:'uptilldawn-language',value:language,url:origin},
    {name:'uptilldawn-language-source',value:'manual',url:origin}])
   await context.addInitScript(()=>{
    const schedule=window.setTimeout.bind(window)
    window.setTimeout=(fn,ms,...args)=>schedule(fn,ms===12000?600:ms,...args)
   })
   const page=await context.newPage()
   page.setDefaultTimeout(7500)
   let action='',release=()=>{},attempts=0,cleanupCase=''
   await context.route('**/*',async r=>{
    const url=new URL(r.request().url())
    if(url.origin!==origin)return r.abort('blockedbyclient')
    if(url.pathname!=='/api/auth/account-action')return r.continue()
    assert.equal(r.request().method(),'POST')
    assert.match(r.request().postData()??'',new RegExp('name="_action"\\r?\\n\\r?\\n'+action+'\\r?\\n'))
    attempts++
    if(cleanupCase)return r.fulfill({json:{success:true,sessionWarning:cleanupCase}})
    if(attempts===1){
     await new Promise(resolve=>{release=resolve})
     return r.abort('failed').catch(()=>{})
    }
    if(action==='signUp')return r.fulfill({json:attempts===2
     ?{code:'signup_auth_error',error:signupFailure}:{success:true,redirectTo:'/verify-email'}})
    return r.fulfill({json:attempts===2?{}:{success:true}})
   })
   await evidence?.start(page)
   for(const [path,name] of pages){
    action=name;attempts=0;release=()=>{}
    try{
     await page.goto(origin+path)
     const form=page.locator('form').first()
     const submit=form.locator('button[type="submit"]')
     const email='fixture-only@example.invalid',password='Local-Only-Password2026!'
     if(name==='signUp')await form.locator('input[name=full_name]').fill('Synthetic fixture')
     if(name==='updatePassword'||name==='signUp'){
      await form.locator('input[name=password]').fill(password)
      await form.locator('input[name=confirm_password]').fill(password)
     }
     if(name!=='updatePassword')await form.locator('input[name=email]').fill(email)
     await submit.click()
     await page.locator('[role="alert"]').filter({hasText:unavailable}).waitFor({timeout:4000})
     assert.equal(await submit.isEnabled(),true)
     assert.equal(new URL(page.url()).pathname,path)
     assert.equal(attempts,1,'no automatic duplicate request')
     if(name==='updatePassword')assert.equal(await form.locator('input[name=password]').inputValue(),password)
     else assert.equal(await form.locator('input[name=email]').inputValue(),email)
     release()
     await submit.click()
     const secondMessage=name==='signUp'?signupPhrases[language]:unavailable
     await page.locator('[role="alert"]').filter({hasText:secondMessage}).waitFor()
     assert.equal(attempts,2,'a reply without a verdict does not claim success or retry on its own')
     assert.equal(await submit.isEnabled(),true)
     await submit.click()
     if(name==='updatePassword')await page.waitForURL(origin+'/login')
     else if(name==='signUp')await page.waitForURL(origin+'/verify-email')
     else {
      await page.locator('[role="alert"]').filter({hasText:unavailable}).waitFor({state:'hidden'})
      if(name==='forgotPassword')await form.waitFor({state:'hidden'})
      else await page.locator('[role="status"]').filter({has:page.locator("p")}).waitFor()
     }
     assert.equal(attempts,3,'only explicit retries are sent')
    }finally{release()}
   }
   const warnings={
    nl:["andere apparaten","Meld je handmatig af."],
    fr:["les autres appareils","Déconnectez-vous manuellement."],
    en:["other devices","Sign out manually."],
    de:["anderen Geräten","Melde dich manuell ab."],
   }
   for(const [index,cleanup] of ['other_devices','this_device'].entries()){
    action='updatePassword';cleanupCase=cleanup;attempts=0
    await page.goto(origin+'/auth/reset-password')
    const form=page.locator('form').first()
    await form.locator('input[name=password]').fill('Local-Only-Password2026!')
    await form.locator('input[name=confirm_password]').fill('Local-Only-Password2026!')
    await form.locator('button[type=submit]').click()
    await page.getByRole('status').filter({hasText:warnings[language][index]}).waitFor()
    assert.equal(await form.locator('button[type=submit]').isDisabled(),true)
    assert.equal(new URL(page.url()).pathname,'/auth/reset-password')
    assert.equal(attempts,1)
   }
   await evidence?.finish(page)
   console.log('PASS registration and recovery forms: deadline, retained inputs, no resend without user, successful retry',language,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
