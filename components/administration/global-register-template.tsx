'use client'

import {useEffect,useRef,useState} from 'react'
import {createClient} from '@/lib/supabase/crew-client'
import {withRequestDeadline} from '../../lib/request-deadline'
import {normalizeCatalogDraft,type CatalogTile} from '../../lib/venue/register-catalog'
import {registerPhotoJpeg} from '../../lib/venue/register-photo'
import {readRegisterLayoutLibrary,readRegisterLayoutSummary,type RegisterLayoutSummary as LayoutSummary} from '../../lib/venue/register-library-read'
import {RegisterCatalogEditor} from './register-catalog-editor'

const messages={
 nl:{stations:['Drank','Merch'],intro:'Maak, bewerk en bewaar meerdere standaardindelingen zonder evenement of voorraad. Voorraden koppel je pas later. Een nieuwe standaard verandert geen bestaande evenementkassa.',choose:'Opgeslagen indeling',new:'Nieuwe indeling',name:'Naam van de indeling',defaultLabel:'Standaard',pick:'Instellen als standaard',save:'Indeling opslaan',saved:'Indeling opgeslagen.',selected:'Standaardindeling ingesteld.',loading:'Indelingen laden…',failed:'Kon de indeling niet laden.',error:'Kon de wijziging niet opslaan. Je ontwerp blijft behouden.',unconfirmed:'Opslag niet bevestigd. Controleer de opgeslagen versie voordat je opnieuw opslaat.',conflict:'Iemand anders heeft de indeling gewijzigd. Vernieuw om de laatste versie te laden.',reload:'Opnieuw laden',retry:'Indeling opnieuw laden',discard:'Je hebt wijzigingen die nog niet zijn opgeslagen. Wil je die weggooien?',dirty:'Niet-opgeslagen wijzigingen',finish:'Rond eerst de tegelbewerking af of annuleer ze.',review:'Een evenement koppelt alleen artikelen die eenduidig overeenkomen. Controleer twijfelgevallen zelf.',matched:'Passend standaardartikel',ambiguous:'Meerdere mogelijke artikelen',unmatched:'Nog te koppelen',size:'Te veel nieuwe foto’s voor één opslag. Bewaar de indeling en voeg de foto’s daarna in kleinere groepen toe.'},
 en:{stations:['Drinks','Merch'],intro:'Create, edit and save multiple layouts without an event or stock. Link stock later. A new default never changes existing event registers.',choose:'Saved layout',new:'New layout',name:'Layout name',defaultLabel:'Default',pick:'Set as default',save:'Save layout',saved:'Layout saved.',selected:'Default layout set.',loading:'Loading layouts…',failed:'Could not load the layout.',error:'Could not save the change. Your draft is retained.',unconfirmed:'Save not confirmed. Check the saved version before saving again.',conflict:'Someone else changed the layout. Reload to view the latest version.',reload:'Reload',retry:'Retry loading layout',discard:'There are unsaved changes. Discard them?',dirty:'Unsaved changes',finish:'Finish or cancel the current tile edit first.',review:'An event only links unambiguous product matches. Review uncertain matches yourself.',matched:'Matching standard item',ambiguous:'Multiple possible items',unmatched:'Still to link',size:'Too many new photos for one save. Save the layout and add the photos in smaller batches.'},
 fr:{stations:['Boissons','Merch'],intro:'Créez, modifiez et enregistrez plusieurs modèles sans événement ni stock. Le stock sera lié plus tard. Le nouveau modèle par défaut ne modifie aucune caisse existante.',choose:'Modèle enregistré',new:'Nouveau modèle',name:'Nom du modèle',defaultLabel:'Par défaut',pick:'Définir par défaut',save:'Enregistrer le modèle',saved:'Modèle enregistré.',selected:'Modèle par défaut défini.',loading:'Chargement des modèles…',failed:'Impossible de charger le modèle.',error:'Impossible d’enregistrer la modification. Votre brouillon est conservé.',unconfirmed:'Enregistrement non confirmé. Vérifiez la version enregistrée avant de réessayer.',conflict:'Une autre personne a modifié le modèle. Rechargez la dernière version.',reload:'Recharger',retry:'Réessayer de charger le modèle',discard:'Des modifications ne sont pas enregistrées. Les abandonner ?',dirty:'Modifications non enregistrées',finish:'Terminez ou annulez d’abord la modification de la tuile.',review:'Un événement ne lie que les produits correspondant sans ambiguïté. Vérifiez les cas incertains.',matched:'Article standard correspondant',ambiguous:'Plusieurs articles possibles',unmatched:'À lier',size:'Trop de nouvelles photos à enregistrer ensemble. Enregistrez le modèle et ajoutez les photos par petits groupes.'},
 de:{stations:['Getränke','Merch'],intro:'Erstelle und bearbeite mehrere Vorlagen ohne Veranstaltung oder Bestand. Bestand kannst du später verknüpfen. Ein neuer Standard ändert keine bestehende Veranstaltungskasse.',choose:'Gespeicherte Vorlage',new:'Neue Vorlage',name:'Name der Vorlage',defaultLabel:'Standard',pick:'Als Standard festlegen',save:'Vorlage speichern',saved:'Vorlage gespeichert.',selected:'Standardvorlage festgelegt.',loading:'Vorlagen werden geladen…',failed:'Vorlage konnte nicht geladen werden.',error:'Änderung konnte nicht gespeichert werden. Dein Entwurf bleibt erhalten.',unconfirmed:'Speichern nicht bestätigt. Prüfe die gespeicherte Version, bevor du erneut speicherst.',conflict:'Jemand hat die Vorlage geändert. Lade die aktuelle Version neu.',reload:'Neu laden',retry:'Vorlage erneut laden',discard:'Du hast ungespeicherte Änderungen. Möchtest du sie verwerfen?',dirty:'Ungespeicherte Änderungen',finish:'Beende zuerst die Kachelbearbeitung oder brich sie ab.',review:'Eine Veranstaltung verknüpft nur eindeutige Treffer. Prüfe unsichere Treffer selbst.',matched:'Passender Standardartikel',ambiguous:'Mehrere mögliche Artikel',unmatched:'Noch zu verknüpfen',size:'Zu viele neue Fotos für einen Speichervorgang. Speichere die Vorlage und füge Fotos in kleinen Gruppen hinzu.'},
} as const

