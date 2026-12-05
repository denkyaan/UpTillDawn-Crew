import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles}=await build({
 stdin:{contents:`
  import {createRoot} from 'react-dom/client'
  import {MakerOverview} from './components/god-mode/maker-overview'
  createRoot(document.querySelector('main')).render(<MakerOverview environment="production" navigate={()=>{}}/>)
 `,loader:'tsx',sourcefile:'maker-baseline-browser.tsx',resolveDir:process.cwd()},
 bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',
 define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'resolve-original-app-alias',setup(builder){
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const bundle=outputFiles[0].contents
let evidence
const server=createServer((req,res)=>{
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
  await page.close()
  console.log('PASS production baseline scope with managed read',locale,mobile?'mobile':'desktop')
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
