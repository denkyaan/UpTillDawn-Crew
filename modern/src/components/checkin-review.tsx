import {useRef,useState} from "react"
import {useSession} from "../lib/session"
import {usePrivateQuery} from "../lib/use-private-query"
import {pendingReviewCheckins,pendingReviewCheckouts,decideAllowedCheckin,decideAllowedCheckout,type PendingCheckin,type PendingCheckout} from "../lib/checkin-review"
import {writesAvailable} from "../lib/operational-mutations"
import {useLocale} from "../lib/use-locale"
import {workflowCopy} from "../shared/workflow-copy"
import {timekeepingCopy} from "../shared/timekeeping-copy"
import {DataList,Refresh,Timestamp,WhenLoading} from "./data-ui"

function CheckinRow({row,onDecision,kind}:{row:PendingCheckin|PendingCheckout;onDecision:()=>void;kind:"in"|"out"}){
 const uid=useSession().identity!.id
 const {locale}=useLocale(),t=workflowCopy(locale)
 const tt=timekeepingCopy(locale)
 const [reason,setReason]=useState("")
 const inFlight=useRef(false)
 const [busy,setBusy]=useState(false)
 const [completed,setCompleted]=useState(false)
 const [rejecting,setRejecting]=useState(false)
 const [notice,setNotice]=useState("")
 async function decide(approve:boolean){
  if(inFlight.current||row.user_id===uid||!writesAvailable())return
  const notes=reason.trim()
  if(!approve&&(notes.length<3||notes.length>500))return
  inFlight.current=true
  setBusy(true);setNotice("")
  try{if(kind==="in")await decideAllowedCheckin(row.id,approve,approve?"":notes)
   else await decideAllowedCheckout(row.id,approve,approve?"":notes)}
  catch{inFlight.current=false;setBusy(false);setNotice(kind==="in"?t.decisionFailed:tt.checkoutDecisionFailed);return}
  // Keep the acknowledged row locked until the fresh pending list replaces it.
  setCompleted(true);setBusy(false);setNotice(kind==="in"?t.decisionDone:tt.checkoutDecisionDone);setRejecting(false);onDecision()
 }
 return <li><div className="row"><strong>{kind==="out"?tt.checkOut:tt.checkIn} · {row.user_id.slice(0,8)}</strong>
  <span className="muted">{row.reviewer_kind||"responsible"}</span></div>
  <p><Timestamp value={row.requested_at}/></p>
  {"early_reason" in row&&row.early_reason&&<p className="muted">{row.early_reason}</p>}
  {writesAvailable()&&row.user_id!==uid&&!completed&&<div>
   <div className="row"><button type="button" disabled={busy} onClick={()=>void decide(true)}>{t.approve}</button>
    <button type="button" disabled={busy} onClick={()=>setRejecting(v=>!v)}>{t.deny}</button></div>
   {rejecting&&<form onSubmit={e=>{e.preventDefault();void decide(false)}}>
    <label>{t.reason}<textarea disabled={busy} required minLength={3} maxLength={500} value={reason}
     onChange={e=>setReason(e.target.value)}/></label>
    <button type="submit" disabled={busy||reason.trim().length<3}>{t.deny}</button>
   </form>}
  </div>}
  {notice&&<p role={completed?"status":"alert"}>{notice}</p>}
 </li>
}
export default function CheckinReview({eventId}:{eventId:string|null}){
 const uid=useSession().identity!.id
 const {locale}=useLocale(),t=workflowCopy(locale)
 const r=usePrivateQuery<PendingCheckin[]>(uid,"pending-checkins:"+(eventId||"admin"),
  signal=>pendingReviewCheckins(eventId,signal))
 const outs=usePrivateQuery<PendingCheckout[]>(uid,"pending-checkouts:"+(eventId||"admin"),
  signal=>pendingReviewCheckouts(eventId,signal))
 const tt=timekeepingCopy(locale)
 return <section className="card"><div className="row"><h2>{t.pendingCheckins}</h2><Refresh onClick={r.refresh}/></div>
  <WhenLoading loading={r.loading} error={r.error}>
   <DataList empty={!r.data?.length}>{r.data?.map(row=>
    <CheckinRow key={row.id} kind="in" row={row} onDecision={r.refresh}/>)}</DataList>
  </WhenLoading>
  <div className="row"><h3>{tt.pendingOut}</h3><Refresh onClick={outs.refresh}/></div>
  <WhenLoading loading={outs.loading} error={outs.error}>
   <DataList empty={!outs.data?.length}>{outs.data?.map(row=>
    <CheckinRow key={row.id} kind="out" row={row} onDecision={outs.refresh}/>)}</DataList>
  </WhenLoading>
  {!writesAvailable()&&<p className="muted">{t.readOnly}</p>}
 </section>
}
