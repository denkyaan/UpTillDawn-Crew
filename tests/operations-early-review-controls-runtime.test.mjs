import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync} from 'node:fs'
import {registerHooks} from 'node:module'
import ts from 'typescript'

const root=new URL('../',import.meta.url)
const file=new URL('app/(app)/operations/operations-client.tsx',root).href
const slot=Symbol.for('upt.operations.early-review.fixture')
const state='globalThis[Symbol.for("upt.operations.early-review.fixture")]'
const fixtures={
 // The live Chromium suite separately covers React and DOM integration.
 // Record only hook state here so Node can execute the same JSX callbacks,
 // account for their source decisions, and deterministically rerender.
 react:`export const useState=(...args)=>${state}.hooks.state(...args);
 export const useRef=value=>useState({current:value})[0];
 export const useMemo=create=>useState(create)[0];
 export const useEffect=()=>{};`,
 'next/link':'export default function Link(){return null}',
 'next/navigation':'export const useRouter=()=>'+state+'.router',
 '@/lib/supabase/crew-client':'export const createClient=()=>'+state+'.db',
 '@/lib/crew-queue':'export function enqueue(...args){const handler='+state+'.enqueue;if(!handler)throw Error("unexpected queue");return handler(...args)}',
 '@/lib/crew-offline-snapshot':'export function saveOperationsSnapshot(){throw Error("unexpected save")}',
}
const hook=registerHooks({
 resolve(id,context,next){
  if(context.parentURL===file&&Object.hasOwn(fixtures,id))return {
   url:'data:text/javascript,'+encodeURIComponent(fixtures[id]),shortCircuit:true,
  }
  if(id.startsWith('@/'))return next(new URL(id.slice(2)+'.ts',root).href,context)
  if(id.startsWith('.')&&!/\.[a-z]+$/i.test(id)&&context.parentURL?.startsWith(root.href)){
   const candidate=new URL(id+'.ts',context.parentURL)
   if(existsSync(candidate))return next(candidate.href,context)
  }
  return next(id,context)
 },
 load(url,context,next){
  if(url!==file)return next(url,context)
  return {format:'module',shortCircuit:true,source:ts.transpileModule(readFileSync(new URL(url),'utf8'),{compilerOptions:{
   jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,inlineSources:true,inlineSourceMap:true,
  }}).outputText}
 },
})
const {default:Operations}=await import(file).finally(()=>hook.deregister())

const review={id:'fixture-review',user_id:'fixture-crew',shift_id:'fixture-shift',work_session_id:'fixture-work',
 requested_start:'2030-01-03T19:00:00.001001Z',scheduled_start:'2030-01-03T20:00:00.000001Z',
 status:'pending',adjusted_start:null,reason:'Soundcheck'}
const ok=data=>({data,error:null})
const walk=(tree,predicate)=>{
 if(Array.isArray(tree))return tree.flatMap(item=>walk(item,predicate))
 if(!tree||typeof tree!=='object')return []
 return [...(predicate(tree)?[tree]:[]),...walk(tree.props?.children,predicate)]
}
const control=(tree,type,selector)=>walk(tree,element=>element.type===type&&selector(element.props))[0]
const copy={
 nl:['GOEDKEUREN','TIJD AANPASSEN','Status controleren','Dit uur bestaat niet','Dit uur komt twee keer voor','Niet bevestigd','Status niet beschikbaar','Nog open','Kies een geldige tijd','Vroegstart verwerkt','als verwerkt geregistreerd'],
 en:['APPROVE','ADJUST TIME','Check status','This time does not exist','This time occurs twice','Not confirmed','Status unavailable','Still pending','Choose a valid time','Early start reviewed','recorded as reviewed'],
 fr:['APPROUVER','AJUSTER L’HEURE','Vérifier le statut','Cette heure n’existe pas','Cette heure existe deux fois','Non confirmé','Statut indisponible','Toujours en attente','Choisissez une heure valide','Début anticipé traité','enregistré comme traité'],
 de:['GENEHMIGEN','ZEIT ANPASSEN','Status prüfen','Diese Uhrzeit gibt es bei der Umstellung','Diese Uhrzeit kommt zweimal vor','Nicht bestätigt','Status nicht verfügbar','Noch offen','Wähle eine gültige Uhrzeit','Frühstart bearbeitet','als bearbeitet erfasst'],
}

function componentState(){
 let slots,cursor
 const draw=(values,component,props)=>{
  slots=values;cursor=0
  return component(props)
 }
 const state=(initial)=>{
  const values=slots,index=cursor++
  if(index===values.length)values.push(typeof initial==='function'?initial():initial)
  return [values[index],value=>{values[index]=typeof value==='function'?value(values[index]):value}]
 }
 return {draw,state}
}

async function fixture(options,check){
 const {locale='nl',held=false}=options
 const rootSlots=[],reviewSlots=[]
 const {draw,state}=componentState()
 const calls=[],reads=[]
 const ctx={writes:ok(review.id),reads:ok(review),refreshes:0}
 globalThis[slot]={hooks:{state},router:{refresh(){ctx.refreshes++}},db:{
  rpc(name,args){
   calls.push([name,args])
   return {abortSignal(signal){assert.ok(signal instanceof AbortSignal)
    return Promise.resolve().then(()=>typeof ctx.writes==='function'?ctx.writes():ctx.writes)}}
  },
  from(table){
   const q={select(fields){reads.push([table,fields]);return q},
    eq(column,value){assert.deepEqual([column,value],['id',review.id]);return q},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    maybeSingle(){return Promise.resolve().then(()=>typeof ctx.reads==='function'?ctx.reads():ctx.reads)},
   }
   return q
  },
 }}
 const view=()=>{
  const shell=draw(rootSlots,Operations,{
   workspace:'admin',userId:'fixture-admin',isAdmin:true,manager:true,personalWork:false,
   summary:null,summaryAsOf:0,activeSession:null,activeBreak:null,timeReviews:[review],
   crewDirectory:held?[]:[{id:review.user_id,full_name:'Fixture crew'}],crewDirectoryUnavailable:held,
   shifts:[],events:[],workplaces:[],checkins:[],checkouts:[],operationalAlerts:[],liveSessions:[],liveBreaks:[],
  })
  const component=walk(shell,element=>element.props?.review===review)[0]
  assert.equal(typeof component.type,'function')
  assert.equal(Boolean(component.props.held),held)
  return draw(reviewSlots,component.type,{...component.props,locale})
 }
 const [approval,adjustment,status]=copy[locale]
 const button=label=>control(view(),'button',props=>props.children===label)
 const input=()=>control(view(),'input',props=>props.type==='datetime-local')
 const select=()=>control(view(),'select',()=>true)
 const message=()=>control(view(),'p',props=>props.role==='status')?.props.children??''
 const click=label=>button(label).props.onClick()
 try{await check({ctx,calls,reads,button,input,select,message,click,approval,adjustment,status})}
 finally{delete globalThis[slot]}
}

