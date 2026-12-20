'use client'

import {useCallback,useEffect,useRef,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {withRequestDeadline} from '../../lib/request-deadline'
import type {CatalogTile} from '../../lib/venue/register-catalog'
import {readRegisterCatalogSnapshot} from '../../lib/venue/register-catalog-snapshot'
import {layoutRecord,readLayoutOptions,readLayoutStatus,type EventLayoutStatus,type SavedLayout} from '../../lib/venue/event-register-layout'
import {registerPhotoJpeg} from '../../lib/venue/register-photo'
import {RegisterCatalogEditor} from './register-catalog-editor'

const messages={
 nl:['Kassategels beheren','Werkplek','Kies een werkplek','Laden…','Kon de kassa niet laden.','Opnieuw proberen','Geen eigen kassa voor deze werkplek.','EventPay beheert de kassa voor dit evenement.','Drank','Merch','Kies eigen kassa','Hiermee kies je de eigen kassa voor dit evenement. Je zet alleen de tegelindeling klaar; verkopen worden niet geactiveerd.'],
 en:['Manage register tiles','Workplace','Choose a workplace','Loading…','Could not load the register.','Retry','No in-house register for this workplace.','EventPay manages this event’s register.','Drinks','Merch','Choose in-house register','This chooses the in-house register for the event and prepares its layout. Sales are not activated.'],
 fr:['Gérer les tuiles de caisse','Poste de travail','Choisissez un poste','Chargement…','Impossible de charger la caisse.','Réessayer','Aucune caisse interne pour ce poste.','EventPay gère la caisse de cet événement.','Boissons','Merch','Choisir la caisse interne','Cette action choisit la caisse interne et prépare les tuiles sans activer les ventes.'],
 de:['Kassenkacheln verwalten','Arbeitsplatz','Arbeitsplatz wählen','Wird geladen…','Kasse konnte nicht geladen werden.','Erneut versuchen','Keine eigene Kasse für diesen Arbeitsplatz.','EventPay verwaltet die Kasse dieses Events.','Getränke','Merch','Eigene Kasse wählen','Dies wählt die eigene Kasse und richtet Kacheln ein. Verkäufe werden nicht aktiviert.'],
} as const

const saveErrorCopy={
 nl:'Kon de wijziging aan de kassa niet opslaan.',
 en:'Could not save the register change.',
 fr:'Impossible d’enregistrer la modification de la caisse.',
 de:'Die Kassenänderung konnte nicht gespeichert werden.',
} as const

const saveUnconfirmedCopy={
 nl:['De wijziging is niet bevestigd. Controleer eerst of ze al is opgeslagen.','Kassa opnieuw controleren'],
 en:['The change was not confirmed. Check whether it was already saved.','Check register again'],
 fr:['La modification n’est pas confirmée. Vérifiez si elle a déjà été enregistrée.','Vérifier de nouveau la caisse'],
 de:['Die Änderung wurde nicht bestätigt. Prüfe zuerst, ob sie bereits gespeichert wurde.','Kasse erneut prüfen'],
} as const
const registerWriteDeadline=15000

const checkoutCopy={
 nl:['Tokens','Verkopen inschakelen','Verkopen uitschakelen','Verkopen staan aan. Personeel gebruikt de kassa tijdens een actieve dienst.','Verkopen staan uit.','Sla eerst het tarief voor de bonnetjes op.','Voeg eerst minstens één tegel toe.'],
 en:['Tokens','Enable sales','Disable sales','Sales are enabled. Staff use the register during an active shift.','Sales are disabled.','Save the paper voucher tariff first.','Add at least one tile first.'],
 fr:['Jetons','Activer les ventes','Désactiver les ventes','Les ventes sont activées. Le personnel utilise la caisse durant un service actif.','Les ventes sont désactivées.','Enregistrez d’abord le tarif des bons papier.','Ajoutez d’abord au moins une tuile.'],
 de:['Wertmarken','Verkauf aktivieren','Verkauf deaktivieren','Der Verkauf ist aktiv. Mitarbeitende nutzen die Kasse während einer laufenden Schicht.','Der Verkauf ist deaktiviert.','Speichere zuerst den Tarif für Papierwertmarken.','Füge zuerst mindestens eine Kachel hinzu.'],
} as const

type Locale=keyof typeof messages
type Station='bar'|'merch'
type Snapshot=NonNullable<ReturnType<typeof readRegisterCatalogSnapshot>>
type RpcName='upt_own_register_admin_snapshot'|'upt_own_register_admin_photos'|'upt_own_register_admin_save_tile'|
 'upt_own_register_configure'|'upt_own_register_archive_tile'|'upt_own_register_reorder'|
 'upt_register_layout_library_list'|'upt_register_layout_event_assign'|'upt_register_layout_event_change_pending'|'upt_register_layout_event_status'|'upt_register_layout_event_recheck'
type RpcArgs=Record<string,string|string[]|number|boolean|null>

type RpcResponse={data:unknown;error:unknown;status?:number}
async function rpc(name:RpcName,args:RpcArgs,signal?:AbortSignal):Promise<RpcResponse>{
 // These narrow RPCs ship together with the private register migrations.
 const request=(createClient().rpc as unknown as (name:RpcName,args:RpcArgs)=>
  PromiseLike<RpcResponse>&{abortSignal:(signal:AbortSignal)=>PromiseLike<RpcResponse>})(name,args)
 return signal?request.abortSignal(signal):request
}

const photoCopy={
 nl:['Sommige tegelfoto’s zijn niet beschikbaar.','Foto’s opnieuw laden'],
 en:['Some tile photos are unavailable.','Reload photos'],
 fr:['Certaines photos de tuiles sont indisponibles.','Recharger les photos'],
 de:['Einige Kachelfotos sind nicht verfügbar.','Fotos erneut laden'],
} as const

async function loadPhotos(event:string,workplace:string,ids:string[],parent?:AbortSignal):Promise<Record<string,string>>{
 const photos:Record<string,string>={}
 if(!ids.length)return photos
 // Optional media never makes an otherwise confirmed catalogue unavailable.
 // A single deadline covers the batches; already collected photos are kept.
 try{
  await withRequestDeadline(4200,async signal=>{
   for(let offset=0;offset<ids.length&&!signal.aborted;offset+=16){
    const batch=ids.slice(offset,offset+16)
    try{
     const photo=await rpc('upt_own_register_admin_photos',{p_event:event,p_workplace:workplace,p_tiles:batch},signal)
     if(signal.aborted||photo.error||!layoutRecord(photo.data))continue
     for(const id of batch){
      const value=photo.data[id]
      if(typeof value==='string'&&value.length<=87384&&/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value))
       photos[id]='data:image/jpeg;base64,'+value
     }
    }catch{/* Leave only this batch missing so the same photos can be retried. */}
   }
  },parent)
 }catch{/* Optional photos that missed the deadline remain manually retryable. */}
 return photos
}

