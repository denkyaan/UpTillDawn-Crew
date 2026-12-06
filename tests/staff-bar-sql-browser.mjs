import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const labels={
 nl:['1 halve bon ontvangen','1 bonnetje ontvangen','Afrekenen','Ontvangst geboekt','Volgende bestelling','Opnieuw controleren'],
 en:['Receive 1 half voucher','Receive 1 voucher','Checkout','Checkout recorded','Next order','Check again'],
 fr:['Recevoir 1 demi-ticket','Recevoir 1 ticket','Encaisser','Encaissement enregistré','Commande suivante','Vérifier à nouveau'],
 de:['1 halben Bon annehmen','1 Bon annehmen','Abrechnen','Buchung erfasst','Nächste Bestellung','Erneut prüfen'],
}
const tokenLabels={
 nl:['Afrekenen','Bevestig ontvangen cash','Terug','Ontvangst geboekt','Volgende bestelling','Opnieuw controleren'],
 en:['Checkout','Confirm cash received','Back','Checkout recorded','Next order','Check again'],
 fr:['Encaisser','Confirmer les espèces reçues','Retour','Encaissement enregistré','Commande suivante','Vérifier à nouveau'],
 de:['Abrechnen','Bargeldempfang bestätigen','Zurück','Buchung erfasst','Nächste Bestellung','Erneut prüfen'],
}
const closingLabels={
 nl:['Poging afsluiten','Poging afsluiten zonder verkoop'],
 en:['Close attempt','Close attempt without a sale'],
 fr:['Clôturer la tentative','Clôturer sans enregistrer de vente'],
 de:['Versuch abschließen','Versuch ohne Verkauf abschließen'],
}
export async function exerciseStaffRegisterBrowser({actorId,scope,discover,catalogue,book,lookup,inspect,resetCase,closeUnbooked,lookupUnbooked}){
 const tokens=scope.station==='tokens'
 const merch=scope.station==='merch'
 const compiled=await build({stdin:{sourcefile:'staff-bar-sql-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {StaffWorkplaceRegister} from './components/crew/staff-workplace-register'
 const actorId=${JSON.stringify(actorId)},card=${JSON.stringify({eventId:scope.eventId,workplaceId:scope.workplaceId})}
 const params=new URLSearchParams(location.search)
 const locale=params.get('locale')
 const workplaceId=params.get('other')==='1'?'ff000000-0000-4000-8000-000000000001':card.workplaceId
 const request=async (path,options)=>{
  const response=await fetch(path,{...options,cache:'no-store'})
  if(!response.ok)throw Error('fixture unavailable')
  return response.json()
 }
 createRoot(document.querySelector('#root')).render(<StaffWorkplaceRegister actorId={actorId} eventId={card.eventId} workplaceId={workplaceId} locale={locale}
  discover={signal=>request('/active-register',{signal})}
  loadCatalogue={(_,signal)=>request('/catalogue',{signal})}
  transport={{
   checkout:(intent,signal)=>request('/checkout',{method:'POST',signal,body:JSON.stringify(intent)}),
   receipt:(ref,signal)=>request('/receipt?request='+ref.requestId+'&session='+ref.workSessionId,{signal}),
   ${closeUnbooked?"closeUnbooked:(ref,tenderClear,signal)=>request('/close-unbooked',{method:'POST',signal,body:JSON.stringify({ref,tenderClear})}),":""}
  }}/>)
 `},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js'})
 const assets=new Map(compiled.outputFiles.map(f=>[f.path.endsWith('.css')?'/fixture.css':'/fixture.js',f.contents]))
 const nonce=randomUUID()
 let calls=[],lastIntent=null,badReceiptReads=0,failDiscovery=false,skipBooking=false
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1')
  const json=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data))}
  if(assets.has(url.pathname)){
   res.setHeader('content-type',url.pathname.endsWith('.css')?'text/css':'text/javascript');return res.end(assets.get(url.pathname))
  }
  if(url.pathname==='/workplaces'){
   res.setHeader('content-type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Isolated staff register fixture</title><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>')
  }
  if(req.headers.cookie!=='staff_register_fixture='+nonce)return json(401,{})
  try{
   if(url.pathname==='/active-register'&&req.method==='GET'&&!url.search){
    calls.push('discover')
    if(failDiscovery){failDiscovery=false;return json(503,{})}
    return json(200,await discover())
   }
   if(url.pathname==='/catalogue'&&req.method==='GET'){
    calls.push('catalogue')
    return json(200,await catalogue())
   }
   if(url.pathname==='/checkout'&&req.method==='POST'){
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)return json(413,{})}
    lastIntent=JSON.parse(raw)
    for(const k of Object.keys(scope))assert.equal(lastIntent[k],scope[k])
    calls.push('checkout')
    if(skipBooking){skipBooking=false;return json(503,{message:'No transaction started'})}
    const row=await book(lastIntent)
    assert.equal(row.requestId,lastIntent.requestId)
    return json(503,{message:'Lost reply after SQL commit'})
   }
   if(url.pathname==='/close-unbooked'&&req.method==='POST'&&closeUnbooked){
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>2000)return json(413,{})}
    const {ref,tenderClear}=JSON.parse(raw)
    for(const k of Object.keys(scope))assert.equal(ref[k],scope[k])
    assert.equal(tenderClear,true)
    calls.push('close')
    const result=await closeUnbooked(ref)
    assert.equal(result.status,'closed-unbooked')
    assert.equal(result.requestId,ref.requestId)
    return json(503,{message:'Lost close acknowledgement after commit'})
   }
   if(url.pathname==='/receipt'&&req.method==='GET'){
    calls.push('receipt')
    const row=await lookup(url.searchParams.get('session'),url.searchParams.get('request'))
    if(row&&badReceiptReads>0){badReceiptReads--;return json(200,{status:'found',receipt:{...row,...(tokens?{looseVouchers:999}:merch?{cashCents:1238}:{redeemedHalfUnits:1})}})}
    if(row)return json(200,{status:'found',receipt:row})
    const closure=await lookupUnbooked?.(url.searchParams.get('session'),url.searchParams.get('request'))
    return json(200,closure?{status:'closed-unbooked',closure}:{status:'absent'})
   }
   return json(404,{})
  }catch(error){calls.push('failed');return json(500,{message:String(error)})}
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const url='http://127.0.0.1:'+server.address().port
 let browser
 try{
  assert.equal((await fetch(url+'/active-register')).status,401)
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
  for(const [locale,[first,second,third,recorded,next,retry]] of Object.entries(tokens||merch?tokenLabels:labels))for(const mobile of [false,true]){
   const [half,whole,checkout]=[first,second,tokens?first:merch?second:third]
   const confirm=second,back=third
   const station=tokens?'token':merch?'merch':'bar'
   calls=[];lastIntent=null;badReceiptReads=1
   let context
   try{
    context=await browser.newContext({viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
    await context.addCookies([{name:'staff_register_fixture',value:nonce,url}])
    await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort())
    let page=await context.newPage()
    const pageUrl=url+'/workplaces?locale='+locale
    const button=name=>page.getByRole('button',{name,exact:true})
    const activate=target=>mobile?target.tap():target.click()
    const before=await inspect()
    await page.goto(pageUrl+'&other=1')
    await page.locator('[data-staff-register-entry="different-workplace"]').waitFor()
    assert.equal(await button(checkout).count(),0)
    assert.deepEqual(calls,['discover'],'viewing a stale workpost never opens an unrelated sale')
    failDiscovery=true
    await page.goto(pageUrl)
    await page.locator('[data-staff-register-entry="unavailable"]').waitFor()
    assert.equal(await button(checkout).count(),0)
    await activate(button(retry))
    const tile=()=>tokens?page.getByRole('button',{name:/^(?:€\s*5[.,]00|5[.,]00\s*€),/}):page.getByRole('button',{name:merch?/^Shirt,/:/^Cola,/})
    if(tokens){
     await activate(tile())
     assert.equal(await button(checkout).isDisabled(),true,'five euros is below minimum')
     await activate(tile())
     const preview=page.locator('[data-staff-token-preview-handout]')
     assert.match(await preview.textContent(),/^1 /)
     await activate(button(checkout));await activate(button(back))
     await activate(button(checkout))
     assert.deepEqual(calls,['discover','discover','discover','catalogue'],'opening or cancelling confirmation does not write')
     await activate(button(confirm))
    }else if(merch){
     await activate(tile())
     assert.equal(await button(checkout).isDisabled(),true,'no cash tender selected')
     assert.equal(await button('PayPal-QR').count(),0,'no unsupported provider option')
     await activate(button({nl:'Cash',en:'Cash',fr:'Espèces',de:'Bar'}[locale]))
     assert.match(await page.locator('[data-merch-unrounded]').textContent(),/12[.,]38/)
     assert.match(await page.locator('[data-merch-rounded]').textContent(),/12[.,]40/)
     assert.deepEqual(calls,['discover','discover','discover','catalogue'],'choosing cash does not finalize a sale')
     await activate(button(checkout))
    }else{
     await activate(tile())
     await activate(button(half));await activate(button(half));await activate(button(whole))
     await activate(button(checkout))
    }
    await page.getByRole('alert').waitFor()
    assert.equal(await button(checkout).count(),0,'unknown outcome has no repeat checkout')
    assert.deepEqual(calls,['discover','discover','discover','catalogue','checkout'])
    if(tokens){
     assert.deepEqual(lastIntent.tiles,[{amountCents:500,quantity:2}])
     assert.equal(lastIntent.tariffRevision,1);assert.equal(lastIntent.receivedCents,1000)
    }else if(merch){
     assert.equal(lastIntent.receivedCents,1240)
     assert.equal(lastIntent.tiles.length,1);assert.equal(lastIntent.tiles[0].quantity,1)
    }else assert.equal(lastIntent.receivedHalfPieces,2)
    const after=tokens?{receipts:before.receipts+1,issued:before.issued+5,movements:before.movements}:
     {receipts:before.receipts+1,movements:before.movements+1,stock:before.stock-1}
    assert.deepEqual(await inspect(),after)
    const committed=await lookup(scope.workSessionId,lastIntent.requestId)
    await page.close()
    page=await context.newPage()
    await page.goto(pageUrl)
    await page.getByRole('alert').waitFor()
    assert.equal(await button(checkout).count(),0,'malformed receipt details cannot unlock checkout')
    const output=page.locator(tokens?'[data-staff-token-handout]':merch?'[data-staff-merch-cash]':'[data-staff-bar-total]')
    assert.equal(await output.count(),0)
    await activate(button(retry))
    await page.getByText(recorded,{exact:true}).waitFor()
    assert.equal(await page.locator('[data-staff-'+station+'-receipt]').textContent(),committed.receiptId)
    if(tokens){
     assert.match(await output.textContent(),/^1 /)
     assert.match(await page.locator('[data-staff-token-cash]').textContent(),/10[.,]00/)
    }else if(merch){
     assert.deepEqual(await page.locator('[data-staff-merch-lines] li').allTextContents(),['1× Shirt'])
     assert.match(await page.locator('[data-staff-merch-gross]').textContent(),/12[.,]38/)
     assert.match(await output.textContent(),/12[.,]40/)
    }else{
     assert.deepEqual(await page.locator('[data-staff-bar-lines] li').allTextContents(),['1× Cola'])
     assert.match(await output.textContent(),/^2 /)
    }
    assert.deepEqual(calls,['discover','discover','discover','catalogue','checkout','discover','receipt','receipt'],'reopen reads the committed receipt without a sale')
    if(tokens||merch){
     badReceiptReads=1
     await activate(button(next))
     await page.getByRole('alert').waitFor()
     assert.equal(await button(checkout).count(),0,'invalid receipt at Next still preserves the exact pending reference')
     await activate(button(retry))
     await page.getByText(recorded,{exact:true}).waitFor()
    }
    await activate(button(next))
    await tile().waitFor()
    assert.deepEqual(calls,['discover','discover','discover','catalogue','checkout','discover','receipt','receipt',...(tokens||merch?['receipt','receipt']:[]),'receipt','catalogue'])
    assert.deepEqual(await inspect(),after)
    if(closeUnbooked){
     calls=[];skipBooking=true
     await activate(tile());await activate(tile())
     await activate(button(checkout));await activate(button(confirm))
     await page.getByRole('alert').waitFor()
     await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/receipt'),activate(button(retry))])
     await button(retry).and(page.locator('button:not([disabled])')).waitFor()
     assert.equal(await button(checkout).count(),0,'an absent receipt alone cannot release checkout')
     const [action,finalize]=closingLabels[locale]
     await activate(page.getByText(action,{exact:true}))
     assert.equal(await button(finalize).isDisabled(),true)
     await activate(page.getByRole('checkbox'))
     await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/close-unbooked'),activate(button(finalize))])
     await button(retry).and(page.locator('button:not([disabled])')).waitFor()
     assert.deepEqual(calls,['checkout','receipt','close'])
     assert.equal(await page.locator('[data-staff-attempt="closed"]').count(),0,'lost close reply is not proof')
     await page.reload()
     await page.locator('[data-staff-attempt="closed"]').waitFor()
     assert.equal(await page.locator('[data-staff-token-receipt]').count(),0)
     await activate(button(next));await tile().waitFor()
     await assert.rejects(book(lastIntent),{code:'22023',message:'own_register_attempt_closed_unbooked'})
     assert.deepEqual(calls,['checkout','receipt','close','discover','receipt','receipt','catalogue'])
     assert.deepEqual(await inspect(),after,'closing never issues vouchers or changes stock')
     console.log('Staff Tokens browser: explicit physical check, no booking, lost close response recovered safely',locale,mobile?'mobile':'desktop')
    }
    await context.close()
    await resetCase(committed)
    assert.deepEqual(await inspect(),before,'remove only this exact synthetic order after committed receipt proof')
    console.log('Staff '+(tokens?'Tokens':merch?'Merch':'Bar')+' browser + disposable SQL: signed discovery, no cross-workplace fallback, one checkout after a lost reply',locale,mobile?'mobile':'desktop')
   }finally{await context?.close()}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
}
