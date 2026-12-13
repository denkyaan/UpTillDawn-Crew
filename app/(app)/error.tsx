'use client'

import { useSyncExternalStore } from 'react'
import { ErrorReportButton } from '@/components/error-report-button'
import { activeUiLocale, LANGUAGE_APPLIED_EVENT } from '@/lib/locale-preferences'

const copy={
  nl:['De actie kon niet worden voltooid.','Controleer je invoer en verbinding.','Opnieuw proberen'],
  fr:['L’action n’a pas pu être terminée.','Vérifiez votre saisie et votre connexion.','Réessayer'],
  en:['The action could not be completed.','Check your input and connection.','Try again'],
  de:['Die Aktion konnte nicht abgeschlossen werden.','Prüfen Sie Ihre Eingabe und Verbindung.','Erneut versuchen'],
} as const

function subscribe(update:()=>void){
  window.addEventListener(LANGUAGE_APPLIED_EVENT,update)
  return ()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,update)
}

export default function Error({
  error,
  reset,
}:{
  error:Error&{digest?:string}
  reset:()=>void
}){
  const [heading,help,retry]=copy[useSyncExternalStore(subscribe,activeUiLocale,()=>'nl' as const)]
  return <main data-app-error="true" className="space-y-4 p-8">
    <div>
      <h1 className="text-2xl font-bold">{heading}</h1>
      <p>{error.cause==='work_attachment_unconfirmed'?error.message:help}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={reset} className="rounded-xl border p-3">{retry}</button>
      <ErrorReportButton
        errorMessage={error.message||'Onbekende applicatiefout'}
        errorName={error.name||'Error'}
        stackTrace={error.stack||error.digest||''}
        source="boundary"
        compact
      />
    </div>
  </main>
}