test('actual Original Early Review handles DST gaps and folds, exact rejection, unknown writes and explicit same-page retry',async t=>{
 for(const locale of Object.keys(copy))await t.test(locale,()=>fixture({locale},async f=>{
  const [,,,missing,ambiguous,uncertain,unavailable,pending,invalid,saved]=copy[locale]
  const {ctx,calls,reads,button,input,select,message,click,approval,adjustment,status}=f
  const enter=value=>input().props.onChange({target:{value}})
  const choose=value=>select().props.onChange({target:{value}})
  assert.equal(button(adjustment).props.disabled,true)
  enter('2030-03-31T02:30')
  await click(adjustment)
  assert.ok(message().includes(missing))
  assert.deepEqual(calls,[])
  enter('2030-10-27T02:30')
  await click(adjustment)
  assert.ok(message().includes(ambiguous))
  assert.equal(button(adjustment).props.disabled,true)
  assert.equal(select().props.value,'')
  choose('invalid')
  assert.equal(button(adjustment).props.disabled,true)
  choose('earlier')
  ctx.writes={error:{code:'P0001',message:'Starttijd kan niet na de eindtijd liggen.'}}
  await click(adjustment)
  assert.ok(message().includes(invalid))
  assert.equal(button(adjustment).props.disabled,false)
  assert.deepEqual(calls,[['upt_admin_review_early_start',{p_review:review.id,p_start:'2030-10-27T00:30:00.000Z'}]])

  choose('later')
  ctx.writes=()=>{throw Error('fixture connection lost')}
  const pendingWrite=click(adjustment)
  assert.equal(button(adjustment).props.disabled,true)
  await click(approval)
  await pendingWrite
  assert.ok(message().includes(uncertain))
  assert.equal(button(approval).props.disabled,true)
  assert.equal(button(adjustment).props.disabled,true)
  assert.equal(input().props.value,'2030-10-27T02:30')
  assert.equal(select().props.value,'later')
  assert.deepEqual(calls.at(-1),['upt_admin_review_early_start',{p_review:review.id,p_start:'2030-10-27T01:30:00.000Z'}])
  assert.deepEqual(reads,[])
  assert.equal(calls.length,2)
  assert.equal(ctx.refreshes,0)
  for(const receipt of [{data:review},{error:Error('fixture unreadable')},()=>{throw Error('fixture dropped read')}]){
   ctx.reads=receipt
   await click(status)
   assert.ok(message().includes(unavailable))
   assert.equal(button(status).props.disabled,false)
   assert.equal(button(approval).props.disabled,true)
   assert.equal(calls.length,2)
  }
  ctx.reads=ok({...review,requested_start:'2030-01-03T20:00:00.001001+01:00'})
  await click(status)
  assert.ok(message().includes(pending))
  assert.equal(button(status),undefined)
  assert.equal(button(adjustment).props.disabled,false)
  assert.equal(select().props.value,'later')
  ctx.writes=ok(review.id)
  await click(adjustment)
  assert.equal(message(),saved+'.')
  assert.equal(ctx.refreshes,1)
  assert.equal(calls.length,3)
  assert.deepEqual(calls[2],calls[1])
  assert.equal(button(approval).props.disabled,true)
 }))
})

test('actual Original Early Review handles closed reads and does not offer actions without identified staff',async t=>{
 for(const locale of Object.keys(copy))await t.test(locale,async()=>{
  for(const recorded of [ok({...review,status:'approved'}),ok({...review,status:'adjusted',adjusted_start:'2030-01-03T19:30:00Z'})]){
   await fixture({locale},async({ctx,calls,reads,button,input,message,click,approval,adjustment,status})=>{
    ctx.writes={data:review.id}
    await click(approval)
    assert.equal(button(approval).props.disabled,true)
    ctx.reads=recorded
    await click(status)
    assert.ok(message().includes(copy[locale][10]))
    assert.equal(button(status),undefined)
    assert.equal(input().props.disabled,true)
    assert.equal(button(adjustment).props.disabled,true)
    assert.equal(calls.length,1)
    assert.equal(reads.length,1)
    assert.equal(ctx.refreshes,0)
   })
  }
  await fixture({locale,held:true},async({calls,reads,input,button,click,approval,adjustment,status})=>{
   assert.equal(input().props.disabled,true)
   assert.equal(button(approval).props.disabled,true)
   assert.equal(button(adjustment).props.disabled,true)
   await click(approval)
   assert.equal(button(status),undefined)
   assert.deepEqual(calls,[])
   assert.deepEqual(reads,[])
  })
 })
})

