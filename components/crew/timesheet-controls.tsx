'use client'
import {useEffect,useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {createClient} from '@/lib/supabase/crew-client'
import {confirmsTimesheetAction,timesheetActionReceipt} from '@/lib/timesheets/action-outcome'

type Row={id:string;event_id:string;user_id:string;status:string;rejection_reason:string|null}
type Copy={title:string;mine:string;team:string;submit:string;resubmit:string;approve:string;reject:string;lock:string;reason:string;empty:string;working:string;statuses:Record<string,string>}
type Attempt={sheetId:string|null;actorId:string;expected:'submitted'|'approved'|'rejected'|'locked';phase:'sending'|'checking'|'uncertain'}
const outcomeCopy={
 nl:['De gevraagde status is nog niet bevestigd.','De uitkomst is niet bevestigd. Controleer de werkstaat vóór je opnieuw handelt.','Werkstaat opnieuw controleren'],
 en:['The requested status has not been confirmed yet.','The outcome was not confirmed. Check the timesheet before trying again.','Check timesheet again'],
 fr:['Le statut demandé n’a pas encore été confirmé.','Le résultat n’est pas confirmé. Vérifiez la feuille avant de réessayer.','Vérifier à nouveau la feuille'],
 de:['Der gewünschte Status ist noch nicht bestätigt.','Das Ergebnis ist unbestätigt. Prüfe den Stundenzettel, bevor du es erneut versuchst.','Stundenzettel erneut prüfen'],
} as const

export default function TimesheetControls({eventId,userId,isAdmin,isResponsible,own,rows,names,copy,locale,recheckHref}:{eventId:string;userId:string;isAdmin:boolean;isResponsible:boolean;own:Row|null;rows:Row[];names:Record<string,string>;copy:Copy;locale:keyof typeof outcomeCopy;recheckHref:string}){
 const router=useRouter();const s=createClient()
 const [attempt,setAttempt]=useState<Attempt|null>(null)
 const latest=useRef<Attempt|null>(null)
 const request=useRef<AbortController|null>(null)
 const [reasons,setReasons]=useState<Record<string,string>>({})
 useEffect(()=>()=>{request.current?.abort();request.current=null},[])
 const observed=attempt?(attempt.expected==='submitted'?own:rows.find(row=>row.id===attempt.sheetId)):null
 const pending=attempt&&(attempt.phase!=='checking'||!confirmsTimesheetAction(observed,attempt.sheetId,eventId,attempt.actorId,attempt.expected))
 const busy=Boolean(pending&&attempt?.phase==='sending')
 const [checking,uncertain,recheck]=outcomeCopy[locale]
 const teamRows=rows.filter(row=>row.user_id!==userId)
 async function run(sheetId:string|null,actorId:string,expected:Attempt['expected'],fn:(signal:AbortSignal)=>PromiseLike<{data:unknown;error:unknown}>){
  if(latest.current!==attempt||pending||request.current)return
  const controller=new AbortController()
  request.current=controller
  const update=(phase:Attempt['phase'],id=sheetId)=>{const next={sheetId:id,actorId,expected,phase};latest.current=next;setAttempt(next)}
  update('sending')
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   const result=await Promise.race([fn(controller.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);controller.abort()},10000)
   })])
   if(request.current!==controller)return
   const confirmedId=timesheetActionReceipt(expected,sheetId,result)
   if(!confirmedId){update('uncertain');return}
   // A successful HTTP answer alone is not updated portal data.
   update('checking',confirmedId)
   router.refresh()
  }catch{if(request.current===controller)update('uncertain')}
  finally{clearTimeout(timer);if(request.current===controller)request.current=null}
 }
 async function submit(){await run(own?.id??null,userId,'submitted',signal=>s.rpc('upt_submit_timesheet',{p_event:eventId}).abortSignal(signal))}
 async function review(row:Row,approve:boolean){
  const id=row.id,reason=(reasons[id]||'').trim()
  if(!approve&&!reason)return
  await run(id,row.user_id,approve?'approved':'rejected',signal=>s.rpc('upt_review_timesheet',{p_timesheet:id,p_approve:approve,p_reason:approve?undefined:reason}).abortSignal(signal))
 }
 async function lock(row:Row){await run(row.id,row.user_id,'locked',signal=>s.rpc('upt_lock_timesheet',{p_timesheet:row.id}).abortSignal(signal))}
 return <div className="space-y-6">
  <section className="rounded-2xl border p-5"><h2 className="text-xl font-bold">{copy.mine}</h2><p className="mt-2 font-semibold" data-timesheet-own-status>{copy.statuses[own?.status||'open']||own?.status||copy.statuses.open}</p>{own?.rejection_reason&&<p className="mt-2 text-sm">{own.rejection_reason}</p>}{(!own||own.status==='open'||own.status==='rejected')&&<button data-action="timesheet-submit" disabled={Boolean(pending)} onClick={submit} className="mt-4 rounded-xl bg-violet-600 px-4 py-3 font-bold text-white">{own?.status==='rejected'?copy.resubmit:copy.submit}</button>}</section>
  {(isAdmin||isResponsible)&&<section className="space-y-3"><h2 className="text-xl font-bold">{copy.team}</h2>{!teamRows.length&&<p>{copy.empty}</p>}{teamRows.map(r=><article key={r.id} data-timesheet-id={r.id} className="rounded-2xl border p-4"><p className="font-semibold">{names[r.user_id]||r.user_id}</p><p>{copy.statuses[r.status]||r.status}</p>{r.status==='submitted'&&<><label className="mt-3 block text-sm"><span>{copy.reason}</span><input value={reasons[r.id]||''} onChange={e=>setReasons(x=>({...x,[r.id]:e.target.value}))} className="mt-1 w-full rounded-lg border bg-background p-3"/></label><div className="mt-3 flex gap-2"><button data-action="timesheet-approve" disabled={Boolean(pending)} onClick={()=>review(r,true)} className="rounded-lg bg-violet-600 p-3 font-bold text-white">{copy.approve}</button><button data-action="timesheet-reject" disabled={Boolean(pending)||!(reasons[r.id]||'').trim()} onClick={()=>review(r,false)} className="rounded-lg border p-3 font-bold">{copy.reject}</button></div></>}{isAdmin&&r.status==='approved'&&<button data-action="timesheet-lock" disabled={Boolean(pending)} onClick={()=>lock(r)} className="mt-3 rounded-lg border p-3 font-bold">{copy.lock}</button>}</article>)}</section>}
  {busy&&<p role="status" aria-live="polite">{copy.working}</p>}
  {pending&&attempt.phase!=='sending'&&<div className="space-y-2 rounded-xl border p-3">
   <p role={attempt.phase==='uncertain'?'alert':'status'}>{attempt.phase==='uncertain'?uncertain:checking}</p>
   <a data-timesheet-action-recheck className="inline-block rounded-lg border px-3 py-2" href={recheckHref}>{recheck}</a>
  </div>}
 </div>
}
