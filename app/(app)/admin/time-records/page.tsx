import Link from 'next/link'
import {readCompleteRowPages} from '@/lib/complete-row-pages'
import {requestQueryOnce,withRequestDeadline,type CancellableQuery} from '@/lib/request-deadline'
import {translateRuntimeUi} from '@/lib/ui-translation-runtime'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/crew-server'
import { TimeCorrectionForm } from '@/components/crew/time-correction-form'
import { getCurrentUser } from '@/lib/actions/auth'
import {requestUiLocale} from '@/lib/server-locale'
import {brusselsRecordedTime} from '@/lib/administration/roster-local-time'

export const dynamic = 'force-dynamic'

function durationLabel(seconds:number){
  const sign=seconds<0?'-':'+'
  const absolute=Math.abs(seconds)
  const hours=Math.floor(absolute/3600)
  const minutes=Math.floor((absolute%3600)/60)
  return `${sign}${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}`
}

const PAGE_SIZE=100
type Search={session_page?:string;audit_page?:string}
function pageNumber(value:unknown){
  if(typeof value!=='string'||!/^[1-9]\d{0,3}$/.test(value))return 1
  return Number(value)
}
function verifiedPage(data:unknown,count:number|null,offset:number){
  return Array.isArray(data)&&count!==null&&Number.isSafeInteger(count)&&count>=0&&data.length===Math.min(PAGE_SIZE,Math.max(0,count-offset))
}