async function driverFixture(check){
 const rootSlots=[],driverSlots=[]
 const {draw,state}=componentState()
 const identity={id:'fixture-driver',work:'fixture-work',event:'fixture-event',task:'fixture-task'}
 const ride={id:'fixture-ride',task_id:identity.task,user_id:identity.id,event_id:identity.event,
  work_session_id:identity.work,started_at:'2034-01-03T19:00:00Z',ended_at:null}
 const task={task_id:identity.task,direction:'pickup',passenger_name:'Fixture passenger',passenger_phone:'',address:'Fixture street',
  status:'planned',scheduled_at:'2034-01-03T19:00:00Z',estimated_drive_minutes:20,expected_km:10}
 const session={id:identity.work,event_id:identity.event,shift_id:'fixture-shift',started_at:'2034-01-03T18:00:00Z'}
 const calls=[],reads=[]
 const ctx={gps:'ok',ride:null,status:'planned',start:ok(ride.id),stop:ok(null),move:ok(null),refreshes:0,unacknowledged:null}
 const geo=Object.getOwnPropertyDescriptor(navigator,'geolocation')
 Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
  getCurrentPosition(success,error){
   if(ctx.gps==='throw')throw Error('fixture GPS unavailable')
   if(ctx.gps==='denied')return error()
   success({coords:{latitude:50.9,longitude:4.7,accuracy:10},timestamp:Date.now()})
  },
 }})
 const database={
  auth:{getUser:async()=>ctx.unacknowledged==='identity'?{data:{user:{id:identity.id}}}:ok({user:{id:identity.id}})},
  rpc(name,args){
   return {retry(value){assert.equal(value,false);return this},abortSignal(signal){
    assert.ok(signal instanceof AbortSignal)
    calls.push([name,args])
    if(name==='upt_start_driving')return Promise.resolve(ctx.start)
    if(name==='upt_stop_driving')return Promise.resolve(ctx.stop)
    assert.equal(name,'upt_driver_set_trip_status')
    if(ctx.move.error===null&&ctx.confirmTransition)ctx.status=args.p_status
    return Promise.resolve(ctx.move)
   }}
  },
  from(table){
   let signal
   const filters={}
   const q={select(){return q},eq(key,value){filters[key]=value;return q},is(key,value){filters[key]=value;return q},
    retry(value){assert.equal(value,false);return q},abortSignal(value){signal=value;return q},
    async maybeSingle(){
     assert.ok(signal instanceof AbortSignal)
     reads.push([table,filters])
     const values={task_assignments:{task_id:identity.task},work_sessions:{id:identity.work},
      driver_sessions:ctx.ride,driver_task_details:{task_id:identity.task,status:ctx.status}}
     assert.ok(Object.hasOwn(values,table))
     return ctx.unacknowledged===table?{data:values[table]}:ok(values[table])
    }}
   return q
  },
 }
 globalThis[slot]={hooks:{state},db:database,router:{refresh(){ctx.refreshes++}}}
 const view=()=>{
  const shell=draw(rootSlots,Operations,{
   workspace:'crew',userId:identity.id,isAdmin:false,manager:false,personalWork:true,
   summary:null,summaryAsOf:0,activeSession:session,activeBreak:null,timeReviews:[],
   crewDirectory:[],shifts:[],events:[],workplaces:[],checkins:[],checkouts:[],
   operationalAlerts:[],liveSessions:[],liveBreaks:[],isDriverSession:true,
   activeDriverSession:ctx.displayRide,endedDriverRides:ctx.endedRides??[],driverLoadFailed:ctx.unavailable,
   driverTasks:ctx.showTask===false?[]:[{...task,status:ctx.displayStatus??task.status,direction:ctx.direction??task.direction,
    estimated_drive_minutes:ctx.omitEstimate?null:task.estimated_drive_minutes,expected_km:ctx.omitEstimate?null:task.expected_km}],
  })
  const driver=walk(shell,element=>element.props?.activeSessionId===identity.work)[0]
  assert.equal(typeof driver.type,'function')
  return draw(driverSlots,driver.type,driver.props)
 }
 const button=text=>control(view(),'button',props=>props.children===text||props['data-action']===text)
 const status=()=>control(view(),'p',props=>props.role==='status')?.props.children??''
 const click=text=>button(text).props.onClick()
 try{await check({identity,ride,ctx,calls,reads,button,status,click,view})}
 finally{
  if(geo)Object.defineProperty(navigator,'geolocation',geo)
  else delete navigator.geolocation
  delete globalThis[slot]
 }
}

test('actual Original driver start stays held until all receipt reads explicitly confirm the current state',()=>driverFixture(async({identity,ctx,calls,reads,button,status,click})=>{
 const start='RIT STARTEN'
 for(const gps of ['throw','denied']){
  ctx.gps=gps
  await click(start)
  assert.equal(button(start).props.disabled,false)
 }
 assert.deepEqual(calls,[])
 assert.equal(ctx.refreshes,0)
 ctx.gps='ok'
 ctx.start={data:null,error:{message:'fixture lost start response'}}
 await click(start)
 assert.equal(button(start).props.disabled,true)
 assert.match(status(),/Ritstart niet bevestigd/)
 assert.deepEqual(calls,[['upt_start_driving',{p_work_session:identity.work,p_task:identity.task,
  p_latitude:50.9,p_longitude:4.7,p_expected_km:10}]])
 for(const source of ['identity','task_assignments','work_sessions','driver_sessions','driver_task_details']){
  ctx.unacknowledged=source
  await click('driver-check-start')
  assert.match(status(),/Ritstart niet bevestigd/,source)
  assert.equal(button(start).props.disabled,true,source)
  assert.equal(calls.length,1,source)
 }
 ctx.unacknowledged=null
 await click('driver-check-start')
 assert.match(status(),/Geen actieve rit gevonden/)
 assert.equal(button(start).props.disabled,false)
 assert.equal(button('driver-check-start'),undefined)
 assert.deepEqual(reads.filter(([table])=>table==='driver_sessions').at(-1)?.[1],
  {user_id:identity.id,work_session_id:identity.work,event_id:identity.event,ended_at:null})
}))

