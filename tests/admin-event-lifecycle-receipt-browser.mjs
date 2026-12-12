import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
const persisted={}
const requests=[]
const before=process.env.UPT_CHECKLIST_RECEIPT_BEFORE==='1'
const plugin={name:'checklist-fixture',setup(b){
 b.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'test-client',namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export const createClient=()=>({rpc:async(name,body)=>
  (await fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,...body})})).json()
 })`}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'event-checklist-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import {EventLifecyclePanel} from './components/events/event-lifecycle-panel'
 const p=new URLSearchParams(location.search),id=p.get('event')??'event-a'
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
  if(p.p_step==='concept'&&p.p_state==='complete'&&requests.length===2){
   res.setHeader('content-type','application/json');return res.end(JSON.stringify({data:{},error:null}))
  }
  let result=persisted[p.p_event]??{}
  if(p.name!=='upt_admin_event_lifecycle_set'||p.p_step==='budget'){
   res.setHeader('content-type','application/json');res.end(JSON.stringify({data:null,error:true}));return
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

const words={
 nl:['Opgeslagen.','Opslaan niet bevestigd. Probeer opnieuw.','Opnieuw proberen'],
 fr:['Enregistré.','Enregistrement non confirmé. Réessayez.','Réessayer'],
 en:['Saved.','Save not confirmed. Try again.','Try again'],
 de:['Gespeichert.','Speichern nicht bestätigt. Versuche es erneut.','Erneut versuchen'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [lang,[saved,failed,retry]] of Object.entries(words))for(const mobile of [false,true]){
  if(before&&(lang!=='nl'||mobile))continue
  requests.length=0
  delete persisted['event-a']
  const page=await browser.newPage({viewport:{width:mobile?390:1280,height:850},hasTouch:mobile,isMobile:mobile})
  try{
   page.setDefaultTimeout(7500)
   await page.goto(url+'?lang='+lang)
   const basics=page.locator('#event-step-basics'),concept=page.locator('#event-step-concept')
   await basics.getByRole('combobox').selectOption('blocked')
   await basics.getByText(saved,{exact:true}).waitFor()
   await concept.getByRole('combobox').selectOption('complete')
   if(before){
    await concept.getByText(saved,{exact:true}).waitFor()
    assert.equal(await concept.getByRole('combobox').inputValue(),'open')
    assert.equal(await basics.getByRole('combobox').inputValue(),'open')
    console.log('Reproduced an empty mutation receipt falsely reporting saved and clearing a confirmed checklist row')
    continue
   }
   await concept.getByText(failed,{exact:true}).waitFor()
   assert.equal(await concept.getByRole('combobox').inputValue(),'open')
   assert.equal(await basics.getByRole('combobox').inputValue(),'blocked')
   await concept.getByRole('combobox').selectOption('complete')
   await concept.getByText(saved,{exact:true}).waitFor()
   assert.equal(await concept.getByRole('combobox').inputValue(),'complete')
   await page.goto(url+'?lang='+lang+'&unavailable')
   await page.getByRole('alert').waitFor()
   const href=await page.getByRole('link',{name:retry,exact:true}).getAttribute('href')
   assert.equal(new URL(href,page.url()).href,page.url())
   assert.equal(await page.getByRole('combobox').count(),0)
   assert.deepEqual(requests.map(r=>[r.p_step,r.p_state]),[['basics','blocked'],['concept','complete'],['concept','complete']])
   console.log('PASS checklist ignores a false save receipt, keeps the prior status and can retry',lang,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
