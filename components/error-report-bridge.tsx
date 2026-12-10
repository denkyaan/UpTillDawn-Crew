'use client'

import { useEffect,useRef,useState } from 'react'
import {activeUiLocale,LANGUAGE_APPLIED_EVENT} from '@/lib/locale-preferences'
import { ErrorReportButton } from '@/components/error-report-button'

type CapturedError={
  name:string
  message:string
  stack:string
  source:'runtime'|'promise'
}

export function ErrorReportBridge(){
  const [open,setOpen]=useState(false)
  const activeCapture=useRef(false)
  const [expanded,setExpanded]=useState(false)
  const [locale,setLocale]=useState<'nl'|'en'|'fr'|'de'>('nl')
  const [captured,setCaptured]=useState<CapturedError|null>(null)

  useEffect(()=>{
    const applyLocale=()=>setLocale(activeUiLocale())
    queueMicrotask(applyLocale)
    window.addEventListener(LANGUAGE_APPLIED_EVENT,applyLocale)
    const onError=(event:ErrorEvent)=>{
      if(activeCapture.current)return
      const error=event.error instanceof Error?event.error:null
      const message=(error?.message||event.message||'Onbekende runtimefout').trim()
      if(!message)return
      setCaptured({
        name:error?.name||'Error',
        message:message.slice(0,4000),
        stack:(error?.stack||'').slice(0,12000),
        source:'runtime',
      })
      setOpen(true)
    }
    const onRejection=(event:PromiseRejectionEvent)=>{
      if(activeCapture.current)return
      const error=event.reason instanceof Error?event.reason:null
      const message=(error?.message||String(event.reason||'Onbekende fout in achtergrondactie')).trim()
      if(!message)return
      setCaptured({
        name:error?.name||'UnhandledPromiseRejection',
        message:message.slice(0,4000),
        stack:(error?.stack||'').slice(0,12000),
        source:'promise',
      })
      setOpen(true)
    }
    window.addEventListener('error',onError)
    window.addEventListener('unhandledrejection',onRejection)
    return()=>{
      window.removeEventListener(LANGUAGE_APPLIED_EVENT,applyLocale)
      window.removeEventListener('error',onError)
      window.removeEventListener('unhandledrejection',onRejection)
    }
  },[])

  if(!open||!captured)return null

  const copy={
    nl:{label:'Fout melden',description:'De AI helpt het rapport te beoordelen. Een diagnose betekent niet dat de fout is opgelost.',close:'Foutrapport sluiten',detected:'Gedetecteerde fout'},
    en:{label:'Report error',description:'AI helps assess the report. A diagnosis does not mean the error is fixed.',close:'Close error report',detected:'Detected error'},
    fr:{label:'Signaler une erreur',description:'L’IA aide à évaluer le signalement. Un diagnostic ne signifie pas que l’erreur est corrigée.',close:'Fermer le signalement',detected:'Erreur détectée'},
    de:{label:'Fehler melden',description:'Die KI hilft bei der Auswertung. Eine Diagnose bedeutet nicht, dass der Fehler behoben wurde.',close:'Fehlerbericht schließen',detected:'Erkannter Fehler'},
  }[locale]
  return <div className="pointer-events-none fixed top-16 right-4 z-[90] max-w-[calc(100vw-2rem)]">
    {!expanded?<button type="button" onClick={()=>{activeCapture.current=true;setExpanded(true)}} aria-expanded={false} data-no-translate className="pointer-events-auto rounded-lg border border-amber-500/50 bg-background/95 px-3 py-2 text-xs font-bold">{copy.label}</button>:<div className="pointer-events-auto max-h-[70dvh] overflow-y-auto">
      <section className="w-[min(360px,calc(100vw-2rem))] space-y-3 rounded-2xl border bg-background/95 p-4 shadow-2xl backdrop-blur">
          <div className="flex items-start justify-between gap-3">
            <div data-no-translate>
              <h2 className="font-black">{copy.label}</h2>
              <p className="text-xs text-muted-foreground">{copy.description}</p>
            </div>
            <button type="button" aria-label={copy.close} data-no-translate onClick={()=>{activeCapture.current=false;setOpen(false);setExpanded(false);setCaptured(null)}} className="rounded-lg border px-2 py-1">×</button>
          </div>

          <div className="rounded-xl border border-amber-500/30 p-3 text-sm">
            <b data-no-translate>{copy.detected}</b>
            <p className="mt-1 max-h-24 overflow-auto break-words text-muted-foreground">{captured.message}</p>
          </div>

          <ErrorReportButton
            errorMessage={captured.message}
            errorName={captured.name}
            stackTrace={captured.stack}
            source={captured.source}
            compact
          />
        </section></div>}
  </div>
}