type CatalogueResult={snapshot:Snapshot;tiles:CatalogTile[];missingPhotoIds:string[]}
async function load(event:string,workplace:string,parent?:AbortSignal):Promise<CatalogueResult>{
 const scope={p_event:event,p_workplace:workplace||null}
 const response=await withRequestDeadline(7000,signal=>rpc('upt_own_register_admin_snapshot',scope,signal),parent)
 const snapshot=response.error?null:readRegisterCatalogSnapshot(response.data,workplace)
 if(!snapshot)throw Error('catalogue unavailable')
 const {tiles,photoIds}=snapshot
 const photos=await loadPhotos(event,workplace,photoIds,parent)
 return {snapshot,tiles:tiles.map(tile=>photos[tile.id]?{...tile,imageSrc:photos[tile.id]}:tile),
  missingPhotoIds:photoIds.filter(id=>!photos[id])}
}

const eventLayoutReadDeadline=5000
const eventLayoutWriteDeadline=15000
type RegisterWorkspace='admin'|'administration'
const templatePath=(workspace:RegisterWorkspace)=>workspace==='admin'?'/sales?tab=register&scope=template':'/portals/administration/sales?tab=register&scope=template'
const layoutCopy={
 nl:{heading:'Opgeslagen indeling toepassen',choose:'Kies een indeling',apply:'Indeling toepassen',library:'Standaardindelingen beheren',default:'standaard',loading:'Indelingen laden…',failed:'Kon de indeling niet laden of toepassen.',refresh:'Opnieuw controleren',reconcile:'Voorraad opnieuw koppelen',empty:'Er zijn geen opgeslagen indelingen.',existing:'Deze kassa heeft al tegels. Een indeling overschrijft ze niet.',pending:'Wacht op voorraad. Zodra alle artikelen eenduidig overeenkomen, kopieert de app de gekozen indeling automatisch.',copied:'Indeling gekopieerd naar deze kassa.',conflict:'De kassa bevat intussen tegels of is niet meer beschikbaar. Niets is overschreven.',missing:'Voorraad ontbreekt',ambiguous:'Meerdere mogelijke artikelen'},
 en:{heading:'Apply a saved layout',choose:'Choose a layout',apply:'Apply layout',library:'Manage default layouts',default:'default',loading:'Loading layouts…',failed:'Could not load or apply the layout.',refresh:'Check again',reconcile:'Match stock again',empty:'There are no saved layouts.',existing:'This register already has tiles. A layout will not overwrite them.',pending:'Waiting for stock. Once every product has an unambiguous match, the app copies the chosen layout automatically.',copied:'Layout copied to this register.',conflict:'This register now contains tiles or is no longer available. Nothing was overwritten.',missing:'Stock missing',ambiguous:'Multiple possible products'},
 fr:{heading:'Appliquer un modèle enregistré',choose:'Choisir un modèle',apply:'Appliquer le modèle',library:'Gérer les modèles standards',default:'par défaut',loading:'Chargement des modèles…',failed:'Impossible de charger ou d’appliquer le modèle.',refresh:'Vérifier de nouveau',reconcile:'Rapprocher le stock',empty:'Aucun modèle enregistré.',existing:'Cette caisse contient déjà des tuiles. Le modèle ne les remplace pas.',pending:'En attente du stock. Dès que chaque produit correspond sans ambiguïté, l’application copie automatiquement le modèle choisi.',copied:'Modèle copié dans cette caisse.',conflict:'La caisse contient désormais des tuiles ou n’est plus disponible. Rien n’a été remplacé.',missing:'Stock manquant',ambiguous:'Plusieurs produits possibles'},
 de:{heading:'Gespeicherte Vorlage anwenden',choose:'Vorlage auswählen',apply:'Vorlage anwenden',library:'Standardvorlagen verwalten',default:'Standard',loading:'Vorlagen werden geladen…',failed:'Vorlage konnte nicht geladen oder angewendet werden.',refresh:'Erneut prüfen',reconcile:'Bestand erneut zuordnen',empty:'Keine gespeicherten Vorlagen.',existing:'Diese Kasse enthält bereits Kacheln. Eine Vorlage überschreibt sie nicht.',pending:'Warte auf Bestand. Sobald alle Artikel eindeutig passen, übernimmt die App die gewählte Vorlage automatisch.',copied:'Vorlage in diese Kasse kopiert.',conflict:'Die Kasse enthält inzwischen Kacheln oder ist nicht mehr verfügbar. Nichts wurde überschrieben.',missing:'Bestand fehlt',ambiguous:'Mehrere mögliche Artikel'},
} as const

