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
 window.calls={load:0,checkout:0,receipt:0,abort:0}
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
   receipt:async ref=>{window.calls.receipt++;return window.resolveReceipt?
    {status:'found',receipt:{...ref,receiptId:id(6)}}:{status:'absent'}},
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
   await page.evaluate(()=>window.catalogue='ready')
   await button('retry').click()
   await state('ready')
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
   await button('checkout').click()
   await state('uncertain')
   await button('checkout').click()
   assert.equal(await page.evaluate(()=>window.calls.checkout),1)
   await button('retry').click()
   await page.waitForFunction(()=>window.calls.receipt===1)
   await state('uncertain')
   await page.evaluate(()=>window.resolveReceipt=true)
   await button('retry').click()
   await state('confirmed')
   await button('next').click()
   await state('ready')
   assert.deepEqual(await page.evaluate(()=>Object.keys(localStorage)),[])
   assert.deepEqual(errors,[])
   assert.equal(page.url(),path)
   console.log('PASS',station)
   await evidence?.finish(page)
  }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser.close()}
