import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const posts=[{id:'bar',name:'Fixture Bar'},{id:'merch',name:'Fixture Merch'},{id:'outside',name:'Fixture Outside'}]
const bundle=(await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:
   "import {useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';import Operations from './app/(app)/operations/operations-client';"+
   "const posts="+JSON.stringify(posts)+";const query=new URLSearchParams(location.search);document.documentElement.lang=query.get('locale');"+
   "window.fixtureWrites=[];window.scrollTargets=[];const scroll=Element.prototype.scrollIntoView;Element.prototype.scrollIntoView=function(...args){window.scrollTargets.push(this.id);return scroll.apply(this,args)};const shift=(id,event_id,workplace_id)=>({id,event_id,workplace_id,scheduled_start:'2026-12-05T05:10:00Z',scheduled_end:'2026-12-05T06:10:00Z'});"+
   "const stop=(id,work_session_id,shift_id,event_id,requested_at)=>({id,user_id:'staff',status:'pending',work_session_id,shift_id,event_id,requested_at});"+
   "const oldStop=stop('legacy',null,'start','event','2026-12-05T05:40:00Z'),exactStop=stop('exact','work','start','event','2026-12-05T05:30:00Z');"+
   "const manage=query.has('approvals'),approveMode=query.get('approvals');const checkout={...exactStop,id:'request',user_id:'other-staff',workplace_id:'bar'};"+
   "const stopRows=manage?(approveMode==='empty'||approveMode==='limited'?[]:[checkout]):query.get('stop')==='exact'?[oldStop,exactStop]:query.get('stop')==='other'?[{...oldStop,shift_id:'other-bar'},{...exactStop,event_id:'other'}]:[];"+
   "const alerts=manage?[{id:'alert',event_id:'event',kind:'missing-checkout',user_id:'other-staff',workplace_id:'bar',shift_id:'start',planned_end:'2026-12-05T05:30:00Z',observed_minutes:5}]:[];"+
   "const rows=[shift('start','event','bar'),shift('other-bar','event','bar'),shift('merch','event','merch'),shift('other-merch','event','merch'),shift('outside','other','outside')];if(query.has('boundary')){rows[2].scheduled_start='2026-12-05T05:30:01Z';rows[2].scheduled_end='2026-12-05T05:30:03Z';rows[3].status='cancelled'}"+
   "function Fixture(){const [post,setPost]=useState(query.get('unknown')?null:'bar');useEffect(()=>{window.confirmPost=setPost},[]);"+
   "return <Operations userId='staff' manager={manage} personalWork={!manage} isAdmin={manage} summaryAsOf={Date.now()} pendingApprovalsUnavailable={approveMode==='unavailable'} pendingApprovalsHaveMore={approveMode?.startsWith('limited')?{in:false,out:true}:undefined} focusKind={manage?'no-match':null} "+
   "activeBreak={null} checkins={[]} checkouts={stopRows} shifts={rows} workplaces={posts} events={[{id:'event',name:'Fixture event'},{id:'other',name:'Outside event'}]} "+
   "liveSessions={[]} liveBreaks={[]} crewDirectory={[]} timeReviews={[]} operationalAlerts={alerts} activeWorkplaceId={post} "+
   "activeSession={{id:'work',started_at:'2026-12-05T05:10:00Z',event_id:'event',shift_id:'start'}} summary={null}/>};"+
   "createRoot(document.querySelector('main')).render(<Fixture/>);"},
 bundle:true,jsx:'automatic',write:false,
 plugins:[{name:'operations-workplace-fixture',setup(b){
  const stubs={
   'next/link':"import {createElement} from 'react';export default props=>createElement('a',props)",
   'next/navigation':'export function useRouter(){return {refresh(){}}}',
   '@/lib/crew-queue':'export async function enqueue(user,type,payload){window.fixtureWrites.push([user,type,payload])}',
   '@/lib/crew-offline-snapshot':'export async function saveOperationsSnapshot(){}',
   '@/lib/supabase/crew-client':'export function createClient(){return {}}',
  }
  b.onResolve({filter:/.*/},({path})=>Object.hasOwn(stubs,path)?{path,namespace:'ops-transition'}:undefined)
  b.onLoad({filter:/.*/,namespace:'ops-transition'},({path})=>({contents:stubs[path],resolveDir:process.cwd()}))
 }}],
})).outputFiles[0].contents
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle)}
 res.setHeader('content-type','text/html')
 res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script src="/fixture.js"></script>')
})
await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
const base='http://127.0.0.1:'+server.address().port
let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']})
 for(const locale of ['nl','en','fr','de'])for(const mobile of [false,true]){
  const page=await browser.newPage({locale,isMobile:mobile,hasTouch:mobile,viewport:{width:mobile?390:1280,height:844}})
  try{
   await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort())
   await page.clock.install({time:new Date('2026-12-05T05:29:59Z')})
   await page.clock.pauseAt(new Date('2026-12-05T05:30:00Z'))
   const transition=page.getByRole('button',{name:'NIEUWE WERKPLEK — OVERGANG BEVESTIGEN',exact:true})
   const move=async(post)=>{
    await transition.waitFor()
    assert.equal(await transition.count(),1)
    assert.equal(await transition.locator('xpath=ancestor::article').getByRole('heading',{name:new RegExp(post)}).count(),1)
    if(mobile)await transition.tap();else await transition.click()
   }
   await page.goto(base+'/?locale='+locale)
   await move('Fixture Merch')
   await page.waitForFunction(()=>window.fixtureWrites.length===1)
   await page.evaluate(()=>window.confirmPost('merch'))
   await page.waitForFunction(()=>document.querySelector('article button')?.closest('article').textContent.includes('Fixture Bar'))
   await move('Fixture Bar')
   await page.waitForFunction(()=>window.fixtureWrites.length===2)
   assert.deepEqual(await page.evaluate(()=>window.fixtureWrites),[
    ['staff','transition',{session_id:'work',workplace_id:'merch'}],
    ['staff','transition',{session_id:'work',workplace_id:'bar'}],
   ])
   await page.goto(base+'/?locale='+locale+'&boundary=1')
   await page.getByText('WERK ACTIEF',{exact:true}).waitFor()
   assert.equal(await transition.count(),0,'a future shift is visible but cannot be entered')
   await page.clock.fastForward(1250)
   await transition.waitFor()
   assert.equal(await transition.count(),1)
   await page.clock.fastForward(2_000)
   await transition.waitFor({state:'detached'})
   assert.deepEqual(await page.evaluate(()=>window.fixtureWrites),[])
   await page.goto(base+'/?locale='+locale+'&unknown=1')
   await page.getByText('WERK ACTIEF',{exact:true}).waitFor()
   assert.equal(await transition.count(),0)
   assert.equal(await page.locator('[data-action=break-start]').isEnabled(),true)
   assert.equal(await page.getByRole('link',{name:'STOPUREN AANVRAGEN'}).count(),1)
   await page.goto(base+'/?locale='+locale+'&stop=exact')
   await page.getByText('Stopuren aangevraagd',{exact:true}).waitFor()
   assert.equal(await page.locator('time[datetime="2026-12-05T05:30:00Z"]').count(),1)
   assert.equal(await page.locator('time[datetime="2026-12-05T05:40:00Z"]').count(),0)
   assert.equal(await page.getByRole('link',{name:'STOPUREN AANVRAGEN'}).count(),0)
   await page.goto(base+'/?locale='+locale+'&stop=other')
   await page.getByRole('link',{name:'STOPUREN AANVRAGEN'}).waitFor()
   assert.equal(await page.getByText('Stopuren aangevraagd',{exact:true}).count(),0)
   await page.clock.resume()
   await page.goto(base+'/?locale='+locale+'&approvals=unavailable')
   await page.waitForFunction(()=>window.scrollTargets.includes('operations-alerts'))
   assert.equal(await page.locator('a[href="#operations-approval-request"]').count(),0)
   assert.equal(await page.locator('#operations-approvals').count(),0)
   const statusText={nl:'De aanvraagstatus is niet beschikbaar',en:'The request status is unavailable',fr:'Le statut de la demande est indisponible',de:'Der Antragsstatus ist nicht verfügbar'}
   await page.getByText(statusText[locale],{exact:false}).waitFor()
   await page.goto(base+'/?locale='+locale+'&approvals=confirmed')
   const requestLink=page.locator('a[href="#operations-approval-request"]')
   await requestLink.click()
   assert.equal(new URL(page.url()).hash,'#operations-approval-request')
   assert.equal(await page.locator('#operations-approval-request').count(),1)
   await page.goto(base+'/?locale='+locale+'&approvals=empty')
   await page.locator('#operations-alerts').waitFor()
   assert.equal(await page.locator('a[href="#operations-approval-request"]').count(),0)
   assert.equal(await page.getByText(statusText[locale],{exact:false}).count(),0)
   await page.goto(base+'/?locale='+locale+'&approvals=limited')
   const limitedCopy={nl:'Niet alle aanvragen zijn geladen',en:'Not all requests are loaded',fr:'Toutes les demandes ne sont pas chargées',de:'Nicht alle Anträge wurden geladen'}
   await page.getByText(limitedCopy[locale],{exact:false}).waitFor()
   assert.equal(await page.locator('a[href="#operations-approval-request"]').count(),0)
   await page.goto(base+'/?locale='+locale+'&approvals=limited-confirmed')
   await page.locator('a[href="#operations-approval-request"]').waitFor()
   assert.equal(await page.getByText(limitedCopy[locale],{exact:false}).count(),0)
   console.log('PASS workplace transition, exact checkout and same-page approval recovery',locale,mobile?'mobile':'desktop')
  }finally{await page.close()}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
