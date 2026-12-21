import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createClient } from '@supabase/supabase-js'

const root='https://offline-fixture.invalid'
const uid='crew-fixture'
const seam='__uptOperationalReadsFixture'
const replacement='data:text/javascript,export const supabase=()=>globalThis.__uptOperationalReadsFixture()'
const hooks=registerHooks({resolve(specifier,context,next){
 if(specifier==='./supabase' && /\/(operational|extended)-reads\.ts$/.test(context.parentURL??''))return {url:replacement,shortCircuit:true}
 return next(specifier,context)
}})
let operational, history
try {
 ;[operational,history]=await Promise.all([import('../src/lib/operational-reads.ts'),import('../src/lib/extended-reads.ts')])
} finally {hooks.deregister()}

const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}})
function fixture(t,respond){
 const calls=[]
 const client=createClient(root,'public-loopback-fixture',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:async(url,init)=>{
  const parsed=new URL(url)
  assert.equal(parsed.origin,root)
  assert.ok(parsed.pathname.startsWith('/rest/v1/'))
  const entry={path:parsed.pathname.slice('/rest/v1/'.length),params:parsed.searchParams,method:init.method,signal:init.signal}
  calls.push(entry)
  return respond(entry)
 }}})
 globalThis[seam]=()=>client
 t.after(()=>delete globalThis[seam])
 return calls
}
const signal=()=>new AbortController().signal
const user={user_id:'eq.'+uid}
const ownerProjection={reporter_id:'eq.'+uid}
const desc='created_at.desc'
const operationalCases=[
 ['ownShifts','shifts',[uid],{...user,status:'neq.cancelled',order:'scheduled_start.desc',limit:'80'},'shifts_unavailable',{id:'sh-1',status:'confirmed',response_status:'accepted'}],
 ['ownCheckIns','check_ins',[uid],{...user,order:desc,limit:'80'},'checkins_unavailable',{id:'in',type:'start',status:'submitted'}],
 ['ownCheckOuts','check_outs',[uid],{...user,order:'requested_at.desc',limit:'80'},'checkouts_unavailable',{id:'out',status:'approved',decided_at:'2026-12-15T12:00:00Z'}],
 ['ownHours','work_sessions',[uid],{...user,order:desc,limit:'80'},'hours_unavailable',{id:'hours',status:'active',ended_at:null}],
 ['ownNotifications','crew_notifications',[uid],{...user,kind:'neq.error_report',order:desc,limit:'70'},'notifications_unavailable',{id:'notice',kind:'shift',body:'Briefing lezen',read_at:null}],
 ['allowedWorkplaces','workplaces',[],{is_active:'eq.true',order:'sort_order.asc',limit:'100'},'workplaces_unavailable',{id:'bar',name:'Bar',minimum_staff:2}],
 ['allowedInventory','inventory_items',[],{is_active:'eq.true',order:'name.asc',limit:'100'},'inventory_unavailable',{id:'glasses',available_quantity:0,missing_quantity:2}],
 ['ownIncidents','incidents',[uid],{...ownerProjection,order:desc,limit:'60'},'incidents_unavailable',{id:'incident',message:'Materiaal ontbreekt',status:'open'}],
 ['allowedBriefings','briefings',[],{order:'updated_at.desc',limit:'80'},'briefings_unavailable',{id:'briefing',version:3,required:true}],
 ['ownAcknowledgements','briefing_acknowledgements',[uid],{...user,limit:'100'},'briefing_state_unavailable',{briefing_id:'briefing',version:2}],
 ['responsibleAssignments','responsible_assignments',[uid],{...user,limit:'90'},'responsible_assignments_unavailable',{id:'scope',event_id:'event',workplace_id:'bar',user_id:uid}],
 ['responsibleShifts','shifts',['event'],{event_id:'eq.event',order:'scheduled_start.asc',limit:'100'},'responsible_shifts_unavailable',{id:'assigned',event_id:'event',workplace_id:'bar'}],
 ['administrationDocuments','admin_financial_documents',[],{order:desc,limit:'100'},'financial_documents_unavailable',{id:'invoice',kind:'invoice',gross_amount:0,currency:'EUR'}],
 ['administrationPayments','admin_financial_payments',[],{order:desc,limit:'100'},'financial_payments_unavailable',{id:'payment',document_id:'invoice',amount:125}],
]
for(const [name,path,args,params,error,row] of operationalCases)test(name+' keeps the request scoped and distinguishes no data from a temporary failure',async t=>{
 let response=()=>reply([row])
 const calls=fixture(t,()=>response())
 const requestSignal=signal()
 const read=()=>operational[name](...args,requestSignal)
 assert.deepEqual(await read(),[row])
 response=()=>name.startsWith('responsible')?reply([]):new Response(null,{status:204})
 assert.deepEqual(await read(),[])
 response=()=>reply({message:'Temporary service failure'},500)
 await assert.rejects(read(),{message:error})
 for(const call of calls){
  assert.equal(call.path,path)
  assert.equal(call.method,'GET')
  assert.equal(call.signal,requestSignal)
  const filters=Object.fromEntries(call.params)
  const projection=filters.select?.split(',')
  assert.ok(projection?.every(field=>field!=='*'))
  assert.ok(Object.keys(row).every(key=>projection.includes(key)))
  delete filters.select
  assert.deepEqual(filters,params)
 }
 assert.equal(calls.length,3)
})

