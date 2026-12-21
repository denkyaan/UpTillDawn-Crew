import {Suspense,lazy,useEffect,useRef,useState} from "react"
const HistoryPanel=lazy(()=>import("../components/history-panel"))
const TimesheetWorkspace=lazy(()=>import("./timesheet-workspace"))
const BreakTracker=lazy(()=>import("../components/break-tracker"))
import {useSession} from "../lib/session"
import {usePrivateQuery} from "../lib/use-private-query"
import {ownShifts,ownCheckIns,ownCheckOuts,ownHours,type Shift,type CheckIn,type CheckOut,type WorkSession} from "../lib/operational-reads"
import {confirmOwnShift,declineOwnShift,writesAvailable} from "../lib/operational-mutations"
import {useLocale} from "../lib/use-locale"
import {LocalCsvExport} from "../components/local-csv-export"
import {DataList,Refresh,Timestamp,WhenLoading} from "../components/data-ui"
import {timekeepingCopy} from "../shared/timekeeping-copy"
import {crewWorkspaceCopy,crewWorkStatus} from "../shared/crew-workspace-copy"
import {shiftResponseWindow} from "../../../lib/crew/shift-response-window.ts"
import {postgresJsonTimestamp} from "../../../lib/postgres-json-timestamp.ts"

type View="shifts"|"checkins"|"hours"|"timesheets"|"equipment"
export default function Crew(){
 const {identity}=useSession(),uid=identity!.id
 const ui=crewWorkspaceCopy(useLocale().locale)
 const [view,setView]=useState<View>("shifts")
 return <><h1>{ui.title}</h1><p className="muted">{ui.note}</p>
 <nav className="nav" aria-label={ui.nav}>
  {([["shifts",ui.shifts],["checkins",ui.checkIns],["hours",ui.hours],["timesheets",ui.timesheets],["equipment",ui.equipment]] as const)
   .map(([key,title])=><button key={key} type="button" className={view===key?"primary":""} aria-pressed={view===key} onClick={()=>setView(key)}>{title}</button>)}
 </nav>
 <div style={{paddingTop:"1rem"}}>
  {view==="shifts"?<Shifts uid={uid}/>:view==="checkins"?<Checkins uid={uid}/>:view==="hours"?<Hours uid={uid}/>:view==="timesheets"?<Suspense fallback={ui.timesheetsLoading}><TimesheetWorkspace/><HistoryPanel kind="time-reviews"/></Suspense>:<Suspense fallback={ui.equipmentLoading}><HistoryPanel kind="issued-items"/><HistoryPanel kind="settlements"/></Suspense>}
 </div></>
}
function Shifts({uid}:{uid:string}){
 const {locale,t}=useLocale(),ui=crewWorkspaceCopy(locale)
 const r=usePrivateQuery<Shift[]>(uid,"own-shifts",signal=>ownShifts(uid,signal))
 const [busy,setBusy]=useState<string|null>(null)
 const writing=useRef(false)
 const [lastSubmittedRows,setLastSubmittedRows]=useState<Shift[]|null>(null)
 const waitingForShifts=lastSubmittedRows!==null&&r.data===lastSubmittedRows
 const changing=busy!==null||waitingForShifts
 const [error,setError]=useState(false)
 const [declining,setDeclining]=useState<string|null>(null)
 const [declineReason,setDeclineReason]=useState("")
 const [clock,setClock]=useState(Date.now)
 const responseWindow=(shift:Shift,now:number)=>shiftResponseWindow({
  scheduledStart:shift.scheduled_start,scheduledEnd:shift.scheduled_end,status:shift.status,
 },new Date(now).toISOString())
 useEffect(()=>{
  const update=()=>setClock(Date.now())
  const now=Date.now()
  let boundary=Infinity
  for(const shift of r.data??[]){
   if(shift.status==="cancelled")continue
   const start=postgresJsonTimestamp(shift.scheduled_start),end=postgresJsonTimestamp(shift.scheduled_end)
   if(start){
    const closes=start.instant+(start.subMillisecond?1:0)
    if(closes>now)boundary=Math.min(boundary,closes)
   }
   if(end&&end.instant>=now)boundary=Math.min(boundary,end.instant+1)
  }
  const timer=Number.isFinite(boundary)?setTimeout(update,Math.min(boundary-now,2_147_483_647)):undefined
  window.addEventListener("focus",update)
  return ()=>{clearTimeout(timer);window.removeEventListener("focus",update)}
 },[r.data,clock])
 async function saveDecision(id:string,rows:Shift[],mutation:()=>Promise<void>){
  writing.current=true;setLastSubmittedRows(rows);setBusy(id);setError(false)
  try{await mutation()}
  catch{setError(true)}
  finally{r.refresh();writing.current=false;setBusy(null)}
 }
 async function decline(id:string){
  const rows=r.data
  if(!writesAvailable()||writing.current||changing||r.loading||r.error||!rows||declining!==id||declineReason.trim().length<3)return
  const shift=rows.find(row=>row.id===id),now=Date.now()
  if(!shift||shift.response_status==="declined"||!responseWindow(shift,now).canChange){setClock(now);return}
  await saveDecision(id,rows,async()=>{
   await declineOwnShift(id,declineReason)
   setDeclining(null);setDeclineReason("")
  })
 }
 async function confirm(id:string){
  const rows=r.data
  if(!writesAvailable()||writing.current||changing||r.loading||r.error||!rows)return
  const shift=rows.find(row=>row.id===id),now=Date.now()
  if(!shift||shift.confirmed_at||!responseWindow(shift,now).canConfirm){setClock(now);return}
  await saveDecision(id,rows,()=>confirmOwnShift(id))
 }
 return <section className="card"><div className="row"><h2>{ui.shifts}</h2><div className="row"><Refresh onClick={r.refresh}/>
  <LocalCsvExport kind="shifts" rows={r.loading||r.error?null:r.data?.map(x=>[x.role_name,x.scheduled_start,x.scheduled_end,x.response_status||x.status])??null}/></div></div>
  {error&&<p role="alert" className="error">{t.shiftUpdateFailed}</p>}
  <WhenLoading loading={r.loading} error={r.error}>
   <DataList empty={!r.data?.length}>{r.data?.map(shift=>{
    const decision=responseWindow(shift,Date.now())
    return <li key={shift.id}>
    <div className="row"><strong>{shift.role_name||shift.shift_kind||ui.shift}</strong><span className="muted">{crewWorkStatus(shift.response_status||shift.status,locale)}</span></div>
    <p>{ui.from} <Timestamp value={shift.scheduled_start}/> {ui.to} <Timestamp value={shift.scheduled_end}/></p>
    <p className="muted">{ui.event} {shift.event_id.slice(0,8)}</p>
    {writesAvailable()&&decision.canConfirm&&!shift.confirmed_at&&
     <button className="primary" disabled={changing} onClick={()=>void confirm(shift.id)}>{t.confirmShift}</button>}
    {writesAvailable()&&decision.canChange&&shift.response_status!=="declined"&&
     (declining===shift.id?
       <form onSubmit={event=>{event.preventDefault();void decline(shift.id)}}>
        <label>{t.declineReason}
         <textarea value={declineReason} minLength={3} maxLength={500} required
          onChange={event=>setDeclineReason(event.target.value)}/>
        </label>
        <div className="row">
         <button className="primary" type="submit" disabled={changing||declineReason.trim().length<3}>{t.confirmDecline}</button>
         <button type="button" disabled={changing} onClick={()=>{setDeclining(null);setDeclineReason("")}}>{t.cancelDecline}</button>
        </div>
       </form>:
       <button type="button" disabled={changing}
        onClick={()=>{setDeclining(shift.id);setDeclineReason("");setError(false)}}>{t.declineShift}</button>)}
   </li>})}</DataList>
  </WhenLoading>
  {!writesAvailable()&&<p className="muted">{ui.shiftReadOnly}</p>}
 </section>
}
function Checkins({uid}:{uid:string}){
 const {locale}=useLocale(),t=timekeepingCopy(locale),ui=crewWorkspaceCopy(locale)
 const r=usePrivateQuery<CheckIn[]>(uid,"own-checkins",signal=>ownCheckIns(uid,signal))
 const outs=usePrivateQuery<CheckOut[]>(uid,"own-checkouts",signal=>ownCheckOuts(uid,signal))
 return <section className="card"><div className="row"><h2>{ui.ownCheckIns}</h2><Refresh onClick={r.refresh}/></div>
 <WhenLoading loading={r.loading} error={r.error}><DataList empty={!r.data?.length}>{r.data?.map(item=><li key={item.id}>
  <div className="row"><strong>{item.type||ui.request}</strong><span className="muted">{crewWorkStatus(item.status,locale)}</span></div>
  <p>{ui.requested} <Timestamp value={item.requested_at}/></p>
  {item.decided_at&&<p>{ui.decided} <Timestamp value={item.decided_at}/></p>}
 </li>)}</DataList></WhenLoading>
 <div className="row"><h3>{t.pendingOut}</h3><Refresh onClick={outs.refresh}/></div>
 <WhenLoading loading={outs.loading} error={outs.error}>
  <DataList empty={!outs.data?.length}>{outs.data?.map(item=><li key={item.id}>
   <div className="row"><strong>{t.checkOut}</strong><span className="muted">{crewWorkStatus(item.status,locale)}</span></div>
   <p><Timestamp value={item.requested_at}/>{item.decided_at&&<> · <Timestamp value={item.decided_at}/></>}</p>
   {item.status==="pending"&&<p className="muted">{t.notStopped}</p>}
  </li>)}</DataList>
 </WhenLoading>
 <p className="muted">{ui.requestNote}</p></section>
}
function Hours({uid}:{uid:string}){
 const {locale}=useLocale(),ui=crewWorkspaceCopy(locale)
 const r=usePrivateQuery<WorkSession[]>(uid,"own-work-hours",signal=>ownHours(uid,signal))
 const selected=(r.data||[]).find(item=>item.ended_at===null)||(r.data||[])[0]
 return <section className="card"><div className="row"><h2>{ui.workRecords}</h2><Refresh onClick={r.refresh}/></div>
 <WhenLoading loading={r.loading} error={r.error}><DataList empty={!r.data?.length}>{r.data?.map(item=><li key={item.id}>
  <div className="row"><strong>{ui.workRecord}</strong><span className="muted">{crewWorkStatus(item.status,locale)}</span></div>
  <p>{ui.start} <Timestamp value={item.started_at}/> · {ui.end} <Timestamp value={item.ended_at}/></p>
 </li>)}</DataList></WhenLoading>
 {selected&&<Suspense fallback={ui.breaksLoading}><BreakTracker key={selected.id} session={selected}/></Suspense>}
 <p className="muted">{ui.hoursNote}</p></section>
}
