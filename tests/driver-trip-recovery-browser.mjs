// Isolated fixture: actual OperationsClient, Chromium, simulated signed
// endpoints, no live database/geolocation or network destinations.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {browserEvidencePlan} from '../modern/tooling/chromium-source-evidence.mjs'

const fixture={
 name:'driver-recovery-isolated-fixture',setup(b){
 const stubs={
  'next/link':'export default function Link(){return null}',
  'next/navigation':'export function useRouter(){return {refresh(){if(!location.search)location.reload()}}}',
  '@/lib/crew-queue':'export async function enqueue(){throw Error("unexpected queue")}',
  '@/lib/crew-offline-snapshot':'export async function saveOperationsSnapshot(){}',
  '@/lib/supabase/crew-client':`
   async function send(path,args){return (await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)})).json()}
   export function createClient(){
    return {rpc:(name,args)=>({retry(){return this},abortSignal(){return this},then(resolve,reject){return send("/rpc/"+name,args).then(resolve,reject)}}),auth:{getUser:()=>send("/identity",{})},
     from(table){
      const params={}
      return {select(){return this},retry(){return this},abortSignal(){return this},eq(k,v){params[k]=v;return this},is(k,v){params[k]=v;return this},maybeSingle(){return send("/read/"+table,params)}}
     }}
   }`,
 }
 b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'driver-fx'}:undefined)
 b.onLoad({filter:/.*/,namespace:'driver-fx'},({path})=>({contents:stubs[path],loader:'tsx',resolveDir:process.cwd()}))
}}
const buildFixture=buildOptions=>build({...buildOptions,stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Operations from './app/(app)/operations/operations-client'
 const {ride,status,driverLoadFailed}=JSON.parse(document.body.dataset.state)
 const root=createRoot(document.querySelector('main'))
 const render=(showTask=true)=>root.render(<Operations userId="driver" manager={false} personalWork={true}
 isAdmin={false} summaryAsOf={Date.now()} activeBreak={null} checkins={[]} checkouts={[]} shifts={[]} workplaces={[]} events={[]}
 liveSessions={[]} liveBreaks={[]} crewDirectory={[]} timeReviews={[]} operationalAlerts={[]} isDriverSession={true} driverLoadFailed={driverLoadFailed}
 activeSession={{id:"work",started_at:"2026-12-05T05:10:00Z",event_id:"event",shift_id:"shift"}} summary={null}
 activeDriverSession={ride&&!ride.ended_at?ride:null} endedDriverRides={ride&&ride.ended_at?[ride]:[]}
 driverTasks={showTask?[{task_id:"task",direction:"pickup",status,passenger_name:"QA",passenger_phone:"",address:"Test",scheduled_at:"2026-12-05T05:15:00Z",expected_km:10}]:[]}/>)
 render()
 window.addEventListener("fixture-task-feed",event=>render(event.detail))
`},jsx:'automatic',bundle:true,write:false,platform:'browser',plugins:[fixture]})
let ride=null,status='planned',failPhase='driving',access=true
let stopMode='close',wrongRide=false,stallCheck=false,loseTaskReceipt=false,startMode='known'
const mutations=[]
let bundle
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(bundle.contents)}
 if(req.method==='POST'){
  let data=''
  for await(const part of req)data+=part
  const p=JSON.parse(data),reply=(data,error=null)=>(res.setHeader('content-type','application/json'),res.end(JSON.stringify({data,error})))
  if(req.url==='/identity')return reply({user:{id:access?'driver':'other'}})
  if(req.url==='/read/work_sessions')return reply(p.id==='work'&&p.user_id==='driver'&&p.event_id==='event'&&p.ended_at===null?{id:'work'}:null)
  if(req.url==='/read/task_assignments')return reply(access&&p.task_id==='task'&&p.user_id==='driver'&&p['tasks.event_id']==='event'?{task_id:'task'}:null)
  if(req.url==='/read/driver_sessions'&&stallCheck){
   setTimeout(()=>reply(null),1800);return
  }
  if(req.url==='/read/driver_sessions')return reply(access&&ride&&p.user_id==='driver'&&p.work_session_id==='work'&&p.event_id==='event'&&
   (p.id===ride.id&&p.task_id==='task'||p.id===undefined&&p.ended_at===null&&ride.ended_at===null)
   ?wrongRide?{...ride,event_id:'other'}:ride:null)
  if(req.url==='/read/driver_task_details')return reply(access&&p.task_id==='task'?{task_id:'task',status}:null)
  mutations.push([req.url,p])
  if(req.url==='/rpc/upt_start_driving'&&p.p_work_session==='work'&&p.p_task==='task'&&!ride){
   if(startMode==='receipt-only')return reply('ride')
   ride={id:'ride',user_id:'driver',work_session_id:'work',task_id:'task',event_id:'event',started_at:'2026-12-05T05:15:00Z',ended_at:null}
   return startMode==='lost'?reply(null,{message:'fixture lost start reply'}):reply('ride')
  }
  if(req.url==='/rpc/upt_stop_driving'&&p.p_driver_session==='ride'&&!ride?.ended_at){
   if(stopMode==='unchanged')return reply(null)
   ride={...ride,ended_at:'2026-12-05T05:35:00Z'}
   if(stopMode==='lost')return reply(null,{message:'fixture lost stop response'})
   return reply(null)
  }
  if(req.url==='/rpc/upt_driver_set_trip_status'&&access&&p.p_task==='task'){
   if(p.p_status===failPhase){failPhase=null;return reply(null,{message:'fixture status request interrupted'})}
   if(!loseTaskReceipt)status=p.p_status
   return reply(null)
  }
  return reply(null,{message:'unreviewed fixture operation'})
 }
 const state=JSON.stringify({ride,status,driverLoadFailed:req.url.includes('driver-read=missing')}).replaceAll("'",'&#39;')
 res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body data-state=\''+state+'\'><main></main><script src="/fixture.js"></script></body>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser
try{
 const base='http://127.0.0.1:'+server.address().port
 const evidencePlan=browserEvidencePlan({root:process.cwd(),fixture:'driver-trip-location-recovery',
  tracked:['app/(app)/operations/operations-client.tsx'],bundleUrl:base+'/fixture.js'})
 const {outputFiles}=await buildFixture(evidencePlan.buildOptions)
 bundle=outputFiles.find(file=>!file.path.endsWith('.map'))
 const evidence=evidencePlan.track(outputFiles)
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']})
 const localeCopy={
  nl:['Gps-locatie niet beschikbaar.','PAUZE STARTEN','AANGEKOMEN BIJ PERSOON','TERUGRIT STARTEN','RIT STARTEN','Rit selecteren'],
  en:['GPS location unavailable.','PAUZE STARTEN','ARRIVED AT PERSON','START RETURN TRIP','START DRIVING','Select trip'],
  fr:['Position GPS indisponible.','PAUZE STARTEN','ARRIVÉ CHEZ LA PERSONNE','DÉMARRER LE RETOUR','DÉMARRER LE TRAJET','Sélectionner le trajet'],
  de:['GPS-Standort nicht verfügbar.','PAUZE STARTEN','BEI PERSON ANGEKOMMEN','RÜCKFAHRT STARTEN','FAHRT STARTEN','Fahrt auswählen'],
 }
 const outageOnly=process.env.UPT_DRIVER_READ_OUTAGE_ONLY==='1', reproduce=process.env.UPT_DRIVER_READ_OUTAGE_BEFORE==='1'
 const outageCopy={
  nl:['Ritstatus kon niet worden gecontroleerd.','Eventtijd actief.'],
  en:['Trip status could not be verified.','Event time active.'],
  fr:['Impossible de vérifier le trajet.','Temps événement actif.'],
  de:['Fahrtstatus konnte nicht geprüft werden.','Eventzeit aktiv.'],
 }
 for(const [locale,copy] of Object.entries(localeCopy))for(const mobile of [false,true]){
 if(reproduce&&(locale!=='nl'||mobile))continue
 ride=null;status='planned';failPhase='driving';access=true;mutations.length=0
 const page=await browser.newPage({viewport:{width:mobile?390:1280,height:844},isMobile:mobile,hasTouch:mobile,locale,timezoneId:'America/New_York',geolocation:{latitude:50.9,longitude:4.7},permissions:['geolocation']})
 const activate=control=>mobile?control.tap():control.click()
 try{
 await page.addInitScript(() => {
  const nativeTimeout=window.setTimeout.bind(window)
  window.setTimeout=(fn,delay,...args)=>nativeTimeout(fn,delay===12000?120:delay===8000&&window.fixtureStallRide?150:delay,...args)
  const fix=()=>({timestamp:Date.now(),coords:{latitude:50.9,longitude:4.7,accuracy:10}})
  Object.defineProperty(navigator,'geolocation',{value:{
   getCurrentPosition:(success,failure)=>{
    if(window.fixtureGpsMode==='stall'){window.finishFixtureGps=()=>success(fix());return}
    if(window.fixtureGpsMode==='unavailable')throw Error('Fixture location not available')
    if(window.fixtureGpsMode==='denied'){queueMicrotask(()=>failure({code:1,message:'Permission denied'}));return}
    queueMicrotask(()=>success(fix()))
   },
   watchPosition:(success)=>{queueMicrotask(()=>success(fix()));return 1},
   clearWatch:()=>{},
  }})
 })
 page.setDefaultTimeout(7500)
 await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort())
 await evidence?.start(page)
 if(outageOnly){
  const [unavailable,eventClock]=outageCopy[locale]
  await page.goto(base+'/operations?driver-read=missing')
  await page.getByText(unavailable,{exact:false}).waitFor()
  const healthyClock=page.getByText(eventClock,{exact:true})
  if(reproduce){
   await healthyClock.waitFor()
   console.log('REPRO: the driver panel reports active event time without a confirmed ride read')
   continue
  }
  assert.equal(await healthyClock.count(),0)
  assert.equal(await page.locator('[data-action=break-start]').isEnabled(),false)
  assert.equal(await page.getByRole('button',{name:copy[4],exact:true}).count(),0)
  assert.equal(mutations.length,0)
  assert.equal(new URL(page.url()).pathname,'/operations')
  await page.goto(base+'/operations')
  await healthyClock.waitFor()
  await page.getByRole('combobox',{name:copy[5],exact:true}).waitFor()
  assert.equal(await page.getByRole('button',{name:copy[4],exact:true}).isEnabled(),true)
  assert.equal(mutations.length,0)
  console.log(locale,mobile?'mobile':'desktop','unconfirmed time is not shown as active; same-portal refresh restores selector')
  continue
 }
 await page.goto(base+'/operations')
 const start=page.getByRole('button',{name:copy[4],exact:true})
 const trip=page.getByRole('combobox',{name:copy[5],exact:true})
 assert.match(await trip.getByRole('option',{name:/QA/}).textContent(),/06:15/,'Use Brussels event time even when device timezone differs')
 const resume=page.locator('[data-action="driver-recover-start"]')
 const finish=page.locator('[data-action="driver-recover-stop"]')
 const tapAndRead=async control=>{await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),activate(control)])}
 const assertMissingGps=async(control,mode)=>{
  const prior=mutations.length
  await page.evaluate(value=>{window.fixtureGpsMode=value},mode)
  await activate(control)
  await page.getByText(copy[0],{exact:false}).waitFor({timeout:2500})
  assert.equal(await control.isEnabled(),true,'Location failure must release the correct control')
  await page.evaluate(()=>{window.finishFixtureGps?.();window.finishFixtureGps=undefined;window.fixtureGpsMode=undefined})
  assert.equal(mutations.length,prior,'No driver write before a usable fix, including a late callback')
 }
 await assertMissingGps(start,'stall')
 await assertMissingGps(start,'denied')
 await assertMissingGps(start,'unavailable')
 await tapAndRead(start)
 await resume.waitFor()
 assert.equal(await start.count(),0)
 assert.equal(await page.getByRole('button',{name:copy[1]}).isDisabled(),true)
 await page.reload()
 await resume.waitFor()
 access=false
 const before=mutations.length
 await tapAndRead(resume)
 await resume.waitFor()
 assert.equal(mutations.length,before,'wrong user or revoked assignment cannot recover')
 access=true
 await tapAndRead(resume)
 await tapAndRead(page.getByRole('button',{name:copy[2]}))
 await tapAndRead(page.getByRole('button',{name:copy[3]}))
 failPhase='completed'
 const stop=page.getByRole('button',{name:/^(STOP DRIVING|STOPPE? DRIVING|ARRÊT.*DRIVING)/})
 await assertMissingGps(stop,'stall')
 await tapAndRead(stop)
 await finish.waitFor()
 await page.reload()
 await finish.waitFor()
 assert.equal(await start.count(),0)
 await tapAndRead(finish)
 await finish.waitFor({state:'detached'})
 assert.equal(status,'completed')
 assert.equal(mutations.filter(([rpc])=>rpc==='/rpc/upt_start_driving').length,1)
 assert.equal(mutations.filter(([rpc])=>rpc==='/rpc/upt_stop_driving').length,1)
 assert.equal(mutations.filter(([rpc,p])=>rpc==='/rpc/upt_driver_set_trip_status'&&p.p_status==='completed').length,2)
 // The original dead end only reproduced without a full React remount.
 const activeRide={id:'ride',user_id:'driver',work_session_id:'work',task_id:'task',event_id:'event',started_at:'2026-12-05T05:15:00Z',ended_at:null}
 const count=(rpc)=>mutations.filter(([url])=>url==='/rpc/upt_'+rpc).length
 const check=page.locator('[data-action="driver-check-stop"]')
 const localeChecks={
  nl:['Ritstatus controleren','De rit loopt nog.','Afgesloten rit bevestigen','Rit afgesloten.'],
  en:['Check trip status','The trip is still active.','Confirm closed trip','Trip closed.'],
  fr:['Vérifier le statut du trajet','Le trajet est toujours en cours.','Confirmer le trajet clôturé','Trajet clôturé.'],
  de:['Fahrtstatus prüfen','Die Fahrt läuft noch.','Beendete Fahrt bestätigen','Fahrt beendet.'],
 }[locale]
 ride=activeRide;status='returning';stopMode='unchanged';mutations.length=0
 await page.goto(base+'/operations?preserve-mount=1')
 await activate(stop)
 await check.waitFor()
 assert.equal(await check.textContent(),localeChecks[0])
 assert.equal(await stop.isDisabled(),true,'Do not repeat an unresolved stop even when props are stale')
 assert.equal(count('stop_driving'),1)
 assert.equal(count('driver_set_trip_status'),0)
 wrongRide=true
 await activate(check)
 await page.waitForFunction(()=>!document.querySelector('[data-action="driver-check-stop"]').disabled)
 assert.equal(await stop.isDisabled(),true,'A row from another event cannot authorize retry')
 wrongRide=false
 stallCheck=true
 await page.evaluate(()=>{window.fixtureStallRide=true})
 await activate(check)
 await page.waitForFunction(()=>!document.querySelector('[data-action="driver-check-stop"]').disabled)
 assert.equal(await stop.isDisabled(),true,'A stalled read must release the status control but not the stop')
 assert.equal(count('stop_driving'),1)
 stallCheck=false
 await page.evaluate(()=>{window.fixtureStallRide=false})
 await activate(check)
 await page.getByRole('status').filter({hasText:localeChecks[1]}).waitFor()
 assert.equal(await stop.isEnabled(),true,'An exact active read permits manual retry')
 assert.equal(count('stop_driving'),1)
 stopMode='lost'
 await activate(stop)
 await check.waitFor()
 assert.equal(count('stop_driving'),2)
 assert.equal(count('driver_set_trip_status'),0)
 await activate(check)
 await page.getByRole('button',{name:localeChecks[2],exact:true}).waitFor()
 assert.equal(await stop.count(),0)
 assert.equal(count('driver_set_trip_status'),0,'Status check must not write after a lost response')
 loseTaskReceipt=true
 await activate(check)
 await page.waitForFunction(()=>!document.querySelector('[data-action="driver-check-stop"]').disabled)
 assert.equal(count('driver_set_trip_status'),1)
 assert.equal(await check.textContent(),localeChecks[2],'A void task write is not a completion receipt')
 loseTaskReceipt=false
 await activate(check)
 await page.getByRole('status',{name:''}).filter({hasText:localeChecks[3]}).waitFor()
 assert.equal(count('stop_driving'),2,'Closed trip recovery never replays stop')
 assert.equal(count('driver_set_trip_status'),2)
 stopMode='close'
 ride=null;status='planned';startMode='receipt-only';mutations.length=0
 await page.goto(base+'/operations?preserve-mount=1')
 const checkStart=page.locator('[data-action="driver-check-start"]')
 await activate(start)
 await checkStart.waitFor()
 assert.equal(await start.isDisabled(),true)
 assert.equal(await trip.isDisabled(),true)
 assert.equal(count('start_driving'),1)
 // A same-page refresh can temporarily omit the attempted task. The held
 // start still needs its exact read-only recovery control.
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('fixture-task-feed',{detail:false})))
 await trip.waitFor({state:'detached'})
 assert.equal(await checkStart.count(),1,'Do not strand an unconfirmed start when the refreshed task feed omits it')
 assert.equal(count('start_driving'),1)
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('fixture-task-feed',{detail:true})))
 await trip.waitFor()
 access=false
 await activate(checkStart)
 await page.waitForFunction(()=>!document.querySelector('[data-action="driver-check-start"]').disabled)
 assert.equal(await start.isDisabled(),true)
 access=true
 ride={...activeRide,id:'other-ride',task_id:'other-task'}
 await activate(checkStart)
 await page.waitForFunction(()=>!document.querySelector('[data-action="driver-check-start"]').disabled)
 assert.equal(await start.isDisabled(),true,'Another active ride in the same shift must block manual retry')
 ride=null
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('fixture-task-feed',{detail:false})))
 await trip.waitFor({state:'detached'})
 await activate(checkStart)
 await checkStart.waitFor({state:'detached'})
 assert.equal(count('start_driving'),1,'Recovery while the task is absent remains read-only')
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('fixture-task-feed',{detail:true})))
 await trip.waitFor()
 assert.equal(await start.isEnabled(),true,'Exact assigned active work with no matching/competing ride permits retry')
 assert.equal(count('start_driving'),1,'Reading signed state must not start a ride')
 startMode='lost'
 await activate(start)
 await checkStart.waitFor()
 assert.equal(count('start_driving'),2)
 assert.equal(count('driver_set_trip_status'),0)
 await activate(checkStart)
 const resumeActive={nl:'Actieve rit hervatten',en:'Resume active trip',fr:'Reprendre le trajet actif',de:'Aktive Fahrt fortsetzen'}[locale]
 const confirm=page.getByRole('button',{name:resumeActive,exact:true})
 await confirm.waitFor()
 assert.equal(count('driver_set_trip_status'),0,'A status check is read-only')
 await activate(confirm)
 await checkStart.waitFor({state:'detached'})
 assert.equal(await start.isDisabled(),true)
 assert.equal(status,'driving')
 assert.equal(count('start_driving'),2,'Recovery must never create a second active ride')
 assert.equal(count('driver_set_trip_status'),1)
 startMode='known'
 await evidence?.finish(page)
 console.log(`Driver ${locale} ${mobile?'mobile':'desktop'}: GPS failure, persistent-mount stop checks, lost stop response and partial completion and persistent-mount start recovery pass.`)
 }finally{await page.close()}
 }
 evidence?.write()
}finally{await browser?.close();await new Promise(r=>server.close(r))}
