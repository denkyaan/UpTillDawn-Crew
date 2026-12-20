// Browser interaction with the real handover panel; server actions are synthetic.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {handoverSaveCopy} from '../../lib/operations/handover-save-receipt.ts'
const root=resolve(import.meta.dirname,'../..')
const locales=Object.keys(handoverSaveCopy)
const [actor,other,event,post,ready]=[1,2,3,4,5].map(n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'))
let bundle,browser
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1')
 if(url.pathname==='/fixture.js'){res.setHeader('content-type','application/javascript');return res.end(bundle)}
 const l=url.searchParams.get('locale')
 if(url.pathname!=='/operations'||!locales.includes(l))return res.writeHead(404).end()
 res.setHeader('content-type','text/html; charset=utf-8')
 res.end('<!doctype html><html lang="'+l+'"><meta name="viewport" content="width=device-width"><main></main><script src="/fixture.js"></script>')
})
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
const origin='http://127.0.0.1:'+server.address().port
try{
 const b=await build({absWorkingDir:root,write:false,bundle:true,jsx:'automatic',stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ShiftHandoverPanel} from './components/responsible/shift-handover-panel'
  createRoot(document.querySelector('main')).render(<ShiftHandoverPanel locale={document.documentElement.lang}
   userId="${actor}" scopes={[{eventId:"${event}",workplaceId:"${post}",eventName:"Fixture event",workplaceName:"Fixture post"}]}
   candidates={[{eventId:"${event}",workplaceId:"${post}",userId:"${other}",fullName:"Fixture colleague"}]}
   handovers={[{id:"${ready}",eventId:"${event}",workplaceId:"${post}",outgoingResponsibleId:"${other}",outgoingName:"Fixture colleague",
    incomingResponsibleId:"${actor}",incomingName:"Fixture account",status:"ready",openTaskIds:[],openIncidentIds:[],equipmentNotes:null,
    notes:"Existing fixture handover",createdAt:"2026-01-01T00:00:00Z",updatedAt:"2026-01-01T00:00:00Z",readyAt:null,acceptedAt:null,inventorySnapshot:null}]}
  />)
 `},plugins:[{name:'no-real-actions',setup(b){
  b.onResolve({filter:/^(@\/lib\/actions\/uptilldawn|next\/link)$/},args=>({path:args.path,namespace:'fixture'}))
  b.onLoad({filter:/^next\/link$/,namespace:'fixture'},()=>({loader:'jsx',resolveDir:root,contents:'export default constLink; function constLink(props){return <a {...props}/> }'}))
  b.onLoad({filter:/uptilldawn$/,namespace:'fixture'},()=>({contents:`
   async function simulate(type,form){
    (window.calls??=[]).push([type,Object.fromEntries(form)])
    await new Promise(resolve=>{window.releaseWrite=resolve})
    window.releaseWrite=null
    throw Error('Synthetic response lost')
   }
   export const saveShiftHandover=form=>simulate('save',form)
   export const acceptShiftHandover=form=>simulate('accept',form)
  `}))
 }}]})
 bundle=b.outputFiles[0].contents
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of locales)for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
  try{
   page.setDefaultTimeout(5000)
   await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   await page.goto(origin+'/operations?locale='+locale)
   const url=page.url()
   await page.locator('summary').click()
   const out=page.locator('form:has([name="incoming_user_id"])')
   const readyButton=out.locator('button[value=true]'),draft=out.locator('button[value=false]')
   const notes=out.locator('[name=notes]'),incoming=out.locator('[name=incoming_user_id]')
   await notes.fill('Persist this draft')
   await readyButton.click()
   assert.equal(await page.evaluate(()=>window.calls?.length??0),0)
   await draft.click()
   await page.waitForFunction(()=>typeof window.releaseWrite==='function')
   assert.equal(await readyButton.isDisabled(),true)
   assert.equal(await draft.isDisabled(),true)
   await out.evaluate(form=>form.dispatchEvent(new SubmitEvent('submit',{cancelable:true,bubbles:true,submitter:form.querySelector('button[value=false]')})))
   assert.equal(await page.evaluate(()=>window.calls.length),1)
   await page.evaluate(()=>window.releaseWrite())
   await out.getByRole('alert').filter({hasText:handoverSaveCopy[locale]}).waitFor()
   assert.equal(await notes.inputValue(),'Persist this draft')
   assert.equal(await incoming.inputValue(),'')
   await incoming.selectOption(other)
   await readyButton.click()
   await page.waitForFunction(()=>typeof window.releaseWrite==='function')
   await page.evaluate(()=>window.releaseWrite())
   await out.getByRole('alert').waitFor()
   assert.deepEqual(await page.evaluate(()=>window.calls.map(([type,value])=>[type,value.mark_ready,value.incoming_user_id,value.notes])),[
    ['save','false','','Persist this draft'],['save','true',other,'Persist this draft']
   ])
   const accept=page.locator('form:has([name=handover_id])')
   await accept.getByRole('button').click()
   await page.waitForFunction(()=>typeof window.releaseWrite==='function')
   assert.equal(await accept.getByRole('button').isDisabled(),true)
   await page.evaluate(()=>window.releaseWrite())
   await accept.getByRole('alert').filter({hasText:handoverSaveCopy[locale]}).waitFor()
   assert.deepEqual(await page.evaluate(()=>window.calls.slice(2)),[['accept',{handover_id:ready}]])
   assert.equal(page.url(),url)
   console.log(locale+' '+(mobile?'mobile':'desktop')+': draft, ready, accept and no duplicate writes')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
