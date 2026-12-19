import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import * as observations from '../lib/admin-dashboard-observations.ts'
import {dashboardTimestamp} from '../lib/admin-dashboard-timing.ts'
import {readCompleteRowPages} from '../lib/complete-row-pages.ts'

const require=createRequire(import.meta.url)
function moduleAt(file,stubs={}){
 const source=readFileSync(new URL('../'+file,import.meta.url),'utf8')
 const compiled=ts.transpileModule(source,{compilerOptions:{
  target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,esModuleInterop:true,
 }}).outputText
 const exports={}
 runInNewContext(compiled,{exports,console:{info(){}},require(name){return stubs[name]??require(name)}})
 return exports
}
function FirstUseReadiness(){return createElement('first-use')}
const anchor=({href,children,...props})=>createElement('a',{href,'aria-label':props['aria-label']},children)
const workspace=moduleAt('lib/admin-dashboard-workspace.ts')
const queue=moduleAt('components/admin/action-center.tsx',{'@/components/admin/context-link':{ContextLink:anchor}})
const known=data=>({data,error:null})
const failure={data:null,error:{message:'PRIVATE diagnostic'}}
const iso=delta=>new Date(Date.now()+delta).toISOString()
const activeEvent=()=>({id:'ev',name:'Fixture event',start_at:iso(-600000),end_at:iso(600000),status:'active'})
const shift=()=>({id:'shift',user_id:'crew',event_id:'ev',workplace_id:'bar',scheduled_start:iso(-600000),scheduled_end:iso(600000),role_name:'Bar',status:'confirmed'})
const session=()=>({id:'session',user_id:'crew',event_id:'ev',shift_id:'shift',started_at:iso(-600000)})
const staff={id:'crew',role:'staff',full_name:'Fixture crew'}

async function render(overrides={},office=false,signal=AbortSignal.timeout(15000)){
 const queries=[]
 const db={rpc:source=>builder(source),from:source=>builder(source)}
 function builder(source){
  let from=0,to=499
  const q={select:()=>q,neq:()=>q,gte:()=>q,lte:()=>q,is:()=>q,order:()=>q,not:()=>q,
   eq:(key,v)=>key==='status'&&v==='approved'?builder('approvedChecks'):q,
   limit:()=>builder('historicalEventCheck'),in:()=>q,retry:()=>q,
   range:(offset,end)=>{from=offset;to=end;return q},
   abortSignal:()=>{
    queries.push(source)
    if(source==='approvedChecks'||source==='break_sessions'){
      const response=Object.hasOwn(overrides,source)?overrides[source]:known([])
      const count='count' in response?response.count:Array.isArray(response.data)?response.data.length:null
      let data=response.data
      if(Array.isArray(data)) data=(source==='approvedChecks'?overrides.cutApprovedSecondPage:overrides.cutBreaksSecondPage)&&from>0?[]:data.slice(from,to+1)
      return Promise.resolve({...response,data,count})
    }
    return Promise.resolve(Object.hasOwn(overrides,source)?overrides[source]:
     source==='task_assignments'||source==='offline_operation_records'?{count:0,error:null}:known([]))
   }}
  return q
 }
 const page=moduleAt('app/(app)/admin/page.tsx',{
  '@/lib/server-locale':{requestUiLocale:async()=>'nl'},
  '@/lib/events/operational-clock':{operationalClock:()=>''},
  '@/lib/browser-timeout-signal':{browserTimeoutSignal:()=>signal},
  '@/lib/request-deadline':{withRequestDeadline:(_,load)=>load(AbortSignal.timeout(3500))},
  '@/lib/admin-dashboard-workspace':workspace,
  '@/lib/events/event-command-navigation':{eventCommandPath:(portal,id)=>'/'+portal+'/events/'+id},
  '@/lib/admin-dashboard-timing':{dashboardTimestamp},
  '@/lib/admin-dashboard-query-observations':moduleAt('lib/admin-dashboard-query-observations.ts'),
  '@/lib/admin-dashboard-observations':observations,
  '@/lib/complete-row-pages':{readCompleteRowPages},
  'next/navigation':{redirect:()=>{throw Error('unexpected redirect')}},
  'next/link':anchor,
  '@/lib/actions/auth':{getCurrentUser:async()=>({isAdmin:true})},
  '@/lib/supabase/crew-server':{createClient:async()=>db},
  '@/lib/ui-nl':{nlStatus:value=>value},
  '@/components/admin/live-operations-timers':{
   AdminActivePersonnel:({people})=>createElement('div',null,people.map(p=>p.name).join(' ')),
   AdminRunningShifts:({shifts})=>createElement('div',null,shifts.map(s=>s.status).join(' ')),
  },
  '@/components/realtime-refresh':{RealtimeRefresh:()=>null},
  '@/components/admin/context-link':{ContextLink:anchor},
  '@/components/admin/action-center':queue,
  '@/components/admin/first-use-readiness':{FirstUseReadiness},
 })
 const html=renderToStaticMarkup(await page.default({searchParams:Promise.resolve(office?workspace.officeDashboardSearch:{})}))
 return {html,queries}
}