test('actual Original driver stop verifies closure and then verifies task completion without replaying the stop',()=>driverFixture(async({identity,ride,ctx,calls,button,status,click})=>{
 const stop='STOP DRIVING · TERUG OP EVENT'
 const recheck='driver-check-stop'
 ctx.displayRide=ride;ctx.ride=ride
 ctx.displayStatus='returning';ctx.status='returning'
 ctx.stop={data:null,error:{message:'fixture lost stop response'}}
 await click(stop)
 assert.equal(button(stop).props.disabled,true)
 assert.match(status(),/Ritstop niet bevestigd/)
 await click(recheck)
 assert.match(status(),/De rit loopt nog/)
 assert.equal(button(stop).props.disabled,false)
 assert.equal(calls.length,1)
 await click(stop)
 assert.equal(calls.length,2)
 ctx.ride={...ride,ended_at:'2034-01-03T20:00:00Z'}
 await click(recheck)
 assert.match(status(),/De rit is afgesloten, maar/)
 assert.equal(button(stop),undefined)
 assert.equal(calls.length,2)
 await click(recheck)
 assert.match(status(),/De rit is afgesloten, maar/,'A successful write response alone cannot confirm completion')
 assert.deepEqual(calls.at(-1),['upt_driver_set_trip_status',{p_task:identity.task,p_status:'completed',p_eta:undefined}])
 ctx.confirmTransition=true
 await click(recheck)
 assert.equal(status(),'Rit afgesloten.')
 assert.equal(button(recheck),undefined)
 assert.equal(calls.filter(([name])=>name==='upt_stop_driving').length,2)
 assert.equal(calls.filter(([name])=>name==='upt_driver_set_trip_status').length,2)
}))

test('actual Original acknowledged driver start verifies exact ride then updates a planned task only once',()=>driverFixture(async({identity,ride,ctx,calls,reads,button,status,click})=>{
 ctx.ride=ride
 ctx.confirmTransition=true
 await click('RIT STARTEN')
 assert.equal(status(),'Rit gestart.')
 assert.equal(button('driver-check-start'),undefined)
 assert.equal(button('RIT STARTEN').props.disabled,true)
 assert.deepEqual(calls.map(([name])=>name),['upt_start_driving','upt_driver_set_trip_status'])
 assert.deepEqual(calls[1][1],{p_task:identity.task,p_status:'driving',p_eta:undefined})
 assert.deepEqual(reads.find(([table])=>table==='driver_sessions')?.[1],
  {user_id:identity.id,work_session_id:identity.work,event_id:identity.event,id:ride.id,task_id:identity.task})
 assert.equal(ctx.status,'driving')
}))

test('actual Original driver controls follow assigned trip phase, show unavailable state and avoid replaying an already observed transition',async()=>{
 await driverFixture(async({identity,ride,ctx,calls,button,click,view})=>{
  const begin='RIT STARTEN'
  const arrive='AANGEKOMEN BIJ PERSOON'
  const returnTrip='TERUGRIT STARTEN'
  ctx.unavailable=true
  assert.match(JSON.stringify(view()),/Ritstatus kon niet worden gecontroleerd/)
  assert.equal(button(begin),undefined)
  ctx.unavailable=false
  ctx.displayRide=ride
  ctx.showTask=false
  assert.match(JSON.stringify(view()),/Actieve rit zonder beschikbare toewijzing/)
  assert.equal(button(arrive),undefined)
  ctx.showTask=true
  ctx.ride=ride
  ctx.displayStatus='planned'
  ctx.status='driving' // A normal concurrent refresh already recorded the transition.
  assert.ok(button('driver-recover-start'))
  await click('driver-recover-start')
  assert.deepEqual(calls,[],'The already recorded driving transition is not issued again')
  ctx.displayStatus='driving'
  ctx.confirmTransition=true
  assert.equal(button('driver-recover-start'),undefined)
  await click(arrive)
  assert.equal(ctx.status,'at_passenger')
  ctx.displayStatus='at_passenger'
  assert.equal(button(arrive),undefined)
  await click(returnTrip)
  assert.deepEqual(calls,[
   ['upt_driver_set_trip_status',{p_task:identity.task,p_status:'at_passenger',p_eta:undefined}],
   ['upt_driver_set_trip_status',{p_task:identity.task,p_status:'returning',p_eta:undefined}],
  ])
 })
 await driverFixture(async({identity,ride,ctx,calls,button,click,view})=>{
  const close='driver-recover-stop'
  ctx.ride={...ride,ended_at:'2034-01-03T20:00:00Z'}
  ctx.endedRides=[ctx.ride,ctx.ride]
  ctx.displayStatus='returning';ctx.status='returning';ctx.confirmTransition=true
  assert.equal(walk(view(),element=>element.props?.['data-action']===close).length,1)
  await click(close)
  assert.equal(ctx.status,'completed')
  await click(close)
  assert.deepEqual(calls,[['upt_driver_set_trip_status',{p_task:identity.task,p_status:'completed',p_eta:undefined}]])
  ctx.displayStatus='completed'
  assert.equal(button(close),undefined)
  ctx.displayStatus='planned';ctx.direction='dropoff';ctx.omitEstimate=true
  const picker=control(view(),'select',props=>props['aria-label']==='Rit selecteren')
  assert.match(JSON.stringify(picker),/Afzetten.*Fixture passenger/)
  picker.props.onChange({target:{value:''}})
  assert.equal(button('RIT STARTEN').props.disabled,true)
  control(view(),'select',props=>props['aria-label']==='Rit selecteren').props.onChange({target:{value:identity.task}})
  assert.equal(button('RIT STARTEN').props.disabled,false)
 })
})

