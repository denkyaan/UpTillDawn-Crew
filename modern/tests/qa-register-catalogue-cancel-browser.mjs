import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39591',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'register-catalogue-cancel',tracked:['components/crew/use-staff-register.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {useState} from 'react'
 import {useStaffRegister} from './components/crew/use-staff-register'
 const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
 const station=new URL(location.href).searchParams.get('station')
 const scope={station,eventId:id(1),workplaceId:id(2),workSessionId:id(3)}
 const tile={id:id(5),name:'Fixture item',color:null,menu:station==='bar'?'softs':'t-shirts',price:2,available:4}
 const base={...scope,tariff:station==='bar'?{allowHalf:true,vouchersPerStrip:5}:station==='merch'?null:
  {voucherCents:200,vouchersPerStrip:5,minimumCents:1000,amounts:[1000,2000],revision:1},tiles:station==='tokens'?[]:[tile]}
 const order=station==='tokens'?{station,tariffRevision:1,receivedCents:1000,tiles:[{amountCents:1000,quantity:1}]}:
  station==='bar'?{station,receivedHalfUnits:4,receivedHalfPieces:0,tiles:[{tileId:id(5),quantity:1,unitVouchers:2}]}:
  {station,receivedCents:2,tiles:[{tileId:id(5),quantity:1,unitCents:2}]}
 window.calls={load:0,checkout:0,receipt:0,abort:0,close:0}
 window.results=[]
 window.catalogue='bad'
 const props={actorId:id(4),scope,
  loadCatalogue:(_,signal)=>{
   window.calls.load++
   if(window.catalogue==='hang')return new Promise(resolve=>{
    window.finishCatalogue=()=>resolve(base)
    signal.addEventListener('abort',()=>{window.calls.abort++},{once:true})
   })
   if(window.catalogue==='bad')return Promise.resolve({...base,workSessionId:id(7)})
   return Promise.resolve(base)
  },
  transport:{
   checkout:async intent=>{window.calls.checkout++;window.intent=intent;return {status:'unavailable'}},
   receipt:async ref=>{window.calls.receipt++;return window.fixtureClosureAvailable?
    {status:'closed-unbooked',closure:{...ref,status:'closed-unbooked'}}:window.resolveReceipt?
    {status:'found',receipt:{...ref,receiptId:id(window.fixtureReceiptId??6)}}:{status:'absent'}},
   closeUnbooked:async(ref,clear)=>{
    if(clear!==true||ref.requestId!==window.intent?.requestId)throw Error('Unexpected closure reference')
    window.calls.close++
    if(!window.allowClose)return {status:'unavailable'}
    window.fixtureClosureAvailable=true
    return {status:'closed-unbooked',closure:{...ref,status:'closed-unbooked'}}
   },
  },
 }
 function Register(){
  const hooks=useStaffRegister(props,receipt=>receipt.receiptId===id(6))
  return <>
   <output>{hooks.state.kind}</output>
   <div data-busy={hooks.busy?'yes':'no'}></div>
   <button onClick={hooks.retry}>Fixture retry</button>
   <button onClick={async()=>window.results.push(await hooks.verifyCatalogue(()=>window.matches===true))}>Fixture verify</button>
   <button onClick={()=>void hooks.submit(order)}>Fixture checkout</button>
   <button onClick={hooks.next}>Fixture next</button>
   <button onClick={hooks.releaseTender}>Fixture cancel collection</button>
   <button onClick={()=>hooks.closeUnbooked(false)}>Fixture decline closure</button>
   <button onClick={()=>hooks.closeUnbooked(true)}>Fixture close unbooked</button>
   <button onClick={async()=>window.results.push(await hooks.resolveInterruptedTender(false))}>Fixture keep interrupted tender</button>
   <button onClick={async()=>window.results.push(await hooks.resolveInterruptedTender(true))}>Fixture confirm interrupted tender returned</button>
  </>
 }
 function Host(){
  const [visible,show]=useState(true)
  return <>
   <button onClick={()=>show(!visible)}>Fixture change view</button>
   {visible&&<Register/>}
  </>
 }
 createRoot(document.querySelector('main')).render(<Host/>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
const evidence=plan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const station of ['tokens','bar','merch']){
  const page=await browser.newPage()
  try{
   page.setDefaultTimeout(5000)
   const errors=[]
   page.on('pageerror',error=>errors.push(error.message))
   const path=origin+'/workplaces?station='+station
   await page.route('**/*',route=>{
    if(route.request().url()===bundleUrl)return route.fulfill({contentType:'text/javascript',body:Buffer.from(bundle.contents)})
    if(route.request().url()===path&&route.request().method()==='GET')return route.fulfill({contentType:'text/html',body:
     '<!doctype html><meta charset="utf-8"><main></main><script src="/bundle.js"></script>'})
    return route.abort()
   })
   await evidence?.start(page)
   await page.goto(path)
   const state=kind=>page.locator('output').getByText(kind,{exact:true}).waitFor()
   const button=name=>page.getByRole('button',{name:'Fixture '+name,exact:true})
   const result=value=>page.waitForFunction(value=>window.results.at(-1)===value,value)
   await state('unavailable')
   await button('change view').click()
   await page.evaluate(()=>{
    window.fixtureStorageDescriptor=Object.getOwnPropertyDescriptor(window,'localStorage')
    Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Fixture storage denied','SecurityError')}})
   })
   await button('change view').click()
   await state('unavailable')
   await button('retry').click()
   await state('unavailable')
   assert.equal(await page.evaluate(()=>window.calls.load),1)
   await page.evaluate(()=>{
    if(window.fixtureStorageDescriptor)Object.defineProperty(window,'localStorage',window.fixtureStorageDescriptor)
    else Reflect.deleteProperty(window,'localStorage')
    window.catalogue='ready'
   })
   await button('retry').click()
   await state('ready')
   assert.equal(await page.evaluate(()=>window.calls.load),2,'restored storage permits a catalogue read without leaving the register')
   assert.equal(await page.evaluate(()=>window.calls.checkout),0,'retry must never book a sale')
   await page.evaluate(()=>{
    const request=navigator.locks.request
    window.restoreFixtureLock=()=>{navigator.locks.request=request}
    navigator.locks.request=(name,options,callback)=>name.endsWith(':physical-tender')
     ?new Promise(resolve=>{window.finishFixtureLock=async()=>{await callback({name});resolve()}})
     :request.call(navigator.locks,name,options,callback)
   })
   const readsBeforeLock=await page.evaluate(()=>window.calls.load)
   await button('verify').click()
   await page.waitForFunction(()=>typeof window.finishFixtureLock==='function')
   await page.waitForFunction(()=>window.results.at(-1)==='unavailable',null,{timeout:12_000})
   await page.locator('[data-busy="no"]').waitFor({state:'attached'})
   await page.evaluate(async()=>{window.restoreFixtureLock();await window.finishFixtureLock()})
   assert.equal(await page.evaluate(()=>window.calls.load),readsBeforeLock)
   assert.equal(await page.evaluate(()=>window.calls.checkout),0)
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   await button('verify').click()
   await result('changed')
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   await page.evaluate(()=>{window.catalogue='hang';window.matches=true})
   await button('verify').click()
   await page.waitForFunction(()=>typeof window.finishCatalogue==='function')
   await button('change view').click()
   await result('unavailable')
   assert.equal(await page.evaluate(()=>window.calls.abort),1)
   await page.evaluate(()=>{window.finishCatalogue();window.catalogue='ready'})
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   await button('change view').click()
   await state('ready')
   await button('verify').click()
   await result('matching')
   // A storage provider may silently drop the order reference. The tender
   // remains recoverable and no request may book a sale.
   await page.evaluate(()=>{
    window.fixtureOriginalStorageWrite=Storage.prototype.setItem
    Storage.prototype.setItem=function(key,value){
     if(!key.startsWith('upt-register-intent-v1:'))return window.fixtureOriginalStorageWrite.call(this,key,value)
    }
   })
   await button('checkout').click()
   await state('tender-recovery')
   assert.equal(await page.evaluate(()=>window.calls.checkout),0)
   assert.deepEqual(await page.evaluate(()=>Object.values(localStorage)),['1'])
   await page.evaluate(()=>{Storage.prototype.setItem=window.fixtureOriginalStorageWrite;window.results=[]})
   await button('confirm interrupted tender returned').click()
   await result(true)
   await state('ready')
   await page.evaluate(()=>window.results=[])
   await button('verify').click()
   await result('matching')
   await button('checkout').click()
   await state('uncertain')
   await button('checkout').click()
   assert.equal(await page.evaluate(()=>window.calls.checkout),1)
   await button('retry').click()
   await page.waitForFunction(()=>window.calls.receipt===1)
   await state('uncertain')
   await page.evaluate(()=>{window.resolveReceipt=true;window.fixtureReceiptId=99})
   await button('retry').click()
   await page.waitForFunction(()=>window.calls.receipt===2&&document.querySelector('[data-busy]').dataset.busy==='no')
   await state('uncertain')
   const unconfirmed=await page.evaluate(()=>JSON.parse(Object.entries(localStorage)
    .find(([key])=>key.startsWith('upt-register-intent-v1:'))[1]))
   assert.equal(unconfirmed.receiptId,null,'do not pin a receipt rejected by the register')
   await page.evaluate(()=>window.fixtureReceiptId=6)
   await button('retry').click()
   await state('confirmed')
   assert.equal(await page.evaluate(()=>window.calls.checkout),1,'recovery only reads the original order')
   await page.evaluate(()=>{
    window.fixtureOriginalStorageRemoval=Storage.prototype.removeItem
    Storage.prototype.removeItem=function(key){
     if(!key.startsWith('upt-register-intent-v1:'))return window.fixtureOriginalStorageRemoval.call(this,key)
    }
   })
   await button('next').click()
   await state('uncertain')
   assert.ok(await page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('upt-register-intent-v1:'))))
   await page.evaluate(()=>{Storage.prototype.removeItem=window.fixtureOriginalStorageRemoval})
   await button('retry').click()
   await state('confirmed')
   await button('next').click()
   await state('ready')
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   assert.equal(await page.evaluate(()=>window.calls.checkout),1)
   // Cancelling before submission clears the local marker without booking.
   await page.evaluate(()=>window.results=[])
   await button('verify').click()
   await result('matching')
   await page.waitForFunction(()=>document.querySelector('[data-busy]').dataset.busy==='no')
   const salesBeforeCancel=await page.evaluate(()=>window.calls.checkout)
   await button('cancel collection').click()
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   await state('ready')
   await page.evaluate(()=>window.results=[])
   await button('verify').click()
   await result('matching')
   await page.waitForFunction(()=>document.querySelector('[data-busy]').dataset.busy==='no')
   await page.evaluate(()=>{
    window.removeTenderMarker=Storage.prototype.removeItem
    Storage.prototype.removeItem=function(key){
     if(key.startsWith('upt-register-tender-v1:'))throw new DOMException('Fixture denied removal','SecurityError')
     return window.removeTenderMarker.call(this,key)
    }
   })
   await button('cancel collection').click()
   await state('tender-recovery')
   assert.equal(await page.evaluate(()=>window.calls.checkout),salesBeforeCancel)
   assert.deepEqual(await page.evaluate(()=>Object.values(localStorage)),['1'])
   await page.evaluate(()=>{Storage.prototype.removeItem=window.removeTenderMarker;window.results=[]})
   await button('confirm interrupted tender returned').click()
   await result(true)
   await state('ready')
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])

   // A crash after physical handoff (but before submitting) keeps only a
   // marker and must block another collection until the employee verifies return.
   await page.evaluate(()=>window.results=[])
   await button('verify').click()
   await result('matching')
   await page.waitForFunction(()=>document.querySelector('[data-busy]').dataset.busy==='no')
   const beforeInterrupted=await page.evaluate(()=>({...window.calls}))
   await button('change view').click()
   await button('change view').click()
   await state('tender-recovery')
   const markers=await page.evaluate(()=>Object.entries(localStorage).map(([key,value])=>[key.split(':')[0],value]))
   assert.deepEqual(markers,[['upt-register-tender-v1','1']])
   await button('keep interrupted tender').click()
   await result(false)
   await state('tender-recovery')
   assert.equal(await page.evaluate(()=>window.calls.checkout),beforeInterrupted.checkout)
   await button('confirm interrupted tender returned').click()
   await result(true)
   await state('ready')
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   assert.equal(await page.evaluate(()=>window.calls.receipt),beforeInterrupted.receipt)
   assert.equal(await page.evaluate(()=>window.calls.checkout),beforeInterrupted.checkout)

   // A lost checkout reply is distinct: only the backend may confirm the
   // exact pinned order was not booked. An absent receipt cannot clear it.
   await page.evaluate(()=>{window.resolveReceipt=false;window.results=[]})
   await button('verify').click()
   await result('matching')
   await button('checkout').click()
   await state('uncertain')
   await button('decline closure').click()
   assert.equal(await page.evaluate(()=>window.calls.close),0)
   await button('close unbooked').click()
   await page.waitForFunction(()=>window.calls.close===1&&document.querySelector('[data-busy]').dataset.busy==='no')
   await state('uncertain')
   assert.ok(await page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('upt-register-intent-v1:'))))
   await page.evaluate(()=>window.allowClose=true)
   await button('close unbooked').click()
   await state('closed-unbooked')
   await page.evaluate(()=>window.fixtureClosureAvailable=false)
   await button('next').click()
   await state('uncertain')
   assert.ok(await page.evaluate(()=>Object.keys(localStorage).some(key=>key.startsWith('upt-register-intent-v1:'))))
   await page.waitForFunction(()=>document.querySelector('[data-busy]').dataset.busy==='no')
   const readsBeforeClosureRetry=await page.evaluate(()=>window.calls.receipt)
   await page.evaluate(()=>window.fixtureClosureAvailable=true)
   await button('retry').click()
   await page.waitForFunction(before=>window.calls.receipt===before+1,readsBeforeClosureRetry)
   await state('closed-unbooked')
   await button('next').click()
   await state('ready')
   assert.equal(await page.evaluate(()=>window.calls.close),2)
   assert.equal(await page.evaluate(()=>window.calls.checkout),beforeInterrupted.checkout+1)
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   assert.deepEqual(errors,[])
   assert.equal(page.url(),path)
   console.log('PASS',station)
   await evidence?.finish(page)
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