type Locale=keyof typeof messages
type Station='bar'|'merch'
type MatchState='matched'|'pending'|'ambiguous'
type LayoutTile=CatalogTile&{stockName?:string;photo?:string;matchState?:MatchState}
type TileRow={id:string;name:string;stockName?:string|null;menu:string;description:string;color:string|null;price:number;hasPhoto:boolean;matchState?:MatchState}
type LayoutDraft={key:string;id:string|null;name:string;revision:number|null;isDefault:boolean;tiles:LayoutTile[];dirty:boolean}
type Library={station:Station;layouts:LayoutSummary[];draft:LayoutDraft}
type Status='failed'|'read'|'error'|'conflict'|'saved'|'selected'|'size'|'unconfirmed'
const layoutStatus={failed:"failed", read:"read", error:"error", size:"size", conflict:"conflict", saved:"saved", selected:"selected", unconfirmed:"unconfirmed"} as const

const layoutRpcs={
 list:'upt_register_layout_library_list',
 load:'upt_register_layout_library_load',
 photos:'upt_register_layout_library_photos',
 save:'upt_register_layout_library_save',
 pick:'upt_register_layout_library_pick_default',
} as const
function confirmedSave(value:unknown,expected:{p_layout:string|null;p_name:string;p_revision:number|null}):LayoutSummary|null{
 const summary=readRegisterLayoutSummary(value)
 if(!summary||(expected.p_layout!==null&&summary.id!==expected.p_layout)||
  summary.name!==expected.p_name||summary.revision!==(expected.p_revision??0)+1)return null
 return summary
}
const blank=():LayoutDraft=>({key:crypto.randomUUID(),id:null,name:'',revision:null,isDefault:false,tiles:[],dirty:false})

type RpcResponse={data:unknown;error:{code?:string}|null}
const layoutReadDeadline=7000
const layoutWriteDeadline=15000
const rejectedWrite=(code?:string)=>code==='22023'||code==='42501'
async function rpc(name:keyof typeof layoutRpcs,args:Record<string,unknown>,signal?:AbortSignal){
 const request=(createClient().rpc as unknown as (name:string,args:Record<string,unknown>)=>
  PromiseLike<RpcResponse>&{abortSignal:(signal:AbortSignal)=>PromiseLike<RpcResponse>})(layoutRpcs[name],args)
 return signal?request.abortSignal(signal):request
}

function write(name:'save'|'pick',args:Record<string,unknown>){
 return withRequestDeadline(layoutWriteDeadline,signal=>rpc(name,args,signal))
}

