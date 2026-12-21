import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const resolveRoot=createRequire(resolve(root,'package.json')).resolve
const origin='http://127.0.0.1:39598',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'worker-incident-shift-retry',tracked:['modern/src/screens/incident-report.tsx'],bundleUrl})
const mocks={
 '../lib/session':'export const useSession=()=>({identity:{id:"local-actor"}})',
 '../lib/use-locale':'export const useLocale=()=>({locale:document.documentElement.lang})',
 '../lib/operational-reads':'export const ownShifts=()=>[]',
 '../lib/operational-writes':'export const MIGRATION_WRITES_ENABLED=true',
 '../lib/use-private-query':`import {useEffect,useState} from "react";
  export function usePrivateQuery(){
   const [state,set]=useState("present"),row={event_id:"local-event",workplace_id:"local-bar",
    events:{id:"local-event",name:"Fixture Night"},workplaces:{id:"local-bar",name:"Bar North"}};
   const duplicate={event_id:"next-event",workplace_id:"next-post",
    events:{id:"next-event",name:"Fixture Night"},workplaces:{id:"different",name:"Different Event Post"}};
   useEffect(()=>{window.incidentShift=set},[]);
   return {loading:state==="loading",error:state==="error"?"fixture network":null,
    data:state==="present"?[row]:state==="extra"?[row,duplicate]:state==="empty"?[]:null,refresh:()=>{window.incidentRetries++;set("present")}};
  }`,
 '../lib/transactional-operations':`export async function submitOwnIncident(fields){window.incidentWrites.push(fields);return "local-receipt"}`,
}
const {outputFiles}=await build({...plan.buildOptions,absWorkingDir:root,bundle:true,write:false,jsx:'automatic',
 stdin:{resolveDir:root,loader:'tsx',contents:`import {createRoot} from "react-dom/client";
 import IncidentReport from "./modern/src/screens/incident-report";
 createRoot(document.querySelector("main")).render(<IncidentReport/>);`},
 define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'fixture-shifts',setup(b){
  b.onResolve({filter:/^(react(?:\/jsx-runtime)?|react-dom\/client)$/},a=>({path:resolveRoot(a.path)}))
  b.onResolve({filter:/^\.\.\/lib\//},a=>Object.hasOwn(mocks,a.path)&&a.importer.endsWith('/incident-report.tsx')?{path:a.path,namespace:'test-fixture'}:null)
  b.onLoad({filter:/.*/,namespace:'test-fixture'},a=>({loader:'js',contents:mocks[a.path],resolveDir:root}))
 }}]})
const bundle=outputFiles.find(file=>!file.path.endsWith('.map')),evidence=plan.track(outputFiles)
const locales={
 nl:['Shifts laden','Je shifts konden niet worden geladen','Opnieuw proberen','Geen beschikbare evenementen','Incident indienen','server bevestigd','niet meer beschikbaar'],
 en:['Loading shifts','Could not load your shifts','Try again','No available events','Submit incident','confirmed by the server','no longer available'],
 fr:['Chargement des services','Impossible de charger vos services','Réessayer','Aucun événement disponible','Envoyer le signalement','confirmé par le serveur','n’est plus disponible'],
 de:['Schichten werden geladen','Deine Schichten konnten nicht geladen werden','Erneut versuchen','Keine verfügbaren Veranstaltungen','Vorfall melden','vom Server bestätigt','nicht mehr verfügbar'],
}
const urgencyLabels={nl:'Urgentie',en:'Urgency',fr:'Urgence',de:'Dringlichkeit'}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(Object.entries(locales).map(async([locale,[loading,failed,retry,empty,submit,sent,missing]])=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile})
   try{
    page.setDefaultTimeout(4500)
    page.on('pageerror',error=>console.error(locale,mobile,error.message));page.on('console',message=>{if(message.type()==='error')console.error(locale,mobile,message.text())})
    await page.route('**/*',r=>{
     const url=r.request().url()
     if(url===bundleUrl)return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.contents)})
     if(url===origin+'/incident')return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="'+locale+'"><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script></html>'})
     return r.abort()
    })
    await page.addInitScript(()=>{
     window.incidentRetries=0;window.incidentWrites=[]
     Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(_done,fail){fail()}}})
    })
    await evidence?.start(page)
    await page.goto(origin+'/incident')
    const action=page.getByRole('button',{name:submit,exact:true}),message=page.locator('textarea[name="message"]')
    const tap=target=>mobile?target.tap():target.click()
    const eventSelect=page.locator('select').nth(0), workplaceSelect=page.locator('select').nth(1)
    assert.equal(await eventSelect.locator('option:checked').textContent(),'Fixture Night')
    assert.equal(await workplaceSelect.locator('option[value=local-bar]').textContent(),'Bar North')
    await page.evaluate(()=>window.incidentShift('extra'))
    await eventSelect.locator('option[value=next-event]').waitFor({state:'attached'})
    assert.deepEqual(await eventSelect.locator('option').allTextContents(),['Fixture Night · local-ev','Fixture Night · next-eve'])
    await eventSelect.selectOption('next-event')
    const fallbacks={nl:'Werkplek',en:'Workplace',fr:'Poste',de:'Arbeitsplatz'}
    assert.equal(await workplaceSelect.locator('option[value=next-post]').textContent(),fallbacks[locale]+' · next-pos')
    await eventSelect.selectOption('local-event')
    await page.evaluate(()=>window.incidentShift('present'))
    await message.fill('Local incident draft')
    const urgency=page.getByLabel(urgencyLabels[locale],{exact:true})
    await urgency.selectOption('urgent')
    await page.locator('select').nth(1).selectOption('local-bar')
    await page.evaluate(()=>window.incidentShift('loading'))
    await page.getByText(loading,{exact:false}).waitFor()
    assert.equal(await action.isDisabled(),true)
    assert.equal(await page.locator('p[role="status"]').filter({hasText:missing}).count(),0)
    await page.evaluate(()=>window.incidentShift('error'))
    await page.getByRole('alert').filter({hasText:failed}).waitFor()
    assert.equal(await message.inputValue(),'Local incident draft')
    assert.deepEqual(await page.evaluate(()=>window.incidentWrites),[])
    await tap(page.getByRole('button',{name:retry,exact:true}))
    await page.waitForFunction(()=>window.incidentRetries===1&&!document.querySelector('button.primary').disabled)
    assert.equal(await page.locator('select').nth(1).inputValue(),'local-bar')
    assert.equal(await urgency.inputValue(),'urgent')
    await tap(action)
    await page.getByRole('status').filter({hasText:sent}).waitFor()
    const rows=await page.evaluate(()=>window.incidentWrites)
    assert.deepEqual(rows.map(({eventId,workplaceId,message,urgency})=>[eventId,workplaceId,message,urgency]),[['local-event','local-bar','Local incident draft','urgent']])
    assert.equal(await message.inputValue(),'')
    await page.reload()
    await page.waitForFunction(()=>typeof window.incidentShift==='function')
    await page.evaluate(()=>window.incidentShift('empty'))
    await page.getByRole('status').filter({hasText:empty}).waitFor()
    assert.equal(await action.isDisabled(),true)
    await evidence?.stop(page)
    console.log(JSON.stringify({locale,device:mobile?'mobile':'desktop',passed:true}))
   }finally{await page.close()}
  }
 }))
}finally{await browser.close()}
await evidence?.write()
