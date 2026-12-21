/** The real Operations controls with local synthetic report reads and acknowledgement receipts. */
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39716', bundleUrl=origin+'/incident.js'
const plan=browserEvidencePlan({root,fixture:'worker-incident-acknowledgment',bundleUrl,tracked:['modern/src/screens/operations.tsx']})
const modules={
 session:`export const useSession=()=>({identity:{id:"local-staff"}})`,
 'use-private-query':`import {useState} from "react"
  export function usePrivateQuery(_uid,scope){
   const initial=()=>scope==="my-incidents"?[{id:"fixture",status:"open",urgency:"Fixture report",description:"Fixture water leak"}]:[]
   const [view,setView]=useState({data:initial(),loading:false,error:null})
   return {...view,refresh(){
    window.reads++
    setView({loading:true,data:null,error:null})
    setTimeout(()=>setView({loading:false,error:null,data:initial()}),25)
   }}
  }`,
 'operational-reads':`export const allowedWorkplaces=()=>[],allowedInventory=()=>[],ownIncidents=()=>[]`,
 'operational-mutations':`export const writesAvailable=()=>true
  export function acknowledgeAllowedIncident(id){
   window.writes.push(id)
   return new Promise((resolve,reject)=>{window.finishReceipt=good=>good?resolve():reject(new Error("Fixture transport interrupted"))})
  }`,
}
const {outputFiles}=await build({
 absWorkingDir:root,outfile:'incident.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 nodePaths:[resolve(root,'modern/node_modules')],alias:{react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-incident-reads',setup(p){
  p.onResolve({filter:/^\.\.\/lib\/(session|use-private-query|operational-reads|operational-mutations)$/},args=>{
   if(args.importer.endsWith('/screens/operations.tsx'))return {path:args.path.split('/').pop(),namespace:'synthetic-incident'}
  })
  p.onResolve({filter:/^\.\/incident-report$/},()=>({path:'report-placeholder',namespace:'synthetic-incident'}))
  p.onLoad({filter:/.*/,namespace:'synthetic-incident'},args=>({loader:'ts',resolveDir:root,contents:modules[args.path]??'export default ()=>null'}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Operations from './modern/src/screens/operations'
  createRoot(document.querySelector('main')).render(<Operations/>)
 `}
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={
 nl:['Bevestig ontvangst (verantwoordelijke)','Ontvangst bevestigen…','De ontvangst is niet bevestigd. Controleer de vernieuwde meldingen vóór je opnieuw probeert.'],
 fr:['Confirmer la réception (responsable)','Confirmation de la réception…','La réception n’a pas pu être confirmée. Vérifiez la liste actualisée avant de réessayer.'],
 en:['Acknowledge receipt (supervisor)','Acknowledging receipt…','Receipt could not be confirmed. Check the refreshed reports before trying again.'],
 de:['Empfang bestätigen (Verantwortliche)','Empfang wird bestätigt…','Der Empfang konnte nicht bestätigt werden. Prüfe die aktualisierten Meldungen, bevor du es erneut versuchst.'],
}
const localizedPage={
 nl:['Mijn incidenten','Mijn incidentmeldingen','Open','Vernieuwen'],
 fr:['Mes incidents','Mes signalements d’incident','Ouvert','Actualiser'],
 en:['My incidents','My incident reports','Open','Refresh'],
 de:['Meine Vorfälle','Meine Vorfallmeldungen','Offen','Aktualisieren'],
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(labels).map(async([locale,[label,pending,error]])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    const unexpected=[],errors=[]
    page.on('pageerror',cause=>errors.push(cause.message))
    await page.route('**/*',route=>{
     const url=route.request().url()
     if(url===bundleUrl)return route.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(url===origin+'/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>
      localStorage.setItem('uptilldawn-modern-locale','${locale}');window.writes=[];window.reads=0;
      </script><script src="/incident.js"></script>`})
     if(url===origin+'/favicon.ico')return route.fulfill({status:204})
     unexpected.push(url);return route.abort()
    })
    await evidence?.start(page)
    await page.goto(origin+'/fixture')
    const tap=x=>mobile?x.tap():x.click()
    const [tab,heading,status,refresh]=localizedPage[locale]
    await page.getByRole('button',{name:tab,exact:true}).waitFor({timeout:2000})
    await tap(page.getByRole('button',{name:tab,exact:true}))
    await page.getByRole('heading',{name:heading,exact:true}).waitFor({timeout:2000})
    await page.getByText(status,{exact:true}).waitFor({timeout:2000})
    assert.equal(await page.getByRole('button',{name:refresh,exact:true}).isEnabled(),true)
    const action=page.getByRole('button',{name:label,exact:true})
    // Deliver two events in the same JavaScript turn, before React can disable the control.
    await action.evaluate(button=>{button.click();button.click()})
    assert.equal(await page.getByRole('button',{name:pending,exact:true}).isDisabled(),true)
    assert.deepEqual(await page.evaluate(()=>window.writes),['fixture'])
    await page.evaluate(()=>window.finishReceipt(false))
    await page.getByRole('alert').getByText(error,{exact:true}).waitFor({timeout:3000})
    await action.waitFor({timeout:3000})
    assert.equal(await page.evaluate(()=>window.reads),1)
    assert.deepEqual(await page.evaluate(()=>window.writes),['fixture'])
    await tap(action)
    await page.evaluate(()=>window.finishReceipt(true))
    await page.getByText('Fixture water leak',{exact:true}).waitFor({timeout:3000})
    assert.equal(await action.count(),0,'stale read must not reopen an acknowledged incident')
    assert.equal(await page.getByRole('alert').count(),0)
    assert.equal(await page.evaluate(()=>window.reads),2)
    assert.deepEqual(await page.evaluate(()=>window.writes),['fixture','fixture'])
    assert.equal(new URL(page.url()).pathname,'/fixture')
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    await evidence?.finish(page)
    console.log('PASS actual Worker incident acknowledgement recovery',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
 evidence?.write()
}finally{await browser.close()}
