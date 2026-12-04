'use client'

import {useEffect,useRef,useState} from 'react'
import {createClient} from '../../lib/supabase/crew-client'
import {normalizeCatalogDraft,type CatalogStock,type CatalogTile} from '../../lib/venue/register-catalog'
import {registerPhotoJpeg} from '../../lib/venue/register-photo'
import {RegisterCatalogEditor} from './register-catalog-editor'

const messages={
 nl:['Kassategels beheren','Werkplek','Kies een werkplek','Laden…','Kon de kassa niet laden.','Opnieuw proberen','Geen eigen kassa voor deze werkplek.','EventPay beheert de kassa voor dit evenement.','Drank','Merch','Kies eigen kassa','Hiermee kies je de eigen kassa voor dit evenement. Je zet alleen de tegelindeling klaar; verkopen worden niet geactiveerd.'],
 en:['Manage register tiles','Workplace','Choose a workplace','Loading…','Could not load the register.','Retry','No in-house register for this workplace.','EventPay manages this event’s register.','Drinks','Merch','Choose in-house register','This chooses the in-house register for the event and prepares its layout. Sales are not activated.'],
 fr:['Gérer les tuiles de caisse','Poste de travail','Choisissez un poste','Chargement…','Impossible de charger la caisse.','Réessayer','Aucune caisse interne pour ce poste.','EventPay gère la caisse de cet événement.','Boissons','Merch','Choisir la caisse interne','Cette action choisit la caisse interne et prépare les tuiles sans activer les ventes.'],
 de:['Kassenkacheln verwalten','Arbeitsplatz','Arbeitsplatz wählen','Wird geladen…','Kasse konnte nicht geladen werden.','Erneut versuchen','Keine eigene Kasse für diesen Arbeitsplatz.','EventPay verwaltet die Kasse dieses Events.','Getränke','Merch','Eigene Kasse wählen','Dies wählt die eigene Kasse und richtet Kacheln ein. Verkäufe werden nicht aktiviert.'],
} as const

type Locale=keyof typeof messages
type Station='bar'|'merch'
type Snapshot={mode:'own'|'eventpay'|null;station:Station|null;canConfigure:boolean;canArchive:boolean;canEdit:boolean;hasDefault:boolean;
 workplaces:{id:string;name:string}[];stock:CatalogStock[];
 tiles:{id:string;name:string;description:string;inventoryItemId:string;menu:string;color:string|null;price:number;hasPhoto:boolean}[]}
type RpcName='upt_own_register_admin_snapshot'|'upt_own_register_admin_photos'|'upt_own_register_admin_save_tile'|
 'upt_own_register_configure'|'upt_own_register_archive_tile'|'upt_own_register_reorder'|'upt_own_register_save_template'|'upt_own_register_apply_template'
type RpcArgs=Record<string,string|string[]|number|boolean|null>

async function rpc(name:RpcName,args:RpcArgs):Promise<{data:unknown;error:unknown}>{
 // These narrow RPCs ship together with the private register migrations.
 return (createClient().rpc as unknown as (name:RpcName,args:RpcArgs)=>PromiseLike<{data:unknown;error:unknown}>)(name,args)
}

async function load(event:string,workplace:string):Promise<{snapshot:Snapshot;tiles:CatalogTile[]}>{
 const scope={p_event:event,p_workplace:workplace||null}
 const response=await rpc('upt_own_register_admin_snapshot',scope)
 if(response.error||!response.data||typeof response.data!=='object')throw Error('catalogue unavailable')
 const snapshot=response.data as Snapshot
 const photoIds=snapshot.tiles.filter(row=>row.hasPhoto).map(row=>row.id)
 const photos:Record<string,string>={}
 // Bounded batches avoid oversized responses and browser connection bursts.
 for(let offset=0;offset<photoIds.length;offset+=16){
  const photo=await rpc('upt_own_register_admin_photos',{...scope,p_tiles:photoIds.slice(offset,offset+16)})
  if(!photo.error&&photo.data&&typeof photo.data==='object'){
   for(const [id,value] of Object.entries(photo.data)){
    if(typeof value==='string'&&value.length<=87384&&/^[A-Za-z0-9+/]+={0,2}$/.test(value))photos[id]='data:image/jpeg;base64,'+value
   }
  }
 }
 const station=snapshot.station
 const tiles=station?snapshot.tiles.flatMap(row=>{
  const parsed=normalizeCatalogDraft({...row,station,color:row.color??undefined,
   price:station==='bar'?String(row.price):(row.price/100).toFixed(2)})
  return parsed?[{...parsed,id:row.id,imageSrc:photos[row.id]}]:[]
 }):[]
 return {snapshot,tiles}
}

