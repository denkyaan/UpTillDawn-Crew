import {useState} from "react"
import {useSession} from "../lib/session"
import {usePrivateQuery} from "../lib/use-private-query"
import {adminPromotionEvidence,reviewPromotionEvidence,type Evidence} from "../lib/promotion-evidence"
import {validReviewReason,type EvidenceVerdict} from "../shared/approval-validation"
import {writesAvailable} from "../lib/operational-mutations"
import {useLocale} from "../lib/use-locale"
import {promotionEvidenceStateCopy,workflowCopy} from "../shared/workflow-copy"
import {Timestamp} from "./data-ui"

function EvidenceRow({item,reviewing,onReviewing,onSaved}:{item:Evidence;reviewing:boolean;onReviewing:(active:boolean)=>void;onSaved:()=>void}){
 const {locale}=useLocale(),t=workflowCopy(locale)
 const [reason,setReason]=useState("")
 const [uncertain,setUncertain]=useState(false)
 const [notice,setNotice]=useState("")
 const [editing,setEditing]=useState(false)
 async function review(verdict:EvidenceVerdict){
  if(reviewing||uncertain||!writesAvailable())return
  try{validReviewReason(reason)}catch{return}
  onReviewing(true);setNotice("")
  try{await reviewPromotionEvidence(item.id,verdict,reason);setNotice(t.reviewConfirmed);setEditing(false);onSaved()}
  catch{setUncertain(true);setNotice(t.reviewFailed)}
  finally{onReviewing(false)}
 }
 return <li><div className="row"><strong>{item.assignment_id.slice(0,8)}</strong>
  <span className="muted">{promotionEvidenceStateCopy[locale][item.verification_status]}</span></div>
  <p className="muted"><Timestamp value={item.submitted_at} locale={locale}/></p>
  {writesAvailable()&&!["verified","rejected"].includes(item.verification_status)&&
   <><button type="button" disabled={reviewing||uncertain} onClick={()=>setEditing(v=>!v)}>{t.review}</button>
   {editing&&<div>
    <label>{t.reviewReason}<textarea value={reason} minLength={10} maxLength={1000} readOnly={reviewing||uncertain}
     onChange={e=>setReason(e.target.value)}/></label>
    <div className="row">
     {([["verified",t.verify],["rejected",t.reject],["inconclusive",t.inconclusive]] as const).map(([v,label])=>
      <button key={v} type="button" disabled={reviewing||uncertain||reason.trim().length<10} onClick={()=>void review(v)}>{label}</button>)}
    </div>
   </div>}</>}
  {notice&&<p role="status">{notice}</p>}
  {uncertain&&<p className="muted">{promotionEvidenceStateCopy[locale].refreshBeforeReview}</p>}
 </li>
}
export default function PromotionEvidenceReview(){
 const {identity}=useSession()
 const {locale}=useLocale(),t=workflowCopy(locale)
 // Maker-owner and administrative staff are NOT head admins for this RPC.
 if(identity?.role!=="admin")return null
 return <EvidenceReviewInner uid={identity.id} labels={t}/>
}
function EvidenceReviewInner({uid,labels}:{uid:string;labels:ReturnType<typeof workflowCopy>}){
 const r=usePrivateQuery<Evidence[]>(uid,"admin-promotion-evidence",adminPromotionEvidence)
 const {locale}=useLocale(),copy=promotionEvidenceStateCopy[locale]
 const [reviewing,setReviewing]=useState(false)
 return <section className="card"><div className="row"><h2>{labels.adminEvidence}</h2>
  <button type="button" className="primary" disabled={reviewing} onClick={r.refresh}>{copy.reload}</button></div>
  {r.loading?<p role="status" className="notice">{copy.loading}</p>:
   r.error?<p role="alert" className="error">{copy.unavailable}</p>:
   !r.data?.length?<p className="muted">{labels.evidenceEmpty}</p>:
   <ul className="list">{r.data.map(item=><EvidenceRow key={item.id} item={item} reviewing={reviewing} onReviewing={setReviewing} onSaved={r.refresh}/>)}</ul>}
  {!writesAvailable()&&<p className="muted">{labels.readOnly}</p>}
 </section>
}
