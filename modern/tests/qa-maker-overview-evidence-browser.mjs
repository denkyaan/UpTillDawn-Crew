import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39595',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'maker-overview-status-evidence',
 tracked:['components/god-mode/maker-overview.tsx','lib/god-overview-report-evidence.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {MakerOverview} from './components/god-mode/maker-overview'
 function Fixture(){
  const [scope,setScope]=useState('main'),[tab,setTab]=useState('')
  return <><button onClick={()=>setScope('main')}>Fixture Main</button><button onClick={()=>setScope('production')}>Fixture Production view</button>
   <output id="destination">{tab}</output><MakerOverview key={scope} environment={scope} navigate={setTab}/></>
 }
 createRoot(document.querySelector('main')).render(<Fixture/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const main='a'.repeat(40),other='b'.repeat(40),live='c'.repeat(40)
const run=(id,head,status='completed',conclusion='success',revision=head)=>({
 id,name:'Fixture run '+id,status,conclusion,url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/'+id,
 current:revision===head,sha:revision,createdAt:'2026-12-11T00:00:00Z',
})
const reports={checked:7,open:0,needsMaker:0,failed:0}
const good=(environment='main')=>{
 const head=environment==='main'?main:live
 return {environment,head,deployedSha:head,productionReleaseShaVerified:environment==='production',
  productionSchema:{ready:true,missing:[],checked:6},githubConnected:false,managedReadConnected:true,
  ci:run(104,head),deploy:run(105,head),reports,checks:{code:true,ci:true,deploy:true,reports:true}}
}
const copy={
 nl:{refresh:'Vernieuwen',error:'De status kon niet worden opgehaald.',heading:'Technisch overzicht', unknown:'Niet gecontroleerd',
  managed:'Beheerde leestoegang',cooldown:'De GitHub-API beperkt aanvragen.',outdated:'Andere commit',pending:'CI is geslaagd, maar deployment van deze versie is nog niet bevestigd.',
  failed:'Onderzoek de laatste CI-fout voordat je wijzigingen publiceert.',prod:'Productiecode niet onafhankelijk bevestigd.',
  schema:'Productierelease geblokkeerd: ontbrekende databasestructuur',actions:['AI & herstel','Visuele app-editor','Systeemlogs','Versies & CI','Koppelingen']},
 fr:{refresh:'Actualiser',error:'Impossible de récupérer les états.',heading:'Tableau technique',unknown:'Non vérifié',
  managed:'Lecture gérée',cooldown:'L’API GitHub limite les requêtes.',outdated:'Autre commit',pending:'CI réussie, mais déploiement de cette version non confirmé.',
  failed:'Vérifier la dernière erreur CI avant publication.',prod:'La version en ligne n’est pas vérifiée indépendamment.',
  schema:'Version bloquée : structure de base de données manquante',actions:['IA & réparation','Éditeur visuel','Journaux système','Versions & CI','Connexions']},
 en:{refresh:'Refresh',error:'Unable to load status.',heading:'Technical overview',unknown:'Unverified',
  managed:'Managed read access',cooldown:'The GitHub API is limiting requests.',outdated:'Different commit',pending:'CI passed, but this version has no confirmed deployment.',
  failed:'Investigate the latest CI failure before publishing changes.',prod:'Live production revision has not been independently verified.',
  schema:'Production release blocked: missing database structure',actions:['AI & recovery','Visual editor','System logs','Versions & CI','Connections']},
 de:{refresh:'Aktualisieren',error:'Status konnte nicht geladen werden.',heading:'Technische Übersicht',unknown:'Nicht geprüft',
  managed:'Verwalteter Lesezugriff',cooldown:'Die GitHub-API begrenzt Anfragen.',outdated:'Anderer Commit',pending:'CI erfolgreich, aber Deployment dieser Version noch nicht bestätigt.',
  failed:'Prüfe zuerst den CI-Fehler vor einer Veröffentlichung.',prod:'Die Live-Version ist nicht unabhängig bestätigt.',
  schema:'Produktionsfreigabe blockiert: Datenbankstruktur fehlt',actions:['KI & Wiederherstellung','Visueller Editor','Systemprotokolle','Versionen & CI','Verbindungen']},
}
const currentGreen={
 nl:'CI en deployment zijn groen voor dezelfde main-versie. Geen Makeracties in de gecontroleerde foutmeldingen.',
 fr:'CI et déploiement réussis sur la même version main. Aucune intervention signalée.',
 en:'CI and deploy passed for the same main version. No Maker actions in the checked errors.',
 de:'CI und Deployment sind für dieselbe Main-Version erfolgreich. Keine Maker-Aufgaben in den geprüften Fehlern.',
}
const destinations=['ai','builder','logs','versions','connections']
const reportPriorities={
 nl:['Er staan foutrapporten open waarvoor Makeractie nodig is.','Analyse van een foutmelding is mislukt.','Er staan nog foutmeldingen open.'],
 fr:['Des rapports nécessitent une action du Créateur.','L’analyse d’un rapport d’erreur a échoué.','Des rapports d’erreur sont toujours ouverts.'],
 en:['Some error reports need Maker attention.','An error report analysis failed.','There are still open error reports.'],
 de:['Einige Fehlerberichte erfordern deine Aktion.','Die Analyse eines Fehlerberichts ist fehlgeschlagen.','Es gibt noch offene Fehlerberichte.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,words] of Object.entries(copy))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,timezoneId:'Europe/Brussels',viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   if(mobile)await page.addInitScript(()=>{
    Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
    Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
   })
   let phase='healthy',releasePending,conclusion
   const calls=[],unexpected=[]
   const initial=origin+'/god-mode'
   await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),method=route.request().method()
    if(url.href===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(url.href===initial)return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    if(url.origin!==origin||url.pathname!=='/api/god/overview'||method!=='GET'){
     unexpected.push([method,url.origin,url.pathname]);return route.abort()
    }
    const environment=url.searchParams.get('environment')
    assert.deepEqual([...url.searchParams.keys()],['environment'])
    calls.push(environment)
    if(phase==='http-failure')return route.fulfill({status:503,json:{error:'fixture transport details'}})
    if(phase==='held'){
     await new Promise(resolve=>{releasePending=resolve})
     return route.fulfill({status:503,json:{error:'fixture transport details'}})
    }
    const data=good(environment)
    if(phase==='outdated'){
     data.deployedSha=other
     data.deploy=run(105,main,'completed','success',other)
     data.githubRetryAt=Date.UTC(2026,11,12,10,20)
    }else if(phase==='ci-conclusion'){
     data.ci=run(104,main,'completed',conclusion)
    }else if(phase==='deploy-timed-out'){
     data.deploy=run(105,main,'completed','timed_out')
    }else if(phase==='ci-conflict'){
     data.ci=run(104,main,'waiting','success')
    }else if(phase==='ci-waiting'){
     data.ci=run(104,main,'waiting',null)
    }else if(phase==='ci-no-result'){
     data.ci=run(104,main,'completed',null)
    }else if(phase==='ci-failed'){
     data.ci=run(104,main,'completed','failure')
    }else if(phase==='needs-maker'||phase==='report-failed'||phase==='report-open'){
     data.reports={...reports,open:2,needsMaker:Number(phase==='needs-maker'),failed:Number(phase==='report-failed')}
    }else if(phase==='reports-unavailable'){
     data.reports=null
     data.checks.reports=false
    }else if(phase==='github-unavailable'){
     data.ci=null;data.deploy=null;data.head=null;data.deployedSha=null;data.managedReadConnected=false
     data.checks={code:false,ci:false,deploy:false,reports:true}
     data.reports={checked:7,open:2,needsMaker:1,failed:1}
    }else if(phase==='partial'){
     data.ci={...data.ci,url:'https://example.invalid/fixture'}
     data.reports={...reports,needsMaker:2}
    }else if(phase==='crossed'){
     data.environment='production'
    }else if(phase==='unverified'){
     data.productionReleaseShaVerified=false
    }else if(phase==='unverified-failed-ci'){
     data.productionReleaseShaVerified=false
     data.ci=run(104,live,'completed','failure')
    }else if(phase==='unverified-open-reports'){
     data.productionReleaseShaVerified=false
     data.reports={...reports,open:2,needsMaker:1}
    }else if(phase==='schema-blocked'){
     data.productionSchema={checked:6,ready:false,missing:['fixture_view']}
    }
    return route.fulfill({json:data})
   })
   await evidence?.start(page)
   await page.goto(initial)
   const tap=target=>mobile?target.tap():target.click()
   const refresh=page.getByRole('button',{name:words.refresh,exact:true})
   const overview=page.locator('main > section')
   const text=async label=>{await overview.getByText(label,{exact:false}).first().waitFor()}
   const nothing=async label=>assert.equal(await overview.getByText(label,{exact:false}).count(),0)
   const change=async stage=>{phase=stage;await tap(refresh);await refresh.and(page.locator('button:not([disabled])')).waitFor()}
   await overview.getByRole('heading',{name:words.heading,exact:true}).waitFor()
   await text(words.managed)
   await text(main.slice(0,8))
   assert.equal(await overview.locator('a').count(),2)
   assert.equal(await overview.getByRole('link').first().getAttribute('href'),run(104,main).url)
   for(let i=0;i<destinations.length;i++){
    await tap(overview.getByRole('button',{name:new RegExp('^'+words.actions[i])}))
    assert.equal(await page.locator('#destination').textContent(),destinations[i])
    assert.equal(page.url(),initial)
   }
   await text(currentGreen[locale])
   phase='held'
   await tap(refresh)
   await refresh.and(page.locator('button[disabled]')).waitFor()
   try{
    await nothing(currentGreen[locale]);await nothing(main.slice(0,8))
    assert.equal(await overview.getByRole('link').count(),0)
    assert.equal(await overview.getByRole('alert').count(),0)
   }finally{
    await new Promise((resolve,reject)=>{
     const deadline=Date.now()+5000
     const poll=()=>{if(releasePending){releasePending();resolve()}else if(Date.now()>deadline)reject(new Error('Refresh not requested'));else setTimeout(poll,10)}
     poll()
    })
   }
   await overview.getByRole('alert').waitFor()
   await change('healthy')
   await text(currentGreen[locale])
   await change('outdated')
   await text(words.pending);await text(words.outdated);await text(words.cooldown)
   await text(other.slice(0,8))
   await change('ci-failed')
   await text(words.failed);await nothing(words.cooldown)
   const [timeout,stop,failed]={
    nl:['Time-out','Geannuleerd','Mislukt'],fr:['Délai dépassé','Annulé','Échec'],
    en:['Timed out','Cancelled','Failed'],de:['Zeitüberschreitung','Abgebrochen','Fehler'],
   }[locale]
   const ciBadge=overview.getByRole('link').filter({hasText:'Fixture run 104'})
   for(const [result,label,needsInvestigation] of [
    ['timed_out',timeout,true],['startup_failure',failed,true],
    ['cancelled',stop,false],['neutral',words.unknown,false],
   ]){
    conclusion=result
    await change('ci-conclusion')
    assert.ok((await ciBadge.textContent()).includes('· '+label+' ·'))
    if(needsInvestigation)await text(words.failed)
    else await nothing(words.failed)
    await nothing(currentGreen[locale])
   }
   for(const stage of ['ci-conflict','ci-no-result']){
    await change(stage)
    await text(words.unknown)
    assert.equal(await ciBadge.count(),0,'contradictory status must not be verified')
    assert.equal(await overview.getByRole('link').filter({hasText:'Fixture run 105'}).count(),1)
    await nothing(currentGreen[locale])
   }
   await change('ci-waiting')
   const waiting={nl:'Wacht',fr:'En attente',en:'Queued',de:'Wartet'}[locale]
   assert.ok((await ciBadge.textContent()).includes('· '+waiting+' ·'))
   await nothing(currentGreen[locale])
   await change('deploy-timed-out')
   assert.ok((await overview.getByRole('link').filter({hasText:'Fixture run 105'}).textContent()).includes('· '+timeout+' ·'))
   await text(words.pending);await nothing(currentGreen[locale])

   for(const [index,stage] of ['needs-maker','report-failed','report-open'].entries()){
    await change(stage);await text(reportPriorities[locale][index])
   }
   await change('github-unavailable')
   await text(words.unknown)
   await text(reportPriorities[locale][0])
   assert.equal(await overview.locator('a').count(),0)
   assert.equal(await overview.getByRole('alert').count(),0)
   await change('reports-unavailable')
   await text(words.unknown)
   await text(main.slice(0,8))
   await nothing(currentGreen[locale])
   assert.equal(await overview.locator('a').count(),2,'verified CI and deploy links survive an optional report outage')
   assert.equal(await overview.getByRole('alert').count(),0)
   await change('partial')
   await text(words.unknown)
   assert.equal(await overview.locator('a').count(),1)
   await change('crossed')
   assert.equal(await overview.getByRole('alert').textContent(),words.error)
   await nothing(main.slice(0,8))
   await change('http-failure')
   assert.equal(await overview.getByRole('alert').textContent(),words.error)
   await nothing('fixture transport details')
   await change('healthy')
   await text(main.slice(0,8));assert.equal(await overview.getByRole('alert').count(),0)
   phase='unverified'
   await tap(page.getByRole('button',{name:'Fixture Production view',exact:true}))
   await text(words.prod);await text(words.unknown)
   await nothing(main.slice(0,8));await nothing(live.slice(0,8))
   await change('unverified-failed-ci')
   await text(words.failed);await text(words.prod);await nothing(live.slice(0,8))
   await change('unverified-open-reports')
   await text(reportPriorities[locale][0]);await text(words.prod);await nothing(live.slice(0,8))
   await change('schema-blocked')
   await text(words.schema);await text('fixture_view')
   await change('healthy')
   await text(live.slice(0,8));await nothing(words.prod)
   assert.deepEqual(calls,Array(22).fill('main').concat(Array(5).fill('production')))
   assert.deepEqual(unexpected,[])
   await evidence?.finish(page)
   console.log(JSON.stringify({locale,mobile,readStates:calls.length,navigation:destinations.length,writes:0}))
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