export function LiveRegisterCatalog({event,initialWorkplace,locale}:{event:string;initialWorkplace?:string;locale:Locale}){
 const [workplace,setWorkplace]=useState(initialWorkplace??'')
 const [state,setState]=useState<{workplace:string;result?:Awaited<ReturnType<typeof load>>;failed?:boolean}|null>(null)
 const [refresh,setRefresh]=useState(0)
 const [pending,setPending]=useState(false)
 const [saveError,setSaveError]=useState(false)
 const busy=useRef(false)
 const [title,stationLabel,choose,loading,failed,retry,unconfigured,eventpay,bar,merch,setup,dormant]=messages[locale]
 useEffect(()=>{
  let active=true
  void load(event,workplace).then(result=>{if(active)setState({workplace,result})})
   .catch(()=>{if(active)setState({workplace,failed:true})})
  return ()=>{active=false}
 },[event,workplace,refresh])
 const result=state?.workplace===workplace?state.result:undefined
 const options=state?.result?.snapshot.workplaces??[]
 const current=Boolean(workplace&&result)
 const station=result?.snapshot.station
 const scope={p_event:event,p_workplace:workplace}
 async function mutate(name:RpcName,args:RpcArgs){
  if(busy.current)return false
  busy.current=true;setPending(true);setSaveError(false)
  try{
   const response=await rpc(name,args)
   if(response.error){setSaveError(true);return false}
   try{setState({workplace,result:await load(event,workplace)})}
   catch{setState({workplace,failed:true})}
   return true
  }catch{setSaveError(true);return false}
  finally{busy.current=false;setPending(false)}
 }

 return <section className="space-y-3 rounded-2xl border p-4" aria-label={title} data-live-register-catalog>
   <label className="flex flex-wrap items-center gap-2">{stationLabel}<select aria-label={stationLabel} className="rounded border bg-background p-2" value={workplace} disabled={pending}
    onChange={e=>{setSaveError(false);setWorkplace(e.currentTarget.value)}}>
    <option value="">{choose}</option>
    {options.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
   </select></label>
   {state?.workplace===workplace&&state.failed?
    <div role="alert">{failed} <button type="button" onClick={()=>{setState(null);setRefresh(i=>i+1)}}>{retry}</button></div>:
    !result&&<p role="status">{loading}</p>}
   {saveError&&<p role="alert">{failed}</p>}
   {result?.snapshot.mode==='eventpay'&&<p>{eventpay}</p>}
   {current&&!station&&result?.snapshot.mode!=='eventpay'&&<div className="space-y-2">
    <p>{unconfigured}</p>
    {result?.snapshot.canConfigure&&<>
     <p>{dormant}</p>
     {(['bar','merch'] as const).map(s=><button type="button" key={s} disabled={pending} className="mr-2 rounded border p-2"
      onClick={()=>void mutate('upt_own_register_configure',{...scope,p_station:s,p_mode:'own',p_enabled:false})}>
      {setup} · {s==='bar'?bar:merch}
     </button>)}
    </>}
   </div>}
   {result&&station&&<RegisterCatalogEditor key={workplace} station={station} tiles={result.tiles} inventory={result.snapshot.stock}
    readOnly={!result.snapshot.canEdit} canArchive={result.snapshot.canArchive} locale={locale}
    gridOrder={(menu,order)=>mutate('upt_own_register_reorder',{...scope,p_station:station,p_menu:menu,p_order:order})}
    saveTile={async(tile,input,photo)=>mutate('upt_own_register_admin_save_tile',{...scope,p_station:station,p_tile:tile,
     p_inventory:input.inventoryItemId,p_menu:input.menu,p_label:input.name,p_description:input.description,
     p_color:input.color??null,p_price:input.station==='bar'?input.voucherPrice:input.priceCents,
     p_photo_jpeg:photo?await registerPhotoJpeg(photo):null})}
    archiveTile={tile=>mutate('upt_own_register_archive_tile',{...scope,p_station:station,p_tile:tile})}
    templateActions={{defaults:{},canApplyDefault:()=>result.snapshot.hasDefault&&!result.tiles.length,
     saveDefault:()=>mutate('upt_own_register_save_template',{...scope,p_station:station}),
     applyDefault:()=>mutate('upt_own_register_apply_template',{...scope,p_station:station})}}/>}
 </section>
}
