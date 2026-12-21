import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39594',bundleUrl=origin+'/fixture.js'
const plan=browserEvidencePlan({root,fixture:'register-tile-gesture',tracked:['components/crew/paper-bar-register.tsx','components/crew/paper-token-register.tsx','lib/venue/bar-tile-gesture.ts'],bundleUrl})
const {outputFiles}=await build({outfile:'fixture.js',...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {useState} from 'react'
 import {createRoot} from 'react-dom/client'
 import {PaperBarRegister,MerchTileRegister} from './components/crew/paper-bar-register'
 import {TokenAmountTile} from './components/crew/paper-token-register'
 const locale=new URL(location.href).searchParams.get('locale')
 const sale=async()=>{window.sales++;return false}
 const bulk=new URL(location.href).searchParams.has('bulk')
 window.sales=0;window.cashChecks=[]
 function Tokens(){const [count,setCount]=useState(0);return <TokenAmountTile amount="€10" quantity="Fixture" helpId="help" count={count} change={delta=>setCount(c=>Math.max(0,c+delta))}/>}
 function Register(){return <>
  <div id="outside">Not a cashier control</div>
  <div id="bar"><PaperBarRegister products={[{id:'cola',name:'Fixture cola',available:5,menu:'softs',vouchers:2}]} locale={locale} recordOrder={sale}/></div>
  <div id="merch"><MerchTileRegister products={[{id:'shirt',name:'Fixture shirt',available:bulk?1002:5,menu:'t-shirts',priceCents:500}]} locale={locale} recordOrder={sale}
   cashOnly={bulk} checkCash={bulk?async lines=>{window.cashChecks.push(lines);return 'matching'}:undefined}/></div>
  <div id="tokens"><Tokens/></div>
 </>}
 createRoot(document.querySelector('main')).render(<Register/>)
 `},define:{'process.env.NODE_ENV':'"production"'}})
const output=extension=>outputFiles.find(f=>f.path.endsWith(extension)).contents
const evidence=plan.track(outputFiles)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const locale of ['nl','fr','en','de'])for(const mobile of [false,true]){
  const context=await browser.newContext({locale,viewport:{width:mobile?390:1100,height:850},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const page=await context.newPage()
   const unexpected=[]
   const bulk=process.env.UPT_STAFF_MERCH_LIMIT
   const path=origin+'/?locale='+locale+(bulk?'&bulk=1':'')
   await page.route('**/*',r=>{
    const url=r.request().url()
    if(url===path)return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/fixture.css"><main></main><script src="/fixture.js"></script>'})
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(output('.js'))})
    if(url===origin+'/fixture.css')return r.fulfill({contentType:'text/css',body:Buffer.from(output('.css'))})
    unexpected.push(url);return r.abort()
   })
   await evidence?.start(page)
   await page.goto(path)
   if(bulk){
    const merch=page.locator('#merch')
    const tile=merch.getByRole('button',{name:/^Fixture shirt,/})
    await tile.waitFor()
    await tile.evaluate(el=>{for(let i=0;i<1001;i++)el.click()})
    const amount=bulk==='before'?1001:1000
    await page.waitForFunction(expected=>document.querySelector('#merch button[data-selected="true"]')?.getAttribute('aria-label')?.endsWith(': '+expected),amount)
    const cash=merch.getByRole('button',{name:{nl:'Cash',en:'Cash',fr:'Espèces',de:'Bar'}[locale],exact:true})
    if(bulk==='before')assert.equal(await cash.isDisabled(),true,'an impossible basket has blocked cash confirmation')
    else{
     assert.equal(await cash.isEnabled(),true)
     await tile.press('-')
     assert.match(await tile.getAttribute('aria-label'),/: 999$/)
     await tile.press('Enter')
     assert.match(await tile.getAttribute('aria-label'),/: 1000$/)
     await cash.click()
     assert.deepEqual(await page.evaluate(()=>window.cashChecks),[[{productId:'shirt',quantity:1000,price:500}]])
    }
    assert.deepEqual(unexpected,[])
    assert.equal(await page.evaluate(()=>window.sales),0)
    await evidence?.finish(page)
    console.log(bulk==='before'?'RED merchandise basket exceeds the signed receipt limit':'PASS cash-only merchandise quantity matches its signed receipt limit',locale,mobile?'mobile':'desktop')
    continue
   }
   const touch=mobile?await context.newCDPSession(page):null
   for(const [section,label] of [['bar','^Fixture cola,'],['merch','^Fixture shirt,'],['tokens','^€10, Fixture:']]){
    const tile=page.locator('#'+section).getByRole('button',{name:new RegExp(label)})
    await tile.waitFor()
    const quantity=async expected=>assert.match(await tile.getAttribute('aria-label'),new RegExp(': '+expected+'$'))
    if(mobile){await tile.tap();await tile.tap()}else{await tile.click();await tile.click()}
    await quantity(2)
    const box=await tile.boundingBox()
    const x=Math.floor(box.x+box.width/2),y=Math.floor(box.y+box.height/2)
    const outside=x>25?5:Math.floor(box.x+box.width+10)
    if(touch){
     const gesture=async type=>await touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
     await gesture('touchStart');await new Promise(r=>setTimeout(r,470));await gesture('touchEnd')
    }else{
     await page.mouse.move(x,y);await page.mouse.down()
     await new Promise(r=>setTimeout(r,470));await page.mouse.up()
    }
    await quantity(1)
    if(!mobile){
     await page.mouse.move(x,y);await page.mouse.down()
     assert.ok(outside<box.x||outside>box.x+box.width)
     await page.mouse.move(outside,y);await page.mouse.move(x,y)
     await new Promise(r=>setTimeout(r,470));await page.mouse.up()
     await quantity(1)
    }
    await tile.press('-');await quantity(0);await tile.press('Enter');await quantity(1)
   }
   assert.deepEqual(unexpected,[])
   assert.equal(await page.evaluate(()=>window.sales),0)
   await evidence?.finish(page)
   console.log('PASS cashier tile tap, hold, keyboard and desktop pointer leave',locale,mobile?'mobile':'desktop')
  }finally{await context.close()}
 }
 evidence?.write()
}finally{await browser.close()}