test('absent counts and unavailable source do not invent zero or a clean action queue',async()=>{
 for(const count of [null,undefined,-1,1.5,'0']){
  const {html}=await render({task_assignments:{count,error:null},offline_operation_records:{count,error:null}})
  assert.match(html,/Open taaktoewijzingen: status niet beschikbaar/)
  assert.match(html,/data-admin-overview-partial/)
  assert.doesNotMatch(html,/Geen directe acties vereist|0 URGENT|SYNCHRONISATIE CONTROLEREN/)
 }
 const {html}=await render()
 assert.match(html,/Open taaktoewijzingen: 0/)
 assert.match(html,/Geen directe acties vereist/)
 assert.doesNotMatch(html,/data-admin-overview-partial/)
})

test('incomplete approved check-ins cannot manufacture missing check-in alerts',async()=>{
 for(const approvedChecks of [known(null),known([null]),known([{user_id:'crew',event_id:'ev'}]),failure]){
  const {html}=await render({shifts:known([shift()]),approvedChecks})
  assert.match(html,/Ontbrekende inklokacties: status niet beschikbaar/)
  assert.doesNotMatch(html,/INKLOKKEN ONTBREEKT|PRIVATE diagnostic/)
 }
 const {html}=await render({shifts:known([shift()]),approvedChecks:known([])})
 assert.match(html,/Ontbrekende inklokacties: 1/)
 assert.match(html,/INKLOKKEN ONTBREEKT/)
})

test('invalid event or break data is not a verified empty response',async()=>{
 const {html,queries}=await render({
  events:known(null),work_sessions:known([session()]),break_sessions:known([null]),shifts:known([shift()]),
  upt_admin_operational_profiles:known([staff]),task_assignments:{count:2,error:null},
 })
 assert.ok(!queries.includes('historicalEventCheck'))
 assert.match(html,/Evenementgegevens zijn tijdelijk niet beschikbaar/)
 assert.match(html,/Aan het werk: 1/)
 assert.doesNotMatch(html,/0 op pauze|<first-use/)
 assert.match(html,/Open taaktoewijzingen: 2/)
 assert.match(html,/Pauzestatus niet beschikbaar/)
})

test('confirmed actions and exact counts remain usable in Administration during a partial read',async()=>{
 const {html}=await render({
  events:known([activeEvent()]), shifts:known([shift()]), work_sessions:known([session()]),
  upt_admin_operational_profiles:known([staff]), approvedChecks:known([{id:'checkin',user_id:'crew',event_id:'ev',workplace_id:'bar'}]),
  break_sessions:known([{id:'break',work_session_id:'session',started_at:iso(-6000),ended_at:null}]),
  responsible_assignments:failure, offline_operation_records:{count:4,error:null},
 },true)
 assert.match(html,/data-admin-overview-partial/)
 assert.match(html,/SYNCHRONISATIE CONTROLEREN/)
 assert.match(html,/href="\/portals\/administration\/sync"/)
 assert.match(html,/1 op pauze/)
 assert.match(html,/Ontbrekende inklokacties: 0/)
 assert.doesNotMatch(html,/PRIVATE diagnostic|INKLOKKEN ONTBREEKT/)
})

test('a first-use checklist requires confirmation that no historical event exists',async()=>{
 for(const historicalEventCheck of [known(null),known([null]),known([{id:'past-event'}]),failure]){
  const {html,queries}=await render({historicalEventCheck})
  assert.ok(queries.includes('historicalEventCheck'))
  assert.doesNotMatch(html,/<first-use|PRIVATE diagnostic/)
 }
 const {html}=await render({historicalEventCheck:known([])})
 assert.match(html,/<first-use/)
})

