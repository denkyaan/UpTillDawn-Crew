import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const root=resolve(import.meta.dirname,'../..')
const compiled=await build({bundle:true,format:'iife',write:false,jsx:'automatic',
 alias:{react:resolve(import.meta.dirname,"../node_modules/react"),"react-dom":resolve(import.meta.dirname,"../node_modules/react-dom")},
 stdin:{loader:'tsx',resolveDir:root,contents:`
  import {createRoot} from "react-dom/client"
  import IntegrationStatus from "./modern/src/components/integration-status"
  import MakerDiagnostics from "./modern/src/screens/maker-diagnostics"
  createRoot(document.querySelector('main')).render(location.pathname==='/maker'?<MakerDiagnostics/>:<IntegrationStatus area="banking"/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'read-only-owner-panel-browser-fixture',setup(plugin){
  plugin.onResolve({filter:/^(\.\/supabase|\.\.\/lib\/operational-writes)$/},args=>(
   args.path==='./supabase'?{path:'auth',namespace:'fixture'}:{path:'flags',namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'js',contents:path==='flags'?
   'export const MIGRATION_WRITES_ENABLED=false' : `
   export const supabase=()=>({auth:{getSession:()=>{
    window.fixtureSessionReads=(window.fixtureSessionReads||0)+1
    const receipt={data:{session:{access_token:'fixture-signed-user'}},error:null}
    return window.fixtureStall?new Promise(resolve=>{window.fixtureRelease=()=>resolve(receipt)}):Promise.resolve(receipt)
   }}})
  `}))
 }}]
})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript')
  res.end(compiled.outputFiles[0].contents)
  return
 }
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const copies={
 nl:{integrations:'Externe diensten',check:'Controleer verbindingen',tryAgain:'De verbindingsstatus is niet beschikbaar',registered:'Geregistreerde verbinding',maker:'Diagnostiek ophalen',makerError:'Makerdiagnostiek niet beschikbaar'},
 fr:{integrations:'Services externes',check:'Vérifier les connexions',tryAgain:'Le statut des connexions est indisponible',registered:'Connexion enregistrée',maker:'Charger le diagnostic',makerError:'Diagnostic indisponible'},
 en:{integrations:'External services',check:'Check connections',tryAgain:'Connection status is unavailable',registered:'Registered connection',maker:'Load diagnostics',makerError:'Diagnostics unavailable'},
 de:{integrations:'Externe Dienste',check:'Verbindungen prüfen',tryAgain:'Der Verbindungsstatus ist nicht verfügbar',registered:'Registrierte Verbindung',maker:'Diagnostik laden',makerError:'Diagnostik nicht verfügbar'},
}
const exports={
 nl:['Exporteer afgeschermde foutlijst','Fout;Route;Status;Ernst;Makeractie vereist;Meldingen;Tijdstip','Nee'],
 fr:['Exporter la liste d’erreurs protégées','Erreur;Route;Statut;Gravité;Action du développeur requise;Signalements;Date','Non'],
 en:['Export sanitized error list','Error;Route;Status;Severity;Maker action required;Reports;Timestamp','No'],
 de:['Bereinigte Fehlerliste exportieren','Fehler;Route;Status;Schweregrad;Maker-Aktion erforderlich;Meldungen;Zeitpunkt','Nein'],
}
const exportErrors={nl:"De foutlijst kon niet worden geëxporteerd",fr:"Impossible d’exporter la liste d’erreurs",
 en:"Could not export the error list",de:"Die Fehlerliste konnte nicht exportiert werden"}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
 for(const [language,c] of Object.entries(copies))for(const mobile of [false,true]){
  const context=await browser.newContext({locale:'nl-BE',viewport:mobile?{width:390,height:844}:{width:1280,height:800}})
  try{
   await context.addInitScript(locale=>{localStorage.setItem('uptilldawn-modern-locale',locale);window.fixtureStall=true},language)
   const page=await context.newPage()
   page.setDefaultTimeout(5000)
   page.on('pageerror',error=>console.error('Fixture page:',error.message))
   let api=0,makerMalformed=false
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    assert.equal(url.origin,origin)
    if(!url.pathname.startsWith('/api/'))return route.continue()
    assert.equal(route.request().headers().authorization,'Bearer fixture-signed-user')
    assert.equal(route.request().method(),'GET')
    api++
    if(url.pathname==='/api/v1/integrations/status'){
     return route.fulfill({json:{configured:[{provider:'banking',updatedAt:'2026-12-17T09:49:00Z'}],oauthReady:{sumup:false,peppol:false}}})
    }
    assert.equal(url.pathname,'/api/v1/god/diagnostics')
    const name=makerMalformed?{unexpected:'Fixture field is not text'}:'Fixture report'
    return route.fulfill({json:{errors:[{name,severity:'medium',at:'2026-12-17T09:49:00Z'}],audit:[],recovery:[]}})
   })
   await page.clock.install()
   for(const [pagePath,label,error,success] of [
    ['/integrations',c.check,c.tryAgain,c.registered],
    ['/maker',c.maker,c.makerError,'Fixture report'],
   ]){
    const baseline=api
    await page.goto(origin+pagePath)
    if(pagePath==='/integrations')await page.getByRole('heading',{name:c.integrations,exact:true}).waitFor()
    const button=page.getByRole('button',{name:label,exact:true})
    await button.click()
    await page.waitForFunction(()=>window.fixtureSessionReads===1)
    await page.clock.fastForward(12500)
    await page.getByRole('alert').filter({hasText:error}).waitFor()
    if(pagePath==='/maker'){
     const changed=language==='en'?'de':'en'
     const changeLocale=locale=>page.evaluate(l=>{localStorage.setItem('uptilldawn-modern-locale',l);dispatchEvent(new Event('uptilldawn-modern-locale'))},locale)
     await changeLocale(changed)
     await page.getByRole('alert').filter({hasText:copies[changed].makerError}).waitFor()
     await changeLocale(language)
     await page.getByRole('alert').filter({hasText:error}).waitFor()
    }
    await page.evaluate(()=>{window.fixtureStall=false;window.fixtureRelease()})
    await page.waitForFunction(()=>window.fixtureSessionReads===1)
    assert.equal(api,baseline,'late session must not start a signed request')
    if(pagePath==='/maker')await button.evaluate(element=>{element.click();element.click()})
    else await button.click()
    await page.getByText(success,{exact:true}).waitFor()
    if(pagePath==='/maker')assert.equal(await page.evaluate(()=>window.fixtureSessionReads),2,'double click must not start a second Maker refresh')
    assert.equal(api,baseline+1)
    assert.equal(page.url(),origin+pagePath)
    assert.equal(await page.getByRole('alert').count(),0)
    if(pagePath==='/maker'&&language!=='nl')assert.doesNotMatch(await page.locator('main').innerText(),/Geen autonoom herstel/)
    if(pagePath==='/maker'){
     const [label,headers,no]=exports[language]
     const panel=page.getByRole('button',{name:label,exact:true})
     await page.evaluate(()=>{
      window.fixtureCreateObjectURL=URL.createObjectURL
      URL.createObjectURL=()=>{throw Error('Local browser download failed')}
     })
     await panel.click()
     await page.getByRole('alert').filter({hasText:exportErrors[language]}).waitFor()
     await page.getByText('Fixture report',{exact:true}).waitFor()
     assert.equal(api,baseline+1,'an export failure should not reload diagnostics')
     await page.evaluate(()=>{URL.createObjectURL=window.fixtureCreateObjectURL})
     const [download]=await Promise.all([page.waitForEvent('download'),panel.click()])
     assert.equal(await page.getByRole('alert').count(),0,'successful retry clears only the export error')

     const csv=await readFile(await download.path(),'utf8')
     assert.equal(download.suggestedFilename(),'maker-errors-sanitized.csv')
     assert.equal(csv,'\uFEFF'+headers.split(';').map(x=>'"'+x+'"').join(';')+'\r\n"Fixture report";"";"";"medium";"'+no+'";"";"2026-12-17T09:49:00Z"\r\n')
     assert.equal(api,baseline+1,'export should not repeat the diagnostics call')
     makerMalformed=true
     await button.click()
     await page.getByRole('alert').filter({hasText:error}).waitFor()
     assert.equal(await panel.count(),0,'malformed rows cannot be exported')
     assert.equal(await page.getByText('Fixture report',{exact:true}).count(),0,'stale rows cannot be presented as confirmed')
     assert.equal(api,baseline+2)
    }
    console.log('PASS',pagePath,language,mobile?'mobile':'desktop')
   }
  }finally{await context.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
