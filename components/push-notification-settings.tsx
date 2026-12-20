"use client"

import { useEffect,useState } from "react"
import { BellRing,BellOff } from "lucide-react"
import { pausePushNotifications,enablePushNotifications,getPushState,type PushState } from "@/lib/push-client"
import {activeUiLocale,LANGUAGE_APPLIED_EVENT} from "@/lib/locale-preferences"
import {translateUiExtension} from "@/lib/ui-translation-extensions"

const copy={
 nl:{granted:'Pushmeldingen zijn actief op dit toestel.',denied:'Meldingen zijn geblokkeerd. Sta ze toe in je browser- of toestelinstellingen.',needs_install:'Voeg de app eerst toe aan je beginscherm en open hem als web-app.',unsupported:'Dit toestel of deze browser ondersteunt geen Web Push.',error:'De pushinstellingen konden niet worden geladen.',disableError:'Het uitschakelen is niet bevestigd. Probeer opnieuw.',default:'Sta meldingen toe om updates te ontvangen wanneer de app gesloten is.',on:'ACTIEF',enable:'PUSHMELDINGEN INSCHAKELEN',disable:'UITSCHAKELEN',loading:'LADEN…'},
 fr:{granted:'Les notifications push sont actives sur cet appareil.',denied:'Les notifications sont bloquées. Autorisez-les dans les réglages de votre navigateur ou appareil.',needs_install:'Ajoutez d’abord l’application à l’écran d’accueil et ouvrez-la comme application web.',unsupported:'Cet appareil ou navigateur ne prend pas en charge les notifications push web.',error:'Impossible de charger les paramètres push.',disableError:'La désactivation n’a pas été confirmée. Réessayez.',default:'Autorisez les notifications pour recevoir les mises à jour quand l’application est fermée.',on:'ACTIF',enable:'ACTIVER LES NOTIFICATIONS PUSH',disable:'DÉSACTIVER',loading:'CHARGEMENT…'},
 en:{granted:'Push notifications are active on this device.',denied:'Notifications are blocked. Allow them in your browser or device settings.',needs_install:'Add the app to your Home Screen and open it as a web app first.',unsupported:'This device or browser does not support Web Push.',error:'Unable to load push settings.',disableError:'Disabling notifications was not confirmed. Try again.',default:'Allow notifications to receive updates while the app is closed.',on:'ACTIVE',enable:'ENABLE PUSH NOTIFICATIONS',disable:'DISABLE',loading:'LOADING…'},
 de:{granted:'Push-Benachrichtigungen sind auf diesem Gerät aktiv.',denied:'Benachrichtigungen sind gesperrt. Erlaube sie in den Browser- oder Geräteeinstellungen.',needs_install:'Füge die App zuerst zum Startbildschirm hinzu und öffne sie als Web-App.',unsupported:'Dieses Gerät oder dieser Browser unterstützt keine Web-Push-Benachrichtigungen.',error:'Push-Einstellungen konnten nicht geladen werden.',disableError:'Das Deaktivieren wurde nicht bestätigt. Versuche es erneut.',default:'Erlaube Benachrichtigungen, um bei geschlossener App Updates zu erhalten.',on:'AKTIV',enable:'PUSH-BENACHRICHTIGUNGEN AKTIVIEREN',disable:'DEAKTIVIEREN',loading:'WIRD GELADEN…'},
} as const

export function PushNotificationSettings({locale}:{locale:keyof typeof copy}){
  const [language,setLanguage]=useState(locale)
  const t=copy[language]
  useEffect(()=>{
    const update=()=>setLanguage(activeUiLocale())
    update()
    window.addEventListener(LANGUAGE_APPLIED_EVENT,update)
    return()=>window.removeEventListener(LANGUAGE_APPLIED_EVENT,update)
  },[locale])
  const [state,setState]=useState<PushState>("default")
  const [busy,setBusy]=useState(true)
  const [disableFailed,setDisableFailed]=useState(false)

  useEffect(()=>{
    let cancelled=false
    void (async()=>{
      let next=await getPushState()
      if(next==="default"&&typeof Notification!=="undefined"&&Notification.permission==="granted"){
        next=await enablePushNotifications({requestPermission:false})
      }
      if(!cancelled){setState(next);setBusy(false)}
    })()
    return()=>{cancelled=true}
  },[])

  const enable=async()=>{
    setBusy(true)
    setState(await enablePushNotifications({requestPermission:true}))
    setBusy(false)
  }
  const disable=async()=>{
    setBusy(true)
    const result=await pausePushNotifications()
    setDisableFailed(result==="error")
    setState(result)
    setBusy(false)
  }

  return <section data-no-translate className="rounded-2xl border border-border bg-card p-4">
    <div className="flex items-start justify-between gap-4">
      <div className="flex gap-3">
        {state==="granted"?<BellRing className="mt-1 h-5 w-5 text-emerald-400"/>:<BellOff className="mt-1 h-5 w-5 text-muted-foreground"/>}
        <div>
          <h2 className="font-black">{translateUiExtension("App- & pushmeldingen",language)}</h2>
          <p role="status" className="mt-1 text-sm text-muted-foreground">{disableFailed?t.disableError:t[state]}</p>
        </div>
      </div>
      {state==="granted"&&<span className="rounded-full bg-emerald-500/15 px-2 py-1 text-xs font-bold text-emerald-300">{t.on}</span>}
    </div>
    <div className="mt-3">
      {state==="granted"||disableFailed
        ? <button type="button" disabled={busy} onClick={()=>void disable()} className="rounded-lg border px-3 py-2 text-sm font-bold disabled:opacity-50">{t.disable}</button>
        : !["unsupported","needs_install","denied"].includes(state)
          && <button type="button" disabled={busy} onClick={()=>void enable()} className="rounded-lg bg-violet-600 px-3 py-2 text-sm font-bold disabled:opacity-50">{busy?t.loading:t.enable}</button>}
    </div>
  </section>
}
