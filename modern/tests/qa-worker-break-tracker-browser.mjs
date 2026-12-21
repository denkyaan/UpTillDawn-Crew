import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createRequire} from 'node:module'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const modernRequire=createRequire(new URL('../package.json',import.meta.url))
const root=resolve(import.meta.dirname,'../..')
const url='http://127.0.0.1:49180'
const copy={
 nl:['Pauze starten','Pauze stoppen','Pauze loopt','Pauzestatus vernieuwen','Pauzestatus kon niet worden geladen.','Pauzehandeling bevestigd door server.'],
 fr:['Commencer la pause','Terminer la pause','Pause en cours','Actualiser le statut de la pause','Impossible de charger le statut de la pause.','Action confirmée par le serveur.'],
 en:['Start break','End break','Break in progress','Refresh break status','Unable to load break status.','Break action confirmed by server.'],
 de:['Pause beginnen','Pause beenden','Pause läuft','Pausenstatus aktualisieren','Pausenstatus konnte nicht geladen werden.','Pausenaktion vom Server bestätigt.'],
}
const aliases={
 '../lib/session':'export const useSession=()=>({identity:{id:"local-crew"}})',
 '../lib/use-locale':'export const useLocale=()=>({locale:location.pathname.split("/").at(-1)})',
 '../lib/operational-writes':'export const MIGRATION_WRITES_ENABLED=true',
 '../lib/break-operations':`
  export const ownSessionBreaks=async()=>{if(window.fixture.readBlocked)throw Error('fixture outage')
   return window.fixture.active?[{id:'local-break',started_at:new Date().toISOString(),ended_at:null}]:[]}
  export const ownSessionTimeSummary=async()=>({gross_seconds:7200,break_seconds:900,break_allowance_seconds:3600,excess_break_seconds:0,net_payable_seconds:7200})
  async function send(action,id){
   window.fixture.writes.push([action,id])
   await new Promise(resolve=>{window.fixture.finish=resolve})
   window.fixture.active=action==='start'
  }
  export const startOwnBreak=id=>send('start',id)
  export const stopOwnBreak=id=>send('stop',id)
 `,
}
const bundle=await build({bundle:true,format:'iife',jsx:'automatic',write:false,logLevel:'silent',absWorkingDir:root,
 stdin:{contents:`import {createRoot} from 'react-dom/client'
 import BreakTracker from './modern/src/components/break-tracker'
 window.fixture={writes:[],readBlocked:false,active:false}
 createRoot(document.querySelector('main')).render(<BreakTracker session={{id:'local-session',ended_at:null}}/>)
 `,loader:'tsx',resolveDir:root},
 nodePaths:[resolve(root,'modern/node_modules')],
 plugins:[{name:'synthetic-break-reader-and-writer',setup(b){
  b.onResolve({filter:/^(react|react-dom)(\/|$)/},args=>({path:modernRequire.resolve(args.path)}))
  b.onResolve({filter:/^\.\.\/lib\//},args=>args.importer.endsWith('/components/break-tracker.tsx')&&Object.hasOwn(aliases,args.path)?
   {path:args.path,namespace:'break-fixture'}:null)
  b.onLoad({filter:/.*/,namespace:'break-fixture'},args=>({contents:aliases[args.path],loader:'js'}))
 }}],
})
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 for(const [locale,[start,stop,active,refresh,error,confirmed]] of Object.entries(copy))for(const mobile of [false,true]){
  const page=await browser.newPage({locale,viewport:{width:mobile?390:1210,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
  try{
   const unexpected=[]
   page.setDefaultTimeout(5000)
   page.on('pageerror',error=>console.error(error.message))
   await page.route('**/*',r=>{
    const incoming=r.request().url()
    if(incoming===url+'/bundle.js')return r.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(bundle.outputFiles[0].contents)})
    if(incoming===url+'/'+locale)return r.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script src="/bundle.js"></script>'})
    unexpected.push(incoming);return r.abort()
   })
   await page.goto(url+'/'+locale)
   const startButton=page.getByRole('button',{name:start,exact:true}),stopButton=page.getByRole('button',{name:stop,exact:true})
   const refreshButton=page.getByRole('button',{name:refresh,exact:true})
   await startButton.waitFor().catch(async error=>{console.error(await page.locator('body').innerText());console.error(unexpected);throw error})
   await startButton.evaluate(button=>{button.click();button.click()})
   await page.waitForFunction(()=>typeof window.fixture.finish==='function')
   assert.deepEqual(await page.evaluate(()=>window.fixture.writes),[['start','local-session']])
   await page.evaluate(()=>window.fixture.finish())
   await stopButton.waitFor()
   await page.getByText(active,{exact:true}).waitFor()
   await page.getByText(confirmed,{exact:true}).waitFor()
   await page.evaluate(()=>{window.fixture.readBlocked=true})
   await (mobile?refreshButton.tap():refreshButton.click())
   await page.getByRole('alert').filter({hasText:error}).waitFor()
   assert.equal(await stopButton.count(),0)
   await page.evaluate(()=>{window.fixture.readBlocked=false})
   await (mobile?refreshButton.tap():refreshButton.click())
   await stopButton.evaluate(button=>{button.click();button.click()})
   assert.deepEqual(await page.evaluate(()=>window.fixture.writes),[['start','local-session'],['stop','local-break']])
   await page.evaluate(()=>window.fixture.finish())
   await startButton.waitFor()
   assert.deepEqual(unexpected,[])
   console.log(JSON.stringify({locale,mobile,startOnce:true,stopOnce:true,sameScreenReadRecovery:true,externalRequests:0}))
  }finally{await page.close()}
 }
}finally{await browser.close()}
