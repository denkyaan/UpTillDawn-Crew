'use client'

import { useEffect } from 'react'
import { toast } from 'sonner'

const COOKIE='upt-save-success'
type MessageKey='saved'|'event_archived'|'event_restored'|'event_closed'|'event_duplicated'|'catalog_sync_incomplete'|'catalog_synced'
const MESSAGES:Record<MessageKey,{nl:string;fr:string;en:string;de:string}>={
  saved:{nl:'Succesvol opgeslagen.',fr:'Enregistré avec succès.',en:'Saved successfully.',de:'Erfolgreich gespeichert.'},
  event_archived:{nl:'Evenement gearchiveerd.',fr:'Événement archivé.',en:'Event archived.',de:'Veranstaltung archiviert.'},
  event_restored:{nl:'Evenement hersteld.',fr:'Événement restauré.',en:'Event restored.',de:'Veranstaltung wiederhergestellt.'},
  event_closed:{nl:'Evenement afgesloten.',fr:'Événement clôturé.',en:'Event closed.',de:'Veranstaltung abgeschlossen.'},
  catalog_sync_incomplete:{nl:'Catalogus bewaard. Synchronisatie niet volledig bevestigd.',fr:'Catalogue enregistré. Synchronisation non entièrement confirmée.',en:'Catalog saved. Sync not fully confirmed.',de:'Katalog gespeichert. Sync nicht vollständig bestätigt.'},
  catalog_synced:{nl:'Catalogus gesynchroniseerd.',fr:'Catalogue synchronisé.',en:'Catalog synced.',de:'Katalog synchronisiert.'},
  event_duplicated:{nl:'Evenement gedupliceerd.',fr:'Événement dupliqué.',en:'Event duplicated.',de:'Veranstaltung dupliziert.'},
}
function localeKey(){
  const locale=(document.documentElement.lang||'nl').toLowerCase()
  if(locale.startsWith('fr'))return 'fr' as const
  if(locale.startsWith('de'))return 'de' as const
  if(locale.startsWith('en'))return 'en' as const
  return 'nl' as const
}
function parseNotice(raw:string):MessageKey|null{
  try{
    const key=decodeURIComponent(raw)
    return Object.hasOwn(MESSAGES,key)?key as MessageKey:null
  }catch{return null}
}
function pendingSaveNotice(){
  return document.cookie.split(';').map(item=>item.trimStart()).find(item=>item.startsWith(COOKIE+'='))
}
function VisibleSaveNotice({value,acknowledge}:{value:string;acknowledge:()=>void}){
  useEffect(acknowledge,[acknowledge])
  return value
}
export function SaveSuccessToaster(){
  useEffect(()=>{
    const check=()=>{
      const entry=pendingSaveNotice()
      if(!entry)return
      const raw=entry.slice(COOKIE.length+1)
      const key=parseNotice(raw)
      // A lazy toaster can miss its first notification. Acknowledge only
      // when the message mounts, never while it is still queued.
      const acknowledge=()=>{
        if(pendingSaveNotice()===entry)document.cookie=`${COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`
      }
      if(!key){acknowledge();return}
      const notify=key==='catalog_sync_incomplete'?toast.warning:toast.success
      notify(<VisibleSaveNotice value={MESSAGES[key][localeKey()]} acknowledge={acknowledge}/>,{id:COOKIE})
    }
    check()
    const timer=window.setInterval(check,350)
    window.addEventListener('focus',check)
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',check)}
  },[])
  return null
}
