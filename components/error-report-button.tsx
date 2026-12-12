'use client'

import { useEffect,useRef,useState } from 'react'
import { createClient } from '@/lib/supabase/crew-client'
import { activeUiLocale,LANGUAGE_APPLIED_EVENT } from '@/lib/locale-preferences'
import { errorReportMessage,errorReportStatusCopy } from '@/lib/error-report-status-copy'

type ErrorSource='boundary'|'runtime'|'promise'|'manual'|'api'
const TERMINAL_STATUSES=new Set(['auto_resolved','needs_maker','resolved','failed','dismissed'])
const isTerminal=(status:string)=>TERMINAL_STATUSES.has(status)
const reportUuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const submissionTimeoutMs=10000

type ReportState={
  id:string
  status:string
  ai_category:string|null
  ai_severity:string|null
  ai_summary:string|null
  auto_action:string
  maker_action_required:boolean
  updated_at:string
  resolved_at:string|null
}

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
  onRetry?:()=>void
  compact?:boolean
}){
  const [busy,setBusy]=useState(false)
  const [reportId,setReportId]=useState<string|null>(null)
  const [followUpRevision,setFollowUpRevision]=useState(0)
  const watermark=useRef<{id:string;updatedAt:string}|null>(null)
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
  const terminal=report!==null&&isTerminal(report.status)
  useEffect(()=>{
    if(!reportId||terminal)return
    const stop=new AbortController()
    let timer:number|undefined
    const accept=(next:ReportState|null|undefined)=>{
      const previous=watermark.current
      if(stop.signal.aborted||next?.id!==reportId||typeof next.updated_at!=='string'||!next.updated_at||
        previous?.id===reportId&&next.updated_at<previous.updatedAt)return
      watermark.current={id:reportId,updatedAt:next.updated_at}
      setReport(next)
      if(next.status==='resolved'||next.status==='auto_resolved')setMessage(errorReportMessage.resolved)
      else if(next.status==='dismissed')setMessage(errorReportMessage.dismissed)
      else if(isTerminal(next.status))setMessage(errorReportMessage.unresolved)
      if(isTerminal(next.status)){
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
      },payload=>accept(payload.new as ReportState)).subscribe()
    }catch{remove()}

    const poll=async()=>{
      if(stop.signal.aborted)return
      try{
        const response=await fetch('/api/error-reports?id='+encodeURIComponent(reportId),{
          cache:'no-store',signal:stop.signal,
        })
        if(response.ok){
          const payload=await response.json() as {report?:ReportState}
          if(payload.report)accept(payload.report)
        }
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
    const timeout=window.setTimeout(()=>request.abort(),submissionTimeoutMs)
    watermark.current=null
    setBusy(true);setMessage(errorReportMessage.submitting);setReport(null);setReportId(null)
    try{
      const route=window.location.pathname
      const response=await fetch('/api/error-reports',{
        method:'POST',
        signal:request.signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          route,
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
      const payload=await response.json().catch(()=>null) as {id?:string}|null
      if(submitting.current!==request)return
      if(request.signal.aborted)throw new Error('ERROR_REPORT_SUBMIT_TIMEOUT')
      if(!response.ok||typeof payload?.id!=='string'||!reportUuid.test(payload.id)){
        setMessage(errorReportMessage.failed)
        setBusy(false)
        return
      }
      setReportId(payload.id)
      setMessage(errorReportMessage.confirmed)
    }catch{
      if(submitting.current!==request)return
      setMessage(request.signal.aborted
        ?errorReportMessage.noConfirmation
        :errorReportMessage.failed)
      setBusy(false)
    }finally{
      window.clearTimeout(timeout)
      if(submitting.current===request)submitting.current=null
    }
  }

  const canRefreshStatus=reportId!==null&&message===errorReportMessage.unavailable
  function refreshStatus(){
    if(!canRefreshStatus||busy)return
    setBusy(true)
    setMessage(errorReportMessage.confirmed)
    setFollowUpRevision(revision=>revision+1)
  }

  const action=report?.auto_action
  const canApply=report?.status==='failed'&&action==='reload'


  return <div data-no-translate className={compact?'space-y-2':'space-y-3'}>
    <button
      type="button"
      onClick={()=>{if(canRefreshStatus)refreshStatus();else void submit()}}
      disabled={busy}
      className={compact
        ? 'rounded-lg border border-amber-500/50 px-3 py-2 text-sm font-bold'
        : 'rounded-xl border border-amber-500/50 px-4 py-3 font-bold'}
    >
      {busy&&!reportId?copy.sending:busy?copy.loading:canRefreshStatus?copy.recheck:reportId?copy.again:copy.send}
    </button>

    {message&&<div role="status" className="rounded-xl border p-3 text-sm">
      <p className="whitespace-pre-wrap">{copy[message]}</p>
      {report?.maker_action_required&&<p className="mt-2 font-semibold text-amber-500">{copy.manual}</p>}
      {canApply&&<button
        type="button"
        onClick={()=>{
          if(action==='reload')window.location.reload()
        }}
        className="mt-3 rounded-lg bg-violet-600 px-3 py-2 font-bold text-white"
      >{copy.reload}</button>}
    </div>}
  </div>
}
