import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
const persisted={}
const firstEvent='41c1d478-d738-4648-8824-f9ccf21ca701',secondEvent='d4e22682-f91f-4d6e-85ea-677123ef9161'
const requests=[]
const plugin={name:'checklist-fixture',setup(b){
 b.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'test-client',namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export const createClient=()=>({rpc:async(name,body)=>
  (await fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,...body})})).json()
 })`}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'event-checklist-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {EventLifecyclePanel} from './components/events/event-lifecycle-panel'
 const p=new URLSearchParams(location.search),id=p.get('event')??'${firstEvent}'
 const initial=await (await fetch('/initial?event='+id)).json()
 createRoot(document.querySelector('main')).render(<EventLifecyclePanel event={{id,status:p.get('status')??'draft',startAt:'2026-12-29T20:00:00Z',endAt:'2026-12-30T04:30:00Z'}}
 locale={p.get('lang')??'nl'} automatic={{saved:true}} initial={initial} unavailable={p.has('unavailable')}/>)
`},jsx:'automatic',bundle:true,format:'esm',write:false,outfile:'fixture.js',plugins:[plugin]})
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');res.end(outputFiles[0].contents);return}
 if(req.url.startsWith('/initial?')){
  const event=new URL(req.url,'http://fixture').searchParams.get('event')
  res.setHeader('content-type','application/json');res.end(JSON.stringify(persisted[event]??{}));return
 }
 if(req.url==='/rpc'){
  let data=''
  for await(const chunk of req)data+=chunk
  const p=JSON.parse(data)
  requests.push(p)
  let result=persisted[p.p_event]??{}
  if(p.name!=='upt_admin_event_lifecycle_set'||p.p_step==='budget'){
   res.setHeader('content-type','application/json');res.end(JSON.stringify({data:null,error:{code:"22023"}}));return
  }
  if(p.p_state==='open')delete result[p.p_step]
  else result[p.p_step]={state:p.p_state,updatedAt:'2026-12-04T20:00:00Z'}
  persisted[p.p_event]=result
  res.setHeader('content-type','application/json');res.end(JSON.stringify({data:result,error:null}));return
 }
 res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script type="module" src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url=`http://127.0.0.1:${server.address().port}`
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 const desktop=await browser.newPage({viewport:{width:1280,height:850}})
 await desktop.goto(url)
 await desktop.getByRole('heading',{name:'Checklist van A tot Z'}).waitFor()
 const automatic=desktop.locator('#event-step-saved')
 assert.equal(await automatic.getByText('In orde',{exact:true}).isVisible(),true)
 assert.equal(await automatic.locator('select').count(),0)
 const artistPanel=desktop.locator('summary').filter({hasText:'Artiesten boeken'})
 await artistPanel.click()
 const booking=desktop.locator('#event-step-artistContract')
 await booking.getByRole('combobox').selectOption('blocked')
 await booking.getByRole('status').waitFor()
 assert.equal(await booking.getByRole('combobox').inputValue(),'blocked')
 assert.equal(await booking.getByRole('link').getAttribute('href'),'/events/'+firstEvent+'/command?artists=list')
 await desktop.locator('summary').filter({hasText:'Budget en afspraken'}).click()
 const budget=desktop.locator('#event-step-budget')
 await budget.getByRole('combobox').selectOption('complete')
 assert.equal(await budget.getByRole('alert').textContent(),'Niet opgeslagen. Probeer opnieuw.')
 assert.equal(await budget.getByRole('combobox').inputValue(),'open')
 await desktop.reload()
 await artistPanel.click()
 assert.equal(await booking.getByRole('combobox').inputValue(),'blocked')
 await booking.getByRole('combobox').selectOption('complete')
 await booking.getByRole('status').waitFor()
 assert.equal(persisted[firstEvent].artistContract.state,'complete')
 const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1})
 await phone.goto(url+'?event='+secondEvent)
 await phone.locator('summary').filter({hasText:'Artiesten boeken'}).tap()
 assert.equal(await phone.locator('#event-step-artistContract').getByRole('combobox').inputValue(),'open')
 await phone.goto(url+'?lang=fr&status=archived')
 await phone.getByRole('heading',{name:'Checklist de A à Z'}).waitFor()
 assert.equal(await phone.getByRole('combobox').count(),0)
 await phone.goto(url+'?unavailable')
 await phone.getByRole('alert').waitFor()
 assert.equal(await phone.getByRole('combobox').count(),0)
 assert.deepEqual(requests.map(r=>[r.p_event,r.p_step,r.p_state]),[[firstEvent,'artistContract','blocked'],[firstEvent,'budget','complete'],[firstEvent,'artistContract','complete']])
 console.log('Event lifecycle UI: preparation, next step, separate artist actions, event-specific persistence, recoverable failure, mobile sections and read-only archives.')
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