async function list(station:Station,parent?:AbortSignal):Promise<LayoutSummary[]>{
 const response=await withRequestDeadline(layoutReadDeadline,signal=>rpc('list',{p_station:station},signal),parent)
 const layouts=readRegisterLayoutLibrary(response.data)
 if(response.error||layouts===null)throw Error('layout library unavailable')
 return layouts
}

async function load(id:string,station:Station,parent?:AbortSignal):Promise<LayoutDraft>{
 const response=await withRequestDeadline(layoutReadDeadline,signal=>rpc('load',{p_layout:id},signal),parent)
 if(response.error||!response.data||typeof response.data!=='object')throw Error('template unavailable')
 const layout=response.data as LayoutSummary&{station:Station;tiles:TileRow[]}
 const summary=readRegisterLayoutSummary(layout)
 if(!summary||summary.id!==id||layout.station!==station||!Array.isArray(layout.tiles))throw Error('layout scope mismatch')
 const ids=layout.tiles.filter(row=>row.hasPhoto).map(row=>row.id)
 const pictures:Record<string,string>={}
 if(ids.length)await withRequestDeadline(2500,async signal=>{
  for(let offset=0;offset<ids.length;offset+=16){
   signal.throwIfAborted()
   const group=ids.slice(offset,offset+16)
   const photo=await rpc('photos',{p_layout:id,p_items:group},signal)
   signal.throwIfAborted()
   if(!photo.error&&photo.data&&typeof photo.data==='object'){
    for(const tile of group){
     const value=(photo.data as Record<string,unknown>)[tile]
     if(typeof value==='string'&&value.length<=87384&&/^[A-Za-z0-9+/]+={0,2}$/.test(value))pictures[tile]='data:image/jpeg;base64,'+value
    }
   }
  }
 },parent).catch(()=>{})
 parent?.throwIfAborted()
 const tiles=layout.tiles.map(row=>{
  const parsed=normalizeCatalogDraft({station,menu:row.menu,name:row.name,description:row.description,inventoryItemId:row.id,
   color:row.color??undefined,price:station==='bar'?String(row.price):(row.price/100).toFixed(2)})
  if(!parsed)throw Error('invalid saved tile') // Never silently remove a tile from a subsequent save.
  return {...parsed,id:row.id,stockName:row.stockName??undefined,imageSrc:pictures[row.id],matchState:row.matchState} as LayoutTile
 })
 return {key:crypto.randomUUID(),...summary,tiles,dirty:false}
}

