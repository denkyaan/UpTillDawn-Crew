import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'
import {encode} from '../../lib/migration/wire.ts'
import {nativeInventoryActionResponse} from '../src/api/native-inventory-checklist-actions.ts'

const root=resolve(import.meta.dirname,'../..')
let bundle
const route='/tasks?event=fictief-transport'
const stockWrite=process.env.UPT_STOCK_WRITE_FIELDS_ONLY==='1'
const fixtureItem='71000000-0000-4000-8000-000000000140'
const fixtureActor='71000000-0000-4000-8000-000000000141'
const actionId='lib/actions/uptilldawn.ts#restockInventoryItem'
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){
  res.setHeader('content-type','text/javascript; charset=utf-8')
  return res.end(bundle)
 }
 if(req.url!==route){res.statusCode=404;return res.end()}
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
const plan=browserEvidencePlan({root,fixture:'staff-material-assigned-read-retry',
 bundleUrl:origin+'/fixture.js',tracked:['components/crew/inventory-panel.tsx']})
const copy={
 nl:['Materiaalgegevens konden niet worden geladen.','Opnieuw proberen'],
 fr:['Impossible de charger le matériel.','Réessayer'],
 en:['Equipment could not be loaded.','Try again'],
 de:['Materialdaten konnten nicht geladen werden.','Erneut versuchen'],
}
let browser
try{
 const {outputFiles}=await build({absWorkingDir:root,outfile:'fixture.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
  alias:{'@':root},define:{'process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:root,loader:'tsx',contents:`
   import {createRoot} from 'react-dom/client'
   import {InventoryPanel} from './components/crew/inventory-panel'
   const mount=createRoot(document.querySelector('main'))
   InventoryPanel({userId:'own-crew',canManage:${stockWrite},workplaceOptions:[],crewOptions:[],locale:navigator.language})
    .then(view=>mount.render(view),error=>mount.render(<p data-render-error>{String(error)}</p>))
  `},plugins:[{name:'synthetic-inventory-queries',setup(b){
   b.onResolve({filter:/^@\/lib\/supabase\/crew-server$/},()=>({path:'read',namespace:'fixture'}))
   b.onResolve({filter:/^@\/lib\/actions\/uptilldawn$/},()=>({path:'write',namespace:'fixture'}))
   b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:path==='read'?`
    export const createClient=async()=>({from(table){
     let signal
     const query={
      select(){return query},eq(){return query},order(){return query},limit(){return query},
      retry(value){if(value!==false)throw Error('must not retry automatically');return query},
      abortSignal(value){signal=value;return query},
      then(ok,fail){return window.fixtureRead(table,signal).then(ok,fail)},
     }
     return query
    }})
   `:[
    'cancelInventorySettlement','createInventoryItem','decideInventorySettlement','issueInventoryItem',
    'requestInventorySettlement','restockInventoryItem','restoreInventoryQuantity','settleInventoryIssue',
   ].map(action=>'export const '+action+'=fd=>window.fixtureWrite([...fd.entries()])').join(';')}))
  }}]})
 bundle=outputFiles.find(f=>f.path.endsWith('.js')).contents
 const evidence=plan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const before=process.env.UPT_STAFF_MATERIAL_BEFORE==='1'
 for(const [locale,[diagnostic,retry]] of Object.entries(copy))await Promise.all((before?[false]:[false,true]).map(async mobile=>{
  if(before&&locale!=='nl')return
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await page.clock.install()
   let external=0
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():(external++,r.abort()))
   const writes=[]
   if(stockWrite)await page.exposeFunction('submitStockFixture',async entries=>{
    const fd=new FormData()
    for(const [name,value] of entries)fd.append(name,value)
    const wire=new FormData()
    wire.set('_id',actionId)
    wire.set('_args',JSON.stringify(encode([fd],wire)))
    const db={
     auth:{getUser:async()=>({data:{user:{id:fixtureActor}},error:null})},
     async rpc(name,args){
      if(name==='upt_current_profile')return {data:[{approved:true,account_blocked:false,role:'admin'}],error:null}
      if(name==='upt_current_effective_role')return {data:'admin',error:null}
      writes.push([name,args])
      return {data:null,error:null}
     },
    }
    const response=await nativeInventoryActionResponse(new Request(origin+'/api/migration/actions',{
     method:'POST',headers:{Origin:origin},body:wire,
    }),db,actionId)
    return response.status
   })
   await page.addInitScript(({stockWrite,fixtureItem})=>{
    window.reads=[]
    window.writes=0
    window.fixtureWrite=async fields=>{
     window.writes++
     if(stockWrite)window.lastStatus=await window.submitStockFixture(fields)
    }
    const stage=Number(sessionStorage.getItem('stage')||0)
    window.fixtureRead=(table,signal)=>{
     window.reads.push(table)
     if(stockWrite)return Promise.resolve({error:null,data:table==='inventory_items'?[{
      id:fixtureItem,name:'Fixture equipment',total_quantity:3,available_quantity:3,
      issued_quantity:0,damaged_quantity:0,missing_quantity:0,
     }]:[]})
     if(table==='inventory_issues'&&stage===0)return Promise.resolve({error:null,data:[null]})
     if(table==='inventory_issues'&&stage===1)return Promise.resolve({error:null,data:[{id:'wrong-count',quantity:1,outstanding_quantity:2}]})
     if(table==='inventory_issues'&&stage===2)return new Promise((_,reject)=>{
      signal?.addEventListener('abort',()=>{window.sawAbort=true;reject(signal.reason)},{once:true})
     })
     const rows={
      inventory_items:[{id:'equipment',name:'Fictieve zaklamp'}],
      inventory_issues:[{id:'own',user_id:'own-crew',item_id:'equipment',outstanding_quantity:1,quantity:2,issued_at:'2034-01-05T12:00:00Z'},{id:'other',user_id:'another-worker',item_id:'equipment',outstanding_quantity:2,quantity:4,issued_at:'2034-01-05T12:00:00Z',notes:'Niet voor deze gebruiker'}],
      inventory_movements:[],inventory_settlement_requests:[],
     }
     return Promise.resolve({error:null,data:rows[table]})
    }
   },{stockWrite,fixtureItem})
   const readList=()=>page.evaluate(()=>window.reads)
   const checkRead=async()=>assert.equal(new Set(await readList()).size,4)
   const retryLink=page.getByRole('link',{name:retry,exact:true})
   const missing=page.getByRole('alert').getByText(diagnostic,{exact:true})
   const form=page.locator('form').filter({has:page.locator('input[name=issue_id]')})
   const next=async stage=>{
    await page.evaluate(stage=>sessionStorage.setItem('stage',String(stage)),stage)
    await evidence?.finish(page)
    await evidence?.start(page)
    await Promise.all([page.waitForNavigation(),mobile?retryLink.tap():retryLink.click()])
   }
   await evidence?.start(page)
   await page.goto(origin+route)
   if(stockWrite){
    const quantity=page.locator('article input[name="quantity"]')
    await quantity.waitFor()
    const stockForm=quantity.locator('..')
    const button=stockForm.locator('button')
    await quantity.fill('1e2')
    await (mobile?button.tap():button.click())
    await page.waitForFunction(()=>window.lastStatus===422)
    assert.deepEqual(writes,[])
    await quantity.fill('2')
    await stockForm.locator('input[name="notes"]').fill('  Fixture check  ')
    await (mobile?button.tap():button.click())
    await page.waitForFunction(()=>window.lastStatus===200)
    assert.deepEqual(writes,[['upt_restock_inventory_item',{p_item:fixtureItem,p_quantity:2,p_notes:'Fixture check'}]])
    assert.equal(page.url(),origin+route)
    assert.equal(external,0)
    await evidence?.finish(page)
    console.log(JSON.stringify({locale,mobile,ambiguousStockQuantityRefused:true,correctedRestockWrites:1}))
    return
   }
   if(before){
    await page.locator('[data-render-error]').getByText(/null/).waitFor()
    assert.equal(await retryLink.count(),0)
    console.log('Reproduced malformed inventory list breaking Staff Tasks instead of offering recovery')
    return
   }
   await missing.waitFor()
   await checkRead()
   assert.equal(await form.count(),0)
   await next(1)
   await missing.waitFor()
   assert.equal(await form.count(),0)
   await next(2)
   await page.waitForFunction(()=>window.reads.length===4)
   await page.clock.fastForward(8001)
   await missing.waitFor()
   assert.equal(await page.evaluate(()=>window.sawAbort),true)
   assert.equal((await readList()).length,4)
   await next(3)
   await form.waitFor()
   assert.equal(page.url(),origin+route)
   assert.equal(await form.count(),1)
   assert.equal(await form.locator('input[name=issue_id]').inputValue(),'own')
   assert.equal(await page.getByText('Niet voor deze gebruiker').count(),0)
   assert.equal(await page.evaluate(()=>window.writes),0)
   assert.equal(external,0)
   await evidence?.finish(page)
   console.log('PASS staff material retry preserves scope and prevents writes',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
