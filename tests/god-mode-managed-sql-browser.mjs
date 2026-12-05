import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {GOD_SQL_RELATIONS} from '../lib/god-managed-sql.ts'

const {outputFiles}=await build({
 stdin:{contents:`
  import {createRoot} from 'react-dom/client'
  import {GodSqlEditor} from './components/god-mode/god-sql-editor'
  createRoot(document.querySelector('main')).render(<GodSqlEditor environment="main"/>)
 `,loader:'tsx',sourcefile:'managed-sql-browser.tsx',resolveDir:process.cwd()},
 bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',
 define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'resolve-original-app-alias',setup(builder){
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const bundle=outputFiles[0].contents
let calls=[],fail=true
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname==='/api/god/sql'){
  const action=url.searchParams.get('diagnostic')
  calls.push([req.method,action,url.searchParams.get('environment'),url.searchParams.size])
  res.setHeader('content-type','application/json')
  const respond=data=>res.end(JSON.stringify({environment:'main',diagnostic:{mode:'managed-diagnostics',readOnly:true,...data}}))
  if(action==='connection'){
   if(fail){fail=false;res.statusCode=503;return res.end('{}')}
   return respond({ok:true})
  }
  if(action==='schema')return respond({relations:GOD_SQL_RELATIONS.map(name=>({name,exists:name!=='incidents'}))})
  if(action==='migrations')return respond({versions:['20261205140000']})
  res.statusCode=400;return res.end('{}')
 }
 const locale=url.searchParams.get('locale')
 res.setHeader('content-type','text/html');res.end('<!doctype html><html lang="'+(['nl','fr','en','de'].includes(locale)?locale:'nl')+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const words={
 nl:['Verbinding controleren','Tabellen controleren','Migraties bekijken','Controle is niet beschikbaar','Verbinding bevestigd','Ontbreekt'],
 fr:['Vérifier la connexion','Vérifier les tables','Voir les migrations','Contrôle indisponible','Connexion confirmée','Manquante'],
 en:['Check connection','Check tables','View migrations','The check is unavailable','Connection verified','Missing'],
 de:['Verbindung prüfen','Tabellen prüfen','Migrationen ansehen','Die Prüfung ist nicht verfügbar','Verbindung bestätigt','Fehlt'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,checks] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:960},hasTouch:mobile,isMobile:mobile})
  page.setDefaultTimeout(5000)
  async function button(name){const b=page.getByRole('button',{name,exact:true});return mobile?b.tap():b.click()}
  fail=true;calls=[]
  await page.goto('http://127.0.0.1:'+server.address().port+'/?locale='+locale)
  await button(checks[0])
  await page.getByRole('alert').filter({hasText:new RegExp(checks[3],'i')}).waitFor()
  await button(checks[0])
  await page.getByRole('status').filter({hasText:checks[4]}).waitFor()
  await button(checks[1])
  await page.getByText('incidents: '+checks[5],{exact:true}).waitFor()
  await button(checks[2])
  await page.getByText('20261205140000',{exact:true}).waitFor()
  assert.deepEqual(calls,['connection','connection','schema','migrations'].map(check=>['GET',check,'main',2]))
  await page.close()
  console.log('PASS tokenless database checks and retry',locale,mobile?'mobile':'desktop')
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
