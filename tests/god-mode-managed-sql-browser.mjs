import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'
import {GOD_SQL_RELATIONS} from '../lib/god-managed-sql.ts'

const root=resolve(import.meta.dirname,'..')
function makeBundle(buildOptions){return build({
 outfile:'fixture.js',...buildOptions,
 stdin:{contents:`
  import {createRoot} from 'react-dom/client'
  import {GodSqlEditor} from './components/god-mode/god-sql-editor'
  createRoot(document.querySelector('main')).render(<GodSqlEditor environment={new URLSearchParams(location.search).get('environment')==='production'?'production':'main'}/>)
 `,loader:'tsx',sourcefile:'managed-sql-browser.tsx',resolveDir:process.cwd()},
 bundle:true,jsx:'automatic',write:false,
 define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'resolve-original-app-alias',setup(builder){
  builder.onResolve({filter:/^@\//},async args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})}
let bundle
let calls=[],posts=[],fail=true,writeResult='unconfirmed'
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript; charset=utf-8');return res.end(bundle)}
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname==='/api/god/sql'){
  if(req.method==='POST'){
   let body=''
   req.on('data',chunk=>{body+=chunk})
   return req.on('end',()=>{
    const parsed=JSON.parse(body)
    posts.push(parsed)
    res.setHeader('content-type','application/json')
    if(parsed.write&&writeResult==='timeout')return
    if(parsed.write&&writeResult==='unconfirmed'){
     res.statusCode=502;return res.end('{}')
    }
    res.end(JSON.stringify({environment:parsed.environment,data:[{fixture:1}]}))
   })
  }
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
 res.setHeader('content-type','text/html; charset=utf-8');res.end('<!doctype html><html lang="'+(['nl','fr','en','de'].includes(locale)?locale:'nl')+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const base='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'maker-sql-diagnostics-recovery',
 tracked:['components/god-mode/god-sql-editor.tsx'],bundleUrl:base+'/fixture.js'})
const {outputFiles}=await makeBundle(plan.buildOptions)
bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const words={
 nl:['Verbinding controleren','Tabellen controleren','Migraties bekijken','Controle is niet beschikbaar','Verbinding bevestigd','Ontbreekt'],
 fr:['Vérifier la connexion','Vérifier les tables','Voir les migrations','Contrôle indisponible','Connexion confirmée','Manquante'],
 en:['Check connection','Check tables','View migrations','The check is unavailable','Connection verified','Missing'],
 de:['Verbindung prüfen','Tabellen prüfen','Migrationen ansehen','Die Prüfung ist nicht verfügbar','Verbindung bestätigt','Fehlt'],
}
const editors={
 nl:['SQL-opdracht','Schrijven en structuurwijzigingen toestaan','Alleen lezen uitvoeren','Wijziging uitvoeren','Ik heb de vorige wijziging gecontroleerd'],
 fr:['Requête SQL','Autoriser les écritures et les changements de structure','Exécuter en lecture seule','Exécuter la modification','J’ai vérifié la modification précédente'],
 en:['SQL statement','Allow writes and schema changes','Run read-only query','Apply change','I checked the previous change'],
 de:['SQL-Anweisung','Schreibzugriffe und Schemaänderungen zulassen','Leseabfrage ausführen','Änderung ausführen','Ich habe die vorherige Änderung geprüft'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,checks] of Object.entries(words))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:960},hasTouch:mobile,isMobile:mobile})
  page.setDefaultTimeout(5000)
  async function button(name){const b=page.getByRole('button',{name,exact:true});return mobile?b.tap():b.click()}
  fail=true;calls=[]
  await evidence?.start(page)
  await page.goto(base+'/?locale='+locale)
  await button(checks[0])
  await page.getByRole('alert').filter({hasText:new RegExp(checks[3],'i')}).waitFor()
  await button(checks[0])
  await page.getByRole('status').filter({hasText:checks[4]}).waitFor()
  await button(checks[1])
  await page.getByText('incidents: '+checks[5],{exact:true}).waitFor()
  await button(checks[2])
  await page.getByText('20261205140000',{exact:true}).waitFor()
  assert.deepEqual(calls,['connection','connection','schema','migrations'].map(check=>['GET',check,'main',2]))
  const [query,write,read,apply,reviewed]=editors[locale]
  const editor=page.getByRole('textbox',{name:query,exact:true})
  const help=await editor.getAttribute('aria-describedby')
  assert.ok(help&&(await page.locator('[id="'+help+'"]').textContent())?.trim())
  posts=[];writeResult='unconfirmed'
  await editor.fill('select 1 as fixture')
  await page.getByRole('checkbox',{name:write,exact:true}).check()
  const confirm=page.getByRole('checkbox').nth(1)
  await confirm.check()
  await button(apply)
  await page.getByRole('button',{name:reviewed,exact:true}).waitFor()
  assert.equal(await confirm.isChecked(),false)
  assert.equal(await page.getByRole('button',{name:apply,exact:true}).isEnabled(),false)
  assert.deepEqual(posts,[{action:'query',query:'select 1 as fixture',write:true,environment:'main'}])
  await page.reload()
  await page.getByRole('button',{name:reviewed,exact:true}).waitFor()
  assert.equal(await page.getByRole('checkbox',{name:write,exact:true}).isEnabled(),false)
  await editor.fill('select 1 as fixture')
  await button(read)
  await page.locator('pre').filter({hasText:'"fixture": 1'}).waitFor()
  assert.equal(posts.at(-1).write,false)
  await button(reviewed)
  assert.equal(await page.getByRole('checkbox',{name:write,exact:true}).isEnabled(),true)
  assert.equal(posts.length,2,'no automatic replay or approval request')
  await evidence?.finish(page)
  await page.close()
  console.log('PASS tokenless database checks and retry',locale,mobile?'mobile':'desktop')
 }
 const timeoutPage=await browser.newPage()
 await timeoutPage.addInitScript(()=>{
  const timeout=window.setTimeout.bind(window)
  window.setTimeout=(fn,ms,...rest)=>timeout(fn,ms===35000?240:ms,...rest)
  Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
  Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
 })
 await timeoutPage.goto('http://127.0.0.1:'+server.address().port+'/?locale=en')
 posts=[];writeResult='timeout'
 await timeoutPage.getByRole('checkbox',{name:'Allow writes and schema changes',exact:true}).check()
 await timeoutPage.getByRole('checkbox').nth(1).check()
 await timeoutPage.getByRole('button',{name:'Apply change',exact:true}).click()
 await timeoutPage.getByRole('button',{name:'I checked the previous change',exact:true}).waitFor()
 assert.equal(posts.length,1)
 await timeoutPage.close()
 console.log('PASS an actual browser timeout releases the controls without repeating the request')
 const page=await browser.newPage()
 await page.goto('http://127.0.0.1:'+server.address().port+'/?locale=en&environment=production')
 const editor=page.getByRole('textbox',{name:'SQL statement',exact:true})
 const approval=page.getByRole('checkbox').nth(1)
 const code=page.getByRole('textbox',{name:'Type PRODUCTION to confirm this live database change'})
 const apply=page.getByRole('button',{name:'Apply change',exact:true})
 posts=[];writeResult='confirmed'
 await page.getByRole('checkbox',{name:'Allow writes and schema changes',exact:true}).check()
 await approval.check()
 await code.fill('PRODUCTION')
 await editor.fill('select 2 as fixture')
 assert.equal(await approval.isChecked(),false)
 assert.equal(await code.inputValue(),'')
 assert.equal(await apply.isEnabled(),false)
 await approval.check()
 assert.equal(await apply.isEnabled(),false)
 await code.fill('PRODUCTION');await apply.click()
 await page.locator('pre').filter({hasText:'"fixture": 1'}).waitFor()
 assert.deepEqual(posts,[{action:'query',query:'select 2 as fixture',write:true,environment:'production',productionConfirmation:'PRODUCTION'}])
 assert.equal(await approval.isChecked(),false)
 assert.equal(await code.inputValue(),'')
 console.log('PASS production confirmation reset and successful mock write without replay')
 await page.close()
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
