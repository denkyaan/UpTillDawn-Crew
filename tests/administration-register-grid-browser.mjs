import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const mode={bar:'bar',merch:'merch',prebar:'bar'}
const stock={bar:['Cola','Water','Limonade'],merch:['T-shirt','Hoodie'],prebar:['Oefenartikel']}
const rows={bar:[
 {id:'cola',name:'Cola',menu:'softs',price:2,inventoryItemId:'bar-0'},
 {id:'water',name:'Water',menu:'softs',price:1,inventoryItemId:'bar-1'},
],merch:[{id:'shirt',name:'T-shirt',menu:'t-shirts',price:2000,inventoryItemId:'merch-0'}],prebar:[]}
const photos={}
const writes=[]
let assignment=null,stockReady=false,failedWorkplace=null,partialWorkplace=null
const layoutWrites=[]
const layoutReads=[]
const fixture={
 name:'register-signed-fixture',
 setup(b){
  b.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'test-rpc',namespace:'register'}))
  b.onLoad({filter:/.*/,namespace:'register'},()=>({contents:`export const createClient=()=>({rpc:(name,body)=>{
   const run=async signal=>(await fetch('/rpc/'+name,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal})).json()
   return {then:(resolve,reject)=>run().then(resolve,reject),abortSignal:run}
  }})`}))
 }
}
const {outputFiles}=await build({stdin:{sourcefile:'signed-register-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {LiveRegisterCatalog} from './components/administration/live-register-catalog'
 const params=new URLSearchParams(location.search)
 const language=params.get('locale')
 const locale=language==='en'||language==='de'||language==='fr'?language:'nl'
 createRoot(document.querySelector('main')).render(<LiveRegisterCatalog event="test-event" initialWorkplace={params.get('desk')==='prebar'?'prebar':'bar'} locale={locale} workspace={params.get("workspace")==="admin"?"admin":"administration"}/>)
`},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js',plugins:[fixture]})
const assets=new Map(outputFiles.map(file=>[file.path.endsWith('.css')?'/fixture.css':'/fixture.js',file.contents]))
const server=createServer(async(req,res)=>{
 if(assets.has(req.url)){
  res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');res.end(assets.get(req.url));return
 }
 if(req.url.startsWith('/rpc/')){
  const name=req.url.slice(5)
  let body=''
  for await(const chunk of req)body+=chunk
  const p=JSON.parse(body),workplace=p.p_workplace,station=mode[workplace]
  const reply=(data,error=null)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({data,error}))}
  if(name==='upt_register_layout_library_list')return reply(p.p_station==='bar'?
   [{id:'default-bar',name:'Weekendbar',isDefault:true},{id:'other-bar',name:'Zomerkassa',isDefault:false}]:[])
  if(p.p_event!=='test-event')return reply(null,'forbidden')
  if(name==='upt_register_layout_event_assign'){
   layoutWrites.push(p)
   if(rows[workplace].length)return reply(null,'not-empty')
   assignment={id:p.p_layout,name:p.p_layout==='other-bar'?'Zomerkassa':'Weekendbar',state:'pending',pending:[
    {name:'Frisdrank',stockName:'Cola',state:'pending'},{name:'Flesje',stockName:'Water',state:'ambiguous'},
   ]}
   return reply(assignment)
  }
  if(name==='upt_register_layout_event_status'){
   layoutReads.push(workplace)
   if(workplace!=='prebar')return reply(null)
   if(stockReady&&assignment?.state==='pending'){
    assignment={...assignment,state:'copied',pending:[]}
    rows.prebar=[{id:'copied',name:'Frisdrank',menu:'softs',price:2,inventoryItemId:'prebar-1'}]
   }
   return reply(assignment)
  }
  if(name==='upt_own_register_admin_snapshot'&&failedWorkplace&&workplace===failedWorkplace)return reply(null,'fixture unavailable')
  if(name==='upt_own_register_admin_snapshot'&&partialWorkplace&&workplace===partialWorkplace)return reply({tiles:[],stock:[]})
  if(name==='upt_own_register_admin_snapshot')return reply({
   mode:'own',station,canConfigure:false,canArchive:true,canEdit:true,hasDefault:false,
   workplaces:[{id:'bar',name:'Bar'},{id:'merch',name:'Merch'},{id:'prebar',name:'Opstartbar'}],
   stock:(stock[workplace]??[]).map((name,i)=>({id:workplace+'-'+i,name})),
   tiles:(rows[workplace]??[]).map(t=>({color:null,description:'',...t,hasPhoto:Boolean(photos[t.id])})),
  })
  if(name==='upt_own_register_admin_photos')return reply(Object.fromEntries(p.p_tiles.filter(id=>rows[workplace].some(t=>t.id===id)&&photos[id]).map(id=>[id,photos[id]])))
  if(name==='upt_own_register_admin_save_tile'){
   writes.push(name)
   const id=p.p_tile??p.p_inventory
   const tile={id,name:p.p_label,menu:p.p_menu,price:p.p_price,color:p.p_color,description:p.p_description,inventoryItemId:p.p_inventory}
   const index=rows[workplace].findIndex(t=>t.id===id)
   if(index<0)rows[workplace].push(tile);else rows[workplace][index]=tile
   if(p.p_photo_jpeg)photos[id]=p.p_photo_jpeg
   return reply(id)
  }
  if(name==='upt_own_register_reorder'){
   writes.push(name)
   rows[workplace]=p.p_order.map(id=>rows[workplace].find(t=>t.id===id)).concat(rows[workplace].filter(t=>t.menu!==p.p_menu))
   return reply(null)
  }
  return reply(null,'unexpected write')
 }
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url=`http://127.0.0.1:${server.address().port}`
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const desktop=await browser.newPage({viewport:{width:1280,height:850}})
 await desktop.goto(url)
 const grid=desktop.locator('[data-admin-register-grid]')
 await grid.waitFor()
 assert.equal(await desktop.getByRole('button',{name:'Afrekenen'}).count(),0)
 assert.equal(await desktop.getByRole('listitem').count(),0)
 // The active dropdown stays a way out of a failed desk, not a dead end.
 const work=desktop.getByLabel('Werkplek',{exact:true})
 failedWorkplace='merch'
 await work.selectOption('merch')
 await desktop.getByRole('alert').getByText('Kon de kassa niet laden.',{exact:false}).waitFor()
 assert.equal(await grid.count(),0,'failed desk never displays the previous desk tiles')
 assert.deepEqual(await work.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['','bar','merch','prebar'])
 assert.equal(await work.inputValue(),'merch')
 assert.deepEqual(writes,[])
 await work.selectOption('bar')
 await grid.waitFor()
 failedWorkplace=null
 partialWorkplace='merch'
 await work.selectOption('merch')
 await desktop.getByRole('alert').getByText('Kon de kassa niet laden.',{exact:false}).waitFor()
 assert.deepEqual(await work.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['','bar','merch','prebar'])
 partialWorkplace=null
 await desktop.getByRole('button',{name:'Opnieuw proberen',exact:true}).click()
 await grid.getByRole('button',{name:'T-shirt',exact:true}).waitFor()
 assert.deepEqual(writes,[])
 await work.selectOption('bar')
 await grid.getByRole('button',{name:'Cola',exact:true}).waitFor()
 await grid.getByRole('button',{name:'Cola',exact:true}).click()
 assert.equal(await desktop.getByLabel('Naam',{exact:true}).inputValue(),'Cola')
 await desktop.getByLabel('Naam',{exact:true}).fill('Cola rood')
 await desktop.getByLabel('Tegelkleur').fill('#cc3355')
 const png=await desktop.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32
  const g=canvas.getContext('2d');g.fillStyle='red';g.fillRect(0,0,32,32)
  return canvas.toDataURL('image/png').split(',')[1]
 })
 await desktop.getByLabel('Foto uploaden').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
 await desktop.getByRole('button',{name:'Opslaan',exact:true}).click()
 const saved=grid.getByRole('button',{name:'Cola rood',exact:true})
 await saved.waitFor()
 assert.equal(await saved.evaluate(b=>b.style.getPropertyValue('--product-accent')),'#cc3355')
 await saved.locator('img').waitFor()
 assert.equal(await saved.locator('img').evaluate(i=>i.complete&&i.naturalWidth===32),true)
 await grid.getByRole('button',{name:'Tegel toevoegen',exact:true}).click()
 await desktop.getByLabel('Naam',{exact:true}).fill('Limonade')
 await desktop.getByLabel('Voorraadartikel',{exact:true}).selectOption('bar-2')
 await desktop.getByLabel('Prijs (bonnetjes)',{exact:true}).fill('3')
 await desktop.getByRole('button',{name:'Opslaan',exact:true}).click()
 await grid.getByRole('button',{name:'Limonade',exact:true}).waitFor()
 await desktop.getByLabel('Werkplek',{exact:true}).selectOption('merch')
 await grid.getByRole('button',{name:'T-shirt',exact:true}).waitFor()
 await grid.getByRole('button',{name:'Hoodies',exact:true}).click()
 await grid.getByRole('button',{name:'Tegel toevoegen',exact:true}).click()
 assert.equal(await desktop.getByLabel('Categorie',{exact:true}).inputValue(),'hoodies')
 await desktop.getByLabel('Naam',{exact:true}).fill('Hoodie')
 await desktop.getByLabel('Voorraadartikel',{exact:true}).selectOption('merch-1')
 await desktop.getByLabel('Prijs (€)',{exact:true}).fill('25,00')
 await desktop.getByRole('button',{name:'Opslaan',exact:true}).click()
 await grid.getByRole('button',{name:'Hoodie',exact:true}).waitFor()

 const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1})
 await mobile.goto(url)
 const touch=await mobile.context().newCDPSession(mobile)
 const mobileGrid=mobile.locator('[data-admin-register-grid]')
 const first=mobileGrid.getByRole('button',{name:'Cola rood',exact:true})
 const dest=mobileGrid.getByRole('button',{name:'Water',exact:true})
 await first.waitFor()
 const box=await first.boundingBox()
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)}]})
 await mobile.getByText('Kies waar deze tegel moet komen.').waitFor()
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 assert.equal(await mobile.getByLabel('Naam',{exact:true}).count(),0)
 await dest.tap()
 await mobile.getByText('Tegels gerangschikt',{exact:true}).waitFor()
 await mobile.reload()
 await first.waitFor()
 assert.deepEqual(await mobileGrid.locator('button[data-selected]').evaluateAll(nodes=>nodes.map(b=>b.getAttribute('aria-label'))),['Water','Cola rood','Limonade'])
 assert.deepEqual(writes,['upt_own_register_admin_save_tile','upt_own_register_admin_save_tile','upt_own_register_admin_save_tile','upt_own_register_reorder'])
 await desktop.getByLabel('Werkplek',{exact:true}).selectOption('prebar')
 const picker=desktop.locator('[data-event-layout-picker]')
 const layouts=picker.getByLabel('Kies een indeling')
 await layouts.waitFor()
 assert.equal(await layouts.inputValue(),'default-bar')
 assert.equal(await picker.getByRole('link').getAttribute('href'),'/portals/administration/sales?tab=register&scope=template')
 assert.deepEqual(layoutWrites,[])
 await layouts.selectOption('other-bar')
 await picker.getByRole('button',{name:'Indeling toepassen'}).click()
 await picker.getByText('Wacht op voorraad.',{exact:false}).waitFor()
 assert.deepEqual(layoutWrites,[{p_event:'test-event',p_workplace:'prebar',p_station:'bar',p_layout:'other-bar'}])
 assert.equal(await picker.getByText(/Zomerkassa/).isVisible(),true)
 assert.equal(await picker.getByText('Frisdrank → Cola · Voorraad ontbreekt').isVisible(),true)
 assert.equal(await picker.getByText('Flesje → Water · Meerdere mogelijke artikelen').isVisible(),true)
 await grid.getByRole('button',{name:'Tegel toevoegen',exact:true}).click()
 await desktop.getByLabel('Naam',{exact:true}).fill('Mijn onbewaarde tegel')
 stockReady=true
 failedWorkplace='prebar'
 const reads=layoutReads.length
 await desktop.evaluate(()=>window.dispatchEvent(new Event('focus')))
 const refreshError=desktop.getByRole('alert').getByText('Kon de kassa niet laden.',{exact:false})
 await refreshError.waitFor()
 assert.equal(await grid.isVisible(),false,'previous tiles cannot be edited until scope is confirmed')
 assert.deepEqual(await work.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['','bar','merch','prebar'])
 assert.equal(await desktop.getByRole('button',{name:'Opslaan',exact:true}).count(),0)
 failedWorkplace=null
 await desktop.getByRole('button',{name:'Opnieuw proberen',exact:true}).click()
 await picker.getByText('Indeling gekopieerd naar deze kassa.',{exact:false}).waitFor()
 await grid.getByRole('button',{name:'Frisdrank',exact:true}).waitFor()
 assert.equal(await desktop.getByLabel('Naam',{exact:true}).inputValue(),'Mijn onbewaarde tegel')
 assert.equal(layoutWrites.length,1,'recovering a read never reapplies the layout')
 assert.equal(layoutReads.length,reads+1)
 await desktop.evaluate(()=>window.dispatchEvent(new Event('focus')))
 assert.equal(await picker.getByRole('button',{name:'Indeling toepassen'}).count(),0)
 assert.equal(layoutReads.length,reads+1)

 const adminPage=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 await adminPage.goto(url+'?workspace=admin')
 const adminLibrary=adminPage.locator('[data-event-layout-picker]').getByRole('link')
 await adminLibrary.waitFor()
 assert.equal(await adminLibrary.getAttribute('href'),'/sales?tab=register&scope=template')
 await Promise.all([adminPage.waitForURL(u=>u.pathname==='/sales'),adminLibrary.tap()])
 assert.equal(new URL(adminPage.url()).pathname,'/sales')
 await adminPage.close()
 for(const [locale,apply,refresh,pending] of [
  ['nl','Indeling toepassen','Opnieuw controleren','Wacht op voorraad.'],
  ['en','Apply layout','Check again','Waiting for stock.'],
  ['fr','Appliquer le modèle','Vérifier de nouveau','En attente du stock.'],
  ['de','Vorlage anwenden','Erneut prüfen','Warte auf Bestand.'],
 ])for(const isMobile of [false,true]){
  rows.prebar=[];assignment=null;stockReady=false
  const page=await browser.newPage({viewport:{width:isMobile?390:1280,height:850},isMobile,hasTouch:isMobile})
  const picker=page.locator('[data-event-layout-picker]')
  const applyButton=picker.getByRole('button',{name:apply,exact:true})
  const retry=picker.getByRole('button',{name:refresh,exact:true})
  const click=button=>isMobile?button.tap():button.click()
  const originalWrites=layoutWrites.length
  const list='**/rpc/upt_register_layout_library_list'
  const assign='**/rpc/upt_register_layout_event_assign'
  const status='**/rpc/upt_register_layout_event_status'
  try{
   await page.clock.install()
   await page.route(list,()=>{})
   const listStart=page.waitForRequest(list)
   await page.goto(url+'?desk=prebar&locale='+locale)
   await listStart
   await page.clock.fastForward(6000)
   await retry.waitFor({timeout:3000})
   assert.equal(await applyButton.count(),0)
   await page.unroute(list)
   await page.route(list,route=>route.fulfill({json:{error:null,data:[null]}}))
   await click(retry)
   await retry.waitFor({timeout:3000})
   assert.equal(await applyButton.count(),0)
   assert.equal(layoutWrites.length,originalWrites)
   await page.unroute(list)
   await click(retry)
   await applyButton.waitFor()
   let persisted
   const committed=new Promise(resolve=>{persisted=resolve})
   await page.route(assign,async route=>{
    const response=await route.fetch()
    const result=await response.json()
    assert.equal(result.data?.id,'default-bar')
    await response.dispose()
    persisted()
   })
   await click(applyButton)
   await committed
   await page.clock.fastForward(16000)
   await retry.waitFor({timeout:3000})
   assert.equal(await applyButton.count(),0)
   assert.equal(layoutWrites.length,originalWrites+1)
   await page.unroute(assign)
   await page.route(status,()=>{})
   const statusStart=page.waitForRequest(status)
   await click(retry)
   await statusStart
   await page.clock.fastForward(6000)
   await page.unroute(status)
   const recovered=page.waitForResponse(status)
   await click(retry)
   await recovered
   await picker.getByRole('status').filter({hasText:pending}).waitFor()
   assert.equal(layoutWrites.length,originalWrites+1,'recovery must only check the committed assignment')
   assert.equal(await applyButton.count(),0)
   assert.equal(new URL(page.url()).searchParams.get('desk'),'prebar')
   console.log('PASS event layout timeout and read-only recovery',locale,isMobile?'mobile':'desktop')
  }finally{await page.close()}
 }
 for(const [locale,saveLabel,fieldLabel,checkLabel] of [
  ['nl','Opslaan','Naam','Kassa opnieuw controleren'],
  ['en','Save','Name','Check register again'],
  ['fr','Enregistrer','Nom','Vérifier de nouveau la caisse'],
  ['de','Speichern','Name','Kasse erneut prüfen'],
 ])for(const isMobile of [false,true]){
  const uncertain=await browser.newPage({viewport:{width:isMobile?390:1280,height:850},isMobile,hasTouch:isMobile})
  try{
   await uncertain.clock.install()
   await uncertain.goto(url+'?locale='+locale+'&workspace='+(isMobile?'admin':'administration'))
   const grid=uncertain.locator('[data-admin-register-grid]')
   const edit=grid.getByRole('button',{name:rows.bar.find(t=>t.id==='cola').name,exact:true})
   const click=button=>isMobile?button.tap():button.click()
   await click(edit)
   const name=uncertain.getByLabel(fieldLabel,{exact:true})
   const savedName='Cola '+locale+' '+(isMobile?'mobile':'desktop')
   await name.fill(savedName)
   const save='**/rpc/upt_own_register_admin_save_tile'
   const previous=writes.length
   let received
   const accepted=new Promise(resolve=>{received=resolve})
   await uncertain.route(save,async route=>{
    const response=await route.fetch()
    assert.equal((await response.json()).error,null)
    await response.dispose()
    received()
   })
   await click(uncertain.getByRole('button',{name:saveLabel,exact:true}))
   await accepted
   await uncertain.clock.fastForward(16000)
   const check=uncertain.getByRole('button',{name:checkLabel,exact:true})
   await check.waitFor({timeout:3000})
   assert.equal(await grid.isVisible(),false)
   await uncertain.unroute(save)
   await click(check)
   await grid.getByRole('button',{name:savedName,exact:true}).waitFor()
   assert.equal(await name.inputValue(),savedName)
   assert.equal(writes.length,previous+1,'checking the catalogue must not replay the saved tile')
   console.log('PASS live tile save timeout and read-only recovery',locale,isMobile?'mobile':'desktop')
  }finally{await uncertain.close()}
 }
 console.log('Actual Administration editor component: desktop edit/photo/colour and Bar/Merch add; mobile long-press reorder, pending-to-copied named layout with focus refresh preserving active tile draft; no checkout, signed RPC fixture only.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