for(const [name,path,args,params,error,row] of operationalCases.filter(([name])=>[
 'ownShifts','ownCheckIns','ownCheckOuts','ownHours','ownNotifications','allowedWorkplaces',
 'allowedInventory','ownIncidents','administrationDocuments','administrationPayments',
].includes(name)))test(name+' does not mistake an incomplete table response for a confirmed empty list',async t=>{
 let response
 const calls=fixture(t,({path:requested})=>{assert.equal(requested,path);return response})
 const read=()=>operational[name](...args,signal())
 for(const body of [null,{records:[]},[null],[[]],[{}],[{...row,id:' '}],
  [row,{...row}],Array.from({length:Number(params.limit)+1},(_,i)=>({...row,id:'fixture-'+i}))]){
  response=reply(body)
  await assert.rejects(read(),{message:error})
 }
 response=reply([])
 assert.deepEqual(await read(),[])
 response=new Response(null,{status:204})
 assert.deepEqual(await read(),[])
 response=reply([row])
 assert.deepEqual(await read(),[row])
 assert.equal(calls.length,11)
})

test('profile uses only current-user read RPCs and keeps incomplete setup distinct from missing identity',async t=>{
 const details=[{id:uid,full_name:'Crew Fixture',app_profile_completed:true}]
 let data=details, completion=[{required:true,completed:false}], unavailable=''
 const calls=fixture(t,({path})=>path===unavailable?reply({message:'offline'},500):reply(path.endsWith('_details')?data:completion))
 const requestSignal=signal()
 const read=()=>operational.ownProfile(uid,requestSignal)
 assert.deepEqual(await read(),{...details[0],app_profile_completed:false})
 completion=[{required:true,completed:true}]
 assert.equal((await read()).app_profile_completed,true)
 for(const unconfirmed of [null,[],[...details,...details],[{id:'wrong-fixture'}]]){
  data=unconfirmed
  await assert.rejects(read(),{message:'profile_identity_unavailable'})
 }
 data=details
 for(const unconfirmed of [
  null,[],{},[null],[[]],[{required:true,completed:false},{required:true,completed:true}],
  [{required:true,completed:'true'}],[{required:false,completed:false}],
  [{completed:true}],[{required:'false',completed:true}],[{required:true}],[{required:null,completed:false}],
 ]){
  completion=unconfirmed
  await assert.rejects(read(),{message:'profile_identity_unavailable'})
 }
 completion=[{required:false,completed:true}]
 assert.equal((await read()).app_profile_completed,true)
 for(const rpc of ['rpc/upt_own_profile_details','rpc/upt_current_profile_completion']){
  unavailable=rpc
  await assert.rejects(read(),{message:'profile_unavailable'})
 }
 unavailable=''
 assert.equal((await read()).app_profile_completed,true)
 assert.deepEqual([...new Set(calls.map(x=>x.path))].sort(),['rpc/upt_current_profile_completion','rpc/upt_own_profile_details'])
 assert.ok(calls.every(x=>x.signal===requestSignal))
})