async function attendanceFixture(kind,check){
 const {draw,state}=componentState()
 const rootSlots=[]
 const userId='fixture-supervisor'
 const request={id:'fixture-'+kind,user_id:'fixture-crew',event_id:'fixture-event',status:'pending',
  workplace_id:kind==='in'?'fixture-workplace':null,shift_id:kind==='in'?'fixture-shift':null,requested_at:'2034-01-03T19:00:00Z',reviewer_kind:'responsible',remote:true,
  ...(kind==='in'?{early_reason:'Fixture sound check'}:{})}
 const ctx={write:{status:503,data:null,error:{message:'fixture connection lost'}},read:ok(request),refreshes:0}
 const writes=[],reads=[]
 globalThis[slot]={hooks:{state},router:{refresh(){ctx.refreshes++}},db:{
  rpc(name,args){return {retry(value){assert.equal(value,false);return this},abortSignal(signal){
   assert.ok(signal instanceof AbortSignal)
   writes.push([name,args])
   return Promise.resolve(ctx.write)
  }}},
  from(table){
   const filters=[]
   const q={select(fields){assert.equal(fields,'id,user_id,event_id,workplace_id,shift_id,requested_at,status');return q},
    eq(k,v){filters.push(['eq',k,v]);return q},is(k,v){filters.push(['is',k,v]);return q},
    retry(value){assert.equal(value,false);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);return q},
    async maybeSingle(){reads.push([table,filters]);return typeof ctx.read==='function'?ctx.read():ctx.read},
   }
   return q
  },
 }}
 const view=()=>draw(rootSlots,Operations,{
  workspace:'crew',userId,isAdmin:false,manager:true,personalWork:false,
  summary:null,summaryAsOf:0,activeSession:null,activeBreak:null,timeReviews:[],
  crewDirectory:[{id:request.user_id,full_name:'Fixture crew'}],
  shifts:[],events:[],workplaces:[{id:'fixture-workplace',name:'Fixture Bar'}],
  checkins:kind==='in'?[request]:[],checkouts:kind==='out'?[request]:[],liveSessions:[],liveBreaks:[],
  operationalAlerts:[{id:'fixture-alert',event_id:request.event_id,workplace_id:request.workplace_id,user_id:request.user_id,
   kind:kind==='in'?'no-show':'missing-checkout',planned_start:'2034-01-03T18:45:00Z',planned_end:'2034-01-03T18:45:00Z',observed_minutes:15}],
 })
 const article=()=>control(view(),'article',props=>props.id==='operations-approval-'+request.id)
 const button=action=>control(article(),'button',props=>props['data-action']===action)
 const input=()=>control(article(),'input',()=>true)
 const feedback=()=>control(article(),'p',props=>Boolean(props['data-attendance-feedback']))?.props['data-attendance-feedback']
 const click=async action=>{button(action).props.onClick();await new Promise(resolve=>setImmediate(resolve))}
 try{await check({request,ctx,button,input,feedback,click,writes,reads,view})}
 finally{delete globalThis[slot]}
}

test('actual Original attendance confirms each pending status separately and retains the rejection draft during uncertain recovery',async t=>{
 for(const kind of ['in','out'])await t.test(kind,()=>attendanceFixture(kind,async f=>{
  const {request,ctx,input,button,feedback,click,writes,reads,view}=f
  const reject=kind+'-reject',approve=kind+'-approve',recheck='attendance-recheck'
  const note=text=>input().props.onChange({target:{value:text}})
  assert.equal(button(reject).props.disabled,true)
  note('  ')
  await click(reject)
  assert.deepEqual(writes,[])
  note('  Fixture correction  ')
  assert.equal(button(reject).props.disabled,false)
  const pendingWrite=click(reject)
  assert.equal(button(approve).props.disabled,true)
  await click(approve)
  await pendingWrite
  assert.equal(feedback(),'unknown')
  assert.equal(ctx.refreshes,0)
  assert.deepEqual(reads,[])
  const write=['upt_decide_check_'+kind,{['p_check_'+kind]:request.id,p_approve:false,p_notes:'Fixture correction'}]
  assert.deepEqual(writes,[write])
  assert.equal(input().props.value,'  Fixture correction  ')
  for(const receipt of [{data:request},{data:null,error:{message:'fixture unavailable'}},
   ()=>{throw Error('fixture dropped read')},ok({...request,status:'withdrawn'}),
   ok({...request,shift_id:'different-shift'}),ok({...request,requested_at:'2034-01-03T19:00:00.000001Z'})]){
   ctx.read=receipt
   await click(recheck)
   assert.equal(feedback(),'unknown')
   assert.equal(button(recheck).props.disabled,false)
   assert.equal(button(approve).props.disabled,true)
   assert.equal(input().props.value,'  Fixture correction  ')
   assert.deepEqual(writes,[write])
  }
  ctx.read=ok(request)
  await click(recheck)
  assert.equal(feedback(),'pending')
  assert.equal(button(recheck),undefined)
  assert.equal(button(reject).props.disabled,false)
  assert.deepEqual(reads.at(-1),['check_'+kind+'s',[
   ['eq','id',request.id],['eq','user_id',request.user_id],['eq','event_id',request.event_id],
   [request.workplace_id?'eq':'is','workplace_id',request.workplace_id],
  ]])
  ctx.write={status:400,data:null,error:{code:'P0001',message:'fixture confirmed refusal'}}
  await click(reject)
  assert.equal(feedback(),'failed')
  assert.equal(button(reject).props.disabled,false)
  assert.equal(ctx.refreshes,0)
  assert.deepEqual(writes,[write,write])
  ctx.write={status:200,data:request.id,error:null}
  await click(reject)
  assert.equal(feedback(),'rejected')
  assert.equal(input().props.value,'')
  assert.equal(button(approve).props.disabled,true)
  assert.equal(button(recheck),undefined)
  assert.equal(ctx.refreshes,1)
  assert.deepEqual(writes,[write,write,write])
  assert.equal(walk(view(),element=>element.props?.['data-attendance-feedback']==='rejected').length,1)
 }))
})

