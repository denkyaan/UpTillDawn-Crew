import {useSyncExternalStore} from 'react'
import {Link,useLocation} from 'react-router-dom'
import {useAuth} from 'main-source/lib/providers.tsx'
import {activeUiLocale,LANGUAGE_APPLIED_EVENT} from 'main-source/lib/locale-preferences.ts'

const copy={
 nl:['Deze pagina is niet gevonden.','Terug naar het overzicht'],
 fr:['Cette page est introuvable.','Revenir à l’accueil'],
 en:['This page could not be found.','Back to the overview'],
 de:['Diese Seite wurde nicht gefunden.','Zurück zur Übersicht'],
} as const

function subscribe(update:()=>void){
 window.addEventListener(LANGUAGE_APPLIED_EVENT,update)
 return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,update)
}

// Keep the original Next error theme, which follows the device rather than
// the authenticated application's forced colour theme. Scope styles to this
// component so visiting an invalid route doesn't recolour other screens.
export default function NotFound(){
 const {pathname}=useLocation(),{roleMode}=useAuth()
 const [heading,back]=copy[useSyncExternalStore(subscribe,activeUiLocale,()=>'nl' as const)]
 const destination=pathname.startsWith('/portals/administration/')?'/portals/administration':
  pathname.startsWith('/portals/promotion/')?'/portals/promotion':
  pathname.startsWith('/god-mode/')?'/god-mode':roleMode==='admin'?'/admin':'/events'
 return <>
  <meta name="robots" content="noindex"/>
  <title>{'404: '+heading}</title>
  <style>{`
   .upt-original-not-found{color:#000;background-color:#fff}
   .upt-original-not-found>div>h1{border-right:1px solid rgba(0,0,0,.3)}
   @media (prefers-color-scheme:dark){
    .upt-original-not-found{color:#fff;background-color:#000}
    .upt-original-not-found>div>h1{border-right-color:rgba(255,255,255,.3)}
   }
  `}</style>
  <main className="upt-original-not-found" style={{fontFamily:'system-ui,sans-serif',height:'100vh',textAlign:'center',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center'}}>
   <div>
    <h1 style={{display:'inline-block',margin:'0 20px 0 0',padding:'0 23px 0 0',fontSize:24,fontWeight:500,verticalAlign:'top',lineHeight:'49px'}}>404</h1>
    <div style={{display:'inline-block'}}><h2 style={{fontSize:14,fontWeight:400,lineHeight:'49px',margin:0}}>{heading}</h2></div>
    <div><Link style={{color:'inherit',textDecoration:'underline'}} to={destination}>{back}</Link></div>
   </div>
  </main>
 </>
}