export default async function Page({searchParams,returnHref='/admin/time-records'}:{searchParams?:Promise<Search>;returnHref?:string}={}) {
  const s = await createClient()
  const current = await getCurrentUser()
  if (!current) redirect('/login')
  if (!current.isAdmin) redirect('/')
  const locale=await requestUiLocale()
  const text=(value:string)=>translateRuntimeUi(value,locale)
  const recordsLabel=({nl:'Tijdregistraties',fr:'Enregistrements de temps',en:'Time records',de:'Zeiterfassungen'})[locale]
  const auditLabel=text('Recente correctiegeschiedenis')
  const pageLabel=({nl:'Pagina',fr:'Page',en:'Page',de:'Seite'})[locale]
  const format=(value:string)=>brusselsRecordedTime(value,{nl:'nl-BE',fr:'fr-BE',en:'en-GB',de:'de-DE'}[locale])
  const params=await searchParams??{}
  const sessionPage=pageNumber(params.session_page),auditPage=pageNumber(params.audit_page)
  const fromSession=(sessionPage-1)*PAGE_SIZE,fromAudit=(auditPage-1)*PAGE_SIZE
  const href=(session=sessionPage,audit=auditPage)=>{
    const [path,query]=returnHref.split('?')
    const next=new URLSearchParams(query)
    if(session>1)next.set('session_page',String(session))
    if(audit>1)next.set('audit_page',String(audit))
    const search=next.toString()
    return path+(search?'?'+search:'')
  }
  const now=new Date().getTime()
  const read=<T,>(load:()=>CancellableQuery<T>)=>
    withRequestDeadline(4200,signal=>requestQueryOnce(load(),signal)).catch(()=>null)
  const [sessionResult,correctionResult]=await Promise.all([
    read(()=>s.from('work_sessions').select('id,user_id,event_id,shift_id,started_at,ended_at',{count:'exact'})
      .order('started_at',{ascending:false}).order('id',{ascending:false}).range(fromSession,fromSession+PAGE_SIZE-1)),
    read(()=>s.from('time_corrections').select('id,user_id,field_name,original_value,corrected_value,reason,corrected_at',{count:'exact'})
      .order('corrected_at',{ascending:false}).order('id',{ascending:false}).range(fromAudit,fromAudit+PAGE_SIZE-1)),
  ])
  const sessionsOk=sessionResult!==null&&!sessionResult.error&&verifiedPage(sessionResult.data,sessionResult.count,fromSession)
  const correctionsOk=correctionResult!==null&&!correctionResult.error&&verifiedPage(correctionResult.data,correctionResult.count,fromAudit)
  const sessions=sessionsOk?(sessionResult.data??[]):[]
  const corrections=correctionsOk?(correctionResult.data??[]):[]
  const sessionIds=sessions.map(session=>session.id)
  const shiftIds=[...new Set(sessions.map(session=>session.shift_id).filter((id):id is string=>Boolean(id)))]
  const userIds=[...new Set([...sessions,...corrections].map(row=>row.user_id))]
  const eventIds=[...new Set(sessions.map(session=>session.event_id))]
  const empty={data:[],error:null}
  const [breaks,shiftResult,peopleResult,eventResult]=await Promise.all([
    sessionIds.length?withRequestDeadline(4200,signal=>readCompleteRowPages((from,to)=>requestQueryOnce(
      s.from('break_sessions').select('id,work_session_id,user_id,started_at,ended_at',{count:'exact'})
        .in('work_session_id',sessionIds).order('id').range(from,to),signal),row=>row?.id,'time_correction_breaks_unavailable',signal))
      .catch(()=>null):[],
    shiftIds.length?read(()=>s.from('shifts').select('id,scheduled_start,scheduled_end').in('id',shiftIds)):empty,
    userIds.length?read(()=>s.rpc('upt_visible_operational_profiles',undefined,{get:true}).select('id,full_name').in('id',userIds)):empty,
    eventIds.length?read(()=>s.from('events').select('id,name').in('id',eventIds)):empty,
  ])
  const sessionsUnavailable=!sessionsOk||breaks===null||!shiftResult||shiftResult.error||!peopleResult||peopleResult.error||!eventResult||eventResult.error
  const auditUnavailable=!correctionsOk||!peopleResult||peopleResult.error
  const name=(id:string)=>peopleResult?.data?.find(person=>person.id===id)?.full_name||text('Personeelslid')
  const fieldName=(value:string)=>value==='started_at'?text('Starttijd'):value==='ended_at'?text('Eindtijd'):value
  const eventName=(id:string)=>eventResult?.data?.find(event=>event.id===id)?.name||text('Evenement')
  const failure=(value:string)=><div role="alert" className="space-y-2"><p>{text(value)}</p><a className="inline-block rounded-lg border px-3 py-2" href={href()}>{text('Opnieuw proberen')}</a></div>
  const pager=(page:number,total:number,link:(page:number)=>string,label:string)=>page>1||page*PAGE_SIZE<total
    ?<nav aria-label={label} className="flex items-center justify-between gap-3">
      {page>1?<Link prefetch={false} href={link(page-1)} className="rounded-lg border px-3 py-2">{text('Vorige')}</Link>:<span/>}
      <span>{pageLabel} {page}</span>
      {page<9999&&page*PAGE_SIZE<total?<Link prefetch={false} href={link(page+1)} className="rounded-lg border px-3 py-2">{text('Volgende')}</Link>:<span/>}
     </nav>:null

  return <main className="mx-auto max-w-6xl space-y-6 p-4 pb-28 md:p-8">
    <div>
      <h1 className="text-3xl font-black">Tijdcorrecties</h1>
      <p className="text-muted-foreground">Alle correcties vereisen een reden en blijven bewaard in de auditgeschiedenis.</p>
    </div>
    <section className="rounded-xl border border-violet-500/40 bg-violet-500/5 p-4 text-sm">
      <p className="font-bold">Overuren t.o.v. planning</p>
      <p className="text-muted-foreground">Dit is een operationele vergelijking van netto gewerkte tijd met de geplande shiftduur. Het is geen loonberekening of wettelijke kwalificatie van overuren.</p>
    </section>
    <section aria-label={recordsLabel} className="space-y-4">
      {sessionsUnavailable?failure(sessionsOk?'Tijdregistraties konden niet volledig worden geladen.':'Tijdregistraties konden niet worden geladen.'):<>
      {sessions.map(session => {
        const ownBreaks=(breaks||[]).filter(pause=>pause.work_session_id===session.id)
        const shift=shiftResult?.data?.find(row=>row.id===session.shift_id)
        const end=session.ended_at?Date.parse(session.ended_at):now
        const gross=Math.max(0,Math.floor((end-Date.parse(session.started_at))/1000))
        const pauseSeconds=ownBreaks.reduce((total,pause)=>total+Math.max(0,Math.floor(((pause.ended_at?Date.parse(pause.ended_at):now)-Date.parse(pause.started_at))/1000)),0)
        const net=Math.max(0,gross-pauseSeconds)
        const scheduled=shift?Math.max(0,Math.floor((Date.parse(shift.scheduled_end)-Date.parse(shift.scheduled_start))/1000)):null
        const delta=scheduled===null?null:net-scheduled
        return <article key={session.id} className="rounded-2xl border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2 className="font-bold">{name(session.user_id)} · {eventName(session.event_id)}</h2>
            {delta!==null&&<span className={`rounded-full px-3 py-1 text-xs font-black ${delta>0?'bg-amber-500/20 text-amber-300':'bg-muted text-muted-foreground'}`}>{delta>0?'OVER PLANNING ':'Planningverschil '}{durationLabel(delta)}</span>}
          </div>
          {scheduled!==null&&<p className="mt-1 text-xs text-muted-foreground">Netto gewerkt {durationLabel(net).slice(1)} · gepland {durationLabel(scheduled).slice(1)}</p>}
          <TimeCorrectionForm targetType="work_session" targetId={session.id} startedAt={session.started_at} endedAt={session.ended_at} locale={locale}/>
          {ownBreaks.map(pause => <div key={pause.id} className="ml-4 mt-3"><p className="text-sm font-semibold">Pauze</p><TimeCorrectionForm targetType="break_session" targetId={pause.id} startedAt={pause.started_at} endedAt={pause.ended_at} locale={locale}/></div>)}
        </article>
      })}
      {!sessions.length&&<p className="rounded-xl border p-4 text-muted-foreground">Nog geen tijdregistraties.</p>}
      {pager(sessionPage,sessionResult?.count??0,page=>href(page),recordsLabel)}
      </>}
    </section>
    <section aria-label={auditLabel} className="space-y-2">
      <h2 className="text-xl font-bold">Recente correctiegeschiedenis</h2>
      {auditUnavailable?failure('Tijdregistraties konden niet volledig worden geladen.'):<>
      {corrections.map(correction => <article key={correction.id} className="rounded-xl border p-3 text-sm"><p className="font-semibold">{name(correction.user_id)} · {fieldName(correction.field_name)}</p><p>{format(correction.original_value)} → {format(correction.corrected_value)}</p><p className="text-muted-foreground">{correction.reason} · {format(correction.corrected_at)}</p></article>)}
      {pager(auditPage,correctionResult?.count??0,page=>href(sessionPage,page),auditLabel)}
      </>}
    </section>
  </main>
}
