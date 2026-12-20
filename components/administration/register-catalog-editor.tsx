'use client'

import {useEffect,useRef,useState} from 'react'
import {PaperBarRegister,MerchTileRegister} from '../crew/paper-bar-register'
import {RegisterCatalogGrid} from './register-catalog-grid'
import {registerPhotoPreview} from '../../lib/venue/register-photo'
import {barMenus} from '../../lib/venue/paper-register'
import {merchLabels,merchMenus} from '../../lib/venue/register-menu'
import {acceptCatalogPhoto,isCatalogPhoto,normalizeCatalogDraft,makeRegisterTemplate,matchRegisterTemplate,shiftCatalogTile,type CatalogTile,type CatalogTileInput,type CatalogDraft,type CatalogStock,type RegisterTemplateLine} from '../../lib/venue/register-catalog'

const labels={
 nl:['Kassategels','Tegel toevoegen','Bewerken','Uit de kassa halen','Naam','Tekst','Categorie','Voorraadartikel','Prijs (bonnetjes)','Prijs (€)','Foto uploaden','Opslaan','Annuleren','Verwijderen uit de kassa bevestigen','Dit kon niet worden opgeslagen. Controleer de invoer.'],
 en:['Register tiles','Add tile','Edit','Remove from register','Name','Description','Category','Stock item','Price (vouchers)','Price (€)','Upload photo','Save','Cancel','Confirm removal from register','Could not save. Check the information entered.'],
 fr:['Tuiles de caisse','Ajouter une tuile','Modifier','Retirer de la caisse','Nom','Description','Catégorie','Article en stock','Prix (tickets)','Prix (€)','Importer une photo','Enregistrer','Annuler','Confirmer le retrait de la caisse','Enregistrement impossible. Vérifiez la saisie.'],
 de:['Kassenkacheln','Kachel hinzufügen','Bearbeiten','Aus Kasse entfernen','Name','Beschreibung','Kategorie','Lagerartikel','Preis (Bons)','Preis (€)','Foto hochladen','Speichern','Abbrechen','Entfernen aus der Kasse bestätigen','Speichern fehlgeschlagen. Eingaben prüfen.'],
} as const
const templates={
 nl:['Opslaan als standaardtemplate','Standaardtemplate toepassen','Maak eerst de juiste voorraadartikelen aan. Templates overschrijven geen bestaande tegels.'],
 en:['Save as default template','Apply default template','Set up the stock items first. Templates do not overwrite existing tiles.'],
 fr:['Enregistrer comme modèle par défaut','Appliquer le modèle par défaut','Configurez d’abord les articles en stock. Les tuiles existantes ne sont pas remplacées.'],
 de:['Als Standardvorlage speichern','Standardvorlage anwenden','Zuerst die Lagerartikel einrichten. Bestehende Kacheln werden nicht überschrieben.'],
} as const
const controls={
 nl:['Tegelkleur','Een plaats omhoog','Een plaats omlaag','Kassapreview','Drank','Merch','Deze preview boekt niets.','Foto kan niet worden geopend. Kies een JPG, PNG of WebP tot 5 MB.','Geen vrije voorraadartikelen voor deze kassa. Voeg eerst voorraad toe of bewerk een bestaande tegel.'],
 en:['Tile colour','Move up one place','Move down one place','Register preview','Drinks','Merch','This preview does not record any sales.','Could not open photo. Choose a JPG, PNG or WebP up to 5 MB.','No unused stock items for this register. Add stock or edit an existing tile first.'],
 fr:['Couleur de la tuile','Monter d’une place','Descendre d’une place','Aperçu de la caisse','Boissons','Merch','Cet aperçu n’enregistre aucune vente.','Photo illisible. Choisissez un JPG, PNG ou WebP de 5 Mo maximum.','Aucun article libre pour cette caisse. Ajoutez du stock ou modifiez une tuile existante.'],
 de:['Kachelfarbe','Eine Stelle nach oben','Eine Stelle nach unten','Kassenvorschau','Getränke','Merch','Diese Vorschau verbucht keine Verkäufe.','Foto konnte nicht geöffnet werden. Wähle JPG, PNG oder WebP bis 5 MB.','Keine freien Lagerartikel für diese Kasse. Zuerst Bestand anlegen oder eine Kachel bearbeiten.'],
} as const
const previewNoSale=async()=>false
type TemplateActions={
 canApplyDefault?:(station:'bar'|'merch')=>boolean
 defaults:Readonly<Partial<Record<'bar'|'merch',readonly RegisterTemplateLine[]>>>
 saveDefault:(station:'bar'|'merch')=>Promise<boolean>
 applyDefault:(station:'bar'|'merch')=>Promise<boolean>
}
const independentStockLabels={
 nl:'Voorraadnaam voor later (optioneel)',en:'Stock name for later (optional)',
 fr:'Nom du produit pour le stock (facultatif)',de:'Lagerartikelname für später (optional)',
} as const
const draftSaveLabels={nl:'Tegel klaarzetten',en:'Keep tile in draft',fr:'Garder la tuile en brouillon',de:'Kachel im Entwurf behalten'} as const
type Draft={tileId:string|null;fields:CatalogDraft;stockName?:string}
const initial=(station:CatalogDraft['station']):Draft=>({tileId:null,fields:{station,menu:station==='bar'?'softs':'t-shirts',name:'',description:'',inventoryItemId:'',price:''}})
function openTile(tile:CatalogTile):Draft{
 const {station,menu,name,description,inventoryItemId}=tile
 return {tileId:tile.id,fields:{station,menu,name,description,inventoryItemId,color:tile.color,price:tile.station==='bar'?String(tile.voucherPrice):(tile.priceCents/100).toFixed(2)}}
}