const pendingLayoutCopy={
 nl:['Wachtende indeling vervangen','Wachtende indeling annuleren','Hiermee annuleer je alleen de wachtende keuze; bestaande tegels en voorraad blijven staan.','Annulering bevestigen','Terug'],
 en:['Replace waiting layout','Cancel waiting layout','This cancels only the waiting choice. Existing tiles and stock stay unchanged.','Confirm cancellation','Back'],
 fr:['Remplacer le modèle en attente','Annuler le modèle en attente','Seul le modèle en attente sera annulé. Les tuiles existantes et le stock ne changent pas.','Confirmer l’annulation','Retour'],
 de:['Wartende Vorlage ersetzen','Wartende Vorlage stornieren','Nur die wartende Auswahl wird storniert. Vorhandene Kacheln und der Bestand bleiben unverändert.','Stornierung bestätigen','Zurück'],
} as const

function EventNamedLayouts({event,workplace,station,locale,canApply,hasTiles,blocked,onCopied,workspace}:{
 event:string;workplace:string;station:Station;locale:Locale;canApply:boolean;hasTiles:boolean;blocked:boolean;onCopied:()=>void;workspace:RegisterWorkspace
}){
 const copy=layoutCopy[locale]
 const [replacePending,cancelPending,cancelHint,confirmCancel,back]=pendingLayoutCopy[locale]
 const [loaded,setLoaded]=useState(false)
 const [layouts,setLayouts]=useState<SavedLayout[]>([])
 const [choice,setChoice]=useState('')
 const [assignment,setAssignment]=useState<EventLayoutStatus|null>(null)
 const [report,setReport]=useState<'load'|'status'|'apply'|null>(null)
 const [refresh,setRefresh]=useState(0)
 const [writing,setWriting]=useState(false)
 const [checking,setChecking]=useState(false)
 const [cancelGeneration,setCancelGeneration]=useState<string|null>(null)
 const request=useRef(false)
 const last=useRef(0)
 const mounted=useRef(false)
 useEffect(()=>{
  mounted.current=true
  return ()=>{mounted.current=false}
 },[])
 const state=assignment?.state??null
 const pendingGeneration=state==='pending'?assignment?.generation:undefined
 const canChangePending=Boolean(pendingGeneration&&canApply&&!hasTiles&&!report)
 const confirmingCancel=Boolean(pendingGeneration&&cancelGeneration===pendingGeneration)
 useEffect(()=>{
  const controller=new AbortController()
  const scope={p_event:event,p_workplace:workplace,p_station:station}
  void withRequestDeadline(eventLayoutReadDeadline,signal=>Promise.all([
   rpc('upt_register_layout_library_list',{p_station:station},signal),
   rpc('upt_register_layout_event_status',scope,signal),
  ]),controller.signal).then(([options,record])=>{
   if(controller.signal.aborted)return
   if(options.error||record.error){setReport('load');return}
   const next=readLayoutStatus(record.data)
   const incoming=readLayoutOptions(options.data)
   setLayouts(incoming)
   setChoice(previous=>incoming.some(item=>item.id===previous)?previous:incoming.find(item=>item.isDefault)?.id??'')
   setAssignment(next)
   setReport(null)
  }).catch(()=>{if(!controller.signal.aborted)setReport('load')})
   .finally(()=>{if(!controller.signal.aborted)setLoaded(true)})
  return ()=>controller.abort()
 },[event,workplace,station,refresh])
 const check=useCallback(async (manual:boolean,reconcile=false)=>{
  if(request.current||(reconcile&&blocked)||(!manual&&Date.now()-last.current<2000))return
  request.current=true;last.current=Date.now();setChecking(true)
  try{
   const result=await withRequestDeadline(reconcile?eventLayoutWriteDeadline:eventLayoutReadDeadline,signal=>
    rpc(reconcile?'upt_register_layout_event_recheck':'upt_register_layout_event_status',{p_event:event,p_workplace:workplace,p_station:station},signal))
   if(result.error)throw Error('assignment not available')
   const next=readLayoutStatus(result.data)
   if(mounted.current){setAssignment(next);setReport(null)}
  }catch{if(mounted.current)setReport('status')}
  finally{request.current=false;if(mounted.current)setChecking(false)}
 },[event,workplace,station,blocked])
 useEffect(()=>{if(state==='copied'&&!hasTiles)onCopied()},[state,hasTiles,onCopied])
 useEffect(()=>{
  if(state!=='pending')return
  const available=()=>{if(document.visibilityState==='visible')void check(false)}
  window.addEventListener('focus',available)
  document.addEventListener('visibilitychange',available)
  return ()=>{
   window.removeEventListener('focus',available)
   document.removeEventListener('visibilitychange',available)
  }
 },[state,check])
 async function assign(){
  if(request.current||writing||blocked||report||!canApply||hasTiles||!choice||state==='pending'||state==='copied')return
  request.current=true;setWriting(true);setReport(null)
  try{
   const response=await withRequestDeadline(eventLayoutWriteDeadline,signal=>
    rpc('upt_register_layout_event_assign',{p_event:event,p_workplace:workplace,p_station:station,p_layout:choice},signal))
   if(response.error)throw Error('layout not assigned')
   const next=readLayoutStatus(response.data)
   if(!next||next.id!==choice)throw Error('layout not confirmed')
   if(mounted.current)setAssignment(next)
  }catch{if(mounted.current)setReport('apply')}
  finally{request.current=false;if(mounted.current)setWriting(false)}
 }
 async function changePending(layout:string|null){
  if(request.current||writing||blocked||!canChangePending||!pendingGeneration||
   (layout===null&&!confirmingCancel)||(layout!==null&&(!layout||layout===assignment?.id)))return
  request.current=true;setWriting(true);setCancelGeneration(null)
  try{
   const response=await withRequestDeadline(eventLayoutWriteDeadline,signal=>
    rpc('upt_register_layout_event_change_pending',{p_event:event,p_workplace:workplace,p_station:station,
     p_generation:pendingGeneration,p_layout:layout},signal))
   if(response.error)throw Error('layout change not confirmed')
   const next=readLayoutStatus(response.data)
   if(layout===null?next!==null:(!next||next.id!==layout||!next.generation||next.generation===pendingGeneration))throw Error('unexpected layout confirmation')
   if(mounted.current){setAssignment(next);setReport(null)}
  }catch{if(mounted.current)setReport('status')}
  finally{request.current=false;if(mounted.current)setWriting(false)}
 }
 const chooseLayout=(pending:boolean)=><label className="grid gap-1">{copy.choose}
  <select aria-label={copy.choose} value={pending&&choice===assignment?.id?'':choice} disabled={writing||blocked} className="rounded border bg-background p-2"
   onChange={event=>setChoice(event.currentTarget.value)}>
   <option value="">{copy.choose}</option>
   {layouts.filter(layout=>!pending||layout.id!==assignment?.id).map(layout=><option key={layout.id} value={layout.id}>
    {layout.name}{layout.isDefault?' · '+copy.default:''}
   </option>)}
  </select></label>
 return <section className="space-y-2 rounded border p-3" data-event-layout-picker data-no-translate>
  <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{copy.heading}</h3>
   <a className="underline" href={templatePath(workspace)}>{copy.library}</a>
  </div>
  {!loaded&&!report&&<p role="status">{copy.loading}</p>}
  {report&&<div role="alert">{copy.failed} <button type="button" className="underline" disabled={checking||writing} onClick={()=>report==='load'?setRefresh(i=>i+1):void check(true)}>{copy.refresh}</button></div>}
  {hasTiles&&!assignment&&<p>{copy.existing}</p>}
  {loaded&&!report&&!layouts.length&&<p>{copy.empty}</p>}
  {canApply&&!hasTiles&&state!=='pending'&&state!=='copied'&&!report&&layouts.length>0&&<div className="flex flex-wrap items-end gap-2">
   {chooseLayout(false)}
   <button type="button" className="rounded border px-3 py-2" disabled={!choice||writing||blocked} onClick={()=>void assign()}>{copy.apply}</button>
  </div>}
  {assignment&&<div className="space-y-1">
   <p role="status">{assignment.name&&<b>{assignment.name}: </b>}{copy[assignment.state]}</p>
   {state==='pending'&&<><ul className="list-inside list-disc">
    {assignment.pending.map((item,index)=><li key={item.name+index}>{item.name}{item.stockName&&item.stockName!==item.name?' → '+item.stockName:''} · {item.state==='pending'?copy.missing:copy.ambiguous}</li>)}
   </ul>{!report&&!confirmingCancel&&<button type="button" className="underline" disabled={checking||writing||blocked} onClick={()=>void check(true,true)}>{copy.reconcile}</button>}
   {canChangePending&&(confirmingCancel?<div className="space-y-1">
    <p>{cancelHint}</p>
    <div className="flex flex-wrap gap-2">
     <button type="button" disabled={writing||blocked} className="rounded border px-3 py-2" onClick={()=>void changePending(null)}>{confirmCancel}</button>
     <button type="button" disabled={writing||blocked} className="underline" onClick={()=>setCancelGeneration(null)}>{back}</button>
    </div>
   </div>:<div className="flex flex-wrap items-end gap-2">
    {layouts.some(layout=>layout.id!==assignment.id)&&<>{chooseLayout(true)}
     <button type="button" className="rounded border px-3 py-2" disabled={!choice||choice===assignment.id||writing||blocked}
      onClick={()=>void changePending(choice)}>{replacePending}</button></>}
    <button type="button" className="rounded border px-3 py-2" disabled={writing||blocked}
     onClick={()=>setCancelGeneration(pendingGeneration??null)}>{cancelPending}</button>
   </div>)}</>}
  </div>}
 </section>
}

