'use client'

import {useEffect,useRef,useState} from 'react'
import {PaperBarRegister,MerchTileRegister} from '../crew/paper-bar-register'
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
 defaults:Readonly<Partial<Record<'bar'|'merch',readonly RegisterTemplateLine[]>>>
 saveDefault:(station:'bar'|'merch')=>Promise<boolean>
 applyDefault:(station:'bar'|'merch')=>Promise<boolean>
}
type Draft={tileId:string|null;fields:CatalogDraft}
const initial=(station:CatalogDraft['station']):Draft=>({tileId:null,fields:{station,menu:station==='bar'?'softs':'t-shirts',name:'',description:'',inventoryItemId:'',price:''}})
function openTile(tile:CatalogTile):Draft{
 const {station,menu,name,description,inventoryItemId}=tile
 return {tileId:tile.id,fields:{station,menu,name,description,inventoryItemId,color:tile.color,price:tile.station==='bar'?String(tile.voucherPrice):(tile.priceCents/100).toFixed(2)}}
}

/** Editor surface only. Authorized integration must upload through the approved
 * media pipeline and archive tiles without deleting stock or booking history. */
export function RegisterCatalogEditor({locale,tiles,inventory,saveTile,archiveTile,templateActions,reorderTiles}:{
 locale:keyof typeof labels
 tiles:readonly CatalogTile[]
 inventory:readonly CatalogStock[]
 templateActions?:TemplateActions
 reorderTiles?:(tileId:string,direction:-1|1)=>Promise<boolean>
 saveTile:(tileId:string|null,input:CatalogTileInput,photo:File|null)=>Promise<boolean>
 archiveTile:(tileId:string)=>Promise<boolean>
}){
 const [draft,setDraft]=useState<Draft|null>(null)
 const [remove,setRemove]=useState<string|null>(null)
 const [photo,setPhoto]=useState<File|null>(null)
 const [photoState,setPhotoState]=useState<{file:File;src:string}|null>(null)
 const [preview,setPreview]=useState<'bar'|'merch'|null>(null)
 const editor=useRef<HTMLFormElement>(null)
 useEffect(()=>{if(draft?.fields.station)editor.current?.scrollIntoView({block:'nearest'})},[draft?.tileId,draft?.fields.station])
 useEffect(()=>{
  if(!photo)return
  let active=true
  void registerPhotoPreview(photo).then(src=>{if(active)setPhotoState({file:photo,src})})
   .catch(()=>{if(active)setPhotoState({file:photo,src:''})})
  return()=>{active=false}
 },[photo])
 const [pending,setPending]=useState(false)
 const [failed,setFailed]=useState(false)
 const busy=useRef(false)
 const [title,add,edit,deleteLabel,name,text,category,stock,voucherPrice,cents,upload,save,cancel,confirm,error]=labels[locale]
 const [colorLabel,up,down,previewLabel,barPreview,merchPreview,previewNote,photoError,noStock]=controls[locale]
 const photoOf=(id:string)=>tiles.find(tile=>tile.id===id)?.imageSrc
 const previewPhoto=photo&&photoState?.file===photo?photoState.src:undefined
 const photoReady=!photo||Boolean(previewPhoto)
 const availableStock=(station:CatalogDraft['station'],tileId:string|null)=>
  inventory.filter(item=>!tiles.some(tile=>tile.id!==tileId&&tile.station===station&&tile.inventoryItemId===item.id))
 function reset(next:Draft|null){
  setDraft(next);setRemove(null);setPhoto(null);setPhotoState(null);setFailed(false)
 }
 async function execute(action:()=>Promise<boolean>,close=true){
  if(busy.current)return
  busy.current=true;setPending(true);setFailed(false)
  try{if(await action()){if(close)reset(null)}else setFailed(true)}
  catch{setFailed(true)}
  finally{busy.current=false;setPending(false)}
 }
 const stationTitle=(station:CatalogDraft['station'])=>station==='bar'?'Bar':merchLabels[locale][4]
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
 const previewTiles=pendingTile?(draft?.tileId?tiles.map(tile=>tile.id===pendingTile.id?pendingTile:tile):[...tiles,pendingTile]):tiles
 const draftStock=draft?availableStock(draft.fields.station,draft.tileId):[]
 return <section className="space-y-4 rounded-2xl border p-4">
  <h2 className="text-xl font-bold">{title}</h2>
  {failed&&<p role="alert">{error}</p>}
  {(['bar','merch'] as const).map(station=><section key={station} className="space-y-2">
   <h3 className="font-semibold">{stationTitle(station)}</h3>
   <button type="button" className="rounded border px-3 py-2" disabled={pending||!availableStock(station,null).length} onClick={()=>reset(initial(station))}>{add}</button>
   {!availableStock(station,null).length&&<p className="text-sm text-muted-foreground">{noStock}</p>}
   {templateActions&&<div className="flex flex-wrap gap-2">
    <button type="button" className="rounded border px-3 py-2" disabled={pending||!makeRegisterTemplate(station,tiles,inventory)}
     onClick={()=>void execute(()=>templateActions.saveDefault(station))}>{templates[locale][0]}</button>
    <button type="button" className="rounded border px-3 py-2"
     disabled={pending||!matchRegisterTemplate(station,templateActions.defaults[station]??[],tiles,inventory)}
     onClick={()=>void execute(()=>templateActions.applyDefault(station))}>{templates[locale][1]}</button>
    <p className="basis-full text-sm text-muted-foreground">{templates[locale][2]}</p>
   </div>}
   <ul>{tiles.filter(tile=>tile.station===station).map(tile=><li key={tile.id} className="flex flex-wrap items-center gap-2 py-2">
    <strong>{tile.name}</strong>
    {reorderTiles&&([-1,1] as const).map(direction=><button type="button" key={direction}
     aria-label={[(direction<0?up:down),tile.name].join(', ')} className="rounded border px-3 py-2"
     disabled={pending||!shiftCatalogTile(tiles,tile.id,direction)}
     onClick={()=>void execute(()=>reorderTiles(tile.id,direction),false)}>{direction<0?'↑':'↓'}</button>)}
    <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>reset(openTile(tile))}>{edit}</button>
    <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>{reset(null);setRemove(tile.id)}}>{deleteLabel}</button>
   </li>)}</ul>
  </section>)}
  {remove&&<div className="flex flex-wrap gap-2" role="group" aria-label={confirm}>
   <p>{tiles.find(tile=>tile.id===remove)?.name}</p>
   <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>void execute(()=>archiveTile(remove))}>{confirm}</button>
   <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>reset(null)}>{cancel}</button>
  </div>}
  {draft&&<form ref={editor} onSubmit={event=>{
   event.preventDefault()
   const input=normalizeCatalogDraft(draft.fields)
   if(!input||!draftStock.some(item=>item.id===input.inventoryItemId)||!photoReady){setFailed(true);return}
   void execute(()=>saveTile(draft.tileId,input,photo))
  }}>
   <fieldset disabled={pending} className="grid gap-3">
    <legend>{stationTitle(draft.fields.station)}</legend>
    <label>{name}<input required maxLength={80} value={draft.fields.name} onChange={event=>change('name',event.currentTarget.value)}/></label>
    <label>{text}<textarea maxLength={200} value={draft.fields.description} onChange={event=>change('description',event.currentTarget.value)}/></label>
    <label>{category}<select required value={draft.fields.menu} onChange={event=>change('menu',event.currentTarget.value)}>
     {menus.map((menu,index)=><option key={menu} value={menu}>{menuNames[index]}</option>)}
    </select></label>
    <label>{stock}<select required value={draft.fields.inventoryItemId} onChange={event=>change('inventoryItemId',event.currentTarget.value)}>
     <option value="">{stock}</option>{draftStock.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>{draft.fields.station==='bar'?voucherPrice:cents}<input required inputMode={draft.fields.station==='bar'?'numeric':'decimal'} value={draft.fields.price} onChange={event=>change('price',event.currentTarget.value)}/></label>
    <label className="flex items-center gap-2">{colorLabel}<input type="color" value={draft.fields.color??'#727e94'} onChange={event=>change('color',event.currentTarget.value)}/></label>
    {(previewPhoto||(draft.tileId&&photoOf(draft.tileId)))&&
     // eslint-disable-next-line @next/next/no-img-element -- Local photo preview or authorized short-lived URL.
     <img className="size-20 rounded object-cover" alt="" src={previewPhoto||(draft.tileId?photoOf(draft.tileId):undefined)}/>}
    <label>{upload}<input className="block w-full min-w-0" key={draft.tileId??draft.fields.station}
     type="file" accept={acceptCatalogPhoto} onChange={event=>{
      const selected=event.currentTarget.files?.[0]??null
      setPhoto(selected)
      setPhotoState(selected&&!isCatalogPhoto(selected)?{file:selected,src:''}:null)
     }}/></label>
    {photo&&photoState?.file===photo&&!photoState.src&&<p role="alert">{photoError}</p>}
    <div className="flex flex-wrap gap-2">
     <button type="submit" className="rounded border px-3 py-2" disabled={!photoReady}>{save}</button>
     <button type="button" className="rounded border px-3 py-2" onClick={()=>reset(null)}>{cancel}</button>
    </div>
   </fieldset>
  </form>}
  <section className="space-y-2 border-t pt-4">
   <h3 className="font-semibold">{previewLabel}</h3>
   <div className="flex gap-2">
    {(['bar','merch'] as const).map((station,index)=><button type="button" key={station} aria-pressed={preview===station}
     className="rounded border px-3 py-2" onClick={()=>setPreview(preview===station?null:station)}>
     {[previewLabel,index===0?barPreview:merchPreview].join(' · ')}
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
  </section>
 </section>
}