test('promotion actions retain assignment identity and do not show incomplete task joins as actionable',async t=>{
 const assignment={id:'assignment',status:'confirmed',confirmed_at:'2026-12-15',tasks:{id:'task',event_id:null,title:'Flyers',description:null}}
 let result=()=>reply([assignment])
 const calls=fixture(t,()=>result())
 const requestSignal=signal()
 const read=()=>operational.promotionTasks(uid,requestSignal)
 assert.deepEqual(await read(),[{id:'assignment',task_id:'task',event_id:null,title:'Flyers',description:null,status:'confirmed',confirmed_at:'2026-12-15'}])
 result=()=>new Response(null,{status:204})
 assert.deepEqual(await read(),[])
 result=()=>reply([assignment,{...assignment,id:'incomplete',tasks:null}])
 await assert.rejects(read(),{message:'promotion_assignments_incomplete'})
 result=()=>reply({message:'offline'},500)
 await assert.rejects(read(),{message:'promotion_assignments_unavailable'})
 assert.ok(calls.every(x=>x.method==='GET'&&x.path==='task_assignments'&&x.signal===requestSignal&&x.params.get('user_id')==='eq.'+uid&&x.params.get('tasks.promotion_only')==='eq.true'&&x.params.get('select').includes('tasks!inner(')))
})

