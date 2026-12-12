import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {build} from 'esbuild'
import {resolve} from 'node:path'

const root=resolve(import.meta.dirname,'../..')
const {outputFiles:[bundle]}=await build({bundle:true,absWorkingDir:root,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {FacebookEventField} from './components/events/facebook-event-field'
  const firstUrl='https://www.facebook.com/events/1000'
  const secondUrl='https://www.facebook.com/events/2000'
  window.fixture={firstUrl,secondUrl,calls:[],submitted:0}
  const sample=(sourceUrl,name)=>({sourceUrl,name,venue:'Fictieve hal',address:'Fictieve straat 1',startAt:'2026-12-11T18:00:00Z',endAt:'2026-12-11T23:00:00Z',imageUrl:null})
  window.fetch=(raw,{signal})=>{
   const url=new URL(raw,location.href).searchParams.get('url')
   window.fixture.calls.push(url)
   const result=new Response(JSON.stringify({event:sample(url,url===firstUrl?'Oude aanvraag':'Nieuw evenement')}),
    {headers:{'Content-Type':'application/json'}})
   if(url===firstUrl){
    window.fixture.firstSignal=signal
    // Deliberately complete the first result after cancellation; transport
    // cancellation alone must not be the only guard against stale data.
    return new Promise(resolve=>{window.fixture.completeFirst=()=>resolve(result)})
   }
   return Promise.resolve(result)
  }
  createRoot(document.querySelector('main')).render(<form onSubmit={e=>{e.preventDefault();window.fixture.submitted++}}>
   <FacebookEventField/><button type="submit">Evenement opslaan</button>
  </form>)
 `},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-image',setup(plugin){
  plugin.onResolve({filter:/^next\/image$/},()=>({path:'image',namespace:'fixture'}))
  plugin.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export default function Placeholder(){return null}'}))
 }}]})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']})
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'nl-BE'})
 await page.addInitScript(()=>{
  Object.defineProperty(AbortSignal,'any',{configurable:true,value:undefined})
  Object.defineProperty(AbortSignal,'timeout',{configurable:true,value:undefined})
 })
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 await page.route('http://127.0.0.1:39581/**',route=>route.fulfill(route.request().url().endsWith('/bundle.js')
   ?{contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)}
   :{contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="nl"><main></main><script src="/bundle.js"></script></html>'}))
 await page.goto('http://127.0.0.1:39581/events')
 const input=page.locator('input[name="facebook_event_url"]')
 await input.fill('https://www.facebook.com/events/1000')
 await input.press('Enter')
 await page.waitForFunction(()=>window.fixture.calls.length===1)
 assert.equal(await page.evaluate(()=>window.fixture.submitted),0)
 await input.fill('https://www.facebook.com/events/2000')
 await page.getByRole('button',{name:'IMPORTEREN',exact:true}).click()
 await page.getByText('Nieuw evenement',{exact:false}).waitFor()
 await page.evaluate(()=>window.fixture.completeFirst())
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 assert.equal(await input.inputValue(),'https://www.facebook.com/events/2000')
 assert.equal(await page.getByText('Oude aanvraag',{exact:false}).count(),0)
 assert.deepEqual(await page.evaluate(()=>({aborted:window.fixture.firstSignal.aborted,calls:window.fixture.calls,submits:window.fixture.submitted})),{
  aborted:true,calls:['https://www.facebook.com/events/1000','https://www.facebook.com/events/2000'],submits:0,
 })
 await page.getByRole('button',{name:'Evenement opslaan',exact:true}).click()
 assert.equal(await page.evaluate(()=>window.fixture.submitted),1)
 assert.deepEqual(errors,[])
 console.log('PASS: Enter previews without saving; replacing a link aborts the old request and a late response cannot overwrite it')
}finally{await browser.close()}
