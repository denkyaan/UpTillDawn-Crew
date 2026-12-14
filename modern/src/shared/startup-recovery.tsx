import {activeUiLocale,deviceUiLocale,type SupportedUiLocale} from '../../../lib/locale-preferences'

const copy={
 nl:['De app opent niet.','Opnieuw proberen'],
 fr:['L’application ne s’ouvre pas.','Réessayer'],
 en:['The app won’t open.','Try again'],
 de:['Die App startet nicht.','Erneut versuchen'],
} as const

function Recovery({language}:{language:SupportedUiLocale}){
 const [heading,retry]=copy[language]
 return <main lang={language} data-startup-recovery>
  <h1 aria-live="polite">{heading}</h1>
  <button type="button" onClick={()=>location.reload()}>{retry}</button>
 </main>
}

export function StartupRecovery(){
 // No route CSS or translations are guaranteed to have loaded yet.
 return <Recovery language={deviceUiLocale()}/>
}
export function ProtectedStartupRecovery(){
 return <Recovery language={activeUiLocale()}/>
}
