'use client'
import {billingWorkspacePath} from '@/lib/administration/finance-workspace'
import {useEffect,useRef,useState} from 'react'
import {withRequestDeadline} from '@/lib/request-deadline'
import Link from 'next/link'
import type {SupportedUiLocale} from '@/lib/locale-preferences'
import type {PeppolIssue} from '@/lib/administration/peppol'
import {peppolCopy,peppolFieldLabels,localeIndex} from '@/lib/administration/peppol-copy'

import {readPeppolPreparationReport} from '@/lib/administration/peppol-preparation-report'

export default function PeppolPreparation({documentId,locale,adminTool=false}:{documentId:string;locale:SupportedUiLocale;adminTool?:boolean}){
 const t=peppolCopy[locale],index=localeIndex[locale]
 const [report,setReport]=useState<{ready:boolean;issues:PeppolIssue[]}|null>(null),[pending,setPending]=useState(false),[error,setError]=useState(false)
 const active=useRef<AbortController|null>(null)
 useEffect(()=>()=>{active.current?.abort();active.current=null},[])
 async function execute(download:boolean){
  if(active.current||download&&!report?.ready)return
  const controller=new AbortController()
  active.current=controller
  setPending(true);setError(false)
  if(!download)setReport(null)
  try{
   const result=await withRequestDeadline(12_000,async signal=>{
    const params=new URLSearchParams({documentId})
    const response=await fetch('/api/administration/peppol/prepare'+(download?'':'?'+params),download?
     {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({documentId}),cache:'no-store',signal}:
     {cache:'no-store',signal})
    if(download&&response.ok){
     if(!/^(?:application|text)\/xml(?:\s*;|$)/i.test(response.headers.get('content-type')??''))throw Error('Unavailable XML')
     return {file:await response.blob()}
    }
    if(!response.ok&&!(download&&response.status===422))throw Error('Unavailable')
    const checked=readPeppolPreparationReport(await response.json())
    if(download&&checked.ready)throw Error('Unavailable')
    return {checked}
   },controller.signal)
   if(active.current!==controller)return
   if(result.file){
    const url=URL.createObjectURL(result.file),link=document.createElement('a')
    link.href=url;link.download='peppol-'+documentId+'.xml'
    try{link.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),1000)}
   }else setReport(result.checked)
  }catch{if(active.current===controller){setReport(null);setError(true)}}
  finally{if(active.current===controller){active.current=null;setPending(false)}}
 }
 function issueLabel(issue:PeppolIssue){const parts=issue.path.split('.'),field=parts.at(-1) as keyof typeof peppolFieldLabels;const context=parts[0]==='lines'?`${t.line} ${parts[1]??''}`:parts[0]==='seller'?t.seller:parts[0]==='buyer'?t.buyer:t.document;return `${context}: ${peppolFieldLabels[field]?.[index]??t.document} — ${t[issue.code]}`}
 return <section className="space-y-4 rounded-xl border bg-card p-5" aria-label={t.title}>
  <h1 className="text-2xl font-bold">{t.title}</h1><p className="text-sm text-muted-foreground">{t.intro}</p>
  <Link href={billingWorkspacePath(adminTool)} className="block text-sm text-violet-400 underline">{t.settings}</Link>
  <button disabled={pending} onClick={()=>void execute(false)} className="rounded-lg border px-4 py-3 disabled:opacity-50">{pending?t.pending:t.check}</button>
  {error&&<p role="alert">{t.error}</p>}
  {report&&(report.ready?<p role="status" className="text-green-500">{t.ready}</p>:<div role="status"><h2 className="font-semibold">{t.missing}</h2><ul className="list-disc space-y-1 pl-5 text-sm">{report.issues.map((issue,i)=><li key={i}>{issueLabel(issue)}</li>)}</ul></div>)}
  {report?.ready&&<button disabled={pending} onClick={()=>void execute(true)} className="block rounded-lg bg-violet-600 px-4 py-3 text-white disabled:opacity-50">{t.download}</button>}
 </section>
}
