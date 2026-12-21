import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {voucherHandout} from '../lib/venue/voucher-handout.ts'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4ryQIRAwQCgAlPgTJW9ynigAAAABJRU5ErkJggg==','base64')
const photo = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Cpath fill="%2356cfff" d="M25 25h50l-10 55H35z"/%3E%3C/svg%3E'
const output = await build({stdin:{sourcefile:'paper-bar-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
import {createRoot} from 'react-dom/client'
import {PaperBarRegister,MerchTileRegister} from './components/crew/paper-bar-register'
import {StaffBarCheckout} from './components/crew/staff-bar-checkout'
import {RegisterCatalogEditor} from './components/administration/register-catalog-editor'
import {RegisterPractice} from './tests/fixtures/register-practice'
import {prepareRegisterCheckout} from './lib/venue/register-checkout-intent'
import {useState} from 'react'
const catalog=[
 {id:'cup',name:'Cup',menu:'softs',vouchers:1,available:4,imageSrc:${JSON.stringify(photo)}},
 {id:'cola',name:'Cola',menu:'softs',vouchers:2,available:3},
 {id:'water',name:'Water',menu:'softs',vouchers:1,available:0},
 {id:'gin',name:'Gin',menu:'strongs',vouchers:3,available:1},
 {id:'fries',name:'Frieten',menu:'food',vouchers:2,available:4},
]
window.orders=[]
const query=new URLSearchParams(location.search)
function Catalog(){
 const [tiles,setTiles]=useState([])
 return <RegisterCatalogEditor locale="nl" tiles={tiles} inventory={[{id:'one',name:'Zwart shirt'}]}
 saveTile={async (id,input,photo)=>{
  window.orders.push({id,input,photo:photo?.name??null})
  const tile={...input,id:id??'tile-one'}
  setTiles(id?tiles.map(item=>item.id===id?tile:item):[...tiles,tile])
  return true
 }} archiveTile={async id=>{setTiles(tiles.filter(tile=>tile.id!==id));return true}}/>
}
function HalfPieces(){
 const [allowHalf,setAllowHalf]=useState(true)
 return <><button type="button" onClick={()=>setAllowHalf(false)}>Fixture: whole vouchers only</button>
 <PaperBarRegister locale={query.get('locale')||'nl'}
 voucherPolicy={{vouchersPerStrip:5,allowHalf}} receivedShift={5}
 products={[{id:'sample',name:'Sample',menu:'softs',vouchers:2,available:4}]}
 recordOrder={async order=>{
  window.orders.push(order)
  const id='00000000-0000-4000-8000-000000000001'
  window.barIntent=prepareRegisterCheckout({station:'bar',eventId:id,workplaceId:id,workSessionId:id},id,
   {station:'bar',receivedHalfUnits:order.collected*2,receivedHalfPieces:order.receivedHalfPieces,
    tiles:order.lines.map(line=>({tileId:id,quantity:line.quantity,unitVouchers:line.price}))})
  return true
 }}/></>
}
const root=createRoot(document.querySelector('#root'))
if(query.get('screen')==='practice')root.render(<RegisterPractice locale={query.get('locale')||'nl'} backLabel="God Mode"/>)
else if(query.get('screen')==='half')root.render(<PaperBarRegister locale="nl" voucherPolicy={{vouchersPerStrip:5,allowHalf:true}}
 receivedShift={5} products={[{id:'sample',name:'Voorbeeld',menu:'softs',vouchers:7.5,available:4}]}
 recordOrder={async order=>{window.orders.push(order);return true}}/>)
else if(query.get('screen')==='pieces')root.render(<HalfPieces/>)
else if(query.get('screen')==='signed-keyboard')root.render(<PaperBarRegister locale={query.get('locale')||'nl'}
 voucherPolicy={{vouchersPerStrip:5,allowHalf:true}}
 products={[{id:'sample',name:'Sample',menu:'softs',vouchers:2,available:4}]}
 checkVouchers={()=>new Promise(resolve=>{window.completeCheck=()=>resolve('matching')})}
 recordOrder={async order=>{window.orders.push(order);return true}}/>)
else if(query.get('screen')==='staff-merch-keyboard'){
 window.merchPrechecks=[]
 root.render(<><button type="button">Fixture control</button><MerchTileRegister cashOnly locale={query.get('locale')||'nl'}
  products={[{id:'shirt',name:'Fixture shirt',menu:'t-shirts',priceCents:1238,available:4}]}
  checkCash={lines=>new Promise(resolve=>{
   window.merchPrechecks.push(lines)
   window.finishCashPrecheck=result=>resolve(result)
  })}
  recordOrder={async order=>{window.orders.push(order);return true}}/></>)
}
else if(query.get('screen')==='staff-bar'){
 const fixtureId=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
 const scope={station:'bar',eventId:fixtureId(1),workplaceId:fixtureId(2),workSessionId:fixtureId(3)}
 const tile={id:fixtureId(4),name:'Fixture cola',color:null,menu:'softs',price:1,available:4}
 let saved
 root.render(<><button type="button">Fixture control</button><StaffBarCheckout actorId={fixtureId(5)} scope={scope} locale={query.get('locale')||'nl'}
  loadCatalogue={async()=>({...scope,tariff:{vouchersPerStrip:5,allowHalf:false},tiles:[tile]})}
  transport={{
   checkout:async intent=>{window.orders.push(intent);return new Promise(resolve=>{window.finishReceipt=()=>{
    saved={...scope,requestId:intent.requestId,receiptId:fixtureId(6),redeemedHalfUnits:2,receivedHalfPieces:0,
     lines:[{tileId:tile.id,label:tile.name,quantity:1,unitHalfUnits:2}]};
    resolve({status:'found',receipt:saved})
   }})},
   receipt:async()=>saved?{status:'found',receipt:saved}:{status:'absent'},
  }}/></>)
}
else if(query.get('screen')==='admin')root.render(<Catalog/>)
else if(query.get('screen')==='merch')root.render(<MerchTileRegister locale={query.get('locale')||'nl'} products={[
 {id:'shirt',name:'Shirt',menu:'t-shirts',priceCents:1238,available:4},
 {id:'hoodie',name:'Hoodie',menu:'hoodies',priceCents:2495,available:2},
 {id:'cap',name:'Cap',menu:'accessories',priceCents:1000,available:2},
]} recordOrder={async order=>{window.orders.push(order);return true}}/>)
else root.render(<PaperBarRegister products={catalog} locale={new URLSearchParams(location.search).get('locale')||'nl'} recordOrder={async order=>{
 window.orders.push(order)
 await new Promise(resolve=>setTimeout(resolve,300))
 return window.orders.length>1
}} />)
`},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js'})
if(process.env.PAPER_REGISTER_BUILD_ONLY==='1'){console.log('Bar, merch and catalogue editor fixture bundled.');process.exit(0)}
const assets=new Map(output.outputFiles.map(file=>[file.path.endsWith('.css')?'/fixture.css':'/fixture.js',file.contents]))
const server=createServer((req,res)=>{
 if(assets.has(req.url)){
  res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript')
  res.end(assets.get(req.url))
 } else {
  res.setHeader('content-type','text/html')
  res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Barkassa test</title><link rel="stylesheet" href="/fixture.css"><style>body{background:#08090b;margin:0;font:16px system-ui}#root{max-width:48rem;margin:auto}</style><div id="root"></div><script src="/fixture.js"></script>')
 }
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url=`http://127.0.0.1:${server.address().port}`
let browser
try {
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 if(process.env.PAPER_REGISTER_MERCH_KEYBOARD_ONLY==='1'){
  const copy={
   nl:['Cash','Bevestig ontvangen cash','Afgerekend'],
   en:['Cash','Confirm cash received','Order recorded'],
   fr:['Espèces','Confirmer les espèces reçues','Commande encaissée'],
   de:['Bar','Bargeldempfang bestätigen','Abgerechnet'],
  }
  for(const [locale,[cashLabel,confirmLabel,recorded]] of Object.entries(copy))for(const mobile of [false,true]){
   const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:850}})
   try{
    await page.goto(url+'?screen=staff-merch-keyboard&locale='+locale)
    const button=name=>page.getByRole('button',{name,exact:true})
    const product=page.getByRole('button',{name:/Fixture shirt/})
    await (mobile?product.tap():product.click())
    const cash=button(cashLabel),confirm=button(confirmLabel)
    assert.equal(await confirm.isDisabled(),true)
    const start=async (count,hold=false)=>{
     await cash.focus()
     if(hold)await page.keyboard.down('Enter')
     else await page.keyboard.press('Enter')
     await page.waitForFunction(count=>window.merchPrechecks.length===count,count)
     assert.equal(await confirm.isDisabled(),true)
     assert.equal(await product.isDisabled(),true)
    }
    const finish=outcome=>page.evaluate(outcome=>window.finishCashPrecheck(outcome),outcome)
    await start(1)
    await finish('unavailable')
    await page.locator('[data-staff-merch-tender-status="unavailable"]').waitFor()
    await page.waitForFunction(label=>document.activeElement?.textContent===label,cashLabel,{timeout:1300})
    assert.equal(await page.evaluate(()=>window.orders.length),0)
    await start(2)
    await finish('changed')
    await page.locator('[data-staff-merch-tender-status="changed"]').waitFor()
    await page.waitForFunction(()=>document.activeElement?.getAttribute('data-menu')==='t-shirts',undefined,{timeout:1300})
    assert.equal(await cash.count(),0)
    await (mobile?product.tap():product.click())
    await start(3,true)
    await finish('matching')
    await page.waitForFunction(label=>document.activeElement?.textContent===label,confirmLabel,{timeout:1300})
    assert.equal(await confirm.isDisabled(),false)
    assert.equal(await page.evaluate(()=>window.orders.length),0)
    await page.keyboard.down('Enter')
    assert.equal(await page.evaluate(()=>window.orders.length),0,'holding the precheck key cannot confirm physical cash')
    await page.keyboard.up('Enter')
    await page.keyboard.press('Enter')
    await page.getByRole('heading',{name:recorded,exact:true}).waitFor()
    assert.deepEqual(await page.evaluate(()=>window.orders),[{
     tender:'cash',totalCents:1240,lines:[{productId:'shirt',quantity:1,price:1238}],
    }])
    await page.goto(url+'?screen=staff-merch-keyboard&locale='+locale)
    await product.click()
    await start(1)
    await button('Fixture control').focus()
    await finish('matching')
    await page.waitForFunction(label=>[...document.querySelectorAll('button')].some(b=>b.textContent===label&&!b.disabled),confirmLabel)
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Fixture control','async readiness never takes focus after the operator has moved on')
    assert.deepEqual(await page.evaluate(()=>window.merchPrechecks),[[{productId:'shirt',quantity:1,price:1238}]])
    console.log('PASS signed Merch keyboard recovery and rounded cash confirmation',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }else{
 const desktop=await browser.newPage({viewport:{width:1280,height:850}})
 const localeHalf={
  nl:['1 halve bon ontvangen','1 bonnetje ontvangen','Ontvangen wissen','Afrekenen','Volgende'],
  en:['Receive 1 half voucher','Receive 1 voucher','Clear received','Checkout','Next'],
  fr:['Recevoir 1 demi-ticket','Recevoir 1 ticket','Effacer le montant reçu','Encaisser','Suivant'],
  de:['1 halben Bon annehmen','1 Bon annehmen','Erhaltenen Betrag zurücksetzen','Abrechnen','Weiter'],
 }
 for(const [locale,[half,whole,erase,finish,next]] of Object.entries(localeHalf))for(const mobileMode of [false,true]){
  const context=await browser.newContext({viewport:{width:mobileMode?390:1280,height:844},isMobile:mobileMode,hasTouch:mobileMode})
  try{
   const page=await context.newPage()
   const button=name=>page.getByRole('button',{name,exact:true})
   const activate=target=>mobileMode?target.tap():target.click()
   await page.goto(url+'?screen=pieces&locale='+locale)
   const sample=page.getByRole('button',{name:/^Sample,/})
   await activate(sample)
   // One invalid count is cleared, then pay the two-bon total using two
   // physical half pieces plus one whole bon.
   await activate(button(half))
   await activate(button(erase))
   await activate(button(half))
   assert.equal(await button(finish).isDisabled(),true)
   await activate(button(half))
   await activate(button(whole))
   assert.equal(await page.locator('[data-bar-half-pieces]').textContent(),'2')
   await activate(button(finish))
   await button(next).waitFor()
   const [order]=await page.evaluate(()=>window.orders)
   assert.equal(order.collected,2)
   assert.equal(order.receivedHalfPieces,2,'two physical halves must not silently become one whole voucher')
   assert.deepEqual(await page.evaluate(()=>[window.barIntent?.receivedHalfUnits,window.barIntent?.receivedHalfPieces,window.barIntent?.tiles[0].unitVouchers]),[4,2,2])
   assert.equal(await page.locator('[data-bar-receipt-half-pieces]').textContent(),'2')
   await activate(button(next))
   await activate(sample)
   await activate(button(whole))
   await activate(button(whole))
   await activate(button(finish))
   await button(next).waitFor()
   assert.deepEqual((await page.evaluate(()=>window.orders)).map(x=>[x.collected,x.receivedHalfPieces]),[[2,2],[2,0]])
   await activate(button(next))
   await activate(sample)
   await activate(button(half))
   await activate(button(half))
   await activate(button(whole))
   assert.equal(await button(finish).isEnabled(),true)
   await activate(button('Fixture: whole vouchers only'))
   assert.equal(await button(finish).isDisabled(),true,'a refreshed policy cannot accept previously counted halves')
   await activate(button(erase))
   await activate(button(whole))
   await activate(button(whole))
   await activate(button(finish))
   await button(next).waitFor()
   assert.deepEqual((await page.evaluate(()=>window.orders)).map(x=>[x.collected,x.receivedHalfPieces]),[[2,2],[2,0],[2,0]])
   console.log('PASS isolated bar tender composition and reset',locale,mobileMode?'mobile':'desktop')
  }finally{await context.close()}
 }
 const voucherCheckLabels={nl:'Controleer vóór ontvangst',en:'Check before accepting',fr:'Vérifier avant de recevoir',de:'Vor Annahme prüfen'}
 for(const [locale,check] of Object.entries(voucherCheckLabels)){
  const [,whole,,finish,next]=localeHalf[locale]
  await desktop.goto(url+'?screen=signed-keyboard&locale='+locale)
  const button=name=>desktop.getByRole('button',{name,exact:true})
  const sample=desktop.getByRole('button',{name:/^Sample,/})
  await sample.press('Enter')
  assert.equal(await button(whole).isDisabled(),true)
  await button(check).press('Enter')
  await desktop.waitForFunction(()=>typeof window.completeCheck==='function')
  await desktop.evaluate(()=>window.completeCheck())
  await button(whole).and(desktop.locator('button:not([disabled])')).waitFor()
  assert.equal(await button(whole).evaluate(b=>b===document.activeElement),true,
   locale+': precheck must hand keyboard focus to the first voucher count')
  await desktop.keyboard.press('Enter')
  await desktop.keyboard.press('Enter')
  assert.equal(await button(finish).isEnabled(),true)
  await button(finish).press('Enter')
  await button(next).waitFor()
  assert.deepEqual((await desktop.evaluate(()=>window.orders)).map(o=>o.collected),[2])
  await button(next).press('Enter')
  assert.equal(await desktop.getByRole('button',{name:'Softs',exact:true}).evaluate(b=>b===document.activeElement),true)
  await desktop.goto(url+'?screen=signed-keyboard&locale='+locale)
  await sample.press('Enter')
  await button(check).press('Enter')
  await desktop.waitForFunction(()=>typeof window.completeCheck==='function')
  const menu=button('Softs')
  await menu.focus()
  await desktop.evaluate(()=>window.completeCheck())
  await button(whole).and(desktop.locator('button:not([disabled])')).waitFor()
  assert.equal(await menu.evaluate(b=>b===document.activeElement),true,
   locale+': precheck must not steal focus after the operator moves it')
  assert.equal(await desktop.evaluate(()=>window.orders.length),0)
  console.log('PASS signed bar keyboard precheck, count, receipt and next',locale)
 }
 const staffLabels={
  nl:['Kassa Drank','Ontvangst geboekt','Volgende bestelling'],
  en:['Drinks register','Checkout recorded','Next order'],
  fr:['Caisse boissons','Encaissement enregistré','Commande suivante'],
  de:['Getränkekasse','Buchung erfasst','Nächste Bestellung'],
 }
 for(const [locale,[title,recorded,next]] of Object.entries(staffLabels)){
  const [,whole,,finish]=localeHalf[locale]
  for(const moved of [false,true]){
   await desktop.goto(url+'?screen=staff-bar&locale='+locale)
   const button=name=>desktop.getByRole('button',{name,exact:true})
   const tile=desktop.getByRole('button',{name:/^Fixture cola,/})
   await tile.press('Enter')
   await button(voucherCheckLabels[locale]).press('Enter')
   await desktop.waitForFunction(label=>document.activeElement?.getAttribute('aria-label')===label,whole)
   await desktop.keyboard.press('Enter')
   await button(finish).press('Enter')
   await desktop.waitForFunction(()=>typeof window.finishReceipt==='function')
   if(moved)await button('Fixture control').focus()
   await desktop.evaluate(()=>window.finishReceipt())
   await desktop.locator('[data-staff-bar-receipt]').waitFor()
   const target=moved?button('Fixture control'):desktop.getByText(recorded,{exact:true})
   assert.equal(await target.evaluate(node=>node===document.activeElement),true,
    locale+': committed receipt should take focus only if the checkout still owns it')
   assert.equal(await desktop.evaluate(()=>window.orders.length),1)
   await button(next).press('Enter')
   await tile.waitFor()
   const heading=desktop.getByRole('heading',{name:title,exact:true})
   assert.equal(await heading.evaluate(node=>node===document.activeElement),true,
    locale+': keyboard focus should return to the register on the next order')
   assert.equal(await desktop.evaluate(()=>window.orders.length),1)
  }
  console.log('PASS staffed bar receipt and next-order keyboard focus',locale)
 }
 await desktop.goto(url)
 const cup=desktop.getByRole('button',{name:/^Cup/})
 const cola=desktop.getByRole('button',{name:/^Cola/})
 await cup.click(); await cola.click(); await cola.click()
 assert.equal(await desktop.locator('[data-bar-due]').textContent(),'5 bonnetjes')
 assert.equal(await cup.locator('img').evaluate(img=>img.complete&&img.naturalWidth>0),true)
 await cola.hover();await desktop.mouse.down();await desktop.waitForTimeout(500);await desktop.mouse.up()
 assert.equal(await desktop.locator('[data-bar-due]').textContent(),'3 bonnetjes')
 await cup.press('-')
 assert.equal(await desktop.locator('[data-bar-due]').textContent(),'2 bonnetjes')
 assert.equal(await desktop.getByRole('button',{name:/^Water/}).isDisabled(),true)
 await desktop.getByRole('button',{name:'Strongs'}).click()
 await desktop.getByRole('button',{name:/^Gin/}).click()
 await desktop.getByRole('button',{name:/^Gin/}).click()
 await desktop.getByRole('button',{name:'Food'}).click()
 await desktop.getByRole('button',{name:/^Frieten/}).click()
 const checkout=desktop.getByRole('button',{name:'Afrekenen'})
 assert.equal(await desktop.locator('[data-bar-due]').textContent(),'7 bonnetjes')
 assert.equal(await checkout.isDisabled(),true)
 for(let i=0;i<7;i++)await desktop.getByRole('button',{name:'1 bonnetje ontvangen',exact:true}).click()
 assert.equal(await desktop.locator('[data-bar-collected]').textContent(),'7 bonnetjes')
 await checkout.evaluate(b=>{b.click();b.click()})
 await desktop.getByRole('alert').waitFor()
 assert.equal(await desktop.evaluate(()=>window.orders.length),1)
 assert.equal(await desktop.locator('[data-bar-due]').textContent(),'7 bonnetjes')
 await checkout.click()
 const receipt=desktop.getByRole('heading',{name:'Afgerekend'})
 await receipt.waitFor()
 assert.equal(await desktop.getByRole('listitem').count(),3)
 assert.deepEqual(await desktop.getByRole('listitem').allTextContents(),['1× Cola','1× Gin','1× Frieten'])
 assert.equal(await desktop.locator('[data-bar-receipt-collected]').textContent(),'7 bonnetjes')
 assert.equal(await checkout.count(),0)
 await desktop.getByRole('button',{name:'Volgende'}).click()
 assert.equal(await desktop.locator('[data-bar-due]').textContent(),'0 bonnetjes')
 assert.equal(await desktop.getByRole('button',{name:'Softs'}).getAttribute('aria-pressed'),'true')
 assert.equal(await checkout.isDisabled(),true)
 assert.equal(await desktop.locator('[data-bar-collected]').textContent(),'0 bonnetjes')
 assert.deepEqual(await desktop.evaluate(()=>window.orders),Array(2).fill({collected:7,receivedHalfPieces:0,lines:[{productId:'cola',quantity:1,price:2},{productId:'gin',quantity:1,price:3},{productId:'fries',quantity:1,price:2}]}))
 const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1})
 await mobile.goto(url)
 const mobileCup=mobile.getByRole('button',{name:/^Cup/})
 await mobileCup.tap();await mobileCup.tap()
 const {x,y,width,height}=await mobileCup.boundingBox()
 const touch=await mobile.context().newCDPSession(mobile)
 const point={x:Math.round(x+width/2),y:Math.round(y+height/2)}
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
 await mobile.waitForTimeout(525)
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 assert.equal(await mobile.locator('[data-bar-due]').textContent(),'1 bonnetje')
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
 await touch.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]})
 assert.equal(await mobile.locator('[data-bar-due]').textContent(),'1 bonnetje')
 const tiles=await mobile.locator('button').filter({has:mobile.locator('span')}).evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().top))
 assert.equal(tiles.length,3); assert.ok(tiles.every(top=>top===tiles[0]))
 const bottomButton=await mobile.getByRole('button',{name:'Afrekenen'}).boundingBox()
 assert.ok(bottomButton.y+bottomButton.height>=820)
 if(process.env.PAPER_BAR_SCREENSHOT)await mobile.screenshot({path:process.env.PAPER_BAR_SCREENSHOT})
 await mobile.getByRole('button',{name:'Afbreken'}).tap()
 assert.equal(await mobile.locator('[data-bar-due]').textContent(),'0 bonnetjes')
 assert.equal(await mobile.evaluate(()=>window.orders.length),0)
 for(const [locale,label] of [['fr','Encaisser'],['en','Checkout'],['de','Abrechnen']]){
  await mobile.goto(url+'?locale='+locale)
  assert.equal(await mobile.getByRole('button',{name:label}).isDisabled(),true)
 }
 await desktop.goto(url+'?screen=merch')
 await desktop.getByRole('button',{name:/^Shirt/}).click()
 assert.equal(await desktop.getByRole('button',{name:'Afrekenen'}).isDisabled(),true)
 await desktop.getByRole('button',{name:'Hoodies'}).click()
 await desktop.getByRole('button',{name:/^Hoodie,/}).click()
 await desktop.getByRole('button',{name:'Accessoires'}).click()
 await desktop.getByRole('button',{name:/^Cap/}).click()
 await desktop.getByRole('button',{name:'Cash'}).click()
 assert.match(await desktop.locator('output').textContent(),/47,35/)
 await desktop.getByRole('button',{name:'PayPal-QR'}).click()
 assert.match(await desktop.locator('output').textContent(),/47,33/)
 await desktop.getByRole('button',{name:'Afrekenen'}).click()
 await desktop.getByRole('heading',{name:'Afgerekend'}).waitFor()
 const [merchOrder]=await desktop.evaluate(()=>window.orders)
 assert.equal(merchOrder.tender,'paypal_qr')
 assert.equal(merchOrder.totalCents,4733)
 assert.equal(merchOrder.lines.length,3)
 assert.equal('collected' in merchOrder,false)

 const merchCashLabels={
  nl:['Afrekenen','Afgerekend','Volgende','Totaal vóór afronding','Contant na afronding','nl-BE'],
  fr:['Encaisser','Commande encaissée','Suivant','Total avant arrondi','Espèces après arrondi','fr-BE'],
  en:['Checkout','Order recorded','Next','Total before rounding','Cash after rounding','en-IE'],
  de:['Abrechnen','Abgerechnet','Weiter','Gesamt vor Rundung','Barbetrag nach Rundung','de-BE'],
 }
 for(const [locale,[finish,recorded,next,original,rounded,currency]] of Object.entries(merchCashLabels))for(const mobileMode of [false,true]){
  const page=mobileMode?mobile:desktop
  const activate=target=>mobileMode?target.tap():target.click()
  const euro=cents=>new Intl.NumberFormat(currency,{style:'currency',currency:'EUR'}).format(cents/100)
  await page.goto(url+'?screen=merch&locale='+locale)
  await activate(page.getByRole('button',{name:/^Shirt,/}))
  await activate(page.getByRole('button',{name:'Cash',exact:true}))
  const cash=page.locator('[data-merch-matching-cash]')
  assert.equal(await cash.count(),1,'cash originally showed only the adjusted amount')
  assert.deepEqual(await cash.locator('dt').allTextContents(),[original,rounded])
  assert.equal(await cash.locator('[data-merch-unrounded]').textContent(),euro(1238))
  assert.equal(await cash.locator('[data-merch-rounded]').textContent(),euro(1240))
  await activate(page.getByRole('button',{name:'PayPal-QR',exact:true}))
  assert.equal(await cash.count(),0)
  assert.equal(await page.locator('output').textContent(),euro(1238),'do not round PayPal QR')
  await activate(page.getByRole('button',{name:'Cash',exact:true}))
  await activate(page.getByRole('button',{name:finish,exact:true}))
  await page.getByRole('heading',{name:recorded,exact:true}).waitFor()
  const slip=page.locator('[data-merch-receipt-cash]')
  assert.deepEqual(await slip.locator('dt').allTextContents(),[original,rounded])
  assert.equal(await slip.locator('[data-merch-unrounded]').textContent(),euro(1238))
  assert.equal(await slip.locator('[data-merch-rounded]').textContent(),euro(1240))
  assert.equal(await page.evaluate(()=>window.orders[0].totalCents),1240)
  await activate(page.getByRole('button',{name:next,exact:true}))
  await activate(page.getByRole('button',{name:/^Shirt,/}))
  await activate(page.getByRole('button',{name:/^Shirt,/}))
  await activate(page.getByRole('button',{name:'Cash',exact:true}))
  assert.equal(await cash.locator('[data-merch-unrounded]').textContent(),euro(2476))
  assert.equal(await cash.locator('[data-merch-rounded]').textContent(),euro(2475))
  assert.equal(await page.locator('[data-merch-receipt-cash]').count(),0)
  console.log('PASS isolated Merch cash before and after rounding, PayPal unchanged',locale,mobileMode?'mobile':'desktop')
 }

 await desktop.goto(url+'?screen=admin')
 await desktop.getByRole('button',{name:'Tegel toevoegen'}).last().click()
 await desktop.getByLabel('Naam').fill('Shirt')
 await desktop.getByLabel('Tekst').fill('Zwart')
 await desktop.getByLabel('Voorraadartikel').selectOption('one')
 await desktop.getByLabel('Prijs (€)').fill('12,38')
 await desktop.getByLabel('Foto uploaden').setInputFiles({name:'shirt.png',mimeType:'image/png',buffer:png})
 await desktop.getByRole('button',{name:'Opslaan'}).click()
 await desktop.getByRole('button',{name:'Bewerken'}).click()
 await desktop.getByLabel('Naam').fill('Zwart shirt')
 await desktop.getByRole('button',{name:'Opslaan'}).click()
 await desktop.getByText('Zwart shirt',{exact:true}).waitFor()
 await desktop.getByRole('button',{name:'Uit de kassa halen'}).click()
 await desktop.getByRole('button',{name:'Verwijderen uit de kassa bevestigen'}).click()
 await desktop.getByRole('button',{name:'Bewerken'}).waitFor({state:'detached'})
 assert.deepEqual((await desktop.evaluate(()=>window.orders)).map(order=>[order.id,order.input.name,order.input.priceCents,order.photo]),[
  [null,'Shirt',1238,'shirt.png'],['tile-one','Zwart shirt',1238,null],
 ])
 await mobile.goto(url+'?screen=practice')
 for(const station of ['Tokens','Drank','Merch'])assert.equal(await mobile.getByRole('button',{name:station,exact:true}).count(),0)
 assert.equal(await mobile.getByText('Dit is een oefenevenement.',{exact:false}).isVisible(),true)
 await mobile.getByRole('button',{name:'Oefenshift starten'}).tap()
 for(const station of ['Tokens','Drank','Merch'])assert.equal(await mobile.getByRole('button',{name:station,exact:true}).count(),1)
 await mobile.getByRole('button',{name:/20,00.*Aantal/}).tap()
 const tokenConfirm=mobile.getByRole('button',{name:'Oefenafrekening'})
 await tokenConfirm.tap()
 assert.equal(await mobile.locator('[data-token-practice-receipt]').isVisible(),true)
 assert.equal(await tokenConfirm.isDisabled(),true,'confirmed handout clears the basket without double-counting')
 assert.equal(await mobile.getByText('Bonnetjes uitgegeven: 10 · Bonnetjes ingenomen: 0',{exact:true}).isVisible(),true)
 await mobile.getByRole('button',{name:'Drank',exact:true}).tap()
 const cupCount=mobile.locator('[data-practice-cups]')
 const markCup=mobile.getByRole('button',{name:'Beker toevoegen'})
 const unmarkCup=mobile.getByRole('button',{name:'Beker wegnemen'})
 const practiceCola=mobile.getByRole('button',{name:/^Cola,/})
 assert.equal(await cupCount.textContent(),'0')
 assert.equal(await markCup.isDisabled(),true)
 for(let i=0;i<3;i++)await practiceCola.tap()
 assert.equal(await cupCount.textContent(),'0','drinks never add cups')
 for(let i=0;i<3;i++)await markCup.tap()
 assert.equal(await markCup.isDisabled(),true,'the cup control explains and disables its cap')
 assert.equal(await cupCount.textContent(),'3','one per eligible drink')
 await mobile.getByRole('button',{name:'Food',exact:true}).tap()
 await mobile.getByRole('button',{name:/^Food,/}).tap()
 assert.equal(await markCup.isDisabled(),true)
 assert.equal(await cupCount.textContent(),'3','food does not add eligibility')
 await mobile.getByRole('button',{name:'Softs',exact:true}).tap()
 await practiceCola.press('-')
 assert.equal(await cupCount.textContent(),'2','removing a drink corrects excess manually selected cups')
 await practiceCola.tap()
 assert.equal(await cupCount.textContent(),'2','adding the drink back does not restore a cup')
 await unmarkCup.tap()
 assert.equal(await cupCount.textContent(),'1')
 await mobile.getByRole('button',{name:'Afbreken'}).tap()
 assert.equal(await cupCount.textContent(),'0')

 await mobile.getByRole('button',{name:/^Cola,/}).tap()
 await mobile.getByRole('button',{name:/^Plat water,/}).tap()
 await markCup.tap()
 assert.equal(await mobile.locator('[data-bar-due]').textContent(),'3 bonnetjes')
 assert.equal(await mobile.locator('[data-bar-collected]').textContent(),'0 bonnetjes')
 assert.equal(await mobile.getByRole('button',{name:'Afrekenen'}).isDisabled(),true)
 for(let i=0;i<3;i++)await mobile.getByRole('button',{name:'1 bonnetje ontvangen',exact:true}).tap()
 await mobile.getByRole('button',{name:'Afrekenen'}).tap()
 await mobile.getByRole('heading',{name:'Afgerekend'}).waitFor()
 assert.equal(await mobile.locator('[data-bar-receipt-collected]').textContent(),'3 bonnetjes')
 assert.equal(await mobile.locator('[data-bar-shift-collected]').textContent(),'3 bonnetjes')
 assert.equal(await mobile.getByText('Beker: 1',{exact:true}).isVisible(),true)
 assert.equal(await mobile.getByText('Bonnetjes uitgegeven: 10 · Bonnetjes ingenomen: 3',{exact:true}).isVisible(),true)
 await mobile.getByRole('button',{name:'Volgende'}).tap()
 await mobile.getByRole('button',{name:'Merch',exact:true}).tap()
 await mobile.getByRole('button',{name:/^Up Till Dawn T-shirt,/}).tap()
 await mobile.getByRole('button',{name:'PayPal-QR'}).tap()
 await mobile.getByRole('button',{name:'Afrekenen'}).tap()
 await mobile.getByRole('heading',{name:'Afgerekend'}).waitFor()
 assert.equal(await mobile.getByText('Bonnetjes uitgegeven: 10 · Bonnetjes ingenomen: 3',{exact:true}).isVisible(),true)
 await mobile.getByRole('button',{name:'Oefenshift stoppen'}).tap()
 for(const station of ['Tokens','Drank','Merch'])assert.equal(await mobile.getByRole('button',{name:station,exact:true}).count(),0)
 // Verify the exact Administration controls in the practice event on touch.
 await mobile.getByRole('button',{name:'Tegel toevoegen',exact:true}).first().tap()
 await mobile.getByLabel('Naam').fill('Fanta')
 await mobile.getByLabel('Tekst').fill('Orange')
 await mobile.getByLabel('Voorraadartikel').selectOption('extra-stock-0')
 await mobile.getByLabel('Prijs (bonnetjes)').fill('2')
 await mobile.getByLabel('Tegelkleur').fill('#aa55ff')
 await mobile.getByLabel('Foto uploaden').setInputFiles({name:'fanta.png',mimeType:'image/png',buffer:png})
 await mobile.getByRole('button',{name:'Kassapreview · Drank',exact:true}).tap()
 const previewFanta=mobile.getByRole('button',{name:/^Fanta,/})
 await previewFanta.locator('img').waitFor()
 assert.equal(await previewFanta.locator('img').evaluate(img=>img.complete&&img.naturalWidth>0),true)
 assert.equal(await previewFanta.evaluate(btn=>getComputedStyle(btn).borderTopColor),'rgb(170, 85, 255)')
 await previewFanta.tap()
 assert.equal(await mobile.getByRole('button',{name:'Afrekenen'}).isDisabled(),true)
 await mobile.getByRole('button',{name:'Opslaan',exact:true}).tap()
 await mobile.getByRole('button',{name:'Een plaats omhoog, Fanta',exact:true}).tap()
 await mobile.getByRole('button',{name:'Een plaats omhoog, Fanta',exact:true}).tap()
 const firstBarTile=await mobile.getByRole('button',{name:/^(Cola|Fanta|Plat water),/}).first().getAttribute('aria-label')
 assert.match(firstBarTile,/^Fanta,/)
 assert.equal(await previewFanta.locator('img').evaluate(img=>img.naturalWidth>0),true)
 await mobile.getByRole('button',{name:'Oefenshift starten'}).tap()
 await mobile.getByRole('button',{name:'Drank',exact:true}).tap()
 assert.equal(await mobile.locator('[data-bar-shift-collected]').textContent(),'0 bonnetjes','the next shift starts at zero')
 assert.equal(await mobile.getByText('Bonnetjes uitgegeven: 10 · Bonnetjes ingenomen: 3',{exact:true}).isVisible(),true,'event totals are retained')
 const saved=mobile.getByRole('button',{name:/^Fanta,/})
 await saved.waitFor()
 assert.equal(await saved.evaluate(btn=>getComputedStyle(btn).borderTopColor),'rgb(170, 85, 255)')
 assert.match(await mobile.getByRole('button',{name:/^(Cola|Fanta|Plat water),/}).first().getAttribute('aria-label'),/^Fanta,/)


 await mobile.getByRole('button',{name:'Softs',exact:true}).tap()
 const practiceStripCola=mobile.getByRole('button',{name:/^Cola,/})
 await practiceStripCola.tap();await practiceStripCola.tap()
 await mobile.getByRole('button',{name:/^Plat water,/}).tap()
 assert.equal(await mobile.locator('[data-bar-due]').textContent(),'1 strip')
 await mobile.getByRole('button',{name:'1 strip ontvangen',exact:true}).tap()
 await mobile.getByRole('button',{name:'Afrekenen',exact:true}).tap()
 await mobile.getByRole('heading',{name:'Afgerekend'}).waitFor()
 assert.equal(await mobile.locator('[data-bar-shift-collected]').textContent(),'1 strip')
 assert.equal(await mobile.getByText('Bonnetjes uitgegeven: 10 · Bonnetjes ingenomen: 8',{exact:true}).isVisible(),true)

 await mobile.goto(url+'?screen=half')
 await mobile.getByRole('button',{name:/^Voorbeeld,/}).tap()
 const due=mobile.locator('[data-bar-due]'),received=mobile.locator('[data-bar-collected]')
 const shift=mobile.locator('[data-bar-shift-collected]')
 const pay=mobile.getByRole('button',{name:'Afrekenen',exact:true})
 assert.equal(await due.textContent(),'1 strip + 2 bonnetjes + 1 halve bon')
 assert.equal(await received.textContent(),'0 bonnetjes')
 assert.equal(await shift.textContent(),'1 strip')
 await mobile.getByRole('button',{name:'1 strip ontvangen',exact:true}).tap()
 await mobile.getByRole('button',{name:'1 bonnetje ontvangen',exact:true}).tap()
 await mobile.getByRole('button',{name:'1 bonnetje ontvangen',exact:true}).tap()
 assert.equal(await received.textContent(),'1 strip + 2 bonnetjes')
 assert.equal(await pay.isDisabled(),true)
 await mobile.getByRole('button',{name:'1 halve bon ontvangen',exact:true}).tap()
 assert.equal(await pay.isEnabled(),true)
 await pay.tap()
 assert.equal(await mobile.locator('[data-bar-receipt-collected]').textContent(),'1 strip + 2 bonnetjes + 1 halve bon')
 assert.deepEqual(await mobile.evaluate(()=>window.orders),[{collected:7.5,receivedHalfPieces:1,lines:[{productId:'sample',quantity:1,price:7.5}]}])
 const tokenLabels={
  nl:['Oefenshift starten','Oefenafrekening','Aantal','Voeg nog minstens','geheel aantal bonnetjes','1 strip'],
  en:['Start practice shift','Practice checkout','Quantity','Add at least','whole number of vouchers','1 strip'],
  fr:['Démarrer le service d’essai','Caisse de test','Quantité','Ajoutez au moins','nombre entier de tickets','1 bande'],
  de:['Testschicht starten','Testkasse','Menge','Füge noch mindestens','ganze Anzahl Bons','1 Streifen'],
 }
 for(const [locale,[start,confirm,quantity,needed,whole,strip]] of Object.entries(tokenLabels)){
  for(const [page,touch] of [[desktop,false],[mobile,true]]){
   const click=button=>touch?button.tap():button.click()
   await page.goto(url+'?screen=practice&locale='+locale)
   await click(page.getByRole('button',{name:start,exact:true}))
   const button=page.getByRole('button',{name:confirm,exact:true})
   const tile=amount=>page.getByRole('button',{name:new RegExp(`(?:^|[^0-9])${amount}[,.]00.*${quantity}`)})
   const minimum=page.locator('[data-token-minimum-needed]')
   const wholeOnly=page.locator('[data-token-whole-only]')
   assert.equal(await minimum.count(),0,'no warning on an empty order')
   assert.equal(await tile(1).count(),0,'no €1 tile')
   await click(tile(5))
   await minimum.waitFor()
   const remaining=await minimum.textContent()
   assert.ok(remaining.includes(needed)&&/5[,.]00/.test(remaining),`localized amount due: ${locale} ${remaining}`)
   assert.equal(await button.isDisabled(),true,'€5 is below the minimum')
   await click(tile(10))
   assert.equal(await minimum.count(),0)
   assert.ok((await wholeOnly.textContent()).includes(whole),`€15 cannot buy whole €2 vouchers: ${locale}`)
   assert.equal(await button.isDisabled(),true,'no fractional issuance')
   await tile(5).press('-')
   assert.equal(await wholeOnly.count(),0)
   assert.equal(await button.isEnabled(),true)
   assert.equal(await page.locator('[data-token-vouchers]').textContent(),strip)
   await click(button)
   assert.ok((await page.locator('[data-token-practice-receipt]').textContent()).startsWith(strip))
   assert.equal(await button.isDisabled(),true)
  }
 }
 console.log('Tokens: minimum and whole-voucher recovery, four languages × mobile and desktop.')
 const practiceLabels={
  nl:['Oefenshift starten','Drank','1 strip ontvangen','1 bonnetje ontvangen','Afrekenen','Beker toevoegen','Afbreken','Er zijn niet genoeg oefenbonnen in omloop.'],
  en:['Start practice shift','Drinks','Receive 1 strip','Receive 1 voucher','Checkout','Add cup','Cancel','Not enough practice vouchers are in circulation.'],
  fr:['Démarrer le service d’essai','Boissons','Recevoir 1 bande','Recevoir 1 ticket','Encaisser','Ajouter un gobelet','Annuler','Il n’y a pas assez de tickets d’essai en circulation.'],
  de:['Testschicht starten','Getränke','1 Streifen annehmen','1 Bon annehmen','Abrechnen','Becher hinzufügen','Abbrechen','Es sind nicht genug Testbons im Umlauf.'],
 }
 for(const [locale,[start,drinks,strip,receiveOne,checkout,addCup,cancel,notice]] of Object.entries(practiceLabels)){
  for(const [page,touch] of [[desktop,false],[mobile,true]]){
   const click=button=>touch?button.tap():button.click()
   const button=name=>page.getByRole('button',{name,exact:true})
   await page.goto(url+'?screen=practice&locale='+locale)
   await click(button(start));await click(button(drinks))
   const cola=page.getByRole('button',{name:/^Cola,/})
   await click(cola)
   await click(button(addCup))
   assert.equal(await button(addCup).isDisabled(),true)
   assert.equal(await button(strip).isVisible(),true,'Drank uses the same default strip as Tokens')
   const held=page.getByText(notice,{exact:false})
   assert.equal(await held.isVisible(),true)
   await click(button(receiveOne));await click(button(receiveOne))
   assert.equal(await button(checkout).isDisabled(),true,'matching hand-count is not proof of issued vouchers')
   assert.equal(await page.getByRole('alert').count(),0)
   await click(button(cancel))
   assert.equal(await held.count(),0)
  }
 }
 const practiceEcoLabels={
  nl:['Halve bonnetjes toestaan bij Drank','Bedrag per beker (€)','Instellingen opslaan','Tokens','Oefenafrekening','Aantal','1 halve bon ontvangen'],
  en:['Allow half vouchers at the bar','Amount per cup (€)','Save settings','Tokens','Practice checkout','Quantity','Receive 1 half voucher'],
  fr:['Autoriser les demi-tickets au bar','Montant par gobelet (€)','Enregistrer les paramètres','Jetons','Caisse de test','Quantité','Recevoir 1 demi-ticket'],
  de:['Halbe Bons an der Bar erlauben','Betrag pro Becher (€)','Einstellungen speichern','Token','Testkasse','Menge','1 halben Bon annehmen'],
 }
 for(const [locale,[allowHalf,cup,save,tokens,issue,qty,receiveHalf]] of Object.entries(practiceEcoLabels)){
  const [start,drinks,,receiveOne,checkout,addCup]=practiceLabels[locale]
  for(const [page,touch] of [[desktop,false],[mobile,true]]){
   const click=button=>touch?button.tap():button.click()
   const button=name=>page.getByRole('button',{name,exact:true})
   const display=n=>voucherHandout(locale,n,5)
   await page.goto(url+'?screen=practice&locale='+locale)
   const settings=page.locator('[data-token-settings]')
   // A €1.50 deposit is exactly half a €3 voucher.
   await settings.locator('input').first().fill('3')
   await settings.getByRole('checkbox',{name:allowHalf,exact:true}).check()
   await click(settings.locator('[data-eco-cup-preview] summary'))
   await settings.getByRole('textbox',{name:cup,exact:true}).fill('1.50')
   await click(button(save))
   await settings.getByRole('status').waitFor()
   await click(button(start))
   const tokenGrid=page.locator('[data-token-register]')
   for(const amount of [10,20])await click(tokenGrid.getByRole('button',{name:new RegExp(amount+'[,.]00.*'+qty)}))
   await click(button(issue))
   assert.ok((await tokenGrid.locator('[data-token-practice-receipt]').textContent()).startsWith(display(10)))
   await click(button(drinks))
   const cola=page.getByRole('button',{name:/^Cola,/})
   const water=page.getByRole('button',{name:/^Plat water,/})
   const due=page.locator('[data-bar-due]')
   await click(cola);await click(water)
   assert.equal(await due.textContent(),display(4),'two deposits are charged before any return')
   assert.equal(await page.locator('[data-bar-cup-deposit]').textContent(),display(1))
   await click(button(addCup));await click(button(addCup))
   assert.equal(await button(addCup).isDisabled(),true,'a third return is impossible for two drinks')
   assert.equal(await due.textContent(),display(3),'two returns clear only the deposit')
   await water.press('-')
   assert.equal(await page.locator('[data-practice-cups]').textContent(),'1')
   await click(water)
   assert.equal(await due.textContent(),display(3.5),'re-adding a drink does not restore a prior return')
   assert.equal(await page.locator('[data-bar-cup-deduction]').textContent(),display(.5))
   for(let i=0;i<3;i++)await click(button(receiveOne))
   assert.equal(await button(checkout).isDisabled(),true,'underpayment cannot complete an exercise order')
   await click(button(receiveHalf));await click(button(checkout))
   await page.locator('[data-bar-receipt-collected]').waitFor()
   assert.equal(await page.locator('[data-bar-receipt-collected]').textContent(),display(3.5))
   assert.equal(await page.locator('[data-bar-shift-collected]').textContent(),display(3.5))
   assert.equal(await button(tokens).isVisible(),true)
  }
 }
 console.log('Configured eco deposit in God Mode practice: exact half vouchers, automatic return cap, issued vouchers and shift totals in four languages × mobile and desktop.')
 console.log('Desktop: tiles, image, stock, click/hold/keyboard, mixed checkout, retry, duplicate lock; mobile: 3 columns, tap/hold/touch cancel, abort; 4 locales, merch tenders and catalogue editor and in-memory practice event passed.')
 }
} finally {
 await browser?.close()
 await new Promise(resolve=>server.close(resolve))
}
