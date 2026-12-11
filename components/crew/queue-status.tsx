'use client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Link from 'next/link'
import {usePathname} from 'next/navigation'
import {portalWorkspaceLinks} from '@/lib/portal-workspace-links'
import { useAuth } from '@/lib/providers'
import { queued, queuedUploads, synchronize, type QueuedOperation, type QueuedUpload } from '@/lib/crew-queue'
import {activeUiLocale,LANGUAGE_APPLIED_EVENT,type SupportedUiLocale} from '@/lib/locale-preferences'

const t=(l:SupportedUiLocale,nl:string,en:string,fr:string,de:string)=>({nl,en,fr,de}[l])
const onlineSnapshot=()=>navigator.onLine
const serverOnlineSnapshot=()=>true
function subscribeOnline(update:()=>void){
 window.addEventListener('online',update)
 window.addEventListener('offline',update)
 return ()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update)}
}

export function QueueStatus() {
  const { user } = useAuth()
  const {sync:syncHref}=portalWorkspaceLinks(usePathname())
  return user?.id?<UserQueueStatus key={user.id} id={user.id} syncHref={syncHref}/>:null
}

function UserQueueStatus({id,syncHref}:{id:string;syncHref:string}) {
  const [ops, setOps] = useState<QueuedOperation[]>([])
  const [uploads, setUploads] = useState<QueuedUpload[]>([])
  const online=useSyncExternalStore(subscribeOnline,onlineSnapshot,serverOnlineSnapshot)
  const [syncing,setSyncing]=useState(false)
  const [syncFailed,setSyncFailed]=useState(false)
  const [queueReadFailed,setQueueReadFailed]=useState(false)
  const [lastSynced,setLastSynced]=useState<number|null>(null)
  const [l,setL]=useState<SupportedUiLocale>('nl')
  const retry=useRef<(()=>void)|null>(null)

  useEffect(()=>{const f=()=>setL(activeUiLocale());f();addEventListener(LANGUAGE_APPLIED_EVENT,f);return()=>removeEventListener(LANGUAGE_APPLIED_EVENT,f)},[])
  useEffect(() => {
    let alive = true
    let running = false
    let refreshVersion = 0
    const refresh = () => {
      const version=++refreshVersion
      void Promise.all([queued(id), queuedUploads(id)]).then(([nextOps, nextUploads]) => {
        if (!alive||version!==refreshVersion) return
        setOps(nextOps)
        setUploads(nextUploads)
        setQueueReadFailed(false)
      }).catch(() => {if(alive&&version===refreshVersion)setQueueReadFailed(true)})
    }
    const sync = () => {
      if(!navigator.onLine||running)return
      running=true
      setSyncing(true)
      void synchronize(id).then(()=>{
        if(alive){setSyncFailed(false);setLastSynced(Date.now())}
      }).catch(()=>{
        if(alive)setSyncFailed(true)
      }).finally(()=>{
        running=false
        if(alive){setSyncing(false);refresh()}
      })
    }
    retry.current=sync
    refresh()
    sync()
    window.addEventListener('crew-queue-change', refresh)
    window.addEventListener('online', sync)
    const timer = setInterval(sync, 30000)
    return () => {
      alive = false
      retry.current=null
      clearInterval(timer)
      window.removeEventListener('crew-queue-change', refresh)
      window.removeEventListener('online', sync)
    }
  }, [id])

  const total = ops.length + uploads.length
  const hasError = syncFailed || queueReadFailed || ops.some(x => x.error) || uploads.some(x => x.error)
  if (!total&&online&&!syncing&&!hasError) return null

  const state=!online?'offline':hasError?'error':syncing?'syncing':total?'pending':'synced'
  const label={
    offline:t(l,'OFFLINE · acties blijven veilig op dit toestel','OFFLINE · actions stay safely on this device','HORS LIGNE · les actions restent sur cet appareil','OFFLINE · Aktionen bleiben sicher auf diesem Gerät'),
    error:t(l,'SYNCHRONISATIE VEREIST CONTROLE','SYNC NEEDS ATTENTION','LA SYNCHRONISATION NÉCESSITE UN CONTRÔLE','SYNCHRONISIERUNG MUSS GEPRÜFT WERDEN'),
    syncing:t(l,'SYNCHRONISEREN…','SYNCING…','SYNCHRONISATION…','SYNCHRONISIERUNG…'),
    pending:t(l,'WACHT OP SYNCHRONISATIE','WAITING TO SYNC','EN ATTENTE DE SYNCHRONISATION','WARTET AUF SYNCHRONISIERUNG'),
    synced:t(l,'GESYNCHRONISEERD','SYNCED','SYNCHRONISÉ','SYNCHRONISIERT'),
  }[state]

  return <aside role="status" data-sync-state={state} className="border-b border-amber-400/30 bg-amber-950 p-3 text-sm text-amber-100">
    <b>{label}</b>
    {total>0&&<span className="ml-2">{t(l,`${ops.length} actie(s) en ${uploads.length} bestand(en) wachten op bevestiging.`,`${ops.length} action(s) and ${uploads.length} file(s) await confirmation.`,`${ops.length} action(s) et ${uploads.length} fichier(s) attendent confirmation.`,`${ops.length} Aktion(en) und ${uploads.length} Datei(en) warten auf Bestätigung.`)}</span>}
    {hasError && <p>{t(l,'Niets wordt stilzwijgend verwijderd. Open details om het probleem op te lossen.','Nothing is silently discarded. Open details to resolve the problem.','Rien n’est supprimé silencieusement. Ouvrez les détails pour résoudre le problème.','Nichts wird stillschweigend verworfen. Öffne die Details, um das Problem zu lösen.')}</p>}
    {lastSynced&&!total&&<span className="ml-2 text-xs opacity-80">{new Date(lastSynced).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span>}
    {online&&(total>0||hasError)&&<button type="button" disabled={syncing} className="ml-3 underline disabled:opacity-50" onClick={()=>retry.current?.()}>{t(l,'Opnieuw proberen','Retry','Réessayer','Erneut versuchen')}</button>}
    <Link prefetch={false} href={syncHref} className="ml-3 underline">{t(l,'Details / probleem oplossen','Details / resolve issue','Détails / résoudre','Details / Problem lösen')}</Link>
  </aside>
}
