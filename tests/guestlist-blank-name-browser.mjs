import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const fixture=await build({stdin:{sourcefile:'guestlist-blank-name.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {GuestlistCreateForm} from './components/crew/guestlist-create-form'
 const locale=new URLSearchParams(location.search).get('locale')
 createRoot(document.querySelector('main')).render(<GuestlistCreateForm eventId="local-event" locale={locale}>
  <label>Guest <input name="name" required /></label><label>Notes <input name="notes" /></label>
 </GuestlistCreateForm>)
`},jsx:'automatic',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'fixture-local-transport',setup(b){
  b.onResolve({filter:/^@\/lib\/(actions\/guestlist|supabase\/crew-client)$/},args=>({path:args.path,namespace:'fixture'}))
  b.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path.includes('actions')
   ? 'export async function addGuestlistEntry(form){globalThis.guestWrites=(globalThis.guestWrites||[]).concat([[form.get("name"),form.get("notes")]])}'
   : 'export function createClient(){throw Error("No database client allowed")}'
  }))
 }}]})
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(fixture.outputFiles[0].contents)}
 res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
const labels={nl:'Vul de naam van de gast in.',en:'Enter the guest’s name.',fr:'Indiquez le nom de l’invité.',de:'Gib den Namen des Gastes ein.'}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const tests=Object.entries(labels).flatMap(([locale,error])=>[false,true].map(mobile=>({locale,error,mobile})))
 await Promise.all(tests.map(async({locale,error,mobile})=>{
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   const target=origin+'/?locale='+locale
   await page.goto(target)
   const name=page.locator('input[name=name]'),notes=page.locator('input[name=notes]'),submit=page.locator('button[type=submit]')
   await notes.fill('Preserve draft note')
   await name.fill('   ')
   await submit.click()
   await page.getByRole('alert').getByText(error,{exact:true}).waitFor()
   assert.equal(await submit.isEnabled(),true)
   assert.equal(await name.evaluate(element=>element===document.activeElement),true)
   assert.equal(await notes.inputValue(),'Preserve draft note')
   assert.deepEqual(await page.evaluate(()=>globalThis.guestWrites??[]),[])
   await name.fill('Fixture guest')
   assert.equal(await page.getByRole('alert').count(),0)
   await submit.click()
   await page.waitForFunction(()=>globalThis.guestWrites?.length===1)
   assert.deepEqual(await page.evaluate(()=>globalThis.guestWrites),[['Fixture guest','Preserve draft note']])
   assert.equal(page.url(),target)
   console.log('PASS guestlist blank-name correction and retained draft',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }))
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
