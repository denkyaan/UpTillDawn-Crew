import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
const persisted={}
const requests=[]
const before=process.env.UPT_CHECKLIST_RECEIPT_BEFORE==='1'
let checkFailed=false,observedHold=null
const plugin={name:'checklist-fixture',setup(b){
 b.onResolve({filter:/^@\/lib\/supabase\/crew-client$/},()=>({path:'test-client',namespace:'fixture'}))
 b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export const createClient=()=>({rpc(name,body){
  let retry,signal
  const q={retry(value){retry=value;return q},abortSignal(value){signal=value;return q},then(resolve,reject){
   return fetch('/rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,...body,retry}),signal})
    .then(res=>res.json()).then(resolve,reject)
  }}
  return q
 }})`}))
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
  const result=persisted[p.p_event]??{}
  if(p.name==='upt_admin_event_lifecycle_get'){
   const data=checkFailed?{data:null,error:{code:'timeout'}}:{data:result,error:null}
   checkFailed=false
   res.setHeader('content-type','application/json');res.end(JSON.stringify(data));return
  }
  if(p.name!=='upt_admin_event_lifecycle_set'||p.p_step==='budget'){
   res.setHeader('content-type','application/json');res.end(JSON.stringify({data:null,error:{code:'22023'}}));return
  }
  if(p.p_state==='open')delete result[p.p_step]
  else result[p.p_step]={state:p.p_state,updatedAt:'2026-12-04T20:00:00Z'}
  persisted[p.p_event]=result
  if(p.p_step==='basics'&&p.p_state==='complete'){
   observedHold?.()
   return
  }
  res.setHeader('content-type','application/json');res.end(JSON.stringify({data:result,error:null}));return
 }
 res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script type="module" src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const url=`http://127.0.0.1:${server.address().port}`

const words={
 nl:['Opgeslagen.','Opslaan niet bevestigd. Controleer eerst de status.','Opnieuw proberen','Status controleren','Status gecontroleerd. Er is niets opnieuw opgeslagen.'],
 fr:['Enregistré.','Enregistrement non confirmé. Vérifiez d’abord son statut.','Réessayer','Vérifier le statut','Statut vérifié. Aucune modification n’a été enregistrée à nouveau.'],
 en:['Saved.','Save not confirmed. Check its status first.','Try again','Check status','Status checked. No change was saved again.'],
 de:['Gespeichert.','Speichern nicht bestätigt. Prüfe zuerst den Status.','Erneut versuchen','Status prüfen','Status geprüft. Es wurde nichts erneut gespeichert.'],
}
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const [lang,[saved,failed,retry,check,checked]] of Object.entries(words))for(const mobile of [false,true]){
  if(before&&(lang!=='nl'||mobile))continue
  requests.length=0
  delete persisted['event-a']
  const page=await browser.newPage({viewport:{width:mobile?390:1280,height:850},hasTouch:mobile,isMobile:mobile})
  try{
   page.setDefaultTimeout(7500)
   await page.clock.install()
   await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort())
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
   assert.equal(await concept.getByRole('combobox').isDisabled(),true,'an ambiguous save must not allow replay before checking the persisted status')
   assert.equal(await basics.getByRole('combobox').isDisabled(),true)
   const checkConcept=concept.getByRole('button',{name:check,exact:true})
   const checkStatus=async button=>{
    await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname==='/rpc'),
     mobile?button.tap():button.click()])
   }
   checkFailed=true
   await checkStatus(checkConcept)
   await concept.getByText(failed,{exact:true}).waitFor()
   assert.equal(await concept.getByRole('combobox').isDisabled(),true)
   assert.equal(await basics.getByRole('combobox').inputValue(),'blocked')
   await checkStatus(checkConcept)
   await concept.getByText(checked,{exact:true}).waitFor()
   await concept.getByRole('combobox').selectOption('complete')
   await concept.getByText(saved,{exact:true}).waitFor()
   assert.equal(await concept.getByRole('combobox').inputValue(),'complete')
   const held=new Promise(resolve=>{observedHold=resolve})
   const aborted=page.waitForEvent('requestfailed',{predicate:request=>request.postDataJSON()?.p_step==='basics'})
   await basics.getByRole('combobox').selectOption('complete')
   await held
   await page.clock.fastForward(8150)
   await aborted
   await basics.getByText(failed,{exact:true}).waitFor()
   assert.equal(await basics.getByRole('combobox').inputValue(),'blocked')
   assert.equal(await basics.getByRole('combobox').isDisabled(),true)
   await checkStatus(basics.getByRole('button',{name:check,exact:true}))
   await basics.getByText(saved,{exact:true}).waitFor()
   assert.equal(await basics.getByRole('combobox').inputValue(),'complete')
   assert.equal(await concept.getByRole('combobox').inputValue(),'complete')
   await page.goto(url+'?lang='+lang+'&unavailable')
   await page.getByRole('alert').waitFor()
   const href=await page.getByRole('link',{name:retry,exact:true}).getAttribute('href')
   assert.equal(new URL(href,page.url()).href,page.url())
   assert.equal(await page.getByRole('combobox').count(),0)
   const set='upt_admin_event_lifecycle_set',get='upt_admin_event_lifecycle_get'
   assert.deepEqual(requests.map(r=>[r.name,r.p_step,r.p_state]),[
    [set,'basics','blocked'],[set,'concept','complete'],[get,undefined,undefined],[get,undefined,undefined],
    [set,'concept','complete'],[set,'basics','complete'],[get,undefined,undefined],
   ])
   assert.ok(requests.every(r=>r.p_event==='event-a'&&r.retry===false))
   console.log('PASS checklist preserves state and rechecks uncertain changes without replay',lang,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(r=>server.close(r))}
