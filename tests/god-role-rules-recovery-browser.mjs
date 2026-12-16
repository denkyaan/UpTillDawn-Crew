import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles}=await build({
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
})
const app=createServer((request,response)=>{
 if(request.url==='/fixture.js'){
  response.setHeader('content-type','text/javascript');return response.end(outputFiles[0].contents)
 }
 response.setHeader('content-type','text/html');response.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(done=>app.listen(0,'127.0.0.1',done))
const base='http://127.0.0.1:'+app.address().port
const row=(role,label)=>({role,feature_key:'chat',label,visible:true,enabled:true,condition_key:'always',sort_order:10,group_key:'work',settings:{}})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const viewport of [{width:1280,height:900},{width:390,height:844}]){
  const page=await browser.newPage({viewport})
  let staffMode='wrong-role',releaseStaff
  let writes=0, confirmedSave=null, seenDraft=null
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url())
   if(url.origin!==base)return route.abort()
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
  await page.goto(base)
  const save=page.getByRole('button',{name:'GOD MODE WIJZIGINGEN OPSLAAN'})
  await page.locator('input[value="Fixture admin"]').waitFor()
  assert.equal(await save.isEnabled(),true)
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
  await page.close()
  console.log('PASS role-scoped read, abort and same-page retry on '+viewport.width)
 }
}finally{await browser.close();app.close()}