test('actual Original attendance accepts already completed reads without repeating the decision',async t=>{
 for(const [kind,result] of [['in','approved'],['out','rejected']])await t.test(kind,()=>attendanceFixture(kind,async f=>{
  const {request,ctx,button,feedback,click,writes,reads}=f
  await click(kind+'-approve')
  assert.equal(feedback(),'unknown')
  ctx.read=ok({...request,status:result})
  await click('attendance-recheck')
  assert.equal(feedback(),result)
  assert.equal(button(kind+'-approve').props.disabled,true)
  assert.equal(button('attendance-recheck'),undefined)
  assert.equal(ctx.refreshes,1)
  assert.equal(reads.length,1)
  assert.equal(writes.length,1)
 }))
})

test('actual Original Operations focuses only explicitly selected crew/workplace/kind and keeps the alert links in the current portal',()=>{
 const {draw,state}=componentState()
 const rootSlots=[]
 const event='fixture-event',place='fixture-bar',otherPlace='fixture-merch',user='fixture-crew',shift='fixture-shift'
 const alert=(kind,workplace_id=null,user_id=null)=>({id:'fixture-'+kind,event_id:event,kind,workplace_id,user_id,
  shift_id:user_id?shift:null,planned_start:'2034-01-03T18:45:00Z',planned_end:'2034-01-03T20:00:00Z',
  detected_at:'2034-01-03T20:10:00Z',observed_minutes:10,threshold_minutes:70,active_staff:2,minimum_staff:4})
 const rows=[alert('responsible-missing',otherPlace),alert('inventory-low',place),alert('understaffed',otherPlace),
  alert('briefing-unread',otherPlace,user),alert('checklist-overdue',place),alert('shift-overrun',place,user),
  alert('missing-checkout',otherPlace,user),alert('long-break',otherPlace,user),alert('no-show',place,user),
  alert('late-check-in',place,user)]
 const request=(id,workplace_id,user_id=user)=>({id,event_id:event,workplace_id,user_id,shift_id:shift,status:'pending',
  reviewer_kind:'responsible',requested_at:'2034-01-03T20:05:00Z',remote:false})
 const older=request('legacy-null-workplace',null,'fixture-other-crew'),match=request('exact-workplace',place)
 const venue=[{id:place,name:'Fixture Bar'},{id:otherPlace,name:'Fixture Merch'}]
 globalThis[slot]={hooks:{state},db:{},router:{refresh(){}}}
 try{
  const render=(options={})=>draw(rootSlots,Operations,{
   workspace:'crew',userId:'fixture-manager',isAdmin:false,manager:true,personalWork:false,
   summary:null,summaryAsOf:0,activeSession:null,activeBreak:null,timeReviews:[],
   crewDirectory:[{id:user,full_name:'Fixture crew',phone_number:'+32000000000'}],shifts:[],events:[],workplaces:venue,
   checkins:[],checkouts:[older,match],operationalAlerts:rows,liveSessions:[],liveBreaks:[],
   focusUserId:null,focusWorkplaceId:null,focusKind:null,...options,
  })
  const cards=tree=>walk(tree,element=>Boolean(element.props?.alert?.kind))
  const approvals=tree=>walk(tree,element=>element.type==='article'&&element.props?.id?.startsWith('operations-approval-'))
  const focusIds=tree=>cards(tree).filter(element=>element.props.focused).map(element=>element.props.alert.kind)
  assert.deepEqual(focusIds(render()),[],'Missing selectors must not highlight cards with nullable identities')
  assert.deepEqual(approvals(render()).map(element=>element.props['data-focus-match']),['false','false'])
  const byKind=render({focusKind:'inventory-low'})
  assert.deepEqual(focusIds(byKind),['inventory-low'])
  assert.equal(cards(byKind)[0].props.alert.kind,'inventory-low')
  const byUser=render({focusUserId:user})
  assert.deepEqual(focusIds(byUser),['briefing-unread','shift-overrun','missing-checkout','long-break','no-show','late-check-in'])
  assert.equal(approvals(byUser)[0].props.id,'operations-approval-exact-workplace')
  assert.equal(approvals(byUser)[1].props['data-focus-match'],'false')
  assert.deepEqual(focusIds(render({focusWorkplaceId:place})),['inventory-low','checklist-overdue','shift-overrun','no-show','late-check-in'])

  const destination={
   'responsible-missing':['/workplaces','/portals/administration/modules/workplaces'],
   'inventory-low':['/inventory','/portals/administration/modules/inventory'],
   'briefing-unread':['/briefings','/portals/administration/modules/briefings'],
   'checklist-overdue':['/briefings','/portals/administration/modules/briefings'],
  }
  for(const [index,workspace] of ['crew','administration'].entries()){
   const view=render({workspace,focusKind:'inventory-low',pendingApprovalsHaveMore:{in:false,out:true}})
   for(const node of cards(view)){
    const card=node.type(node.props)
    const source=node.props.alert
    const links=walk(card,element=>Boolean(element.props?.href))
    if(Object.hasOwn(destination,source.kind)){
     assert.equal(links.length,1)
     const link=new URL(links[0].props.href,'https://fixture.invalid')
     assert.equal(link.pathname,destination[source.kind][index])
     assert.equal(link.searchParams.get('event'),event)
     assert.equal(link.searchParams.get('focus'),source.kind)
     assert.equal(link.searchParams.get('workplace'),source.workplace_id)
     assert.equal(link.searchParams.get('user'),source.user_id)
    }else if(source.kind==='understaffed'){
     assert.match(JSON.stringify(card),/2.*4.*minimum niet gehaald/)
     assert.equal(links.length,0)
    }else if(source.kind==='shift-overrun'){
     assert.ok(links.some(link=>link.props.href==='#operations-approval-exact-workplace'))
     assert.ok(links.some(link=>link.props.href==='tel:+32000000000'))
     assert.doesNotMatch(JSON.stringify(card),/Niet alle aanvragen zijn geladen/)
    }else{
     assert.ok(links.every(link=>!link.props.href.startsWith('#operations-approval-')))
     if(source.kind==='missing-checkout')assert.match(JSON.stringify(card),/Niet alle aanvragen zijn geladen/)
     if(source.kind==='long-break')assert.match(JSON.stringify(card),/Pauze gebruikt.*70/)
     if(source.kind==='no-show'||source.kind==='late-check-in')assert.match(JSON.stringify(card),/Vraag zo nodig om de starturen/)
    }
   }
  }
 }finally{delete globalThis[slot]}
})

