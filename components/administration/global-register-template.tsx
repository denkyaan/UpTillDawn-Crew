'use client'

import Link from 'next/link'
import {useEffect,useRef,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {normalizeCatalogDraft,type CatalogStock,type CatalogTile} from '../../lib/venue/register-catalog'
import {registerPhotoJpeg} from '../../lib/venue/register-photo'
import {RegisterCatalogEditor} from './register-catalog-editor'

const messages={
 nl:{stations:['Drank','Merch'],loading:'Standaardindeling laden…',failed:'Kon de standaardindeling niet laden.',reload:'Opnieuw laden',conflict:'Iemand anders heeft de indeling gewijzigd. Laad de laatste versie opnieuw.',intro:'Maak je standaardtegels klaar zonder evenement. De tegels gebruiken producten uit de standaardinventaris; bij een evenement pas je de indeling toe op een lege kassa met de gekoppelde voorraad. Bestaande kassa’s wijzigen niet.',catalog:'Standaardinventaris openen',limited:'De lijst toont maximaal 1.000 actieve artikelen.'},
 en:{stations:['Drinks','Merch'],loading:'Loading default layout…',failed:'Could not load the default layout.',reload:'Reload',conflict:'Someone else changed the layout. Reload the latest version.',intro:'Prepare your default tiles without an event. Tiles use items from the standard inventory. Apply the layout to an empty event register with matching stock. Existing registers are not changed.',catalog:'Open standard inventory',limited:'The list shows up to 1,000 active items.'},
 fr:{stations:['Boissons','Merch'],loading:'Chargement du modèle…',failed:'Impossible de charger le modèle.',reload:'Recharger',conflict:'Une autre personne a modifié le modèle. Rechargez la dernière version.',intro:'Préparez vos tuiles sans événement. Elles utilisent le catalogue de stock standard. Vous pouvez appliquer le modèle à une caisse vide dont le stock correspond. Les caisses existantes ne changent pas.',catalog:'Ouvrir le stock standard',limited:'La liste affiche au maximum 1 000 articles actifs.'},
 de:{stations:['Getränke','Merch'],loading:'Standardlayout wird geladen…',failed:'Standardlayout konnte nicht geladen werden.',reload:'Neu laden',conflict:'Jemand hat das Layout geändert. Lade die aktuelle Version neu.',intro:'Bereite deine Standardkacheln ohne Veranstaltung vor. Sie verwenden Artikel aus dem Standardbestand. Übernimm das Layout in eine leere Veranstaltungskasse mit passendem Bestand. Bestehende Kassen bleiben unverändert.',catalog:'Standardbestand öffnen',limited:'Die Liste zeigt bis zu 1.000 aktive Artikel.'},
} as const

type Locale=keyof typeof messages
type Station='bar'|'merch'
type Row={catalogItemId:string;menu:string;label:string;description:string;color:string|null;price:number;hasPhoto:boolean}
type Result={revision:string|null;stock:CatalogStock[];tiles:CatalogTile[];canArchive:boolean;stockLimited:boolean}

async function rpc(name:'upt_own_register_template_snapshot'|'upt_own_register_template_photos'|'upt_own_register_template_edit',args:Record<string,unknown>){
 return (createClient().rpc as unknown as (name:string,args:Record<string,unknown>)=>PromiseLike<{data:unknown;error:{code?:string}|null}>)(name,args)
}

async function load(station:Station):Promise<Result>{
 const response=await rpc('upt_own_register_template_snapshot',{p_station:station})
 if(response.error||!response.data||typeof response.data!=='object')throw Error('template unavailable')
 const {revision,stock,tiles:rows,canArchive,stockLimited}=response.data as Omit<Result,'tiles'>&{tiles:Row[]}
 const ids=rows.filter(row=>row.hasPhoto).map(row=>row.catalogItemId)
 const pictures:Record<string,string>={}
 for(let offset=0;offset<ids.length;offset+=16){
  const photo=await rpc('upt_own_register_template_photos',{p_station:station,p_items:ids.slice(offset,offset+16)})
  if(!photo.error&&photo.data&&typeof photo.data==='object'){
   for(const [id,value] of Object.entries(photo.data)){
    if(typeof value==='string'&&value.length<=87384&&/^[A-Za-z0-9+/]+={0,2}$/.test(value))pictures[id]='data:image/jpeg;base64,'+value
   }
  }
 }
 const tiles=rows.flatMap(row=>{
  const parsed=normalizeCatalogDraft({station,menu:row.menu,name:row.label,description:row.description,inventoryItemId:row.catalogItemId,
   color:row.color??undefined,price:station==='bar'?String(row.price):(row.price/100).toFixed(2)})
  return parsed?[{...parsed,id:row.catalogItemId,imageSrc:pictures[row.catalogItemId]}]:[]
 })
 return {revision,stock,tiles,canArchive,stockLimited}
}

export function GlobalRegisterTemplate({locale}:{locale:Locale}){
 const [station,setStation]=useState<Station>('bar')
 const [state,setState]=useState<{station:Station;result?:Result;error?:'failed'|'conflict'}|null>(null)
 const [refresh,setRefresh]=useState(0)
 const [pending,setPending]=useState(false)
 const busy=useRef(false)
 const copy=messages[locale]
 const current=state?.station===station?state:undefined
 const result=current?.result
 useEffect(()=>{
  let active=true
  void load(station).then(result=>{if(active)setState({station,result})})
   .catch(()=>{if(active)setState({station,error:'failed'})})
  return ()=>{active=false}
 },[station,refresh])
 function reload(){
  setState(null);setRefresh(i=>i+1)
 }
 async function mutate(action:'save'|'remove'|'reorder',change:()=>unknown|Promise<unknown>){
  if(busy.current||!result||current?.error)return false
  busy.current=true;setPending(true)
  try{
   const response=await rpc('upt_own_register_template_edit',{p_station:station,p_revision:result.revision,p_action:action,p_change:await change()})
   if(response.error?.code==='40001'){setState({station,result,error:'conflict'});return false}
   if(response.error)return false
   try{setState({station,result:await load(station)})}
   catch{setState({station,error:'failed'})}
   return true
  }catch{return false}
  finally{busy.current=false;setPending(false)}
 }

 return <section className="space-y-3" data-global-register-template>
  <p>{copy.intro}</p>
  <Link prefetch={false} className="inline-flex underline" href="/portals/administration/modules/inventory?scope=standard">{copy.catalog}</Link>
  <div className="flex flex-wrap gap-2">
   {(['bar','merch'] as const).map((id,i)=><button type="button" key={id} disabled={pending} aria-pressed={station===id}
    className="rounded border px-3 py-2 aria-pressed:border-violet-500 aria-pressed:font-bold" onClick={()=>setStation(id)}>{copy.stations[i]}</button>)}
  </div>
  {current?.error?<div role="alert">{copy[current.error]} <button disabled={pending} type="button" className="underline" onClick={reload}>{copy.reload}</button></div>:
   !result&&<p role="status">{copy.loading}</p>}
  {result?.stockLimited&&<p role="status">{copy.limited}</p>}
  {result&&<RegisterCatalogEditor canArchive={result.canArchive} key={station} station={station} locale={locale} tiles={result.tiles} inventory={result.stock} readOnly={Boolean(current?.error)}
   gridOrder={(menu,ids)=>mutate('reorder',()=>({menu,ids}))}
   archiveTile={id=>mutate('remove',()=>({id}))}
   saveTile={(id,input,photo)=>mutate('save',async()=>({id,catalogItemId:input.inventoryItemId,menu:input.menu,label:input.name,description:input.description,
    color:input.color??null,price:input.station==='bar'?input.voucherPrice:input.priceCents,photo:photo?await registerPhotoJpeg(photo):null}))}/>}
 </section>
}