type CatalogProps={event:string;initialWorkplace?:string;locale:Locale;workspace?:RegisterWorkspace}
export function LiveRegisterCatalog(props:CatalogProps){
 return <EventRegisterCatalog key={props.event} {...props}/>
}

function EventRegisterCatalog({event,initialWorkplace,locale,workspace='administration'}:CatalogProps){
 const [workplace,setWorkplace]=useState(initialWorkplace??'')
 const [state,setState]=useState<{workplace:string;result?:Awaited<ReturnType<typeof load>>;failed?:boolean;unconfirmed?:boolean}|null>(null)
 const [choices,setChoices]=useState<{event:string;workplaces:Snapshot['workplaces']}|null>(null)
 const [refresh,setRefresh]=useState(0)
 const [pending,setPending]=useState(false)
 const [saveError,setSaveError]=useState(false)
 const [photoRetrying,setPhotoRetrying]=useState(false)
 const busy=useRef(false)
 const writeScope=useRef<AbortController|null>(null)
 useEffect(()=>{const scope=new AbortController();writeScope.current=scope;return()=>scope.abort()},[])
 const photoRetry=useRef(false)
 const refreshCopied=useCallback(()=>setRefresh(i=>i+1),[])
 const [title,stationLabel,choose,loading,failed,retry,unconfigured,eventpay,bar,merch,setup,dormant]=messages[locale]
 const [photosUnavailable,reloadPhotos]=photoCopy[locale]
 useEffect(()=>{
  const controller=new AbortController()
  void load(event,workplace,controller.signal).then(result=>{
   if(controller.signal.aborted)return
   setChoices({event,workplaces:result.snapshot.workplaces})
   setState({workplace,result})
  }).catch(()=>{
   if(!controller.signal.aborted)setState(previous=>previous?.workplace===workplace&&previous.result?{...previous,failed:true}:{workplace,failed:true})
  })
  return ()=>controller.abort()
 },[event,workplace,refresh])
 const result=state?.workplace===workplace?state.result:undefined
 // A failed catalogue read says nothing about the known workplace choices.
 const options=choices?.event===event?choices.workplaces:[]
 const loadFailed=Boolean(state?.workplace===workplace&&state.failed)
 const unconfirmed=Boolean(state?.workplace===workplace&&state.unconfirmed)
 const current=Boolean(workplace&&result)
 const station=result?.snapshot.station
 const scope={p_event:event,p_workplace:workplace}
 const [tokens,enableSales,disableSales,salesOn,salesOff,tariffRequired,tilesRequired]=checkoutCopy[locale]
 const checkoutSupported=result?.snapshot.tariffReady!=null
 const checkoutEnabled=result?.snapshot.checkoutEnabled
 const checkoutBlock=!result?.snapshot.tariffReady?tariffRequired:
  station!=='tokens'&&!result?.tiles.length?tilesRequired:null
 async function retryPhotos(){
  if(!workplace||loadFailed||!result?.missingPhotoIds.length||photoRetry.current||busy.current)return
  photoRetry.current=true;setPhotoRetrying(true)
  try{
   const photos=await loadPhotos(event,workplace,result.missingPhotoIds)
   setState(current=>{
    // Do not attach a late response to another workplace or a newer catalogue.
    if(!current||current.workplace!==workplace||current.result!==result||current.failed)return current
    return {...current,result:{...result,tiles:result.tiles.map(tile=>photos[tile.id]?{...tile,imageSrc:photos[tile.id]}:tile),
     missingPhotoIds:result.missingPhotoIds.filter(id=>!photos[id])}}
   })
  }finally{photoRetry.current=false;setPhotoRetrying(false)}
 }

 async function mutate(name:RpcName,args:RpcArgs){
  const parent=writeScope.current?.signal
  if(!parent||parent.aborted||busy.current||loadFailed||!result)return false
  busy.current=true;setPending(true);setSaveError(false)
  const requireCheck=()=>{
   if(!parent.aborted)setState({workplace,result,failed:true,unconfirmed:true})
   return false
  }
  try{
   const response=await withRequestDeadline(registerWriteDeadline,signal=>rpc(name,args,signal),parent)
   parent.throwIfAborted()
   if(response.error){
    if(response.status===0||(typeof response.status==='number'&&response.status>=500))return requireCheck()
    setSaveError(true);return false
   }
   if(name==='upt_own_register_admin_save_tile'?
    typeof response.data!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(response.data)||
    (args.p_tile!=null&&args.p_tile!==response.data):response.data!==null)return requireCheck()
   try{
    const next=await load(event,workplace,parent)
    parent.throwIfAborted()
    setChoices({event,workplaces:next.snapshot.workplaces})
    setState({workplace,result:next})
   }catch{if(!parent.aborted)setState({workplace,result,failed:true});return false}
   return true
  }catch{return requireCheck()}
  finally{busy.current=false;if(!parent.aborted)setPending(false)}
 }

 return <section className="space-y-3 rounded-2xl border p-4" aria-label={title} data-live-register-catalog>
   <label className="flex flex-wrap items-center gap-2">{stationLabel}<select aria-label={stationLabel} className="rounded border bg-background p-2" value={workplace} disabled={pending}
    onChange={e=>{setSaveError(false);setWorkplace(e.currentTarget.value)}}>
    <option value="">{choose}</option>
    {options.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
   </select></label>
   {loadFailed?
    <div role="alert">{unconfirmed?saveUnconfirmedCopy[locale][0]:failed}{' '}
     <button type="button" onClick={()=>setRefresh(i=>i+1)}>{unconfirmed?saveUnconfirmedCopy[locale][1]:retry}</button></div>:
    !result&&<p role="status">{loading}</p>}
   {saveError&&<p role="alert">{saveErrorCopy[locale]}</p>}
   {!loadFailed&&result?.snapshot.mode==='eventpay'&&<p>{eventpay}</p>}
   {!loadFailed&&current&&!station&&result?.snapshot.mode!=='eventpay'&&<div className="space-y-2">
    <p>{unconfigured}</p>
    {result?.snapshot.canConfigure&&<>
     <p>{dormant}</p>
     {(checkoutSupported?(['tokens','bar','merch'] as const):(['bar','merch'] as const)).map(s=><button type="button" key={s} disabled={pending} className="mr-2 rounded border p-2"
      onClick={()=>void mutate('upt_own_register_configure',{...scope,p_station:s,p_mode:'own',p_enabled:false})}>
      {setup} · {s==='tokens'?tokens:s==='bar'?bar:merch}
     </button>)}
    </>}
   </div>}
   {!loadFailed&&station&&checkoutSupported&&checkoutEnabled!=null&&<div className="space-y-2 rounded border p-3">
    <p role="status">{checkoutEnabled?salesOn:salesOff}</p>
    {result?.snapshot.canConfigure&&<>
     {!checkoutEnabled&&checkoutBlock&&<p className="text-sm">{checkoutBlock}</p>}
     <button type="button" className="rounded border p-2" disabled={pending||(!checkoutEnabled&&Boolean(checkoutBlock))}
      onClick={()=>void mutate('upt_own_register_configure',{...scope,p_station:station,p_mode:'own',p_enabled:!checkoutEnabled})}>
      {checkoutEnabled?disableSales:enableSales}
     </button>
    </>}
   </div>}
   {result&&station&&station!=='tokens'&&<div className="space-y-3" hidden={loadFailed} inert={loadFailed}>
    {result.missingPhotoIds.length>0&&<div role="alert">{photosUnavailable}{' '}
     <button type="button" className="underline" data-register-photo-retry disabled={photoRetrying||pending}
      onClick={()=>void retryPhotos()}>{reloadPhotos}</button>
    </div>}
    <EventNamedLayouts key={workplace+':'+station} event={event} workplace={workplace} station={station} locale={locale}
      canApply={result.snapshot.canEdit} hasTiles={result.snapshot.tiles.length>0} blocked={pending} onCopied={refreshCopied} workspace={workspace}/>
    <RegisterCatalogEditor key={workplace} station={station} tiles={result.tiles} inventory={result.snapshot.stock}
    readOnly={!result.snapshot.canEdit} canArchive={result.snapshot.canArchive} locale={locale}
    gridOrder={(menu,order)=>mutate('upt_own_register_reorder',{...scope,p_station:station,p_menu:menu,p_order:order})}
    saveTile={async(tile,input,photo)=>mutate('upt_own_register_admin_save_tile',{...scope,p_station:station,p_tile:tile,
     p_inventory:input.inventoryItemId,p_menu:input.menu,p_label:input.name,p_description:input.description,
     p_color:input.color??null,p_price:input.station==='bar'?input.voucherPrice:input.priceCents,
     p_photo_jpeg:photo?await registerPhotoJpeg(photo):null})}
    archiveTile={tile=>mutate('upt_own_register_archive_tile',{...scope,p_station:station,p_tile:tile})}/>
   </div>}
 </section>
}