const event='event-abcdefgh'
const at='2026-12-15T12:00:00Z', later='2026-12-16T12:00:00Z'
const row=(title,subtitle,status,when=at)=>({id:'record',title,subtitle,status,when})
const historyCases=[
 ['ownTimesheets','timesheets',[uid],user,'updated_at.desc',80,'timesheets_unavailable',{event_id:event,status:'locked',submitted_at:at,reviewed_at:null,locked_at:later},row('Timesheet event-ab','Ingediend: '+at+' · Review: —','locked',later)],
 ['ownTimeReviews','time_review_requests',[uid],user,desc,70,'time_reviews_unavailable',{status:'pending',requested_start:later,scheduled_start:at,created_at:at},row('Uurcontrole','Gepland: '+at+' · Gevraagd: '+later,'pending')],
 ['allowedSales','sales_transactions',[],{},desc,80,'sales_unavailable',{product_name:'Cola',transaction_type:'sale',quantity:1,total_cents:0,payment_method:'voucher',created_at:at},row('Cola','1 st. · 0 cent · voucher','sale')],
 ['allowedInventoryIssues','inventory_issues',[uid],user,'issued_at.desc',80,'inventory_issues_unavailable',{item_id:'item-1234567',quantity:4,outstanding_quantity:1,issued_at:at,closed_at:later},row('Uitgifte item-123','Aantal: 4 · Nog uitstaand: 1','Afgesloten')],
 ['allowedSettlements','inventory_settlement_requests',[uid],user,desc,80,'settlements_unavailable',{issue_id:'issue-12345',condition:'damaged',quantity:2,status:'pending',created_at:at},row('Teruggave issue-12','Aantal: 2 · Staat: damaged','pending')],
 ['allowedMovements','inventory_movements',[],{},desc,80,'movements_unavailable',{item_id:'item-1234567',movement_type:'stock_in',quantity:0,created_at:at},row('Voorraadbeweging item-123','Aantal: 0','stock_in')],
 ['adminTicketImports','admin_ticket_imports',[],{},desc,80,'ticket_imports_unavailable',{source:'csv',quantity:7,inserted_rows:7,skipped_rows:0,created_at:at},row('Ticketimport csv','Tickets: 7 · Nieuw: 7 · Overgeslagen: 0','Import geregistreerd')],
 ['adminTicketSales','admin_ticket_sales',[],{},'sold_at.desc',100,'ticket_sales_unavailable',{source:'entrance',quantity:1,gross_cents:2500,currency:'EUR',sold_at:at},row('Ticketverkoop entrance','Aantal: 1 · Bruto: 2500 cent (EUR)','Geregistreerd')],
 ['adminContractSignatures','administration_contract_signing_requests',[],{},desc,70,'signing_requests_unavailable',{document_type:'artist',document_version:2,status:'pending',created_at:at,completed_at:null},row('Contract artist','Versie 2 · Voltooid: —','pending')],
 ['adminTimesheets','timesheets',[],{},'updated_at.desc',80,'admin_timesheets_unavailable',{event_id:event,status:'submitted',submitted_at:at},row('Timesheet event-ab','Ingediend: '+at+' · Laatste review: —','submitted')],
]
for(const [name,path,args,filters,order,limit,error,input,expected] of historyCases)test(name+' projects ledger values without inventing results after an interrupted read',async t=>{
 let response=()=>reply([{id:'record',...input}])
 const calls=fixture(t,()=>response())
 const requestSignal=signal()
 const read=()=>history[name](...args,requestSignal)
 assert.deepEqual(await read(),[expected])
 response=()=>reply([])
 assert.deepEqual(await read(),[])
 response=()=>reply({message:'temporary'},500)
 await assert.rejects(read(),{message:error})
 for(const call of calls){
  assert.equal(call.path,path)
  assert.equal(call.method,'GET')
  assert.equal(call.signal,requestSignal)
  const actual=Object.fromEntries(call.params)
  const projection=actual.select.split(',')
  assert.ok(['id',...Object.keys(input)].every(key=>projection.includes(key)))
  delete actual.select
  assert.deepEqual(actual,{...filters,order,limit:String(limit)})
 }
 assert.equal(calls.length,3)
})

for(const [name,,args,,,limit,error,input,expected] of historyCases){
 test(name+' does not export unconfirmed, repeated or unidentifiable records',async t=>{
  const record={id:'record',...input}
  let body
  const calls=fixture(t,()=>reply(body))
  const read=()=>history[name](...args,signal())
  for(const unavailable of [null,{records:[]},[null],[[]],[{}],[{...record,id:' '}],
   [record,{...record}],Array.from({length:limit+1},(_,i)=>({...record,id:'id-'+i}))]){
   body=unavailable
   await assert.rejects(read(),{message:error})
  }
  body=[record]
  assert.deepEqual(await read(),[expected])
  body=[]
  assert.deepEqual(await read(),[])
  assert.equal(calls.length,10)
 })
}

test('history distinguishes open inventory from closed, and no known timestamp from a displayed zero',async t=>{
 fixture(t,({path})=>{
  if(path==='inventory_issues')return reply([{id:'record',item_id:'item-1234567',quantity:2,outstanding_quantity:0,closed_at:null,issued_at:null}])
  return reply([{id:'record',event_id:event,status:'submitted',submitted_at:at,reviewed_at:null,locked_at:null}])
 })
 assert.deepEqual(await history.allowedInventoryIssues(uid,signal()),[row('Uitgifte item-123','Aantal: 2 · Nog uitstaand: 0','Open',null)])
 assert.deepEqual(await history.ownTimesheets(uid,signal()),[row('Timesheet event-ab','Ingediend: '+at+' · Review: —','submitted')])
})

