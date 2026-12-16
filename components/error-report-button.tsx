'use client'

import { useEffect,useRef,useState } from 'react'
import { createClient } from '@/lib/supabase/crew-client'
import { activeUiLocale,LANGUAGE_APPLIED_EVENT } from '@/lib/locale-preferences'
import { errorReportMessage,errorReportStatusCopy } from '@/lib/error-report-status-copy'
import {acceptedErrorReportId,errorReportStatusReceipt} from '@/lib/error-report-status-receipt'
import {withRequestDeadline} from '@/lib/request-deadline'

type ErrorSource='boundary'|'runtime'|'promise'|'manual'|'api'
type ReportState=NonNullable<ReturnType<typeof errorReportStatusReceipt>>

export function ErrorReportButton({
  errorMessage,
  errorName='Error',
  stackTrace='',
  source='manual',
  compact=false,
}:{
  errorMessage:string
  errorName?:string
  stackTrace?:string
  source?:ErrorSource
  compact?:boolean
}){
  const [busy,setBusy]=useState(false)
  const [reportId,setReportId]=useState<string|null>(null)
  const [followUpRevision,setFollowUpRevision]=useState(0)
  const watermark=useRef<ReportState|null>(null)
  const [report,setReport]=useState<ReportState|null>(null)
  const [locale,setLocale]=useState<keyof typeof errorReportStatusCopy>('nl')
  const [message,setMessage]=useState<keyof (typeof errorReportStatusCopy)['nl']|null>(null)
  const copy=errorReportStatusCopy[locale]
  useEffect(()=>{
    const apply=()=>setLocale(activeUiLocale())
    apply()
    window.addEventListener(LANGUAGE_APPLIED_EVENT,apply)
    return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,apply)
  },[])
  const submitting=useRef<AbortController|null>(null)
  useEffect(()=>()=>{submitting.current?.abort();submitting.current=null},[])
  const terminal=!!report?.outcome
  useEffect(()=>{
    if(!reportId||terminal)return
    const stop=new AbortController()
    let timer:number|undefined
    const accept=(value:unknown)=>{
      if(stop.signal.aborted)return
      const next=errorReportStatusReceipt(value,reportId)
      const previous=watermark.current
      if(!next||previous&&(next.updatedAt<previous.updatedAt||
        next.updatedAt===previous.updatedAt&&next.status!==previous.status))return
      watermark.current=next
      setReport(next)
      if(next.outcome){
        setMessage(errorReportMessage[next.outcome])
        setBusy(false)
        stop.abort()
      }
    }
    // Realtime can be unavailable (for example if a browser blocks its
    // transport). The saved receipt must still be followed via HTTP.
    let disposeSubscription:(()=>void)|undefined
    const remove=()=>{
      const dispose=disposeSubscription
      disposeSubscription=undefined
      dispose?.()
    }
    try{
      const s=createClient()
      const channel=s.channel('error-report:'+reportId)
      disposeSubscription=()=>{
        try{void s.removeChannel(channel).catch(()=>{})}catch{/* Already disconnected. */}
      }
      channel.on('postgres_changes',{
        event:'UPDATE',
        schema:'public',
        table:'user_error_reports',
        filter:'id=eq.'+reportId,
      },payload=>accept(payload.new)).subscribe()
    }catch{remove()}

    const poll=async()=>{
      if(stop.signal.aborted)return
      try{
        await withRequestDeadline(5000,async signal=>{
          const response=await fetch('/api/error-reports?id='+reportId,{cache:'no-store',signal})
          if(response.ok){
            const data=await response.json()
            if(!signal.aborted)accept(data?.report)
          }
        },stop.signal)
      }catch{/* An unavailable status check must not report a new error. */}
      if(!stop.signal.aborted)timer=window.setTimeout(()=>void poll(),4000)
    }
    timer=window.setTimeout(()=>void poll(),0)
    const timeout=window.setTimeout(()=>{
      if(stop.signal.aborted)return
      stop.abort()
      if(timer!==undefined)window.clearTimeout(timer)
      remove()
      setBusy(false)
      setMessage(errorReportMessage.unavailable)
    },45000)
    return()=>{
      stop.abort()
      window.clearTimeout(timeout)
      if(timer!==undefined)window.clearTimeout(timer)
      remove()
    }
  },[reportId,terminal,followUpRevision])

  async function submit(){
    if(busy||submitting.current)return
    const request=new AbortController()
    submitting.current=request
    watermark.current=null
    setBusy(true);setMessage(errorReportMessage.submitting);setReport(null);setReportId(null)
    try{
      const {status,id}=await withRequestDeadline(10000,async signal=>{
        const response=await fetch('/api/error-reports',{
          method:'POST',
          signal,
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({
            route:window.location.pathname,
            errorName,
            errorMessage,
            stackTrace,
            source,
            clientContext:{
              online:navigator.onLine,
              language:navigator.language,
              viewport:{width:window.innerWidth,height:window.innerHeight},
              standalone:window.matchMedia('(display-mode: standalone)').matches,
            },
          }),
        })
        const status=response.status
        return {status,id:status===202?acceptedErrorReportId(status,await response.json()):null}
      },request.signal)
      if(submitting.current!==request)return
      if(!id){
        setMessage(status>=400&&status<500?errorReportMessage.failed:errorReportMessage.noConfirmation)
        setBusy(false)
        return
      }
      setReportId(id)
      setMessage(errorReportMessage.confirmed)
    }catch{
      if(submitting.current!==request)return
      setMessage(errorReportMessage.noConfirmation)
      setBusy(false)
    }finally{
      if(submitting.current===request)submitting.current=null
    }
  }

  const canRefreshStatus=reportId!==null&&(message===errorReportMessage.unavailable||message===errorReportMessage.unresolved)
  function refreshStatus(){
    if(!canRefreshStatus||busy)return
    setBusy(true)
    setMessage(errorReportMessage.confirmed)
    setReport(null)
    setFollowUpRevision(revision=>revision+1)
  }

  return <div data-no-translate className={compact?'space-y-2':'space-y-3'}>
    <button
      type="button"
      onClick={canRefreshStatus?refreshStatus:submit}
      disabled={busy}
      className={compact
        ? 'rounded-lg border border-amber-500/50 px-3 py-2 text-sm font-bold'
        : 'rounded-xl border border-amber-500/50 px-4 py-3 font-bold'}
    >
      {busy&&!reportId?copy.sending:busy?copy.loading:canRefreshStatus?copy.recheck:reportId?copy.again:copy.send}
    </button>

    {message&&<div role="status" className="rounded-xl border p-3 text-sm">
      <p className="whitespace-pre-wrap">{copy[message]}</p>
      {report?.manual&&<p className="mt-2 font-semibold text-amber-500">{copy.manual}</p>}
      {report?.reload&&<button
        type="button"
        onClick={()=>window.location.reload()}
        className="mt-3 rounded-lg bg-violet-600 px-3 py-2 font-bold text-white"
      >{copy.reload}</button>}
    </div>}
  </div>
}