test('Original ordinary break and station actions do not repeat while local storage is pending',async t=>{
 const liveMoment=Date.parse('2034-01-03T19:30:00Z')
 t.mock.method(Date,'now',()=>liveMoment)
 for(const mode of ['break-start','break-stop','transition']){
  const {draw,state}=componentState(),slots=[],calls=[]
  const pending=Promise.withResolvers()
  let writes=pending.promise,refreshes=0
  globalThis[slot]={hooks:{state},db:{},router:{refresh(){refreshes++}},enqueue(...args){calls.push(args);return writes}}
  try{
   const work={id:'fixture-work',event_id:'fixture-event',shift_id:'fixture-original',started_at:'2034-01-03T19:00:00Z'}
   const shift={id:'fixture-alternate',event_id:work.event_id,workplace_id:'fixture-next',scheduled_start:work.started_at,scheduled_end:'2034-01-03T20:00:00Z',status:'published'}
   const view=()=>draw(slots,Operations,{workspace:'crew',userId:'fixture-crew',manager:false,personalWork:true,
    activeSession:work,activeBreak:mode==='break-stop'?{id:'fixture-break'}:null,activeWorkplaceId:'fixture-current',
    summary:null,summaryAsOf:liveMoment,timeReviews:[],crewDirectory:[],shifts:[shift,{...shift,id:'fixture-duplicate'},{...shift,id:'fixture-other',event_id:'fixture-other'}],
    events:[],workplaces:[],checkins:[],checkouts:[],operationalAlerts:[],liveSessions:null,liveBreaks:null})
   const selected=()=>control(view(),'button',props=>mode==='transition'?String(props.children).includes('OVERGANG BEVESTIGEN'):props['data-action']===mode)
   assert.equal(walk(view(),element=>element.type==='button'&&String(element.props.children).includes('OVERGANG BEVESTIGEN')).length,1)
   const staleClick=selected().props.onClick
   const first=staleClick()
   const second=staleClick()
   const expected=mode==='transition'?['transition',{session_id:work.id,workplace_id:shift.workplace_id}]:
    mode==='break-stop'?['stop_break',{break_id:'fixture-break'}]:['start_break',{session_id:work.id}]
   assert.deepEqual(calls,[['fixture-crew',...expected]],mode)
   assert.equal(selected().props.disabled,true)
   pending.reject(Error('Fixture local queue unavailable'))
   await Promise.all([first,second])
   await new Promise(setImmediate)
   assert.equal(refreshes,0)
   assert.match(control(view(),'p',p=>p.role==='status').props.children,/Actie niet bevestigd/)
   assert.equal(selected().props.disabled,false)
   writes=Promise.resolve()
   await selected().props.onClick()
   await new Promise(setImmediate)
   assert.equal(calls.length,2)
   assert.equal(refreshes,1)
   assert.match(control(view(),'p',p=>p.role==='status').props.children,/Actie bewaard/)
  }finally{pending.resolve();delete globalThis[slot]}
 }
})

test('Original driver stop recovery keeps the exact attempt when refresh temporarily omits the ride or assignment',async t=>{
 for(const missing of ['ride','assignment','both'])await t.test(missing,()=>driverFixture(async({identity,ride,ctx,calls,reads,button,status,click})=>{
  const stop='STOP DRIVING · TERUG OP EVENT',recheck='driver-check-stop'
  ctx.displayRide=ride
  ctx.displayStatus='returning'
  ctx.status='returning'
  ctx.ride=ride
  ctx.stop={data:null,error:{message:'fixture lost stop response'}}
  await click(stop)
  assert.match(status(),/Ritstop niet bevestigd/)
  if(missing!=='assignment')ctx.displayRide=null
  if(missing!=='ride')ctx.showTask=false
  if(missing==='ride')ctx.displayStatus='planned'
  assert.ok(button(recheck),'Retain the same status control after the refresh')
  if(missing==='ride'){
   const possibleStart=button('RIT STARTEN')
   assert.equal(possibleStart.props.disabled,true)
   await possibleStart.props.onClick()
  }
  await click(recheck)
  assert.match(status(),/Ritstop niet bevestigd/,'An active status alone cannot restore the omitted ride or assignment UI')
  ctx.ride=null
  await click(recheck)
  assert.match(status(),/Ritstop niet bevestigd/)
  assert.equal(calls.filter(([name])=>name==='upt_stop_driving').length,1)
  assert.ok(reads.some(([name,filters])=>name==='driver_sessions'&&filters.id===ride.id&&filters.task_id===identity.task))
  ctx.ride={...ride,ended_at:'2034-01-03T20:00:00Z'}
  ctx.endedRides=[ctx.ride]
  await click(recheck)
  assert.match(status(),/De rit is afgesloten, maar/)
  assert.equal(button('driver-recover-stop'),undefined,'The same exact attempt has one recovery control')
  ctx.confirmTransition=true
  await click(recheck)
  assert.equal(status(),'Rit afgesloten.')
  assert.equal(button(recheck),undefined)
  assert.deepEqual(calls.map(([name])=>name),['upt_stop_driving','upt_driver_set_trip_status'])
 }))
})

