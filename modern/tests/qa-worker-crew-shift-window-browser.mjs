/** Render the actual migration Crew screen at a synthetic shift boundary. */
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {copy} from '../src/shared/i18n.ts'
import {browserEvidencePlan} from '../tooling/chromium-source-evidence.mjs'

const root=resolve(import.meta.dirname,'../..')
const origin='http://127.0.0.1:39617'
const bundleUrl=origin+'/crew-window.js'
const plan=browserEvidencePlan({root,fixture:'worker-crew-shift-window',bundleUrl,tracked:[
 'modern/src/screens/crew.tsx','lib/crew/shift-response-window.ts',
]})
const {outputFiles}=await build({
 absWorkingDir:root,outfile:'crew-window.js',...plan.buildOptions,write:false,bundle:true,jsx:'automatic',
 nodePaths:[resolve(root,'modern/node_modules')],alias:{react:resolve(root,'modern/node_modules/react'),'react-dom':resolve(root,'modern/node_modules/react-dom')},
 define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_MIGRATION_ALLOW_WRITES':'"false"','import.meta.env.VITE_SUPABASE_URL':'""','import.meta.env.VITE_SUPABASE_ANON_KEY':'""'},
 plugins:[{name:'synthetic-crew-shifts',setup(p){
  p.onResolve({filter:/^\.\.\/lib\/(session|operational-reads|operational-mutations)$/},args=>
   ({path:args.path,namespace:'crew-shift-fixture'}))
  p.onLoad({filter:/.*/,namespace:'crew-shift-fixture'},({path})=>({loader:'ts',contents:
   path.endsWith('/session')?"export const useSession=()=>({identity:{id:'fixture-crew'}})":
   path.endsWith('/operational-reads')?
    'export const ownShifts=async()=>{if(window.unavailable)throw Error("temporary fixture read");return window.shifts.map(row=>({...row}))};export const ownCheckIns=async()=>[];export const ownCheckOuts=async()=>[];export const ownHours=async()=>[]':
    "export const writesAvailable=()=>true;async function write(...args){window.writes.push(args);if(window.holdShiftWrites)await new Promise((resolve,reject)=>{window.completeShiftWrite=resolve;window.failShiftWrite=()=>reject(Error('connection lost'))})};export const confirmOwnShift=id=>write('confirm',id);export const declineOwnShift=(id,reason)=>write('decline',id,reason)"}))
 }}],
 stdin:{resolveDir:root,loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import Crew from './modern/src/screens/crew'
  createRoot(document.querySelector('main')).render(<Crew/>)
 `}
})
const evidence=plan.track(outputFiles)
const compiled=outputFiles.find(x=>x.path.endsWith('.js')).contents
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
const localizedShell={
 nl:['Mijn planning en uren','Crewoverzicht','Mijn diensten','In afwachting','Geen gegevens beschikbaar voor je huidige toegang.','Gegevens tijdelijk onbereikbaar.'],
 fr:['Mon planning et mes heures','Espace équipe','Mes services','En attente','Aucune donnée disponible pour votre niveau d’accès.','Données temporairement indisponibles.'],
 en:['My schedule and work hours','Crew overview','My shifts','Pending','No data available for your current access.','Data temporarily unavailable.'],
 de:['Mein Dienstplan und meine Arbeitszeit','Teamübersicht','Meine Schichten','Ausstehend','Für deinen aktuellen Zugriff sind keine Daten verfügbar.','Daten vorübergehend nicht verfügbar.'],
}
const now='2026-12-21T20:00:00.000Z'
const shift=(id,start,end,extra={})=>({id,event_id:'fixture-event',role_name:id,scheduled_start:start,scheduled_end:end,status:'scheduled',response_status:'pending',...extra})
const rows=[
 shift('Future','2026-12-21T20:01:00Z','2026-12-21T21:00:00Z'),
 shift('Started','2026-12-21T20:00:00Z','2026-12-21T21:00:00Z'),
 shift('Ends now','2026-12-21T19:00:00Z',now),
 shift('Ended','2026-12-21T18:00:00Z','2026-12-21T19:00:00Z'),
 shift('Unknown end','2026-12-21T21:00:00Z',null),
 shift('Reversed','2026-12-21T22:00:00Z','2026-12-21T21:00:00Z'),
 shift('Cancelled','2026-12-21T21:00:00Z','2026-12-21T22:00:00Z',{status:'cancelled'}),
 shift('Declined','2026-12-21T21:00:00Z','2026-12-21T22:00:00Z',{response_status:'declined'}),
]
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
      localStorage.setItem('uptilldawn-modern-locale','${locale}');window.shifts=${JSON.stringify(rows)};
      window.now=Date.parse('${now}');Date.now=()=>window.now;window.writes=[];
      </script><script src="/crew-window.js"></script>`})
     if(url===origin+'/favicon.ico')return route.fulfill({status:204})
     unexpected.push(url);return route.abort()
    })
    await evidence?.start(page)
    await page.goto(origin+'/fixture')
    const row=name=>page.locator('li').filter({has:page.getByText(name,{exact:true})})
    const t=copy(locale)
    const button=(r,label)=>row(r).getByRole('button',{name:label,exact:true})
    await row('Future').waitFor()
    const [title,nav,shifts,pending,empty,error]=localizedShell[locale]
    await page.getByRole('heading',{name:title,exact:true}).waitFor()
    await page.getByRole('navigation',{name:nav,exact:true}).getByRole('button',{name:shifts,exact:true}).waitFor()
    assert.equal(await row('Future').getByText(pending,{exact:true}).count(),1)
    if(process.env.UPT_SHIFT_WINDOW_BEFORE==='1'){
     for(const name of ['Ended','Unknown end','Reversed'])assert.equal(await button(name,t.confirmShift).count(),1,name)
     console.log('RED impossible Worker shift decisions are visible',locale,mobile?'mobile':'desktop')
     continue
    }
    for(const [name,canConfirm,canDecline] of [
     ['Future',1,1],['Started',1,0],['Ends now',1,0],
     ['Ended',0,0],['Unknown end',0,0],['Reversed',0,0],['Cancelled',0,0],['Declined',1,0],
    ]){
     assert.equal(await button(name,t.confirmShift).count(),canConfirm,`${locale} ${name} confirmation`)
     assert.equal(await button(name,t.declineShift).count(),canDecline,`${locale} ${name} decline`)
    }
    await button('Future',t.declineShift).click()
    await row('Future').locator('textarea').fill('Transport unavailable')
    await page.evaluate(()=>window.now=Date.parse('2026-12-21T20:01:00Z'))
    await button('Future',t.confirmDecline).click()
    assert.deepEqual(await page.evaluate(()=>window.writes),[])
    await page.evaluate(()=>window.now=Date.parse('2026-12-21T21:00:00.001Z'))
    if(await button('Started',t.confirmShift).count())await button('Started',t.confirmShift).click()
    assert.deepEqual(await page.evaluate(()=>window.writes),[])
    await page.evaluate(()=>window.unavailable=true)
    const refresh=page.getByRole('button',{name:t.refresh,exact:true})
    await refresh.click()
    await page.getByRole('alert').filter({hasText:error}).waitFor()
    assert.equal(await page.getByRole('button',{name:t.confirmShift,exact:true}).count(),0)
    await page.evaluate(()=>{window.unavailable=false;window.shifts=[]})
    await refresh.click()
    await page.getByText(empty,{exact:true}).waitFor()
    await page.evaluate(()=>{window.now=Date.parse('2026-12-21T20:00:00Z');window.shifts=[{
     id:'recovered',event_id:'fixture-event',role_name:'Recovered',status:'scheduled',
     scheduled_start:'2026-12-21T21:00:00Z',scheduled_end:'2026-12-21T22:00:00Z',
    }]})
    await refresh.click()
    await page.evaluate(()=>{window.holdShiftWrites=true})
    await button('Recovered',t.confirmShift).evaluate(el=>{el.click();el.click()})
    assert.deepEqual(await page.evaluate(()=>window.writes),[['confirm','recovered']],'rapid confirmation must submit once')
    await page.evaluate(()=>{window.shifts[0].confirmed_at='2026-12-21T20:00:00Z';window.completeShiftWrite()})
    await row('Recovered').getByRole('button',{name:t.declineShift,exact:true}).waitFor()
    assert.equal(await button('Recovered',t.confirmShift).count(),0)
    await button('Recovered',t.declineShift).click()
    const form=row('Recovered').locator('form')
    await form.locator('textarea').fill('Transport unavailable')
    await form.getByRole('button',{name:t.confirmDecline,exact:true}).evaluate(el=>{el.click();el.click()})
    assert.deepEqual(await page.evaluate(()=>window.writes),[['confirm','recovered'],['decline','recovered','Transport unavailable']],'rapid decline must submit once')
    await page.evaluate(()=>{window.failShiftWrite()})
    await page.getByRole('alert').filter({hasText:t.shiftUpdateFailed}).waitFor()
    const retryDecline=form.getByRole('button',{name:t.confirmDecline,exact:true})
    await form.locator('button[type=submit]:enabled').waitFor()
    assert.equal(await form.locator('textarea').inputValue(),'Transport unavailable')
    assert.equal(await retryDecline.isEnabled(),true)
    await evidence?.finish(page)
    assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[])
    console.log('PASS actual Worker crew decision window and recovery',locale,mobile?'mobile':'desktop')
   }finally{await page.close()}
  }
 }))
}finally{await browser.close()}
