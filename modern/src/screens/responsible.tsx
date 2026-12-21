import {lazy,Suspense,useState} from "react"
import {useSession} from "../lib/session"
import {usePrivateQuery} from "../lib/use-private-query"
import {responsibleAssignments,responsibleShifts,type ResponsibleAssignment,type Shift} from "../lib/operational-reads"
import {DataList,Refresh,Timestamp,WhenLoading} from "../components/data-ui"
import {useLocale} from "../lib/use-locale"
import {crewWorkStatus} from "../shared/crew-workspace-copy"
import {responsibleCopy} from "../shared/responsible-copy"
const CheckinReview=lazy(()=>import("../components/checkin-review"))

export default function Responsible(){
 const session=useSession(),uid=session.identity!.id
 const t=responsibleCopy(useLocale().locale)
 const assignments=usePrivateQuery<ResponsibleAssignment[]>(uid,"responsible-assignments",signal=>responsibleAssignments(uid,signal))
 const [selected,setSelected]=useState("")
 const allowedEvents=[...new Set((assignments.data||[]).map(x=>x.event_id))]
 const eventId=allowedEvents.includes(selected)?selected:allowedEvents[0]||null
 const isAdmin=session.identity?.role==="admin" // Technical Maker alone has no business admin role
 return <><div className="row"><h1>{t.title}</h1><Refresh onClick={assignments.refresh}/></div>
 <WhenLoading loading={assignments.loading} error={assignments.error}>
  {eventId&&<><label>{t.event}
   <select value={eventId} onChange={e=>setSelected(e.target.value)}>{allowedEvents.map(id=><option value={id} key={id}>{id.slice(0,8)}</option>)}</select>
  </label><ResponsibleCrew key={eventId} uid={uid} eventId={eventId}/>
   <Suspense fallback={<p role="status">{t.reviewLoading}</p>}><CheckinReview eventId={isAdmin?null:eventId}/></Suspense></>}
  {!eventId&&<p className="muted">{isAdmin?t.adminEmpty:t.noAssignments}</p>}
  {!eventId&&isAdmin&&<Suspense fallback={<p role="status">{t.reviewLoading}</p>}><CheckinReview eventId={null}/></Suspense>}
 </WhenLoading>
 <p className="muted">{t.note}</p>
 </>
}
function ResponsibleCrew({uid,eventId}:{uid:string;eventId:string}){
 const {locale}=useLocale(),t=responsibleCopy(locale)
 const r=usePrivateQuery<Shift[]>(uid,"responsible-shifts:"+eventId,signal=>responsibleShifts(eventId,signal))
 return <section className="card"><div className="row"><h2>{t.shifts}</h2><Refresh onClick={r.refresh}/></div>
 <WhenLoading loading={r.loading} error={r.error}>
  <DataList empty={!r.data?.length}>{r.data?.map(shift=><li key={shift.id}>
   <div className="row"><strong>{shift.role_name||t.shift}</strong><span className="muted">{crewWorkStatus(shift.status,locale)} · {shift.response_status?crewWorkStatus(shift.response_status,locale):"—"}</span></div>
   <p><Timestamp value={shift.scheduled_start}/> – <Timestamp value={shift.scheduled_end}/></p>
   <p className="muted">{t.workplace} {shift.workplace_id?.slice(0,8)||"—"} · {t.readOnly}</p>
  </li>)}</DataList>
 </WhenLoading></section>
}
