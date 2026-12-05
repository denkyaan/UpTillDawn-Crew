// Isolated fixture: actual OperationsClient, Chromium, simulated signed
// endpoints, no live database/geolocation or network destinations.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {build} from 'esbuild'
import {chromium} from 'playwright'

const fixture={
 name:'driver-recovery-isolated-fixture',setup(b){
 const stubs={
  'next/link':'export default function Link(){return null}',
  'next/navigation':'export function useRouter(){return {refresh(){location.reload()}}}',
  '@/lib/crew-queue':'export async function enqueue(){throw Error("unexpected queue")}',
  '@/lib/crew-offline-snapshot':'export async function saveOperationsSnapshot(){}',
  '@/lib/supabase/crew-client':`
   async function send(path,args){return (await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(args)})).json()}
   export function createClient(){
    return {rpc:(name,args)=>send("/rpc/"+name,args),auth:{getUser:()=>send("/identity",{})},
     from(table){
      const params={}
      return {select(){return this},eq(k,v){params[k]=v;return this},is(k,v){params[k]=v;return this},maybeSingle(){return send("/read/"+table,params)}}
     }}
   }`,
 }
 b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'driver-fx'}:undefined)
 b.onLoad({filter:/.*/,namespace:'driver-fx'},({path})=>({contents:stubs[path],loader:'tsx',resolveDir:process.cwd()}))
}}
const {outputFiles}=await build({stdin:{sourcefile:'fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {createRoot} from 'react-dom/client'
 import Operations from './app/(app)/operations/operations-client'
 const {ride,status}=JSON.parse(document.body.dataset.state)
 createRoot(document.querySelector('main')).render(<Operations userId="driver" manager={false} personalWork={true}
 isAdmin={false} summaryAsOf={Date.now()} activeBreak={null} checkins={[]} checkouts={[]} shifts={[]} workplaces={[]} events={[]}
 liveSessions={[]} liveBreaks={[]} crewDirectory={[]} timeReviews={[]} operationalAlerts={[]} isDriverSession={true}
 activeSession={{id:"work",started_at:"2026-12-05T05:10:00Z",event_id:"event",shift_id:"shift"}} summary={null}
 activeDriverSession={ride&&!ride.ended_at?ride:null} endedDriverRides={ride&&ride.ended_at?[ride]:[]}
 driverTasks={[{task_id:"task",direction:"pickup",status,passenger_name:"QA",passenger_phone:"",address:"Test",scheduled_at:"2026-12-05T05:15:00Z",expected_km:10}]}/>)
`},jsx:'automatic',bundle:true,write:false,platform:'browser',plugins:[fixture]})
let ride=null,status='planned',failPhase='driving',access=true
const mutations=[]
const server=createServer(async(req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('content-type','text/javascript');return res.end(outputFiles[0].contents)}
 if(req.method==='POST'){
  let data=''
  for await(const part of req)data+=part
  const p=JSON.parse(data),reply=(data,error=null)=>(res.setHeader('content-type','application/json'),res.end(JSON.stringify({data,error})))
  if(req.url==='/identity')return reply({user:{id:access?'driver':'other'}})
  if(req.url==='/read/work_sessions')return reply(p.id==='work'&&p.user_id==='driver'&&p.event_id==='event'&&p.ended_at===null?{id:'work'}:null)
  if(req.url==='/read/task_assignments')return reply(access&&p.task_id==='task'&&p.user_id==='driver'&&p['tasks.event_id']==='event'?{task_id:'task'}:null)
  if(req.url==='/read/driver_sessions')return reply(access&&p.id===ride?.id&&p.user_id==='driver'&&p.work_session_id==='work'&&p.event_id==='event'&&p.task_id==='task'?ride:null)
  if(req.url==='/read/driver_task_details')return reply(access&&p.task_id==='task'?{status}:null)
  mutations.push([req.url,p])
  if(req.url==='/rpc/upt_start_driving'&&p.p_work_session==='work'&&p.p_task==='task'&&!ride){
   ride={id:'ride',user_id:'driver',work_session_id:'work',task_id:'task',event_id:'event',started_at:'2026-12-05T05:15:00Z',ended_at:null}
   return reply('ride')
  }
  if(req.url==='/rpc/upt_stop_driving'&&p.p_driver_session==='ride'&&!ride?.ended_at){
   ride={...ride,ended_at:'2026-12-05T05:35:00Z'}
   return reply(null)
  }
  if(req.url==='/rpc/upt_driver_set_trip_status'&&access&&p.p_task==='task'){
   if(p.p_status===failPhase){failPhase=null;return reply(null,{message:'fixture status request interrupted'})}
   status=p.p_status
   return reply(null)
  }
  return reply(null,{message:'unreviewed fixture operation'})
 }
 const state=JSON.stringify({ride,status}).replaceAll("'",'&#39;')
 res.setHeader('content-type','text/html');res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body data-state=\''+state+'\'><main></main><script src="/fixture.js"></script></body>')
})
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser
try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']})
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,locale:'nl-BE',geolocation:{latitude:50.9,longitude:4.7},permissions:['geolocation']})
 await page.addInitScript(() => {
  const fix=()=>({timestamp:Date.now(),coords:{latitude:50.9,longitude:4.7,accuracy:10}})
  Object.defineProperty(navigator,'geolocation',{value:{
   getCurrentPosition:(success)=>queueMicrotask(()=>success(fix())),
   watchPosition:(success)=>{queueMicrotask(()=>success(fix()));return 1},
   clearWatch:()=>{},
  }})
 })
 page.setDefaultTimeout(7500)
 const base='http://127.0.0.1:'+server.address().port
 await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort())
 await page.goto(base+'/operations')
 const start=page.getByRole('button',{name:'START DRIVING'})
 const resume=page.locator('[data-action="driver-recover-start"]')
 const finish=page.locator('[data-action="driver-recover-stop"]')
 const tapAndRead=async control=>{await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),control.tap()])}
 await tapAndRead(start)
 await resume.waitFor()
 assert.equal(await start.count(),0)
 assert.equal(await page.getByRole('button',{name:'PAUZE STARTEN'}).isDisabled(),true)
 await page.reload()
 await resume.waitFor()
 access=false
 const before=mutations.length
 await tapAndRead(resume)
 await resume.waitFor()
 assert.equal(mutations.length,before,'wrong user or revoked assignment cannot recover')
 access=true
 await tapAndRead(resume)
 await tapAndRead(page.getByRole('button',{name:'AANGEKOMEN BIJ PERSOON'}))
 await tapAndRead(page.getByRole('button',{name:'TERUGRIT STARTEN'}))
 failPhase='completed'
 await tapAndRead(page.getByRole('button',{name:/STOP DRIVING/}))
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
 console.log('Driver mobile recovery: START and STOP second writes fail, reload and continue, cross-user denied, no repeated time write.')
}finally{await browser?.close();await new Promise(r=>server.close(r))}