/** Editor surface only. Authorized integration must upload through the approved
 * media pipeline and archive tiles without deleting stock or booking history. */
function useCatalogueWrite(){
 const saveInFlight=useRef(false)
 const mounted=useRef(false)
 useEffect(()=>{
  mounted.current=true
  return()=>{mounted.current=false}
 },[])
 const [pending,setPending]=useState(false)
 const [failed,setFailed]=useState(false)
 async function execute(action:()=>Promise<boolean>,onSaved?:()=>void){
  if(saveInFlight.current||!mounted.current)return
  saveInFlight.current=true
  setPending(true);setFailed(false)
  try{
   const saved=await action()
   if(!mounted.current)return
   if(saved)onSaved?.()
   else setFailed(true)
  }catch{if(mounted.current)setFailed(true)}
  finally{
   saveInFlight.current=false
   if(mounted.current)setPending(false)
  }
 }
 return {pending,failed,setFailed,execute}
}

export function RegisterCatalogEditor({locale,tiles,inventory,saveTile,archiveTile,templateActions,reorderTiles,station,readOnly=false,canArchive=true,gridOrder,stockIndependent=false,stockLookupName,onDraftChange}:{
 locale:keyof typeof labels
 tiles:readonly CatalogTile[]
 inventory:readonly CatalogStock[]
 gridOrder?:(menu:string,order:string[])=>Promise<boolean>
 stockIndependent?:boolean
 stockLookupName?:(id:string)=>string|undefined
 onDraftChange?:(editing:boolean)=>void
 station?:CatalogDraft['station']
 readOnly?:boolean
 canArchive?:boolean
 templateActions?:TemplateActions
 reorderTiles?:(tileId:string,direction:-1|1)=>Promise<boolean>
 saveTile:(tileId:string|null,input:CatalogTileInput,photo:File|null,stockName?:string)=>Promise<boolean>
 archiveTile:(tileId:string)=>Promise<boolean>
}){
 const [draft,setDraft]=useState<Draft|null>(null)
 const [remove,setRemove]=useState<string|null>(null)
 const [photo,setPhoto]=useState<File|null>(null)
 const [photoState,setPhotoState]=useState<{file:File;src:string}|null>(null)
 const [preview,setPreview]=useState<'bar'|'merch'|null>(null)
 const editor=useRef<HTMLFormElement>(null)
 const photoPicker=useRef<HTMLInputElement>(null)
 useEffect(()=>{if(draft?.fields.station)editor.current?.scrollIntoView({block:'nearest'})},[draft?.tileId,draft?.fields.station])
 useEffect(()=>{
  if(!photo)return
  const controller=new AbortController()
  void registerPhotoPreview(photo,undefined,undefined,controller.signal)
   .then(src=>{if(!controller.signal.aborted)setPhotoState({file:photo,src})})
   .catch(()=>{if(!controller.signal.aborted){
    if(photoPicker.current?.files?.[0]===photo)photoPicker.current.value=''
    setPhotoState({file:photo,src:''})
   }})
  return()=>controller.abort()
 },[photo])
 const [title,add,edit,deleteLabel,name,text,category,stock,voucherPrice,cents,upload,save,cancel,confirm,error]=labels[locale]
 const [colorLabel,up,down,previewLabel,barPreview,merchPreview,previewNote,photoError,noStock]=controls[locale]
 const photoOf=(id:string)=>tiles.find(tile=>tile.id===id)?.imageSrc
 const previewPhoto=photo&&photoState?.file===photo?photoState.src:undefined
 const photoReady=!photo||Boolean(previewPhoto)
 const availableStock=(station:CatalogDraft['station'],tileId:string|null)=>
  inventory.filter(item=>!tiles.some(tile=>tile.id!==tileId&&tile.station===station&&tile.inventoryItemId===item.id))
 const {pending,failed,setFailed,execute:runWrite}=useCatalogueWrite()
 function reset(next:Draft|null){
  setDraft(next);setRemove(null);setPhoto(null);setPhotoState(null);setFailed(false);onDraftChange?.(Boolean(next))
 }
 const execute=(action:()=>Promise<boolean>,close=true)=>runWrite(action,close?()=>reset(null):undefined)
 const stationTitle=(station:CatalogDraft['station'])=>station==='bar'?barPreview:merchPreview
 const menus=draft?.fields.station==='bar'?barMenus:merchMenus
 const menuNames=draft?.fields.station==='bar'?['Softs','Strongs','Food']:merchLabels[locale]
 function change(key:keyof Omit<CatalogDraft,'station'>,value:string){
  setDraft(current=>current?{...current,fields:{...current.fields,[key]:value}}:null)
 }
 const draftPreview=draft?.fields.station===preview?normalizeCatalogDraft({
  ...draft.fields,name:draft.fields.name||name,inventoryItemId:draft.fields.inventoryItemId||'preview-stock',
  price:draft.fields.price||'1',
 }):null
 const pendingTile:CatalogTile|null=draftPreview&&draft?{
  ...draftPreview,id:draft.tileId??'unsaved-preview',imageSrc:previewPhoto||(draft.tileId?photoOf(draft.tileId):undefined),
 }:null
 const stations=station?[station]:['bar','merch'] as const
 const canAdd=(s:CatalogDraft['station'])=>stockIndependent?tiles.length<150:availableStock(s,null).length>0
 const editTile=(tile:CatalogTile)=>reset({...openTile(tile),stockName:stockIndependent?stockLookupName?.(tile.id):undefined})
 const previewTiles=pendingTile?(draft?.tileId?tiles.map(tile=>tile.id===pendingTile.id?pendingTile:tile):[...tiles,pendingTile]):tiles
 const draftStock=draft?availableStock(draft.fields.station,draft.tileId):[]
 return <section className="space-y-4 rounded-2xl border p-4">
  <h2 className="text-xl font-bold">{title}</h2>
  {station&&gridOrder&&<RegisterCatalogGrid station={station} tiles={tiles} locale={locale}
   canAdd={canAdd(station)} readOnly={readOnly} busy={pending}
   add={menu=>{const next=initial(station);reset({...next,fields:{...next.fields,menu}})}} edit={editTile}
   reorder={(menu,order)=>gridOrder(menu,order)}/>}
  {failed&&<p role="alert">{error}</p>}
  {stations.map(station=>{
   const showStockHint=!readOnly&&!stockIndependent&&!availableStock(station,null).length
   if(gridOrder&&!showStockHint&&(readOnly||!templateActions))return null
   return <section key={station} className="space-y-2">
   {!gridOrder&&<h3 className="font-semibold">{stationTitle(station)}</h3>}
   {!gridOrder&&!readOnly&&<button type="button" className="rounded border px-3 py-2" disabled={pending||!canAdd(station)} onClick={()=>reset(initial(station))}>{add}</button>}
   {showStockHint&&<p className="text-sm text-muted-foreground">{noStock}</p>}
   {!readOnly&&templateActions&&<div className="flex flex-wrap gap-2">
    <button type="button" className="rounded border px-3 py-2" disabled={pending||!makeRegisterTemplate(station,tiles,inventory)}
     onClick={()=>void execute(()=>templateActions.saveDefault(station))}>{templates[locale][0]}</button>
    <button type="button" className="rounded border px-3 py-2"
     disabled={pending||!(templateActions.canApplyDefault?.(station)??matchRegisterTemplate(station,templateActions.defaults[station]??[],tiles,inventory))}
     onClick={()=>void execute(()=>templateActions.applyDefault(station))}>{templates[locale][1]}</button>
    <p className="basis-full text-sm text-muted-foreground">{templates[locale][2]}</p>
   </div>}
   {!gridOrder&&<ul>{tiles.filter(tile=>tile.station===station).map(tile=><li key={tile.id} className="flex flex-wrap items-center gap-2 py-2">
    <strong>{tile.name}</strong>
    {!readOnly&&reorderTiles&&([-1,1] as const).map(direction=><button type="button" key={direction}
     aria-label={[(direction<0?up:down),tile.name].join(', ')} className="rounded border px-3 py-2"
     disabled={pending||!shiftCatalogTile(tiles,tile.id,direction)}
     onClick={()=>void execute(()=>reorderTiles(tile.id,direction),false)}>{direction<0?'↑':'↓'}</button>)}
    {!readOnly&&<button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>editTile(tile)}>{edit}</button>}
    {!readOnly&&canArchive&&<button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>{reset(null);setRemove(tile.id)}}>{deleteLabel}</button>}
   </li>)}</ul>}
  </section>})}
  {remove&&<div className="flex flex-wrap gap-2" role="group" aria-label={confirm}>
   <p>{tiles.find(tile=>tile.id===remove)?.name}</p>
   <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>void execute(()=>archiveTile(remove))}>{confirm}</button>
   <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>reset(null)}>{cancel}</button>
  </div>}
  {draft&&<form ref={editor} onSubmit={event=>{
   event.preventDefault()
   const input=normalizeCatalogDraft(stockIndependent?{...draft.fields,inventoryItemId:draft.tileId??'unlinked-template-tile'}:draft.fields)
   if(!input||(!stockIndependent&&!draftStock.some(item=>item.id===input.inventoryItemId))||!photoReady){setFailed(true);return}
   void execute(()=>saveTile(draft.tileId,input,photo,stockIndependent?draft.stockName?.trim():undefined))
  }}>
   <fieldset disabled={pending} className="grid gap-3">
    <legend>{stationTitle(draft.fields.station)}</legend>
    <label>{name}<input required maxLength={80} value={draft.fields.name} onChange={event=>change('name',event.currentTarget.value)}/></label>
    <label>{text}<textarea maxLength={200} value={draft.fields.description} onChange={event=>change('description',event.currentTarget.value)}/></label>
    <label>{category}<select aria-label={category} required value={draft.fields.menu} onChange={event=>change('menu',event.currentTarget.value)}>
     {menus.map((menu,index)=><option key={menu} value={menu}>{menuNames[index]}</option>)}
    </select></label>
    {stockIndependent?<label>{independentStockLabels[locale]}<input maxLength={120} value={draft.stockName??''}
      onChange={event=>{const stockName=event.currentTarget.value;setDraft(current=>current?{...current,stockName}:null)}}/></label>:
    <label>{stock}<select aria-label={stock} required value={draft.fields.inventoryItemId} onChange={event=>change('inventoryItemId',event.currentTarget.value)}>
     <option value="">{stock}</option>{draftStock.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
    <label>{draft.fields.station==='bar'?voucherPrice:cents}<input required inputMode={draft.fields.station==='bar'?'numeric':'decimal'} value={draft.fields.price} onChange={event=>change('price',event.currentTarget.value)}/></label>
    <label className="flex items-center gap-2">{colorLabel}<input type="color" value={draft.fields.color??'#727e94'} onChange={event=>change('color',event.currentTarget.value)}/></label>
    {(previewPhoto||(draft.tileId&&photoOf(draft.tileId)))&&
     // eslint-disable-next-line @next/next/no-img-element -- Local photo preview or authorized short-lived URL.
     <img className="size-20 rounded object-cover" alt="" src={previewPhoto||(draft.tileId?photoOf(draft.tileId):undefined)}/>}
    <label>{upload}<input ref={photoPicker} className="block w-full min-w-0" key={draft.tileId??draft.fields.station}
     type="file" accept={acceptCatalogPhoto} onChange={event=>{
      const selected=event.currentTarget.files?.[0]??null
      setPhoto(selected)
      setPhotoState(selected&&!isCatalogPhoto(selected)?{file:selected,src:''}:null)
     }}/></label>
    {photo&&photoState?.file===photo&&!photoState.src&&<p role="alert">{photoError}</p>}
    <div className="flex flex-wrap gap-2">
     {gridOrder&&canArchive&&draft.tileId&&<button type="button" className="rounded border px-3 py-2" onClick={()=>{const id=draft.tileId;reset(null);setRemove(id)}}>{deleteLabel}</button>}
     <button type="submit" className="rounded border px-3 py-2" disabled={!photoReady}>{stockIndependent?draftSaveLabels[locale]:save}</button>
     <button type="button" className="rounded border px-3 py-2" onClick={()=>reset(null)}>{cancel}</button>
    </div>
   </fieldset>
  </form>}
  {!gridOrder&&<section className="space-y-2 border-t pt-4">
   <h3 className="font-semibold">{previewLabel}</h3>
   <div className="flex gap-2">
    {stations.map(station=><button type="button" key={station} aria-pressed={preview===station}
     className="rounded border px-3 py-2" onClick={()=>setPreview(preview===station?null:station)}>
     {[previewLabel,station==='bar'?barPreview:merchPreview].join(' · ')}
    </button>)}
   </div>
   {preview&&<div aria-label={previewLabel} className="[--register-shell-offset:12rem]">
    <p className="pb-2 text-sm text-muted-foreground">{previewNote}</p>
    {preview==='bar'?<PaperBarRegister preview locale={locale} recordOrder={previewNoSale} products={
     previewTiles.flatMap(tile=>tile.station==='bar'?[{...tile,vouchers:tile.voucherPrice,available:10}]:[])
    }/>:<MerchTileRegister preview locale={locale} recordOrder={previewNoSale} products={
     previewTiles.flatMap(tile=>tile.station==='merch'?[{...tile,available:10}]:[])
    }/>}
   </div>}
  </section>}
 </section>
}
