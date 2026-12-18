import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
function makeBundle(buildOptions){return build({
 outfile:'fixture.js',...buildOptions,
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {GodModeEditor} from './components/god-mode/god-mode-editor'
  createRoot(document.querySelector('main')).render(<GodModeEditor/>)
 `},bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'loopback-only-role-editor',setup(builder){
  builder.onResolve({filter:/^(next\/link|@\/lib\/actions\/god-mode)$/},args=>({path:args.path,namespace:'stubs'}))
  builder.onLoad({filter:/.*/,namespace:'stubs'},args=>({contents:args.path==='next/link'?
    'export default () => null':'export const godModeLogout=()=>{}',loader:'js'}))
  builder.onResolve({filter:/^@\//},args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}]
})}
let bundle, releaseAssistant, assistantBodyStarted
const app=createServer((request,response)=>{
 if(request.url==='/api/edit-assistant'&&process.env.UPT_ROLE_AI_WAIT_ONLY==='1'){
  request.resume()
  response.writeHead(200,{'content-type':'application/json'})
  response.write('{"answer":')
  releaseAssistant=()=>response.end('"Late answer must not apply","patches":[]}')
  assistantBodyStarted?.()
  return
 }
 if(request.url==='/fixture.js'){
  response.setHeader('content-type','text/javascript; charset=utf-8');return response.end(bundle)
 }
 response.setHeader('content-type','text/html; charset=utf-8');response.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(done=>app.listen(0,'127.0.0.1',done))
const base='http://127.0.0.1:'+app.address().port
const plan=browserEvidencePlan({root,fixture:'maker-role-rules-recovery',
 tracked:['components/god-mode/god-mode-editor.tsx'],bundleUrl:base+'/fixture.js'})
const {outputFiles}=await makeBundle(plan.buildOptions)
bundle=outputFiles.find(file=>file.path.endsWith('.js')).contents
const evidence=plan.track(outputFiles)
const row=(role,label)=>({role,feature_key:'chat',label,visible:true,enabled:true,condition_key:'always',sort_order:10,group_key:'work',settings:{}})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport})
  const aiWaitOnly=process.env.UPT_ROLE_AI_WAIT_ONLY==='1'
  let assistantRequests=0
  let staffMode='wrong-role',releaseStaff
  let writes=0, confirmedSave=null, seenDraft=null
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url())
   if(url.origin!==base)return route.abort()
   if(aiWaitOnly&&url.pathname==='/api/edit-assistant'){
    assistantRequests++
    if(assistantRequests===1){
     return route.continue()
    }
    return route.fulfill({json:{answer:'Confirmed response to manual retry',patches:[]}})
   }
   if(url.pathname!=='/api/god/rules')return route.continue()
   if(route.request().method()!=='GET'){writes++;seenDraft=route.request().postDataJSON();return route.fulfill({status:503})}
   const role=url.searchParams.get('role')
   if(confirmedSave&&role==='staff')return route.fulfill({json:{rules:[confirmedSave]}})
   if(role==='staff'&&staffMode==='slow'){
    await new Promise(done=>{releaseStaff=done})
    return route.fulfill({json:{rules:[row(role,'Late old result')]}}).catch(()=>{})
   }
   return route.fulfill({json:{rules:[role==='staff'&&staffMode==='wrong-role'
    ?row('admin','Wrong role response'):row(role,'Fixture '+role)]}})
  })
  await evidence?.start(page)
  await page.goto(base)
  const save=page.getByRole('button',{name:'GOD MODE WIJZIGINGEN OPSLAAN'})
  await page.locator('input[value="Fixture admin"]').waitFor()
  assert.equal(await save.isEnabled(),true)
  if(aiWaitOnly){
   await page.clock.install()
   const prompt=page.getByRole('textbox').filter({visible:true}).and(page.locator('textarea'))
   await prompt.fill('Behoud mijn wijzigingen.')
   const ask=page.getByRole('button',{name:'VRAAG AI'})
   const bodyStarted=new Promise(resolve=>{assistantBodyStarted=resolve})
   await ask.click()
   await bodyStarted
   await page.waitForFunction(()=>document.body.textContent.includes('AI DENKT'))
   await page.clock.runFor(23_000)
   await ask.waitFor({timeout:4000})
   assert.equal(await save.isEnabled(),true)
   assert.equal(await prompt.inputValue(),'Behoud mijn wijzigingen.')
   assert.equal(assistantRequests,1)
   releaseAssistant?.()
   await ask.click()
   await page.getByText('Confirmed response to manual retry',{exact:true}).waitFor()
   assert.equal(await page.getByText('Late answer must not apply',{exact:true}).count(),0)
   assert.equal(writes,0)
   assert.equal(assistantRequests,2)
   assert.equal(page.url(),base+'/')
   await evidence?.finish(page)
   await page.close()
   console.log('PASS role editor recovers from held AI reply on '+viewport.width)
   continue
  }
  await page.getByRole('button',{name:'Personeel',exact:true}).click()
  await page.getByText('Rolregels konden niet worden geladen.').waitFor()
  assert.equal(await save.isEnabled(),false)
  assert.equal(await page.getByRole('button',{name:'Standaard laden'}).isEnabled(),false)
  assert.equal(await page.locator('input[value="Fixture admin"]').count(),0)
  assert.equal(await page.locator('input[value="Wrong role response"]').count(),0)
  staffMode='slow'
  const staffStarted=page.waitForRequest(request=>request.url().includes('role=staff'))
  await page.getByRole('button',{name:'Status vernieuwen'}).click()
  await staffStarted
  await page.getByRole('button',{name:'Verantwoordelijke',exact:true}).click()
  await page.locator('input[value="Fixture responsible_lead"]').waitFor()
  releaseStaff?.()
  assert.equal(await page.locator('input[value="Late old result"]').count(),0)
  staffMode='valid'
  await page.getByRole('button',{name:'Personeel',exact:true}).click()
  await page.locator('input[value="Fixture staff"]').waitFor()
  assert.equal(await save.isEnabled(),true)
  assert.equal(writes,0)
  await page.locator('input[value="Fixture staff"]').fill('New local label')
  await save.click()
  await page.getByText('Opslaan kon niet worden bevestigd.',{exact:false}).waitFor()
  assert.equal(await save.isEnabled(),false)
  assert.equal(writes,1)
  assert.equal(seenDraft.rules[0].label,'New local label')
  assert.equal(await page.locator('input[value="New local label"]').count(),1)
  confirmedSave=seenDraft.rules[0]
  await page.getByRole('button',{name:'Status vernieuwen'}).click()
  await page.getByText('God Mode wijzigingen opgeslagen.').waitFor()
  assert.equal(writes,1)
  assert.equal(page.url(),base+'/')
  await evidence?.finish(page)
  await page.close()
  console.log('PASS role-scoped read, abort and same-page retry on '+viewport.width)
 }
 evidence?.write()
}finally{await browser.close();app.close()}