export function GlobalRegisterTemplate({locale}:{locale:Locale}){
 const [station,setStation]=useState<Station>('bar')
 const [library,setLibrary]=useState<Library|null>(null)
 const [refresh,setRefresh]=useState(0)
 const [pending,setPending]=useState(false)
 const [editing,setEditing]=useState(false)
 const [status,setStatus]=useState<Status|null>(null)
 const busy=useRef(false)
 const failedChoice=useRef<string|null>(null)
 const copy=messages[locale]
 const current=library?.station===station?library:null
 const draft=current?.draft
 const mustReload=status==='conflict'||status==='unconfirmed'
 useEffect(()=>{
  const controller=new AbortController()
  void (async()=>{
   try{
    const layouts=await list(station,controller.signal)
    const chosen=layouts.find(x=>x.isDefault)??layouts[0]
    const initial=chosen?await load(chosen.id,station,controller.signal):blank()
    if(!controller.signal.aborted)setLibrary({station,layouts,draft:initial})
   }catch{if(!controller.signal.aborted)setStatus(layoutStatus.failed)}
  })()
  return ()=>controller.abort()
 },[station,refresh])
 useEffect(()=>{
  if(!draft?.dirty&&!editing)return
  const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true}
  window.addEventListener('beforeunload',warn)
  return ()=>window.removeEventListener('beforeunload',warn)
 },[draft?.dirty,editing])
 function canLeave(){return !busy.current&&(!(draft?.dirty||editing)||window.confirm(copy.discard))}
 function switchStation(next:Station){
  if(next===station||!canLeave())return
  setLibrary(null);setStatus(null);setEditing(false);setStation(next)
 }
 function reload(){
  if(!canLeave())return
  setLibrary(null);setStatus(null);setEditing(false);setRefresh(i=>i+1)
 }
 function update(key:string,change:(value:LayoutDraft)=>LayoutDraft){
  setLibrary(prev=>prev?.draft.key===key?{...prev,draft:change(prev.draft)}:prev)
 }
 function retryChoice(){if(failedChoice.current)void choose(failedChoice.current)}
 async function choose(id:string|null){
  if((id!==null&&draft?.id===id)||!current||mustReload||!canLeave())return
  busy.current=true;setPending(true);setStatus(null)
  failedChoice.current=null
  try{
   const next=id?await load(id,station):blank()
   setEditing(false);setLibrary({...current,draft:next})
  }catch{failedChoice.current=id;setStatus(layoutStatus.read)}
  finally{busy.current=false;setPending(false)}
 }
 async function save(){
  if(!current||!draft||busy.current||editing||mustReload||!draft.name.trim())return
  busy.current=true;setPending(true);setStatus(null)
  try{
   const payload={p_station:station,p_layout:draft.id,p_name:draft.name.trim(),p_revision:draft.revision,
    p_tiles:draft.tiles.map(tile=>({id:tile.id,name:tile.name,...(tile.stockName?{stockName:tile.stockName}:{}),menu:tile.menu,
     description:tile.description,color:tile.color??null,price:tile.station==='bar'?tile.voucherPrice:tile.priceCents,
     ...(tile.photo?{photo:tile.photo}:{})}))}
   if(new TextEncoder().encode(JSON.stringify(payload)).length>2*1024*1024){setStatus(layoutStatus.size);return}
   const response=await write('save',payload)
   if(response.error?.code==='40001'){setStatus(layoutStatus.conflict);return}
   if(response.error){setStatus(rejectedWrite(response.error.code)?layoutStatus.error:layoutStatus.unconfirmed);return}
   const saved=confirmedSave(response.data,payload)
   if(!saved||(!payload.p_layout&&current.layouts.some(x=>x.id===saved.id))){
    // An ambiguous acknowledgement is not proof of failure or success. Keep
    // the local draft and require a fresh read before permitting another write.
    setStatus(layoutStatus.unconfirmed)
    return
   }
   const layouts=current.layouts.filter(x=>x.id!==saved.id).map(x=>saved.isDefault?{...x,isDefault:false}:x)
   const fallback={...draft,...saved,dirty:false,tiles:draft.tiles.map(tile=>({...tile,photo:undefined}))}
   const verified=await load(saved.id,station).then(value=>{
    // The exact save receipt includes the new photos. Keep those previews if
    // their separate read is unavailable, but never mix in a newer revision.
    if(value.revision===saved.revision){
     const uploaded=new Map(draft.tiles.filter(tile=>tile.photo).map(tile=>[tile.id,tile.imageSrc]))
     value.tiles=value.tiles.map(tile=>tile.imageSrc||!uploaded.has(tile.id)?tile:{...tile,imageSrc:uploaded.get(tile.id)})
    }
    return {...value,key:draft.key}
   }).catch(()=>fallback)
   setLibrary({station,layouts:[...layouts,saved].sort((a,b)=>a.name.localeCompare(b.name,locale)),draft:verified})
   setStatus(layoutStatus.saved)
  }catch{setStatus(layoutStatus.unconfirmed)}
  finally{busy.current=false;setPending(false)}
 }
 async function pickDefault(){
  if(!draft?.id||!current||draft.dirty||editing||draft.isDefault||busy.current||mustReload)return
  busy.current=true;setPending(true);setStatus(null)
  try{
   const response=await write('pick',{p_station:station,p_layout:draft.id})
   if(response.error){setStatus(rejectedWrite(response.error.code)?layoutStatus.error:layoutStatus.unconfirmed);return}
   const layouts=await list(station)
   const matching=layouts.find(x=>x.id===draft.id)
   if(matching?.isDefault!==true){setStatus(layoutStatus.unconfirmed);return}
   // Setting the default does not replace the visible tiles. Never attach a
   // colleague's newer revision to this stale tile draft.
   if(matching.revision!==draft.revision||matching.name!==draft.name){setStatus(layoutStatus.conflict);return}
   setLibrary({station,layouts,draft:{...draft,isDefault:true}})
   setStatus(layoutStatus.selected)
  }catch{setStatus(layoutStatus.unconfirmed)}
  finally{busy.current=false;setPending(false)}
 }

 return <section className="space-y-3" data-global-register-template>
  <p>{copy.intro}</p><p className="text-sm text-muted-foreground">{copy.review}</p>
  <div className="flex flex-wrap gap-2">
   {(['bar','merch'] as const).map((id,i)=><button type="button" key={id} disabled={pending} aria-pressed={station===id}
    className="rounded border px-3 py-2 aria-pressed:border-violet-500 aria-pressed:font-bold" onClick={()=>switchStation(id)}>{copy.stations[i]}</button>)}
  </div>
  {status&&<div role={['saved','selected'].includes(status)?'status':'alert'}>{status==='read'?copy.failed:copy[status]} {status==='read'&&<button disabled={pending} type="button" className="underline" onClick={retryChoice}>{copy.retry}</button>} {['failed','conflict','unconfirmed'].includes(status)&&
   <button disabled={pending} type="button" className="underline" onClick={reload}>{copy.reload}</button>}</div>}
  {!draft&&status!=='failed'&&<p role="status">{copy.loading}</p>}
  {draft&&current&&<>
   <div className="flex flex-wrap items-end gap-3">
    <label className="grid gap-1">{copy.choose}<select aria-label={copy.choose} value={draft.id??''} disabled={pending||mustReload} className="rounded border bg-background p-2"
     onChange={event=>void choose(event.currentTarget.value||null)}>
     <option value="">{copy.new}</option>
     {current.layouts.map(layout=><option key={layout.id} value={layout.id}>{layout.name}{layout.isDefault?' · '+copy.defaultLabel:''}</option>)}
    </select></label>
    <button type="button" className="rounded border px-3 py-2" disabled={pending||mustReload} onClick={()=>void choose(null)}>{copy.new}</button>
    <label className="grid gap-1">{copy.name}<input value={draft.name} maxLength={80} disabled={pending} className="rounded border bg-background p-2"
     onChange={event=>{const name=event.currentTarget.value;update(draft.key,d=>({...d,name,dirty:true}));if(!mustReload)setStatus(null)}}/></label>
    {draft.id&&<button type="button" className="rounded border px-3 py-2" disabled={pending||editing||draft.dirty||draft.isDefault||mustReload}
     onClick={()=>void pickDefault()}>{draft.isDefault?copy.defaultLabel:copy.pick}</button>}
   </div>
   <div className="flex flex-wrap items-center gap-2">
    <button type="button" className="rounded border border-violet-500 px-3 py-2 font-semibold" onClick={()=>void save()}
     disabled={pending||editing||!draft.name.trim()||(!draft.dirty&&draft.id!==null)||mustReload}>{copy.save}</button>
    {draft.dirty&&<span>{copy.dirty}</span>}
    {editing&&<span>{copy.finish}</span>}
   </div>
   {draft.tiles.some(tile=>tile.matchState)&&<p className="text-sm text-muted-foreground">
    {copy.matched}: {draft.tiles.filter(tile=>tile.matchState==='matched').length} · {copy.ambiguous}: {draft.tiles.filter(tile=>tile.matchState==='ambiguous').length} · {copy.unmatched}: {draft.tiles.filter(tile=>tile.matchState!=='matched'&&tile.matchState!=='ambiguous').length}
   </p>}
   <RegisterCatalogEditor key={draft.key} station={station} locale={locale} tiles={draft.tiles} inventory={[]} stockIndependent readOnly={pending}
    onDraftChange={setEditing} stockLookupName={id=>draft.tiles.find(tile=>tile.id===id)?.stockName}
    gridOrder={async(menu,ids)=>{
     const rows=draft.tiles.filter(tile=>tile.menu===menu)
     const selected=ids.map(id=>rows.find(tile=>tile.id===id))
     if(ids.length!==rows.length||new Set(ids).size!==ids.length||selected.some(tile=>!tile))return false
     let index=0
     update(draft.key,d=>({...d,dirty:true,tiles:d.tiles.map(tile=>tile.menu===menu?selected[index++]!:tile)}))
     if(!mustReload)setStatus(null)
     return true
    }}
    archiveTile={async id=>{
     update(draft.key,d=>({...d,dirty:true,tiles:d.tiles.filter(tile=>tile.id!==id)}))
     if(!mustReload)setStatus(null)
     return true
    }}
    saveTile={async(id,input,file,stockName)=>{
     const photo=file?await registerPhotoJpeg(file):undefined
     if(!id&&draft.tiles.length>=150)return false
     const tileId=id??crypto.randomUUID(),old=draft.tiles.find(tile=>tile.id===tileId)
     const tile:LayoutTile={...input,inventoryItemId:tileId,id:tileId,stockName:stockName||undefined,photo:photo??old?.photo,
      matchState:old?.name===input.name&&old.stockName===(stockName||undefined)?old.matchState:undefined,
      imageSrc:photo?'data:image/jpeg;base64,'+photo:old?.imageSrc}
     update(draft.key,d=>({...d,dirty:true,tiles:id?d.tiles.map(t=>t.id===id?tile:t):[...d.tiles,tile]}))
     if(!mustReload)setStatus(null)
     return true
    }}/>
  </>}
 </section>
}
