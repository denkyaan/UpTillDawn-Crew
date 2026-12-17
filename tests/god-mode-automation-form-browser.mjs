import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const port=39597,origin='http://127.0.0.1:'+port
const plan=browserEvidencePlan({root,fixture:'god-automation-form',
 tracked:['components/god-mode/god-automation-builder.tsx'],bundleUrl:origin+'/fixture.js'})
const {outputFiles}=await build({
 outfile:'fixture.js',...plan.buildOptions,
 stdin:{sourcefile:'god-automation-form-fixture.tsx',resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GodAutomationBuilder} from './components/god-mode/god-automation-builder'
 createRoot(document.querySelector('main')).render(<GodAutomationBuilder onPrepareAi={(...args)=>window.lastProposal=args}/>)
 `},
 define:{'process.env.NODE_ENV':'"development"'},
 bundle:true,jsx:'automatic',write:false,
 plugins:[{name:'project-imports',setup(builder){
  builder.onResolve({filter:/^@\//},args=>builder.resolve(resolve(root,args.path.slice(2)),{kind:args.kind,resolveDir:root}))
 }}],
})
const bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const labels={
 nl:['Automaties maken en bewerken','Naam','Nieuwe automatisatie','Evenementscope','Laat leeg voor alle evenementen.','Werkplekscope','Extra voorwaarde','Bericht of sjabloon','Trigger','Taak te laat','Actie','Taak aanmaken','AI-implementatievoorstel maken','Bewerken via AI','Uitschakelen'],
 en:['Create and edit automations','Name','New automation','Event scope','Leave blank to include all events.','Workplace scope','Additional condition','Message or template','Trigger','Task overdue','Action','Create task','Create AI implementation proposal','Edit with AI','Disable'],
 fr:['Créer et modifier les automatisations','Nom','Nouvelle automatisation','Événements concernés','Laissez vide pour inclure tous les événements.','Postes concernés','Condition supplémentaire','Message ou modèle','Déclencheur','Tâche en retard','Action','Créer une tâche','Créer une proposition avec l’IA','Modifier avec l’IA','Désactiver'],
 de:['Automatisierungen erstellen und bearbeiten','Name','Neue Automatisierung','Betroffene Veranstaltungen','Leer lassen, um alle Veranstaltungen einzubeziehen.','Betroffene Arbeitsplätze','Zusätzliche Bedingung','Nachricht oder Vorlage','Auslöser','Aufgabe überfällig','Aktion','Aufgabe erstellen','KI-Umsetzungsvorschlag erstellen','Mit KI bearbeiten','Deaktivieren'],
}
const writes=[]
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname==='/fixture.js'){
  res.setHeader('content-type','text/javascript')
  return res.end(bundle)
 }
 if(url.pathname==='/api/god/automation-rules'){
  res.setHeader('content-type','application/json')
  if(req.method==='GET')return res.end(JSON.stringify({rules:[{automation_key:'fixture_rule',label:'Fixture rule',description:'Fixture only',enabled:true}]}))
  const parts=[]
  for await(const part of req)parts.push(part)
  writes.push(JSON.parse(Buffer.concat(parts).toString()))
  return res.end('{"ok":true}')
 }
 if(url.pathname!=='/'){res.statusCode=404;return res.end()}
 const locale=url.searchParams.get('locale')
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><html lang="'+(Object.hasOwn(labels,locale)?locale:'en')+'"><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(port,'127.0.0.1',r))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [locale,ui] of Object.entries(labels))for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   await evidence?.start(page)
   const touch=x=>mobile?x.tap():x.click()
   const [heading,name,defaultName,event,eventHelp,workplace,condition,message,trigger,triggerLabel,action,actionLabel,prepare,edit,disable]=ui
   await page.goto(origin+'/?locale='+locale)
   await page.getByRole('heading',{name:heading,exact:true}).waitFor()
   assert.equal(await page.getByRole('textbox',{name,exact:true}).inputValue(),defaultName)
   const scope=page.getByRole('textbox',{name:event,exact:true})
   const hints=await scope.getAttribute('aria-describedby')
   assert.equal(await page.locator('#'+hints).innerText(),eventHelp)
   await page.getByRole('textbox',{name,exact:true}).fill('Fixture plan')
   await scope.fill('Fixture event')
   await page.getByRole('textbox',{name:workplace,exact:true}).fill('Fixture workplace')
   await page.getByRole('textbox',{name:condition,exact:true}).fill('Fixture condition')
   await page.getByRole('textbox',{name:message,exact:true}).fill('Fixture copy')
   await page.getByRole('combobox',{name:trigger,exact:true}).selectOption({label:triggerLabel})
   await page.getByRole('combobox',{name:action,exact:true}).selectOption({label:actionLabel})
   const before=writes.length
   await touch(page.getByRole('button',{name:prepare,exact:true}))
   const [prompt,path,line]=await page.evaluate(()=>window.lastProposal)
   assert.equal(path,'lib/automation-engine.ts')
   assert.equal(line,1)
   for(const expected of ['Fixture plan','Fixture event','Fixture workplace','Fixture condition','Fixture copy','task-overdue','create-task'])assert.ok(prompt.includes(expected),expected)
   await touch(page.getByRole('button',{name:edit,exact:true}))
   assert.match(await page.evaluate(()=>window.lastProposal[0]),/fixture_rule/)
   assert.equal(writes.length,before,'proposal buttons do not modify automation rules')
   const saved=page.waitForResponse(r=>r.url().endsWith('/api/god/automation-rules')&&r.request().method()==='POST')
   await touch(page.getByRole('button',{name:disable,exact:true}))
   await saved
   assert.deepEqual(writes.slice(before),[{automation_key:'fixture_rule',enabled:false}])
   await evidence?.finish(page)
   console.log('PASS localized automation form and proposal controls',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
