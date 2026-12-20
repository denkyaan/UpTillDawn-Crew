import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'..')
const url='http://127.0.0.1:39602'
const plan=browserEvidencePlan({root,fixture:'register-layout-templates',bundleUrl:url+'/fixture.js',tracked:[
 'components/administration/global-register-template.tsx',
 'components/administration/register-catalog-editor.tsx',
 'components/administration/register-catalog-grid.tsx',
]})

const stores={bar:[],merch:[]}
const writes=[],saveAttempts=[]
let sequence=0,failedPhotoReads=0
const fixture={name:'register-layouts-fixture',setup(b){
 b.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'test-rpc',namespace:'register'}))
 b.onLoad({filter:/.*/,namespace:'register'},()=>({contents:`export const createClient=()=>({rpc:(name,body)=>{
  const run=async signal=>(await fetch('/rpc/'+name,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal})).json()
  return {then:(resolve,reject)=>run().then(resolve,reject),abortSignal:run}
 }})`}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'register-layout-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GlobalRegisterTemplate} from './components/administration/global-register-template'
 const requested=new URLSearchParams(location.search).get('locale')
 const locale=requested==='en'||requested==='fr'||requested==='de'?requested:'nl'
 createRoot(document.querySelector('main')).render(<GlobalRegisterTemplate locale={locale}/>)
`},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js',...plan.buildOptions,plugins:[fixture]})
const evidence=plan.track(outputFiles)
const assets=new Map(outputFiles.filter(file=>!file.path.endsWith('.map')).map(file=>[file.path.endsWith('.css')?'/fixture.css':'/fixture.js',file.contents]))
const header=({id,name,isDefault,revision})=>({id,name,isDefault,revision})
const server=createServer(async(req,res)=>{
 if(assets.has(req.url)){
  res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript; charset=utf-8');res.end(assets.get(req.url));return
 }
 if(req.url.startsWith('/rpc/')){
  const name=req.url.slice(5)
  let body=''
  for await(const chunk of req)body+=chunk
  const p=JSON.parse(body),station=stores[p.p_station]
  const found=Object.values(stores).flat().find(x=>x.id===p.p_layout)
  const reply=(data,error=null)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({data,error}))}
  if(p.p_event!==undefined||p.p_inventory!==undefined)return reply(null,{code:'invalid-scope'})
  if(name==='upt_register_layout_library_list')return reply(station.map(header))
  if(name==='upt_register_layout_library_load')return found?reply({...header(found),station:found.station,tiles:found.tiles.map(({photo,...tile})=>({...tile,hasPhoto:Boolean(photo),matchState:tile.stockName==='Cola'?'matched':'pending'}))}):reply(null,{code:'missing'})
  if(name==='upt_register_layout_library_photos'){
   if(found.name==='Weekendbar'&&failedPhotoReads===0){failedPhotoReads++;return reply(null,{code:'503'})}
   return reply(Object.fromEntries(found.tiles.filter(t=>p.p_items.includes(t.id)&&t.photo).map(t=>[t.id,t.photo])))
  }
  if(name==='upt_register_layout_library_save'){
   saveAttempts.push(p)
   if(found&&found.revision!==p.p_revision)return reply(null,{code:'40001'})
   assert.ok(p.p_tiles.every(tile=>tile.inventoryItemId===undefined))
   const data={id:found?.id??'layout-'+ ++sequence,name:p.p_name,station:p.p_station,isDefault:found?.isDefault??false,revision:(found?.revision??0)+1,
    tiles:p.p_tiles.map(tile=>({...tile,photo:tile.photo??found?.tiles.find(t=>t.id===tile.id)?.photo}))}
   if(found)station.splice(station.indexOf(found),1)
   station.push(data);writes.push(['save',p.p_station,p.p_name,p.p_tiles.length])
   if(p.p_name==='Synthetic lost response'){
    res.statusCode=504
    return reply(null,{code:'504'})
   }
   return reply(p.p_name==='Synthetic unconfirmed layout'?{...header(data),revision:0}:header(data))
  }
  if(name==='upt_register_layout_library_pick_default'){
   station.forEach(x=>{x.isDefault=x.id===p.p_layout})
   writes.push(['default',p.p_station,found.name]);return reply(null)
  }
  return reply(null,{code:'unexpected'})
 }
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(39602,'127.0.0.1',resolve))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const desktop=await browser.newPage({viewport:{width:1280,height:850}})
 await evidence?.start(desktop)
 await desktop.goto(url)
 const grid=desktop.locator('[data-admin-register-grid]')
 const name=desktop.getByLabel('Naam van de indeling',{exact:true})
 const save=desktop.getByRole('button',{name:'Indeling opslaan',exact:true})
 await grid.waitFor()
 async function add(label,price,photo=false){
  await grid.getByRole('button',{name:'Tegel toevoegen',exact:true}).click()
  assert.equal(await desktop.getByRole('combobox',{name:'Voorraadartikel',exact:true}).count(),0)
  await desktop.getByLabel('Naam',{exact:true}).fill(label)
  await desktop.getByLabel(price.includes(',')?'Prijs (€)':'Prijs (bonnetjes)',{exact:true}).fill(price)
  if(photo){
   await desktop.getByLabel('Voorraadnaam voor later (optioneel)').fill('Cola')
   await desktop.getByLabel('Tegelkleur').fill('#cc3355')
   const png=await desktop.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32
    const g=canvas.getContext('2d');g.fillStyle='red';g.fillRect(0,0,32,32)
    return canvas.toDataURL('image/png').split(',')[1]
   })
   await desktop.getByLabel('Foto uploaden').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  }
  assert.equal(await save.isDisabled(),true)
  await desktop.getByRole('button',{name:'Tegel klaarzetten',exact:true}).click()
  await grid.getByRole('button',{name:label,exact:true}).waitFor()
 }
 await name.fill('Weekendbar')
 await add('Cola met foto','2',true)
 await add('Water','1')
 assert.deepEqual(writes,[])
 await save.click()
 await desktop.getByText('Indeling opgeslagen.',{exact:true}).waitFor()
 const hdr=stores.bar[0]
 assert.equal(hdr.tiles[0].stockName,'Cola')
 assert.equal(hdr.tiles[1].stockName,undefined)
 const cola=grid.getByRole('button',{name:'Cola met foto',exact:true})
 assert.equal(await cola.evaluate(b=>b.style.getPropertyValue('--product-accent')),'#cc3355')
 assert.equal(failedPhotoReads,1,'simulate an unavailable photo read after the save was confirmed')
 await cola.locator('img').waitFor({timeout:3000})
 assert.equal(await cola.locator('img').evaluate(i=>i.complete&&i.naturalWidth===32),true)
 await desktop.getByRole('button',{name:'Nieuwe indeling',exact:true}).click()
 await name.fill('Zomerbar')
 await save.click()
 await desktop.getByText('Indeling opgeslagen.',{exact:true}).waitFor()
 assert.equal(stores.bar.find(x=>x.name==='Zomerbar').tiles.length,0)
 await desktop.getByRole('combobox',{name:'Opgeslagen indeling'}).selectOption(hdr.id)
 await cola.waitFor()
 await desktop.getByRole('button',{name:'Instellen als standaard'}).click()
 await desktop.getByText('Standaardindeling ingesteld.',{exact:true}).waitFor()
 assert.equal(stores.bar.find(x=>x.name==='Weekendbar').isDefault,true)

 await desktop.getByRole('button',{name:'Merch',exact:true}).click()
 await grid.waitFor()
 await name.fill('Merch najaar')
 await add('Shirt','14,95')
 await save.click()
 await desktop.getByText('Indeling opgeslagen.',{exact:true}).waitFor()
 assert.equal(stores.merch[0].tiles[0].price,1495)
 assert.equal(stores.merch[0].isDefault,false)

 await evidence?.finish(desktop)
 const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1})
 await evidence?.start(mobile)
 await mobile.goto(url)
 const mobileGrid=mobile.locator('[data-admin-register-grid]')
 const first=mobileGrid.getByRole('button',{name:'Cola met foto',exact:true})
 await first.waitFor()
 const box=await first.boundingBox()
 const touch=await mobile.context().newCDPSession(mobile)
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)}]})
 await mobile.getByText('Kies waar deze tegel moet komen.').waitFor()
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 await mobileGrid.getByRole('button',{name:'Water',exact:true}).tap()
 await mobile.getByText('Tegels gerangschikt',{exact:true}).waitFor()
 assert.equal(stores.bar.find(x=>x.id===hdr.id).tiles[0].name,'Cola met foto')
 await mobile.getByRole('button',{name:'Indeling opslaan',exact:true}).tap()
 await mobile.getByText('Indeling opgeslagen.',{exact:true}).waitFor()
 await evidence?.finish(mobile)
 await evidence?.start(mobile)
 await mobile.reload()
 await first.waitFor()
 assert.deepEqual(await mobileGrid.locator('button[data-selected]').evaluateAll(nodes=>nodes.map(b=>b.getAttribute('aria-label'))),['Water','Cola met foto'])
 assert.equal(await mobile.getByRole('button',{name:'Afrekenen'}).count(),0)
 assert.deepEqual(writes,[['save','bar','Weekendbar',2],['save','bar','Zomerbar',0],['default','bar','Weekendbar'],['save','merch','Merch najaar',1],['save','bar','Weekendbar',2]])

 stores.bar.find(x=>x.id===hdr.id).revision++
 await mobile.getByLabel('Naam van de indeling',{exact:true}).fill('Mijn onbewaarde ontwerp')
 await mobile.getByRole('button',{name:'Indeling opslaan',exact:true}).tap()
 await mobile.getByRole('alert').getByText(/Iemand anders/).waitFor()
 assert.equal(await mobile.getByLabel('Naam van de indeling',{exact:true}).inputValue(),'Mijn onbewaarde ontwerp')
 assert.equal(stores.bar.find(x=>x.id===hdr.id).name,'Weekendbar')
 await evidence?.finish(mobile)

 // Removing a tile changes the local preview first, and only the explicit
 // layout save persists the removal. Cancellation leaves the stored tile.
 await evidence?.start(desktop)
 const shirt=grid.getByRole('button',{name:'Shirt',exact:true})
 const openRemoval=async()=>{
  await shirt.click()
  await desktop.getByRole('button',{name:'Uit de kassa halen',exact:true}).click()
  return desktop.getByRole('group',{name:'Verwijderen uit de kassa bevestigen'})
 }
 const beforeRemoval=writes.length
 let removal=await openRemoval()
 await removal.getByRole('button',{name:'Annuleren',exact:true}).click()
 assert.equal(await shirt.count(),1)
 assert.equal(writes.length,beforeRemoval)
 removal=await openRemoval()
 await removal.getByRole('button',{name:'Verwijderen uit de kassa bevestigen',exact:true}).click()
 await shirt.waitFor({state:'detached'})
 assert.equal(stores.merch[0].tiles.length,1)
 assert.equal(writes.length,beforeRemoval)
 await save.click()
 await desktop.getByText('Indeling opgeslagen.',{exact:true}).waitFor()
 assert.equal(stores.merch[0].tiles.length,0)
 assert.equal(stores.bar.find(x=>x.id===hdr.id).tiles.length,2)
 assert.equal(writes.length,beforeRemoval+1)
 await evidence?.finish(desktop)

 // The former duplicate "Bar" heading became "Cash" under the Main English translation.
 for(const [locale,drinks,addTile] of [
  ['nl','Drank','Tegel toevoegen'],['en','Drinks','Add tile'],
  ['fr','Boissons','Ajouter une tuile'],['de','Getränke','Kachel hinzufügen'],
 ]){
  await mobile.goto(url+'?locale='+locale)
  await mobile.locator('[data-admin-register-grid]').waitFor()
  assert.equal(await mobile.locator('h3').count(),0,locale)
  assert.equal(await mobile.getByText('Cash',{exact:true}).count(),0,locale)
  assert.equal(await mobile.getByText('Bar',{exact:true}).count(),0,locale)
  await mobile.getByRole('button',{name:drinks,exact:true}).waitFor()
  const addControl=mobile.getByRole('button',{name:addTile,exact:true})
  await addControl.tap()
  await mobile.locator('legend').waitFor()
  assert.equal(await mobile.locator('legend').textContent(),drinks,locale)
 }
 for(const [locale,fieldLabel,saveLabel,reloadLabel,unknown,saved] of [
  ['nl','Naam van de indeling','Indeling opslaan','Opnieuw laden','Opslag niet bevestigd. Controleer de opgeslagen versie voordat je opnieuw opslaat.','Indeling opgeslagen.'],
  ['en','Layout name','Save layout','Reload','Save not confirmed. Check the saved version before saving again.','Layout saved.'],
  ['fr','Nom du modèle','Enregistrer le modèle','Recharger','Enregistrement non confirmé. Vérifiez la version enregistrée avant de réessayer.','Modèle enregistré.'],
  ['de','Name der Vorlage','Vorlage speichern','Neu laden','Speichern nicht bestätigt. Prüfe die gespeicherte Version, bevor du erneut speicherst.','Vorlage gespeichert.'],
 ]){
  for(const isMobile of [false,true])for(const layoutName of ['Synthetic unconfirmed layout','Synthetic lost response']){
   stores.bar.length=0
   const page=await browser.newPage({viewport:{width:isMobile?390:1280,height:850},isMobile,hasTouch:isMobile})
   const name=page.getByLabel(fieldLabel,{exact:true})
   const save=page.getByRole('button',{name:saveLabel,exact:true})
   const click=button=>isMobile?button.tap():button.click()
   await evidence?.start(page)
   await page.goto(url+'?locale='+locale)
   await name.waitFor()
   const before=saveAttempts.length
   await name.fill(layoutName)
   await click(save)
   const notice=page.getByRole('alert')
   await notice.waitFor({timeout:4000})
   assert.ok((await notice.textContent()).startsWith(unknown))
   assert.equal(await page.getByText(saved,{exact:true}).count(),0)
   assert.equal(await name.inputValue(),layoutName)
   assert.equal(await save.isDisabled(),true)
   assert.equal(await page.getByRole('combobox').isDisabled(),true,'a fresh library read must precede switching drafts')
   await name.fill('Keep this local draft')
   assert.equal(await save.isDisabled(),true,'changing the draft cannot reopen a write after an unconfirmed save')
   assert.equal(saveAttempts.length,before+1)
   page.once('dialog',dialog=>dialog.accept())
   await click(page.getByRole('button',{name:reloadLabel,exact:true}))
   await name.waitFor()
   assert.equal(await name.inputValue(),layoutName,'reload reads the persisted version')
   assert.equal(await save.isDisabled(),true)
   assert.equal(await page.getByRole('alert').count(),0)
   assert.equal(saveAttempts.length,before+1,'recovery does not send a second save')
   await evidence?.finish(page)
   await page.close()
  }
 }
 // Promoting a layout must not re-label old tiles with someone else's newer revision.
 for(const [locale,fieldLabel,saveLabel,pickLabel,reloadLabel,conflict] of [
  ['nl','Naam van de indeling','Indeling opslaan','Instellen als standaard','Opnieuw laden','Iemand anders heeft de indeling gewijzigd.'],
  ['en','Layout name','Save layout','Set as default','Reload','Someone else changed the layout.'],
  ['fr','Nom du modèle','Enregistrer le modèle','Définir par défaut','Recharger','Une autre personne a modifié le modèle.'],
  ['de','Name der Vorlage','Vorlage speichern','Als Standard festlegen','Neu laden','Jemand hat die Vorlage geändert.'],
 ]){
  for(const isMobile of [false,true]){
   const fixture={id:'stale-layout',name:'Original fixture',station:'bar',isDefault:false,revision:1,tiles:[]}
   stores.bar.splice(0,stores.bar.length,fixture)
   const page=await browser.newPage({viewport:{width:isMobile?390:1280,height:850},isMobile,hasTouch:isMobile})
   const name=page.getByLabel(fieldLabel,{exact:true})
   const pick=page.getByRole('button',{name:pickLabel,exact:true})
   const save=page.getByRole('button',{name:saveLabel,exact:true})
   const click=button=>isMobile?button.tap():button.click()
   await evidence?.start(page)
   await page.goto(url+'?locale='+locale)
   await name.waitFor()
   assert.equal(await name.inputValue(),'Original fixture')
   const attempts=saveAttempts.length
   fixture.revision=2
   fixture.name='Newer fixture'
   fixture.tiles=[{id:'revision-two-tile',name:'Newer tile',menu:'softs',price:1,description:'',color:null}]
   await click(pick)
   const alert=page.getByRole('alert').filter({hasText:conflict})
   await alert.waitFor({timeout:4000})
   assert.equal(fixture.isDefault,true)
   assert.equal(await pick.isDisabled(),true)
   await name.fill('Edited stale fixture')
   assert.equal(await save.isDisabled(),true)
   assert.equal(saveAttempts.length,attempts)
   page.once('dialog',dialog=>dialog.accept())
   await click(alert.getByRole('button',{name:reloadLabel,exact:true}))
   await page.getByRole('button',{name:'Newer tile',exact:true}).waitFor()
   assert.equal(await name.inputValue(),'Newer fixture')
   assert.equal(saveAttempts.length,attempts)
   await evidence?.finish(page)
   await page.close()
  }
 }
 // A stalled read must not leave the editor stuck on its loader or disable the
 // previous draft permanently. Stall a real browser request without touching any provider.
 for(const [locale,fieldLabel,selection,reloadLabel,failed,saveLabel,retryLabel] of [
  ['nl','Naam van de indeling','Opgeslagen indeling','Opnieuw laden','Kon de indeling niet laden.','Indeling opslaan','Indeling opnieuw laden'],
  ['en','Layout name','Saved layout','Reload','Could not load the layout.','Save layout','Retry loading layout'],
  ['fr','Nom du modèle','Modèle enregistré','Recharger','Impossible de charger le modèle.','Enregistrer le modèle','Réessayer de charger le modèle'],
  ['de','Name der Vorlage','Gespeicherte Vorlage','Neu laden','Vorlage konnte nicht geladen werden.','Vorlage speichern','Vorlage erneut laden'],
 ]){
  for(const isMobile of [false,true]){
   stores.bar.splice(0,stores.bar.length,
    {id:'first-layout',name:'First fixture',station:'bar',isDefault:true,revision:1,tiles:[]},
    {id:'second-layout',name:'Second fixture',station:'bar',isDefault:false,revision:1,tiles:[{id:'tile-water',name:'Fixture water',menu:'softs',price:1,description:'',color:null,photo:'/9j/2Q=='}]})
   const page=await browser.newPage({viewport:{width:isMobile?390:1280,height:850},isMobile,hasTouch:isMobile})
   const field=page.getByLabel(fieldLabel,{exact:true})
   const chooser=page.getByRole('combobox',{name:selection,exact:true})
   const writesBefore=writes.length
   await evidence?.start(page)
   await page.clock.install()
   const listPattern='**/rpc/upt_register_layout_library_list'
   await page.route(listPattern,()=>{})
   const listStarts=page.waitForRequest(listPattern)
   await page.goto(url+'?locale='+locale)
   await listStarts
   await page.clock.fastForward(8000)
   const alert=page.getByRole('alert')
   await alert.waitFor({timeout:2000})
   assert.ok((await alert.textContent()).startsWith(failed))
   await page.unroute(listPattern)
   const reload=page.getByRole('button',{name:reloadLabel,exact:true})
   await page.route(listPattern,route=>route.fulfill({json:{data:[{id:'first-layout',name:'First fixture',revision:null,isDefault:true}],error:null}}))
   const badLibrary=page.waitForResponse(listPattern)
   await (isMobile?reload.tap():reload.click())
   await badLibrary
   await alert.waitFor()
   assert.ok((await alert.textContent()).startsWith(failed))
   assert.equal(await field.count(),0,'malformed rows must not create an editable layout')
   assert.equal(writes.length,writesBefore)
   await page.unroute(listPattern)
   await (isMobile?reload.tap():reload.click())
   await field.waitFor()
   assert.equal(await field.inputValue(),'First fixture')
   await field.fill('Unsaved fixture')
   page.once('dialog',dialog=>dialog.accept())
   const readPattern='**/rpc/upt_register_layout_library_load'
   await page.route(readPattern,()=>{})
   const readStarts=page.waitForRequest(readPattern)
   await chooser.selectOption('second-layout')
   await readStarts
   await page.clock.fastForward(8000)
   await alert.waitFor({timeout:2000})
   assert.ok((await alert.textContent()).startsWith(failed))
   assert.equal(await field.inputValue(),'Unsaved fixture')
   assert.equal(await chooser.isEnabled(),true)
   await page.unroute(readPattern)
   const retry=page.getByRole('button',{name:retryLabel,exact:true})
   await retry.waitFor({timeout:2000})
   page.once('dialog',dialog=>dialog.dismiss())
   await (isMobile?retry.tap():retry.click())
   assert.equal(await field.inputValue(),'Unsaved fixture')
   assert.equal(await chooser.inputValue(),'first-layout')
   page.once('dialog',dialog=>dialog.accept())
   const photoPattern='**/rpc/upt_register_layout_library_photos'
   await page.route(photoPattern,()=>{})
   const requestedPhoto=page.waitForRequest(photoPattern)
   await (isMobile?retry.tap():retry.click())
   await requestedPhoto
   await page.clock.fastForward(8000)
   await page.waitForFunction(label=>Array.from(document.querySelectorAll('input')).some(input=>input.value===label),'Second fixture',{timeout:2000})
   await page.getByRole('button',{name:'Fixture water',exact:true}).waitFor()
   await page.unroute(photoPattern)
   assert.equal(await page.getByRole('alert').count(),0)
   assert.equal(writes.length,writesBefore)

   // The server can finish while the browser never receives its reply.
   const save=page.getByRole('button',{name:saveLabel,exact:true})
   const writePattern='**/rpc/upt_register_layout_library_save'
   let acknowledgeServer
   const committed=new Promise(resolve=>{acknowledgeServer=resolve})
   await page.route(writePattern,async route=>{
    const response=await route.fetch()
    assert.equal(response.status(),200)
    await response.dispose()
    acknowledgeServer()
    // Intentionally keep the intercepted response pending until browser abort.
   })
   await field.fill('Fixture stored without a reply')
   await (isMobile?save.tap():save.click())
   await committed
   await page.clock.fastForward(16000)
   await alert.waitFor({timeout:2000})
   await reload.waitFor()
   assert.equal(await save.isDisabled(),true)
   assert.equal(await field.inputValue(),'Fixture stored without a reply')
   assert.equal(stores.bar.find(x=>x.id==='second-layout').name,'Fixture stored without a reply')
   assert.equal(writes.length,writesBefore+1)
   await evidence?.finish(page)
   await page.close()
  }
 }
 console.log('PASS stalled template reads and committed-but-unacknowledged writes recover in four languages on desktop and mobile.')
 evidence?.write()
 console.log('PASS unconfirmed layout revision preserves draft and requires read-only verification in four languages on desktop and mobile.')
 console.log('Named register layout browser: no event or stock, explicit save, two named layouts, default, separate stations, JPEG/color, touch reorder, reload, stale draft retained.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