test('leaving the screen aborts the same read and does not resolve as an empty list',async t=>{
 const controller=new AbortController()
 let started
 const ready=new Promise(resolve=>{started=resolve})
 fixture(t,({signal:sentSignal})=>new Promise((resolve,reject)=>{
  assert.equal(sentSignal,controller.signal)
  sentSignal.addEventListener('abort',()=>reject(sentSignal.reason),{once:true})
  started()
 }))
 const request=operational.ownCheckOuts(uid,controller.signal)
 await ready
 controller.abort()
 await assert.rejects(request,{message:'checkouts_unavailable'})
})

test('responsible roster distinguishes unavailable and stale scope reads from confirmed empty and current rows',async t=>{
 const expectedAssignment={id:'assignment-1',event_id:'event-current',workplace_id:'bar',user_id:uid}
 const expectedShift={id:'shift-1',event_id:'event-current',workplace_id:'bar'}
 let response
 const calls=fixture(t,()=>response)
 for(const [name,scope,row,stale,error] of [
  ['responsibleAssignments',uid,expectedAssignment,{...expectedAssignment,user_id:'previous'},'responsible_assignments_unavailable'],
  ['responsibleShifts','event-current',expectedShift,{...expectedShift,event_id:'event-previous'},'responsible_shifts_unavailable'],
 ]){
  const readSignal=signal()
  const load=()=>operational[name](scope,readSignal)
  for(const body of [null,{data:[]},[null],[row,stale],[row,{...row}]]){
   response=reply(body)
   await assert.rejects(load(),{message:error})
   assert.equal(calls.at(-1).signal,readSignal)
  }
  response=reply([])
  assert.deepEqual(await load(),[])
  response=reply([row])
  assert.deepEqual(await load(),[row])
 }
 assert.equal(calls.length,14)
})

test('incident shift labels come from the same signed shift rows and do not widen the default query',async t=>{
 const row={id:'shift-fixture',event_id:'event-fixture',workplace_id:'bar-fixture',
  events:{id:'event-fixture',name:'Fixture Night'},workplaces:{id:'bar-fixture',name:'Bar North'}}
 let result=[row]
 const calls=fixture(t,()=>reply(result))
 const requestSignal=signal()
 assert.deepEqual(await operational.ownShifts(uid,requestSignal,true),[row])
 assert.deepEqual(await operational.ownShifts(uid,requestSignal),[row])
 result=[{...row,events:null,workplaces:null}]
 assert.deepEqual(await operational.ownShifts(uid,requestSignal,true),result)
 const projections=calls.map(call=>call.params.get('select'))
 assert.equal(projections[0],projections[1]+',events(id,name),workplaces(id,name)')
 assert.equal(projections[2],projections[0])
 for(const call of calls){
  assert.equal(call.path,'shifts')
  assert.equal(call.signal,requestSignal)
  assert.equal(call.params.get('user_id'),'eq.'+uid)
  assert.equal(call.params.get('limit'),'80')
 }
})

test('Worker responsible roster retains only acknowledged event and workplace assignments',async t=>{
 const first={id:'assignment-current',event_id:'show-day',workplace_id:'bar-east',user_id:uid}
 const second={...first,id:'assignment-other-post',workplace_id:'bar-west'}
 const third={...first,id:'assignment-other-date',event_id:'next-show'}
 let receipt
 const calls=fixture(t,()=>reply(receipt))
 const requestSignal=signal()
 for(const rows of [
  [{...first,event_id:null}],[{...first,event_id:'  '}],[{...first,workplace_id:null}],
  [{...first,workplace_id:'   '}],[{...first,workplace_id:17}],
  [first,{...first,id:'assignment-copy'}],[second,{...third,workplace_id:''}],
 ]){
  receipt=rows
  await assert.rejects(operational.responsibleAssignments(uid,requestSignal),{message:'responsible_assignments_unavailable'})
 }
 receipt=[first,second,third]
 assert.deepEqual(await operational.responsibleAssignments(uid,requestSignal),receipt)
 assert.equal(calls.length,8)
 assert.ok(calls.every(call=>call.signal===requestSignal&&call.method==='GET'))
})