test('a non-cooperative primary read cannot suppress confirmed events and actions on the rendered page',{timeout:1500},async()=>{
 const deadline=new AbortController()
 const lookup={then(){setImmediate(()=>deadline.abort())}}
 const incident={id:'help',event_id:'ev',workplace_id:'bar',message:'Fixture urgent incident',status:'open',urgency:'urgent',created_at:iso(-60000)}
 const {html}=await render({
  task_assignments:lookup,
  events:known([activeEvent()]),
  incidents:known([incident]),
 },false,deadline.signal)
 assert.match(html,/Fixture event/)
 assert.match(html,/Fixture urgent incident/)
 assert.match(html,/Open taaktoewijzingen: status niet beschikbaar/)
 assert.match(html,/data-admin-overview-partial/)
 assert.doesNotMatch(html,/Geen directe acties vereist/)
})

test('dashboard durations do not go negative on a wall clock correction',t=>{
 t.mock.timers.enable({apis:['Date'],now:1_000_000})
 const first=dashboardTimestamp()
 t.mock.timers.setTime(1)
 const second=dashboardTimestamp()
 assert.ok(Number.isFinite(first)&&Number.isFinite(second))
 assert.ok(second>=first,'dashboard duration must use a monotonic clock')
})

test('dashboard flags missing check-ins only for shifts already due in both portals',async()=>{
 const future={...shift(),id:'upcoming',event_id:'upcoming-event',scheduled_start:iso(900_000),scheduled_end:iso(1_800_000)}
 for(const office of [false,true]){
  const onlyFuture=await render({shifts:known([future]),approvedChecks:failure},office)
  assert.ok(!onlyFuture.queries.includes('approvedChecks'),'future shifts must not trigger missing-check-in lookups')
  assert.match(onlyFuture.html,/Ontbrekende inklokacties: 0/)
  assert.doesNotMatch(onlyFuture.html,/INKLOKKEN ONTBREEKT/)
  const mixed=await render({shifts:known([shift(),future]),approvedChecks:known([])},office)
  assert.equal(mixed.queries.filter(name=>name==='approvedChecks').length,1)
  assert.match(mixed.html,/Ontbrekende inklokacties: 1/)
  assert.equal(mixed.html.match(/INKLOKKEN ONTBREEKT/g)?.length,1)
 }
})

test('approved check-in on the second database page does not create a false missed shift',async()=>{
 const rows=Array.from({length:501},(_,n)=>({id:String(n),user_id:n===500?'crew':'other-'+n,event_id:'ev',workplace_id:'bar'}))
 const data={shifts:known([shift()]),upt_admin_operational_profiles:known([staff]),approvedChecks:known(rows)}
 for(const office of [false,true]){
  const completed=await render(data,office)
  assert.match(completed.html,/Ontbrekende inklokacties: 0/)
  assert.doesNotMatch(completed.html,/INKLOKKEN ONTBREEKT/)
  assert.equal(completed.queries.filter(name=>name==='approvedChecks').length,2)
  const interrupted=await render({...data,cutApprovedSecondPage:true},office)
  assert.match(interrupted.html,/Ontbrekende inklokacties: status niet beschikbaar/)
  assert.doesNotMatch(interrupted.html,/INKLOKKEN ONTBREEKT/)
 }
})

test('on-duty pause on the second database page does not display a false working status',async()=>{
 const breaks=Array.from({length:501},(_,n)=>({id:String(n),work_session_id:'session',started_at:iso(-600000+n),
  ended_at:n===500?null:iso(-599999+n)}))
 const data={events:known([activeEvent()]),shifts:known([shift()]),work_sessions:known([session()]),
  upt_admin_operational_profiles:known([staff]),break_sessions:known(breaks)}
 for(const office of [false,true]){
  const completed=await render(data,office)
  assert.match(completed.html,/1 op pauze/)
  assert.match(completed.html,/PAUZE/)
  assert.equal(completed.queries.filter(name=>name==='break_sessions').length,2)
  const interrupted=await render({...data,cutBreaksSecondPage:true},office)
  assert.match(interrupted.html,/Pauzestatus niet beschikbaar/)
  assert.doesNotMatch(interrupted.html,/0 op pauze/)
  assert.match(interrupted.html,/Fixture event/)
 }
})
