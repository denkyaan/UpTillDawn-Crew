import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const {outputFiles}=await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ArchiveCenter} from './components/events/archive-center'
  import {ArchiveEventButton} from './components/events/archive-event-button'
  const id='11111111-1111-4111-8111-111111111111',name='Fixture weekend'
  const item={id,name,venue:'Fixture club',startAt:'2026-12-25T19:00:00Z',endAt:'2026-12-26T05:00:00Z'}
  createRoot(document.querySelector('main')).render(location.search.includes('restore')
   ?<ArchiveCenter events={[item]} locale="nl"/>
   :<ArchiveEventButton eventId={id} eventName={name} eventStatus="published"/>)
 `},bundle:true,jsx:'automatic',write:false,define:{'process.env.NODE_ENV':'"development"'},
 plugins:[{name:'fake-event-actions-loopback-only',setup(builder){
  builder.onResolve({filter:/^(next\/link|@\/lib\/actions\/events)$/},args=>({path:args.path,namespace:'local'}))
  builder.onLoad({filter:/.*/,namespace:'local'},args=>({contents:args.path==='next/link'?'export default ()=>null':`
   const invoke=(action,fd)=>fetch('/fixture-write',{method:'POST',body:JSON.stringify({action,data:Object.fromEntries(fd)})})
    .then(response=>{if(!response.ok)throw Error('Fixture network interruption');return response.json()})
   export const archiveEventWithState=(_,data)=>invoke('archive',data)
   export const restoreEventWithState=(_,data)=>invoke('restore',data)
  `,loader:'js'}))
  builder.onResolve({filter:/^@\//},args=>builder.resolve(resolve(process.cwd(),args.path.slice(2)),{kind:args.kind,resolveDir:process.cwd()}))
 }}],
})
const server=createServer((request,response)=>{
 if(request.url==='/fixture.js'){
  response.setHeader('content-type','text/javascript');return response.end(outputFiles[0].contents)
 }
 response.setHeader('content-type','text/html');response.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(done=>server.listen(0,'127.0.0.1',done))
const origin='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const action of ['archive','restore'])for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:900}})
  const label=action==='archive'?'Archiveren':'Herstellen'
  const writes=[]
  let uncertain=false
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url())
   if(url.origin!==origin)return route.abort()
   if(url.pathname!=='/fixture-write')return route.continue()
   writes.push(route.request().postDataJSON())
   if(!uncertain)return route.fulfill({json:{error:'Fixture rejected before changes'}})
   if(action==='archive')return route.fulfill({json:{error:'Fixture missing confirmation',unconfirmed:true}})
   return route.fulfill({status:503})
  })
  await page.goto(origin+'/events?'+action)
  await page.getByRole('button',{name:label,exact:true}).click()
  const dialog=page.getByRole('dialog'),submit=dialog.getByRole('button',{name:label.toUpperCase(),exact:true})
  const note=dialog.locator('textarea')
  await note.fill('Keep this fixture note')
  await submit.click()
  await dialog.getByText('Fixture rejected before changes').waitFor()
  assert.equal(await submit.isEnabled(),true)
  assert.equal(await note.inputValue(),'Keep this fixture note')
  uncertain=true
  await submit.click()
  const status=dialog.getByRole('button',{name:'Status vernieuwen'})
  await status.waitFor()
  assert.match(await dialog.getByRole('alert').innerText(),action==='archive'?/missing confirmation/:/niet worden bevestigd/)
  assert.equal(await note.inputValue(),'Keep this fixture note')
  assert.equal(await submit.isEnabled(),false)
  // A keyboard submission or a queued form action may not replay it either.
  await dialog.locator('form').evaluate(form=>form.requestSubmit())
  assert.equal(await submit.isEnabled(),false)
  assert.equal(writes.length,2)
  assert.equal(writes[1].action,action)
  assert.equal(writes[1].data.reason,'Keep this fixture note')
  if(action==='archive')assert.equal(writes[1].data.force,'on')
  const reloaded=page.waitForNavigation()
  await status.click()
  await reloaded
  assert.equal(page.url(),origin+'/events?'+action)
  assert.equal(writes.length,2)
  await page.close()
  console.log('PASS '+action+' '+width+' retains input; refresh never replays')
 }
}finally{await browser.close();server.close()}
