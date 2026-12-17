import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const bundle=await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {GodDataEditor} from './components/god-mode/god-data-editor'
  createRoot(document.querySelector('main')).render(<GodDataEditor locale={new URL(location.href).searchParams.get('locale')}/>)
 `},bundle:true,write:false,jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'same-origin-fixture',setup(builder){
  builder.onResolve({filter:/^@\//},args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const app=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle.outputFiles[0].contents)}
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>app.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+app.address().port
const catalog=[{name:'fixture_events',primaryKey:['id'],columns:[
 {name:'id',type:'text',required:true,generated:true},{name:'label',type:'text',required:true,generated:false}
]}]
const initial={id:'synthetic-1',label:'Before'}
const unknown={nl:'Wijziging niet bevestigd.',fr:'Modification non confirmée.',en:'Change not confirmed.',de:'Änderung nicht bestätigt.'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,warning] of Object.entries(unknown))for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:860}})
  let writes=0,reads=0,stored=initial,failRead=false
  await page.route('**/*',async intercepted=>{
   const req=intercepted.request(),uri=new URL(req.url())
   if(uri.origin!==base)return intercepted.abort()
   if(uri.pathname!=='/api/god/data')return intercepted.continue()
   if(req.method()==='GET'){
    if(!uri.searchParams.has('table'))return intercepted.fulfill({json:{data:catalog}})
    reads+=1
    if(failRead)return intercepted.fulfill({status:503,json:{}})
    return intercepted.fulfill({json:{data:[stored]}})
   }
   writes+=1
   const asked=req.postDataJSON()
   assert.equal(asked.table,'fixture_events')
   assert.equal(asked.operation,'update')
   assert.deepEqual(asked.key,{id:initial.id})
   if(writes===1)return intercepted.fulfill({json:{ok:true,row:null}})
   stored={...initial,label:asked.values.label}
   return intercepted.fulfill({json:{ok:true,row:stored}})
  })
  await page.goto(base+'/?locale='+locale)
  await page.getByLabel('Databasetabel').selectOption('fixture_events')
  const edit=page.getByRole('button',{name:'Bewerken',exact:true})
  await edit.click()
  const draft=page.getByLabel('Record JSON')
  await draft.fill('{"label":"Expected fixture label"}')
  const save=page.getByRole('button',{name:'Direct opslaan'})
  await save.click()
  await page.getByText(warning,{exact:false}).waitFor()
  assert.equal(await save.isDisabled(),true)
  assert.equal(await draft.inputValue(),'{"label":"Expected fixture label"}')
  assert.equal(await page.getByText('Record opgeslagen en gelogd.').count(),0)
  assert.equal(writes,1)
  assert.equal(await edit.isDisabled(),true,'Reopening the same record must not clear the unconfirmed write lock')
  assert.equal(await page.getByRole('button',{name:'Record toevoegen',exact:true}).isDisabled(),true)
  assert.equal(await page.getByLabel('Databasetabel').isDisabled(),true)
  const refresh=page.getByRole('button',{name:'Vernieuwen',exact:true})
  failRead=true
  await refresh.click()
  await page.waitForFunction(()=>!document.querySelector('[data-god-data-reading]') && document.querySelectorAll('[role="alert"]').length===2)
  assert.equal(await edit.isDisabled(),true,'A failed fresh read does not unlock editing')
  assert.equal(await draft.inputValue(),'{"label":"Expected fixture label"}')
  failRead=false
  await refresh.click()
  await page.waitForFunction(()=>!document.querySelector('[data-god-data-reading]') && document.querySelectorAll('[role="alert"]').length===1)
  await page.getByText(warning,{exact:false}).waitFor()
  assert.equal(await save.isDisabled(),true)
  assert.equal(await draft.inputValue(),'{"label":"Expected fixture label"}')
  assert.equal(writes,1)
  await page.getByRole('button',{name:'Sluiten',exact:true}).click()
  await edit.click()
  await draft.fill('{"label":"Checked and edited"}')
  await save.click()
  await page.getByText('Record opgeslagen en gelogd.').waitFor()
  await page.getByText('Checked and edited',{exact:true}).waitFor()
  assert.equal(writes,2)
  assert.equal(reads,4)
  assert.equal(page.url(),base+'/?locale='+locale)
  console.log('PASS God Data '+locale+' '+width+' unknown receipt, preserved draft, refresh, confirmed retry')
  await page.close()
 }
}finally{await browser.close();app.close()}
