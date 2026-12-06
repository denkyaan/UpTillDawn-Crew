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
export async function exerciseStaffBarBrowser({actorId,scope,catalogue,book,lookup,inspect,resetCase}){
 const compiled=await build({stdin:{sourcefile:'staff-bar-sql-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {StaffBarCheckout} from './components/crew/staff-bar-checkout'
 const actorId=${JSON.stringify(actorId)},scope=${JSON.stringify(scope)}
 const locale=new URLSearchParams(location.search).get('locale')
 const request=async (path,options)=>{
  const response=await fetch(path,{...options,cache:'no-store'})
  if(!response.ok)throw Error('fixture unavailable')
  return response.json()
 }
 createRoot(document.querySelector('#root')).render(<StaffBarCheckout actorId={actorId} scope={scope} locale={locale}
  loadCatalogue={(_,signal)=>request('/catalogue',{signal})}
  transport={{
   checkout:(intent,signal)=>request('/checkout',{method:'POST',signal,body:JSON.stringify(intent)}),
   receipt:(ref,signal)=>request('/receipt?request='+ref.requestId+'&session='+ref.workSessionId,{signal}),
  }}/>)
 `},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js'})
 const assets=new Map(compiled.outputFiles.map(f=>[f.path.endsWith('.css')?'/fixture.css':'/fixture.js',f.contents]))
 const nonce=randomUUID()
 let calls=[],lastIntent=null,firstReceiptRead=false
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
   if(url.pathname==='/catalogue'&&req.method==='GET'){
    calls.push('catalogue')
    return json(200,await catalogue())
   }
   if(url.pathname==='/checkout'&&req.method==='POST'){
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>16000)return json(413,{})}
    lastIntent=JSON.parse(raw)
    for(const k of Object.keys(scope))assert.equal(lastIntent[k],scope[k])
    calls.push('checkout')
    const row=await book(lastIntent)
    assert.equal(row.requestId,lastIntent.requestId)
    return json(503,{message:'Lost reply after SQL commit'})
   }
   if(url.pathname==='/receipt'&&req.method==='GET'){
    calls.push('receipt')
    const row=await lookup(url.searchParams.get('session'),url.searchParams.get('request'))
    if(row&&firstReceiptRead){firstReceiptRead=false;return json(200,{status:'found',receipt:{...row,redeemedHalfUnits:1}})}
    return json(200,row?{status:'found',receipt:row}:{status:'absent'})
   }
   return json(404,{})
  }catch(error){calls.push('failed');return json(500,{message:String(error)})}
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const url='http://127.0.0.1:'+server.address().port
 let browser
 try{
  assert.equal((await fetch(url+'/catalogue')).status,401)
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
  for(const [locale,[half,whole,checkout,recorded,next,retry]] of Object.entries(labels))for(const mobile of [false,true]){
   calls=[];lastIntent=null;firstReceiptRead=true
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
    await page.goto(pageUrl)
    const cola=page.getByRole('button',{name:/^Cola,/})
    await activate(cola)
    await activate(button(half));await activate(button(half));await activate(button(whole))
    await activate(button(checkout))
    await page.getByRole('alert').waitFor()
    assert.equal(await button(checkout).count(),0,'unknown outcome has no repeat checkout')
    assert.deepEqual(calls,['catalogue','checkout'])
    assert.equal(lastIntent.receivedHalfPieces,2)
    assert.deepEqual(await inspect(),{receipts:before.receipts+1,movements:before.movements+1,stock:before.stock-1})
    const committed=await lookup(scope.workSessionId,lastIntent.requestId)
    await page.close()
    page=await context.newPage()
    await page.goto(pageUrl)
    await page.getByRole('alert').waitFor()
    assert.equal(await button(checkout).count(),0,'malformed receipt details cannot unlock checkout')
    assert.equal(await page.locator('[data-staff-bar-total]').count(),0)
    await activate(button(retry))
    await page.getByText(recorded,{exact:true}).waitFor()
    assert.equal(await page.locator('[data-staff-bar-receipt]').textContent(),committed.receiptId)
    assert.deepEqual(await page.locator('[data-staff-bar-lines] li').allTextContents(),['1× Cola'])
    assert.match(await page.locator('[data-staff-bar-total]').textContent(),/^2 /)
    assert.deepEqual(calls,['catalogue','checkout','receipt','receipt'],'reopen reads the committed receipt without a sale')
    await activate(button(next))
    await page.getByRole('button',{name:/^Cola,/}).waitFor()
    assert.deepEqual(calls,['catalogue','checkout','receipt','receipt','receipt','catalogue'])
    assert.deepEqual(await inspect(),{receipts:before.receipts+1,movements:before.movements+1,stock:before.stock-1})
    await context.close()
    await resetCase(committed)
    assert.deepEqual(await inspect(),before,'remove only this exact synthetic order after committed receipt proof')
    console.log('Staff Bar browser + real disposable SQL: exactly one checkout after a lost reply',locale,mobile?'mobile':'desktop')
   }finally{await context?.close()}
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
}
