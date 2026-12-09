import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles}=await build({
 stdin:{contents:`
  import {createRoot} from 'react-dom/client'
  import {MakerOverview} from './components/god-mode/maker-overview'
  const environment=new URLSearchParams(location.search).get('environment')==='main'?'main':'production'
  createRoot(document.querySelector('main')).render(<MakerOverview environment={environment} navigate={()=>{}}/>)
 `,loader:'tsx',sourcefile:'maker-baseline-browser.tsx',resolveDir:process.cwd()},
 bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',
 define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'resolve-original-app-alias',setup(builder){
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const bundle=outputFiles[0].contents
let evidence, mainEvidence
const sha='a'.repeat(40)
const run=id=>({id,name:'Signed workflow fixture',status:'completed',conclusion:'success',current:true,sha,
 url:'https://github.com/denkyaan/UpTillDawn-Crew/actions/runs/'+id,createdAt:'2026-12-01T00:00:00Z'})
const mainClean={environment:'main',githubConnected:false,managedReadConnected:true,
 head:sha,deployedSha:sha,ci:run(1),deploy:run(2),reports:{checked:4,open:0,needsMaker:0,failed:0},
 checks:{code:true,ci:true,deploy:true,reports:true},productionSchema:null}
const server=createServer((req,res)=>{
 if(req.url==='/api/god/overview?environment=main'){
  res.setHeader('content-type','application/json');return res.end(JSON.stringify(mainEvidence))
 }
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 if(req.url==='/api/god/overview?environment=production'){
  res.setHeader('content-type','application/json')
  return res.end(JSON.stringify({environment:'production',githubConnected:false,managedReadConnected:true,
   ci:null,deploy:null,head:null,deployedSha:null,reports:null,checks:{code:false,ci:false,deploy:false,reports:false},
   productionReleaseShaVerified:false,productionSchema:evidence}))
 }
 const locale=new URL(req.url,'http://127.0.0.1').searchParams.get('locale')
 res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="'+(['nl','fr','en','de'].includes(locale)?locale:'nl')+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const words={
 nl:['Basiscontrole database niet bevestigd','Geen vrijgavebewijs','ontbrekende databasestructuur','Beheerde leestoegang'],
 fr:['Vérification de base de la base de données non confirmée','ne valide pas la mise en production','structure de base de données manquante','Lecture gérée'],
 en:['Basic database check not verified','does not verify release readiness','missing database structure','Managed read access'],
 de:['Datenbank-Basisprüfung nicht bestätigt','Keine Produktionsfreigabe','Datenbankstruktur fehlt','Verwalteter Lesezugriff'],
}
const mainLabels={
 nl:['CI en deployment zijn groen','Analyse van een foutmelding is mislukt','Er staan nog foutmeldingen open','Een deel van de gegevens is niet beschikbaar','De status kon niet worden opgehaald'],
 en:['CI and deploy passed','An error report analysis failed','There are still open error reports','Some status data is unavailable','Unable to load status'],
 fr:['CI et déploiement réussis','L’analyse d’un rapport d’erreur a échoué','Des rapports d’erreur sont toujours ouverts','Certaines données sont indisponibles','Impossible de récupérer les états'],
 de:['CI und Deployment sind','Die Analyse eines Fehlerberichts ist fehlgeschlagen','Es gibt noch offene Fehlerberichte','Einige Statusdaten fehlen','Status konnte nicht geladen werden'],
}
const before=process.env.UPT_GOD_OVERVIEW_EVIDENCE_BEFORE==='1'
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,checks] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:960},hasTouch:mobile,isMobile:mobile})
  page.setDefaultTimeout(5000)
  for(const [data,fragment] of [
   [null,checks[0]],
   [{ready:true,checked:18,missing:[]},checks[1]],
   [{ready:false,checked:18,missing:['tasks:promotion_only']},checks[2]],
  ]){
   evidence=data
   await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
   const status=page.getByRole('status').filter({hasText:fragment}).last()
   await status.waitFor()
   if(data?.ready===false)assert.match(await status.textContent(),/tasks:promotion_only/)
   await page.getByText(checks[3],{exact:false}).waitFor()
   assert.equal(await page.getByRole('link',{name:/Supabase|GitHub/}).count(),0)
  }
  const [clean,failed,open,partial,bad]=mainLabels[locale]
  const mainUrl='http://127.0.0.1:'+server.address().port+'/?environment=main&locale='+locale
  for(const [data,expected] of [
   [{...mainClean,reports:{checked:4,open:1,needsMaker:0,failed:1}},failed],
   [{...mainClean,reports:{checked:4,open:1,needsMaker:0,failed:0}},open],
   [{...mainClean,checks:{...mainClean.checks,reports:false}},partial],
   [{...mainClean,reports:{checked:4,open:0,needsMaker:0}},partial],
   [{...mainClean,ci:{...mainClean.ci,sha:'b'.repeat(40)}},partial],
   [{...mainClean,environment:'production'},bad],
   [mainClean,clean],
  ]){
   mainEvidence=data
   await page.goto(mainUrl)
   if(before){
    await page.getByRole('status').filter({hasText:clean}).waitFor()
    console.log('Reproduced green overview despite failed analysis',locale)
    break
   }
   await page.getByRole(expected===bad?'alert':'status').filter({hasText:expected}).waitFor()
   if(expected!==clean)assert.equal(await page.getByRole('status').filter({hasText:clean}).count(),0)
   if(expected===bad)assert.equal(await page.getByRole('link').count(),0)
  }
  await page.close()
  console.log('PASS production baseline and scoped overview evidence',locale,mobile?'mobile':'desktop')
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
