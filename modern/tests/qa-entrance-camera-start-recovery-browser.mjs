import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const native=process.env.UPT_NATIVE_CAM==='1'
const origin='http://127.0.0.1:'+(native?39598:39597),bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:native?'native-entrance-camera-recovery':'entrance-camera-start-recovery',
 tracked:[native?'modern/src/components/weeztix-scanner.tsx':'components/crew/weeztix-scanner-panel.tsx','lib/request-deadline.ts'],bundleUrl})
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,write:false,bundle:true,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 ${native?"import Scanner from './modern/src/components/weeztix-scanner'":"import {WeeztixScannerPanel as Scanner} from './components/crew/weeztix-scanner-panel'"}
 const root=createRoot(document.querySelector('main'))
 window.fixtureUnmount=()=>root.unmount()
 root.render(<Scanner ${native?'':'eventName="Synthetic entrance"'}
 eventId="11111111-1111-4111-8111-111111111111" workplaceId="22222222-2222-4222-8222-222222222222"/>)
 `},alias:native?{react:resolve(root,'node_modules/react'),'react-dom':resolve(root,'node_modules/react-dom')}:undefined,
 nodePaths:[resolve(root,'modern/node_modules')],define:{'process.env.NODE_ENV':'"production"',
 ...Object.fromEntries(Object.entries({VITE_MIGRATION_ALLOW_WRITES:'true',VITE_MIGRATION_SCANNING_ENABLED:'true',
 VITE_SUPABASE_URL:'http://127.0.0.1:54321',VITE_SUPABASE_ANON_KEY:'sb_publishable_loopback_only'}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)]))}})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const nativeWords={
 nl:['Camera starten','Camera stoppen','QR-lezer voorbereiden…','Geen cameratoegang. Gebruik de handmatige code.','Ticketcode handmatig','Richt de camera op de QR-code.'],
 fr:['Démarrer la caméra','Arrêter la caméra','Préparation du lecteur QR…','Caméra indisponible. Utilisez le code manuel.','Code billet manuel','Présentez le QR code à la caméra.'],
 en:['Start camera','Stop camera','Loading QR reader…','Camera unavailable. Use manual entry.','Manual ticket barcode','Point the camera at the QR code.'],
 de:['Kamera starten','Kamera stoppen','QR-Leser wird geladen…','Kamera nicht verfügbar. Code manuell eingeben.','Ticketcode manuell','QR-Code vor die Kamera halten.'],
}
const words={
 nl:['Camera starten','Camera stoppen','Camera voorbereiden…','Camera niet beschikbaar. Voer de ticketcode handmatig in.','Barcode handmatig invoeren','Richt de camera op de QR-code.'],
 fr:['Démarrer la caméra','Arrêter la caméra','Préparation de la caméra…','Caméra indisponible. Saisissez le code manuellement.','Saisir le code manuellement','Placez le QR code devant la caméra.'],
 en:['Start camera','Stop camera','Preparing camera…','Camera unavailable. Enter the code manually.','Enter ticket barcode','Point the camera at the QR code.'],
 de:['Kamera starten','Kamera stoppen','Kamera wird vorbereitet…','Kamera nicht verfügbar. Code manuell eingeben.','Ticketcode eingeben','QR-Code vor die Kamera halten.'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[open,close,waiting,unavailable,manual,ready]] of Object.entries(native?nativeWords:words))await Promise.all([false,true].map(async mobile=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  let releaseDecoder
  try{
   page.setDefaultTimeout(7500)
   await page.clock.install()
   await page.addInitScript(()=>{
    window.requests=[]
    window.stops=[]
    window.fixtureStream=id=>{
     const track=Object.assign(new EventTarget(),{readyState:'live',stop(){this.readyState='ended';window.stops.push(id)}})
     window.fixtureTrack=track
     return {getTracks:()=>[track],getVideoTracks:()=>[track]}
    }
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia(){
     return new Promise(resolve=>window.requests.push(resolve))
    }}})
    Object.defineProperty(HTMLMediaElement.prototype,'srcObject',{configurable:true,writable:true,value:null})
    HTMLMediaElement.prototype.play=()=>Promise.resolve()
   })
   let unexpected=0,decoderReads=0
   await page.route('**/*',async r=>{
    const url=r.request().url()
    if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
    if(url===origin+'/entrance')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
    if(url===origin+'/vendor/jsqr-1.4.0.js'){
     decoderReads++
     if(decoderReads===1)await new Promise(resolve=>{releaseDecoder=resolve})
     return r.fulfill({contentType:'text/javascript',body:'window.jsQR=()=>null'}).catch(()=>{})
    }
    unexpected++;return r.abort()
   })
   await evidence?.start(page)
   await page.goto(origin+'/entrance',{waitUntil:'domcontentloaded'})
   const start=page.getByRole('button',{name:open,exact:true}),stop=page.getByRole('button',{name:close,exact:true})
   const loading=native?page.getByRole('button',{name:waiting,exact:true}):page.getByRole('status').getByText(waiting,{exact:true})
   const tap=target=>mobile?target.tap():target.click()
   await tap(start)
   await loading.waitFor()
   for(let poll=0;!releaseDecoder&&poll<100;poll++)await new Promise(resolve=>setTimeout(resolve,10))
   assert.equal(typeof releaseDecoder,'function')
   await tap(stop)
   await start.waitFor()
   assert.equal(await page.locator('script[src="/vendor/jsqr-1.4.0.js"]').count(),0)
   releaseDecoder()
   assert.deepEqual(await page.evaluate(()=>window.requests),[])

   await tap(start)
   await page.waitForFunction(()=>window.requests.length===1)
   await page.clock.fastForward(31000)
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor()
   assert.equal(await start.isEnabled(),true)
   assert.equal(await page.getByRole('textbox',{name:manual,exact:true}).isEnabled(),true)
   await page.evaluate(()=>window.requests[0](window.fixtureStream('timed out')))
   await page.waitForFunction(()=>window.stops.includes('timed out'))

   await tap(start)
   await page.waitForFunction(()=>window.requests.length===2)
   await tap(stop)
   await start.waitFor()
   await tap(start)
   await page.waitForFunction(()=>window.requests.length===3)
   await page.evaluate(()=>window.requests[1](window.fixtureStream('cancelled')))
   await page.waitForFunction(()=>window.stops.includes('cancelled'))
   await page.evaluate(()=>window.requests[2](window.fixtureStream('live')))
   await page.getByText(ready,{exact:true}).waitFor()
   assert.equal(await loading.isVisible(),false)
   assert.deepEqual(await page.evaluate(()=>window.stops),['timed out','cancelled'])
   await page.evaluate(()=>{
    window.fixtureTrack.readyState='ended'
    window.fixtureTrack.dispatchEvent(new Event('ended'))
   })
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor({timeout:1800})
   await start.waitFor()
   await page.waitForFunction(()=>window.stops.includes('live'))

   const uncaught=[]
   page.on('pageerror',error=>uncaught.push(error.message))
   const draft=page.getByRole('textbox',{name:manual,exact:true})
   await draft.fill('synthetic-unsubmitted-qr')
   await page.evaluate(()=>{
    let position=0
    Object.defineProperties(HTMLVideoElement.prototype,{
     readyState:{configurable:true,get:()=>2},
     videoWidth:{configurable:true,get:()=>64},
     videoHeight:{configurable:true,get:()=>64},
    })
    HTMLVideoElement.prototype.getVideoPlaybackQuality=()=>({totalVideoFrames:++position})
    HTMLCanvasElement.prototype.getContext=()=>({drawImage(){},getImageData(){return {data:new Uint8ClampedArray(64*64*4)}}})
    window.jsQR=()=>{throw new Error('incompatible camera frame decoder')}
   })
   await tap(start)
   await page.waitForFunction(()=>window.requests.length===4)
   await page.evaluate(()=>window.requests[3](window.fixtureStream('decoder failed')))
   await page.clock.fastForward(250)
   await page.getByRole('alert').getByText(unavailable,{exact:true}).waitFor({timeout:1800})
   await page.waitForFunction(()=>window.stops.includes('decoder failed'))
   assert.deepEqual(uncaught,[])
   assert.equal(await draft.isEnabled(),true)
   assert.equal(await draft.inputValue(),'synthetic-unsubmitted-qr')

   await tap(start)
   await page.waitForFunction(()=>window.requests.length===5)
   assert.equal(await page.evaluate(()=>window.jsQR()),null,'restart replaces the failed decoder before requesting the camera')
   await page.evaluate(()=>{window.fixtureUnmount();window.requests[4](window.fixtureStream('unmounted'))})
   await page.waitForFunction(()=>window.stops.includes('unmounted'))
   assert.equal(unexpected,0)
   await evidence?.finish(page)
   console.log('PASS camera cancel, deadline, decoder crash, draft preservation and restart',locale,mobile?'mobile':'desktop')
  }finally{releaseDecoder?.();await page.close()}
 }))
 evidence?.write()
}finally{await browser.close()}
