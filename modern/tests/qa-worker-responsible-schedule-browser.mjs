import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {copy} from '../src/shared/i18n.ts'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39583',bundleUrl=origin+'/bundle.js'
const plan=browserEvidencePlan({root,fixture:'worker-responsible-schedule',bundleUrl,tracked:[
 'modern/src/screens/responsible.tsx','modern/src/shared/responsible-copy.ts',
]})
const mocks={
 session:"export const useSession=()=>({identity:{id:'local-supervisor',role:'responsible'}})",
 'operational-reads':`
  export const responsibleAssignments=async()=>window.assignments.map(row=>({...row}))
  export const responsibleShifts=async id=>{window.queries.push(id);if(window.unavailable===id)throw Error('fixture read failure');return window.shifts[id].map(row=>({...row}))}
 `,
 'checkin-review':'export default function Review(){return null}',
}
const {outputFiles}=await build({
 absWorkingDir:root,outfile:'bundle.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 alias:{react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},
 nodePaths:[resolve(root,'modern/node_modules')],define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'synthetic-attendance-review',setup(p){
  p.onResolve({filter:/^\.\.\/(lib\/(session|operational-reads)|components\/checkin-review)$/},args=>
   ({path:args.path.split('/').pop(),namespace:'attendance-review-fixture'}))
  p.onLoad({filter:/.*/,namespace:'attendance-review-fixture'},({path})=>({loader:'js',contents:mocks[path]}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Schedule from './modern/src/screens/responsible'
  createRoot(document.querySelector('main')).render(<Schedule/>)
 `},
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const labels={
 nl:['Verantwoordelijke · werkpostplanning','Evenement','Diensten per werkpost','In afwachting','Gegevens tijdelijk onbereikbaar.','Geen actieve werkpostverantwoordelijkheid zichtbaar.'],
 fr:['Responsable · planning des postes','Événement','Services par poste','En attente','Données temporairement indisponibles.','Aucune responsabilité de poste active.'],
 en:['Supervisor · workplace schedule','Event','Shifts by workplace','Pending','Data temporarily unavailable.','No active workplace responsibility.'],
 de:['Verantwortliche · Arbeitsplatzplanung','Veranstaltung','Schichten nach Arbeitsplatz','Ausstehend','Daten vorübergehend nicht verfügbar.','Keine aktive Arbeitsplatzverantwortung.'],
}
const assignments=[{event_id:'local-first'},{event_id:'local-second'},{event_id:'local-first'}]
const shifts={'local-first':[{id:'first',role_name:'Front door',status:'scheduled',response_status:'pending'}],
 'local-second':[{id:'second',role_name:'Floor crew',status:'scheduled',response_status:'pending'}]}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
try{
 await Promise.all(['nl','fr','en','de'].map(async locale=>{
  for(const mobile of [false,true]){
   const page=await browser.newPage({locale,viewport:{width:mobile?390:1280,height:840},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
   try{
    const unexpected=[],errors=[]
    page.on('pageerror',error=>errors.push(error.message))
    await page.route('**/*',route=>{
     const url=route.request().url()
     if(url===bundleUrl)return route.fulfill({contentType:'text/javascript; charset=utf-8',body:Buffer.from(compiled)})
     if(url===origin+'/fixture')return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main><script>
      localStorage.setItem('uptilldawn-modern-locale','${locale}');window.assignments=${JSON.stringify(assignments)};window.shifts=${JSON.stringify(shifts)};window.queries=[];
      </script><script src="/bundle.js"></script>`})
     if(url===origin+'/favicon.ico')return route.fulfill({status:204})
     unexpected.push(url);return route.abort()
    })
    await evidence?.start(page)
    await page.goto(origin+'/fixture')
    const [title,event,heading,pending,failure,empty]=labels[locale],t=copy(locale)
    await page.getByRole('heading',{name:title,exact:true}).waitFor()
    const menu=page.getByRole('combobox',{name:event,exact:true})
    const shiftPanel=page.locator('section').filter({has:page.getByRole('heading',{name:heading,exact:true})})
    const refresh=page.getByRole('button',{name:t.refresh,exact:true}).first()
    await shiftPanel.getByText('Front door',{exact:true}).waitFor()
    assert.equal(await menu.locator('option').count(),2)
    assert.equal(await shiftPanel.getByText(new RegExp(pending)).count(),1)
    await page.evaluate(()=>window.unavailable='local-second')
    await menu.selectOption('local-second')
    await shiftPanel.getByRole('alert').filter({hasText:failure}).waitFor()
    assert.equal(await page.getByText('Front door',{exact:true}).count(),0)
    await page.evaluate(()=>window.unavailable=null)
    await shiftPanel.getByRole('button',{name:t.refresh,exact:true}).click()
    await shiftPanel.getByText('Floor crew',{exact:true}).waitFor()
    assert.equal(await menu.inputValue(),'local-second')
    assert.deepEqual(await page.evaluate(()=>window.queries),['local-first','local-second','local-second'])
    await page.evaluate(()=>window.assignments=[{event_id:'local-first'}])
    await refresh.click()
    await shiftPanel.getByText('Front door',{exact:true}).waitFor()
    assert.equal(await menu.inputValue(),'local-first')
    assert.equal(await menu.locator('option').count(),1)
    assert.equal(await shiftPanel.getByText('Floor crew',{exact:true}).count(),0)
    assert.deepEqual(await page.evaluate(()=>window.queries),['local-first','local-second','local-second','local-first'])
    await page.evaluate(()=>window.assignments=[])
    await refresh.click()
    await page.getByText(empty,{exact:true}).waitFor()
    assert.equal(await menu.count(),0)
    await evidence?.finish(page)
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    console.log('PASS actual Worker supervisor schedule switch and retry',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
}finally{await browser.close()}