test('live Operations alerts keep report, follow-up, and workplace links in the signed workspace',()=>{
 const shift={id:'fixture-shift',event_id:'event',workplace_id:'bar',user_id:'crew',scheduled_start:'2030-01-03T19:00:00Z'}
 const base={event_id:shift.event_id,workplace_id:shift.workplace_id,user_id:shift.user_id,shift_id:shift.id,planned_start:shift.scheduled_start,planned_end:'2030-01-03T23:00:00Z'}
 const kinds=['responsible-missing','briefing-unread','inventory-low','checklist-overdue','understaffed','late-check-in','no-show','shift-overrun','missing-checkout','long-break']
 const alerts=kinds.map((kind,index)=>({...base,kind,id:'alert-'+index}))
 alerts[4]={...alerts[4],workplace_id:'unlisted',active_staff:null,minimum_staff:null}
 alerts[9]={...alerts[9],user_id:'without-directory-entry',observed_minutes:72,threshold_minutes:70}
 const start={...base,id:'start',status:'pending',reviewer_kind:'responsible',remote:true,early_reason:'Soundcheck',requested_at:base.planned_start}
 const stop={...start,id:'stop',status:'pending',reviewer_kind:'admin',requested_at:base.planned_end}
 const scope={userId:'manager',isAdmin:true,manager:true,personalWork:false,summary:null,summaryAsOf:0,
  activeSession:null,activeBreak:null,timeReviews:[],crewDirectory:[{id:'crew',full_name:'Crew fixture',phone_number:'+32000000000'}],
  shifts:[],events:[],workplaces:[{id:'bar',name:'Bar fixture'}],checkins:[start],checkouts:[stop],
  operationalAlerts:alerts,liveSessions:[{session_id:'paused',user_id:'crew',workplace_name:'Bar fixture',started_at:base.planned_start},
   {session_id:'working',user_id:'unknown',workplace_name:null,started_at:base.planned_start}],
  liveBreaks:[{work_session_id:'paused',ended_at:null},{work_session_id:'working',ended_at:base.planned_end}]}
 const {draw,state}=componentState()
 globalThis[slot]={hooks:{state},router:{},db:null}
 const strings=element=>Array.isArray(element)?element.map(strings).join(' '):
  typeof element==='string'||typeof element==='number'?String(element):element?.props?strings(element.props.children):''
 const view=options=>draw([],Operations,{...scope,...options})
 const nodes=(tree,key)=>walk(tree,element=>Object.hasOwn(element.props,key))
 const links=tree=>nodes(tree,'href').map(item=>item.props.href)
 const cards=tree=>nodes(tree,'alert').map(({type,props})=>[props.alert.kind,draw([],type,props)])
 try{
  for(const [workspace,prefix] of [['crew',''],['administration','/portals/administration/modules']]){
   const page=view({workspace,focusKind:'inventory-low'})
   const list=cards(page)
   assert.equal(list[0][0],'inventory-low')
   const byKind=new Map(list)
   assert.equal(byKind.get('inventory-low').props['data-focus-match'],'true')
   for(const [kind,dest] of [['responsible-missing','workplaces'],['briefing-unread','briefings'],['inventory-low','inventory'],['checklist-overdue','briefings']])
    assert.deepEqual(links(byKind.get(kind)),[prefix+'/'+dest+'?event=event&focus='+kind+'&workplace=bar&user=crew'])
   assert.match(strings(byKind.get('understaffed')),/Bezettingscijfers niet bevestigd.*ONDERBEZET/)
   assert.doesNotMatch(strings(byKind.get('understaffed')),/0\s*\/\s*0/)
   const staffing=alerts.map(row=>row.kind==='understaffed'?{...row,active_staff:0,minimum_staff:2}:row)
   assert.match(strings(new Map(cards(view({operationalAlerts:staffing}))).get('understaffed')),/0\s*\/\s*2/)
   for(const kind of ['late-check-in','no-show'])assert.ok(links(byKind.get(kind)).includes('#operations-approval-start'))
   for(const kind of ['shift-overrun','missing-checkout'])assert.ok(links(byKind.get(kind)).includes('#operations-approval-stop'))
   assert.match(strings(byKind.get('long-break')),/Pauze gebruikt: 72 min/)
   const unknownBreak=alerts.map(row=>row.kind==='long-break'?{...row,observed_minutes:null,threshold_minutes:null}:row)
   assert.match(strings(new Map(cards(view({operationalAlerts:unknownBreak}))).get('long-break')),/Pauzeduur of grens niet bevestigd/)
   assert.deepEqual(links(byKind.get('long-break')),[])
   assert.deepEqual(nodes(page,'data-live-activity').map(x=>x.props['data-live-activity']),['break','work'])
   assert.equal(nodes(page,'data-live-count').length,1)
  }
  const limited=view({isAdmin:false,focusUserId:'crew',pendingApprovalsHaveMore:{in:false,out:true},liveBreaks:null})
  const limitedCards=new Map(cards(limited))
  assert.equal(limitedCards.get('missing-checkout').props['data-focus-match'],'true')
  assert.match(strings(limitedCards.get('missing-checkout')),/Niet alle aanvragen zijn geladen/)
  assert.doesNotMatch(strings(limitedCards.get('missing-checkout')),/zonder stopaanvraag/)
  assert.ok(!links(limitedCards.get('missing-checkout')).includes('#operations-approval-stop'))
  assert.equal(nodes(limited,'data-live-activity').length,0,'Unknown break data must not display an affirmative status')
  const complete=new Map(cards(view({checkouts:[],focusWorkplaceId:'bar',liveSessions:[]})))
  assert.match(strings(complete.get('shift-overrun')),/zonder stopaanvraag/)
  const unknown=view({pendingApprovalsUnavailable:true,liveSessions:null,liveBreaks:null})
  assert.match(strings(new Map(cards(unknown)).get('no-show')),/De aanvraagstatus is niet beschikbaar/)
  assert.equal(nodes(unknown,'data-live-count').length,0,'Unavailable roster must not show zero workers')
  assert.equal(nodes(view({liveSessions:[]}),'data-live-empty').length,1,'Confirmed zero is distinct from unavailable')
 }finally{delete globalThis[slot]}
})
