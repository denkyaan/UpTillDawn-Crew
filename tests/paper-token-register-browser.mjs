import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const fixture={name:'paper-token-signed-fixture',setup(build){
 build.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'test-rpc',namespace:'fixture'}))
 build.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export const createClient=()=>({rpc:(name,body)=>{
  const fetchRpc=async signal=>(await fetch('/rpc/'+name,{method:'POST',signal,headers:{'content-type':'application/json'},body:JSON.stringify(body)})).json()
  const query={then:(resolve,reject)=>fetchRpc().then(resolve,reject),abortSignal:fetchRpc,retry(value){
   (window.tokenRetries??=[]).push([name,value]);return query
  }}
  return query
 }})`}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'paper-token-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {useState} from 'react'
 import {PaperTokenSettingsWorkspace} from './components/administration/paper-token-settings-workspace'
 function Fixture(){
  const [open,setOpen]=useState(true)
  return <><button type="button" onClick={()=>setOpen(!open)}>{open?'Close token settings':'Open token settings'}</button>
   {open&&<PaperTokenSettingsWorkspace event="fixture-event" locale="en"/>}</>
 }
 createRoot(document.querySelector('main')).render(<Fixture/>)
`},jsx:'automatic',bundle:true,write:false,outfile:'fixture.js',plugins:[fixture]})
let saved={settings:null,revision:0,locked:false,reason:null}
const writes=[]
let holdNextSave=false
const heldSaves=[]
const assets=new Map(outputFiles.map(file=>[file.path.endsWith('.css')?'/fixture.css':'/fixture.js',file.contents]))
const server=createServer(async(req,res)=>{
 if(req.url.startsWith('/rpc/')){
  const name=req.url.slice(5)
  let raw=''
  for await(const chunk of req)raw+=chunk
  const p=JSON.parse(raw)
  const reply=(data,error=null)=>{res.setHeader('content-type','application/json');return res.end(JSON.stringify({data,error}))}
  assert.equal(p.p_event,'fixture-event')
  if(name==='upt_admin_paper_token_tariff_get')return reply(saved)
  if(name==='upt_admin_paper_token_tariff_save'){
   if(holdNextSave){
    holdNextSave=false
    heldSaves.push(p)
    return
   }
   if(p.p_revision!==saved.revision)return reply(null,{code:'40001'})
   writes.push([p.p_voucher,p.p_strip,p.p_half,p.p_minimum,p.p_tiles])
   saved={...saved,settings:{voucherCents:p.p_voucher,vouchersPerStrip:p.p_strip,allowHalf:p.p_half,minimumCents:p.p_minimum,amounts:p.p_tiles},revision:saved.revision+1}
   return reply(saved)
  }
  return reply(null,{code:'unexpected'})
 }
 if(assets.has(req.url)){
  res.setHeader('content-type',req.url.endsWith('.css')?'text/css':'text/javascript');return res.end(assets.get(req.url))
 }
 res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
 await page.goto('http://127.0.0.1:'+server.address().port)
 const settings=page.locator('[data-token-settings]'),reg=page.locator('[data-token-register]')
 const unit=settings.getByLabel('Price per voucher (€)',{exact:true}),minimum=settings.getByLabel('Minimum purchase (€)',{exact:true})
 const strip=settings.getByLabel('Vouchers per strip',{exact:true})
 const allowHalf=settings.getByRole('checkbox',{name:'Allow half vouchers at the bar'})
 const save=settings.getByRole('button',{name:'Save settings'})
 await unit.waitFor()
 assert.equal(await minimum.inputValue(),'10.00')
 assert.equal(await allowHalf.isChecked(),false)
 for(const [index,amount] of ['2.00','5.00','10.00','20.00','50.00'].entries())
  assert.equal(await settings.getByLabel('Tile '+(index+1),{exact:true}).inputValue(),amount)
 assert.equal(await reg.count(),0)
 await unit.fill('2.50');await strip.fill('5');await save.tap()
 await reg.waitFor()
 const tile=amount=>reg.getByRole('button',{name:new RegExp('^€'+amount.replace('.','\\.')+',')})
 const total=()=>reg.locator('[data-token-total]').textContent()
 const count=()=>reg.locator('[data-token-vouchers]').textContent()
 const checkout=reg.getByRole('button',{name:'Practice checkout'})
 assert.equal(await tile('1.00').count(),0)
 await tile('2.00').tap()
 assert.equal(await total(),'€2.00');assert.equal(await checkout.isDisabled(),true)
 await reg.getByRole('button',{name:'Clear',exact:true}).tap()
 await tile('5.00').tap()
 assert.equal(await total(),'€5.00');assert.equal(await count(),'2 vouchers')
 assert.equal(await checkout.isDisabled(),true)
 await tile('10.00').tap()
 assert.equal(await total(),'€15.00');assert.equal(await count(),'1 strip + 1 voucher')
 assert.equal(await checkout.isEnabled(),true)
 await tile('5.00').scrollIntoViewIfNeeded()
 const box=await tile('5.00').boundingBox()
 const touch=await page.context().newCDPSession(page)
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(box.x+box.width/2),y:Math.round(box.y+box.height/2)}]})
 await page.waitForTimeout(500)
 await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 assert.equal(await total(),'€10.00');assert.equal(await count(),'4 vouchers')
 await tile('10.00').press('-')
 assert.equal(await total(),'€0.00');assert.equal(await checkout.isDisabled(),true)
 await unit.fill('3');await strip.fill('4');await minimum.fill('15');await settings.getByLabel('Tile 2',{exact:true}).fill('7.50');await save.tap()
 assert.equal(await total(),'€0.00')
 await tile('10.00').tap();await tile('7.50').tap()
 assert.equal(await total(),'€17.50');assert.equal(await count(),'—')
 assert.equal(await checkout.isDisabled(),true)
 await reg.getByText('This amount does not buy a whole number of vouchers. Choose a different amount.').waitFor()
 await reg.getByRole('button',{name:'Clear',exact:true}).tap()
 await tile('7.50').tap();await tile('7.50').tap()
 assert.equal(await total(),'€15.00');assert.equal(await count(),'1 strip + 1 voucher')
 await checkout.tap()
 await reg.locator('[data-token-practice-receipt]').waitFor()
 assert.match(await reg.locator('[data-token-practice-receipt]').textContent(),/no payment or issuance/)
 assert.deepEqual(writes,[[250,5,false,1000,[200,500,1000,2000,5000]],[300,4,false,1500,[200,750,1000,2000,5000]]])
 await page.reload()
 await reg.waitFor()
 assert.equal(await unit.inputValue(),'3.00')
 assert.equal(await minimum.inputValue(),'15.00')
 assert.equal(await strip.inputValue(),'4')
 assert.equal(await settings.getByLabel('Tile 2',{exact:true}).inputValue(),'7.50')
 assert.equal(await total(),'€0.00')
 await unit.fill('2');await strip.fill('5');await minimum.fill('10')
 await settings.getByLabel('Tile 2',{exact:true}).fill('5')
 await save.tap()
 await tile('10.00').tap()
 assert.equal(await total(),'€10.00')
 assert.equal(await count(),'1 strip')
 await checkout.tap()
 await reg.locator('[data-token-practice-receipt]').getByText(/1 strip/).waitFor()
 await tile('5.00').tap()
 assert.equal(await total(),'€15.00')
 assert.equal(await count(),'—')
 assert.equal(await checkout.isDisabled(),true)
 await allowHalf.check();await save.tap()
 await tile('10.00').tap();await tile('5.00').tap()
 assert.equal(await total(),'€15.00')
 assert.equal(await count(),'—')
 assert.equal(await checkout.isDisabled(),true)
 assert.equal(await reg.locator('[data-token-practice-receipt]').count(),0)
 await unit.fill('8');await save.tap()
 await page.reload();await reg.waitFor()
 assert.equal(await allowHalf.isChecked(),true)
 await tile('10.00').tap();await tile('2.00').tap()
 assert.equal(await total(),'€12.00')
 assert.equal(await count(),'—')
 assert.equal(await checkout.isDisabled(),true)
 await reg.getByRole('alert').getByText(/does not buy a whole number/).waitFor()
 const writesBefore=writes.length
 await settings.getByRole('button',{name:'Add amount tile'}).tap()
 await settings.getByLabel('Tile 6',{exact:true}).fill('16')
 await settings.getByRole('button',{name:'Move earlier · Tile 6',exact:true}).tap()
 await settings.getByRole('button',{name:'Remove tile · Tile 1',exact:true}).tap()
 const previewAmounts=reg.locator('button[data-selected]')
 await previewAmounts.nth(3).getAttribute('aria-label')
 assert.deepEqual((await previewAmounts.evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label')?.split(',')[0]))),['€5.00','€10.00','€20.00','€16.00','€50.00'])
 assert.equal(writes.length,writesBefore,'preview does not save settings')
 await save.tap()
 await settings.getByText('Saved.',{exact:true}).waitFor()
 await page.reload();await reg.waitFor()
 assert.equal(await settings.getByLabel('Tile 4',{exact:true}).inputValue(),'16.00')
 assert.deepEqual(writes.at(-1),[800,5,true,1000,[500,1000,2000,1600,5000]])
 await tile('16.00').tap()
 assert.equal(await count(),'2 vouchers')

 const priorWrites=writes.length
 await settings.getByRole('button',{name:'Remove tile · Tile 1',exact:true}).tap()
 await settings.getByRole('button',{name:'Remove tile · Tile 3',exact:true}).tap()
 await unit.fill('5.01')
 await settings.getByRole('alert').getByText(/These tiles cannot buy a whole number of vouchers/).waitFor()
 assert.equal(await save.isDisabled(),true)
 await reg.waitFor({state:'detached'})
 assert.equal(await reg.count(),0,'unreachable settings cannot preview checkout')
 await settings.evaluate(form=>form.requestSubmit())
 assert.equal(writes.length,priorWrites,'unreachable settings cannot save even via explicit form submit')
 assert.equal(await unit.inputValue(),'5.01')
 await unit.fill('0.01')
 await settings.getByLabel('Minimum purchase (€)',{exact:true}).fill('11')
 await settings.getByRole('alert').getByText(/These tiles cannot buy a whole number of vouchers/).waitFor()
 assert.equal(await save.isDisabled(),true,'a €11 purchase at €0.01 would exceed the 1,000-voucher limit')
 await reg.waitFor({state:'detached'})
 assert.equal(await reg.count(),0)
 await settings.evaluate(form=>form.requestSubmit())
 assert.equal(writes.length,priorWrites)
 await settings.getByLabel('Minimum purchase (€)',{exact:true}).fill('10')
 await unit.fill('2.50')
 await settings.getByRole('alert').waitFor({state:'detached'})
 assert.equal(await save.isEnabled(),true)
 await save.tap()
 await settings.getByText('Saved.',{exact:true}).waitFor()
 assert.deepEqual(writes.at(-1),[250,5,true,1000,[1000,2000,5000]])
 await tile('10.00').tap();await tile('20.00').tap()
 assert.equal(await total(),'€30.00')
 assert.equal(await count(),'2 strips + 2 vouchers')
 assert.equal(await checkout.isEnabled(),true)


 await unit.fill('0.01')
 await save.tap()
 await settings.getByText('Saved.',{exact:true}).waitFor()
 await tile('10.00').tap()
 assert.equal(await total(),'€10.00')
 assert.equal(await count(),'200 strips')
 await tile('20.00').tap()
 assert.equal(await total(),'€10.00')
 assert.equal(await count(),'200 strips')
 assert.equal(await checkout.isEnabled(),true)
 await reg.getByRole('alert').getByText('Amount not added: order limit reached.').waitFor()
 await reg.getByRole('button',{name:'Clear',exact:true}).tap()
 assert.equal(await total(),'€0.00')
 assert.equal(await reg.locator('[data-token-limit]').count(),0)

 // Leaving this settings screen must cancel exactly the save receipt wait.
 // The fixture does not change the stored revision or simulate a real payment.
 holdNextSave=true
 const pendingSave=page.waitForRequest(request=>request.url().endsWith('/upt_admin_paper_token_tariff_save'))
 await unit.fill('2.50')
 await save.tap()
 await pendingSave
 const stopped=page.waitForEvent('requestfailed',{predicate:request=>request.url().endsWith('/upt_admin_paper_token_tariff_save'),timeout:2500})
 await page.getByRole('button',{name:'Close token settings'}).tap()
 await stopped
 assert.equal(heldSaves.length,1)
 assert.equal(heldSaves[0].p_event,'fixture-event')
 assert.equal(heldSaves[0].p_revision,saved.revision)
 assert.deepEqual(await page.evaluate(()=>window.tokenRetries.at(-1)),['upt_admin_paper_token_tariff_save',false])
 await page.getByRole('button',{name:'Open token settings'}).tap()
 await unit.waitFor()
 assert.equal(await unit.inputValue(),'0.01','returned settings come from confirmed storage, not the unfinished edit')
 assert.equal(heldSaves.length,1,'returning never submits again')
 console.log('Mobile Tokens: Administration form defaults and changes, touch add/hold, keyboard minus, minimum and exact voucher count; no payment or issuance.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
