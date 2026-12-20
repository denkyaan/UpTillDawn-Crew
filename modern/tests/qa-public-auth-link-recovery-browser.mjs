import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {extname,resolve} from 'node:path'
import {chromium} from 'playwright'
import {builtBrowserChunkEvidence} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const dist=resolve(process.env.QA_OFFICE_STATIC_ROOT||resolve(root,'modern/dist'))
const origin='http://127.0.0.1:39193'
const html={'.html':'text/html','.js':'application/javascript','.css':'text/css'}
const plan=(name,path)=>builtBrowserChunkEvidence({root,dist,origin,fixture:'public-auth-link-'+name,tracked:[path]})
const recovery=plan('recovery','app/(auth)/auth/recovery/page.tsx')
const confirm=plan('confirm','app/(auth)/auth/confirm/page.tsx')
const copy={
 nl:['Ongeldige herstel-link','Wachtwoord herstellen','Ongeldige bevestigingslink','Verificatiemail opnieuw versturen','Terug naar inloggen'],
 en:['Invalid recovery link','Reset password','Invalid confirmation link','Resend verification email','Back to login'],
 fr:['Lien de récupération invalide','Réinitialiser le mot de passe','Lien de confirmation invalide','Renvoyer l’e-mail de vérification','Retour à la connexion'],
 de:['Ungültiger Wiederherstellungslink','Passwort zurücksetzen','Ungültiger Bestätigungslink','Bestätigungs-E-Mail erneut senden','Zurück zur Anmeldung'],
}
const unavailable={
 nl:'Aanmelden tijdelijk niet beschikbaar. Probeer opnieuw.',
 en:'Sign-in is temporarily unavailable. Try again.',
 fr:'La connexion est temporairement indisponible. Réessayez.',
 de:'Die Anmeldung ist vorübergehend nicht verfügbar. Versuche es erneut.',
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[badReset,reset,badConfirm,resend,login]] of Object.entries(copy))for(const mobile of [false,true]){
  const context=await browser.newContext({locale,isMobile:mobile,hasTouch:mobile,serviceWorkers:'block',
   viewport:{width:mobile?390:1280,height:844}})
  try{
   await context.addCookies([
    {name:'uptilldawn-language',value:locale,url:origin},
    {name:'uptilldawn-language-source',value:'account',url:origin},
   ])
   let writes=0,callbacks=0
   await context.route('**/*',async route=>{
    const loc=new URL(route.request().url())
    if(route.request().method()!=='GET')writes++
    if(loc.pathname==='/auth/callback')callbacks++
    if(loc.origin!==origin||loc.pathname.startsWith('/api')||loc.pathname==='/auth/callback'||route.request().method()!=='GET')
     return route.abort()
    const file=loc.pathname.startsWith('/assets/')||extname(loc.pathname)?loc.pathname:'/index.html'
    try{
     return await route.fulfill({contentType:html[extname(file)]??'application/octet-stream',
      body:await readFile(resolve(dist,'.'+file))})
    }catch{return route.fulfill({status:404})}
   })
   const page=await context.newPage()
   await recovery?.start(page)
   const heading=name=>page.getByRole('heading',{name,level:1,exact:true})
   const link=name=>page.getByRole('link',{name,exact:true})
   const activate=control=>mobile?control.tap():control.click()
   await page.goto(origin+'/auth/recovery')
   await heading(badReset).waitFor()
   await recovery?.finish(page)
   await activate(link(reset))
   await page.waitForURL(origin+'/forgot-password')
   await page.locator('input[type=email]').waitFor()
   await confirm?.start(page)
   await page.goto(origin+'/auth/confirm')
   await heading(badConfirm).waitFor()
   assert.equal(await link(login).getAttribute('href'),'/login')
   await confirm?.finish(page)
   await activate(link(resend))
   await page.waitForURL(origin+'/verify-email')
   await page.locator('input[type=email]').waitFor()
   await page.goto(origin+'/auth/confirm?type=invite')
   await heading(badConfirm).waitFor()
   assert.equal(await link(resend).count(),0,'invite recovery must not offer an unrelated signup email')
   await activate(link(login))
   await page.waitForURL(origin+'/login')
   for(const path of ['/forgot-password?error=temporarily_unavailable',
    '/verify-email?error='+encodeURIComponent(unavailable.nl)]){
    await page.goto(origin+path)
    await page.getByRole('alert').getByText(unavailable[locale],{exact:true}).waitFor()
    await page.locator('input[type=email]').waitFor()
   }
   assert.equal(writes,0,'opening a recovery screen never sends an email on behalf of the visitor')
   assert.equal(callbacks,0,'invalid links must not use a confirmation code')
   console.log('PASS invalid links, invites and temporary auth outages',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 recovery?.write();confirm?.write()
}finally{await browser.close()}
