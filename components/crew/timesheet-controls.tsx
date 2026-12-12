'use client'
import {useEffect,useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {createClient} from '@/lib/supabase/crew-client'

type Row={id:string;event_id:string;user_id:string;status:string;rejection_reason:string|null}
type Copy={title:string;mine:string;team:string;submit:string;resubmit:string;approve:string;reject:string;lock:string;reason:string;empty:string;working:string;statuses:Record<string,string>}
type Attempt={sheetId:string|null;before:string|null;phase:'sending'|'checking'|'uncertain'}
const outcomeCopy={
 nl:['De werkstaat is nog niet opnieuw ingelezen.','De uitkomst is niet bevestigd. Controleer de werkstaat vóór je opnieuw handelt.','Werkstaat opnieuw controleren'],
 en:['The timesheet has not been read back yet.','The outcome was not confirmed. Check the timesheet before trying again.','Check timesheet again'],
 fr:['La feuille de temps n’a pas encore été relue.','Le résultat n’est pas confirmé. Vérifiez la feuille avant de réessayer.','Vérifier à nouveau la feuille'],
 de:['Der Stundenzettel wurde noch nicht erneut geladen.','Das Ergebnis ist unbestätigt. Prüfe den Stundenzettel, bevor du es erneut versuchst.','Stundenzettel erneut prüfen'],
} as const

export default function TimesheetControls({eventId,userId,isAdmin,isResponsible,own,rows,names,copy,locale,recheckHref}:{eventId:string;userId:string;isAdmin:boolean;isResponsible:boolean;own:Row|null;rows:Row[];names:Record<string,string>;copy:Copy;locale:keyof typeof outcomeCopy;recheckHref:string}){
 const router=useRouter();const s=createClient()
 const [attempt,setAttempt]=useState<Attempt|null>(null)
 const latest=useRef<Attempt|null>(null)
 const request=useRef<AbortController|null>(null)
 const [reasons,setReasons]=useState<Record<string,string>>({})
 useEffect(()=>()=>{request.current?.abort();request.current=null},[])
 const observed=attempt?(attempt.sheetId===null?own:rows.find(row=>row.id===attempt.sheetId)):null
 const pending=attempt&&(attempt.phase!=='checking'||!observed||observed.status===attempt.before)
 const busy=Boolean(pending&&attempt?.phase==='sending')
 const [checking,uncertain,recheck]=outcomeCopy[locale]
 const teamRows=rows.filter(row=>row.user_id!==userId)
 async function run(sheetId:string|null,before:string|null,fn:(signal:AbortSignal)=>PromiseLike<{error:unknown}>){
  if(latest.current!==attempt||pending||request.current)return
  const controller=new AbortController()
  request.current=controller
  const update=(phase:Attempt['phase'])=>{const next={sheetId,before,phase};latest.current=next;setAttempt(next)}
  update('sending')
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
   const result=await Promise.race([fn(controller.signal),new Promise<null>(resolve=>{
    timer=setTimeout(()=>{resolve(null);controller.abort()},10000)
   })])
   if(request.current!==controller)return
   if(!result||result.error){update('uncertain');return}
   // A successful HTTP answer alone is not updated portal data.
   update('checking')
   router.refresh()
  }catch{if(request.current===controller)update('uncertain')}
  finally{clearTimeout(timer);if(request.current===controller)request.current=null}
 }
 async function submit(){await run(null,own?.status??null,signal=>s.rpc('upt_submit_timesheet',{p_event:eventId}).abortSignal(signal))}
 async function review(id:string,approve:boolean){
  const reason=(reasons[id]||'').trim()
  if(!approve&&!reason)return
  await run(id,'submitted',signal=>s.rpc('upt_review_timesheet',{p_timesheet:id,p_approve:approve,p_reason:approve?undefined:reason}).abortSignal(signal))
 }
 async function lock(id:string){await run(id,'approved',signal=>s.rpc('upt_lock_timesheet',{p_timesheet:id}).abortSignal(signal))}
 return <div className="space-y-6">
  <section className="rounded-2xl border p-5"><h2 className="text-xl font-bold">{copy.mine}</h2><p className="mt-2 font-semibold" data-timesheet-own-status>{copy.statuses[own?.status||'open']||own?.status||copy.statuses.open}</p>{own?.rejection_reason&&<p className="mt-2 text-sm">{own.rejection_reason}</p>}{(!own||own.status==='open'||own.status==='rejected')&&<button data-action="timesheet-submit" disabled={Boolean(pending)} onClick={submit} className="mt-4 rounded-xl bg-violet-600 px-4 py-3 font-bold text-white">{own?.status==='rejected'?copy.resubmit:copy.submit}</button>}</section>
  {(isAdmin||isResponsible)&&<section className="space-y-3"><h2 className="text-xl font-bold">{copy.team}</h2>{!teamRows.length&&<p>{copy.empty}</p>}{teamRows.map(r=><article key={r.id} data-timesheet-id={r.id} className="rounded-2xl border p-4"><p className="font-semibold">{names[r.user_id]||r.user_id}</p><p>{copy.statuses[r.status]||r.status}</p>{r.status==='submitted'&&<><label className="mt-3 block text-sm"><span>{copy.reason}</span><input value={reasons[r.id]||''} onChange={e=>setReasons(x=>({...x,[r.id]:e.target.value}))} className="mt-1 w-full rounded-lg border bg-background p-3"/></label><div className="mt-3 flex gap-2"><button data-action="timesheet-approve" disabled={Boolean(pending)} onClick={()=>review(r.id,true)} className="rounded-lg bg-violet-600 p-3 font-bold text-white">{copy.approve}</button><button data-action="timesheet-reject" disabled={Boolean(pending)||!(reasons[r.id]||'').trim()} onClick={()=>review(r.id,false)} className="rounded-lg border p-3 font-bold">{copy.reject}</button></div></>}{isAdmin&&r.status==='approved'&&<button data-action="timesheet-lock" disabled={Boolean(pending)} onClick={()=>lock(r.id)} className="mt-3 rounded-lg border p-3 font-bold">{copy.lock}</button>}</article>)}</section>}
  {busy&&<p role="status" aria-live="polite">{copy.working}</p>}
  {pending&&attempt.phase!=='sending'&&<div className="space-y-2 rounded-xl border p-3">
   <p role={attempt.phase==='uncertain'?'alert':'status'}>{attempt.phase==='uncertain'?uncertain:checking}</p>
   <a data-timesheet-action-recheck className="inline-block rounded-lg border px-3 py-2" href={recheckHref}>{recheck}</a>
  </div>}
 </div>
}
