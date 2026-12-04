'use client'

import {useRef,useState} from 'react'
import {barMenus} from '../../lib/venue/paper-register'
import {merchLabels,merchMenus} from '../../lib/venue/register-menu'
import {acceptCatalogPhoto,isCatalogPhoto,normalizeCatalogDraft,makeRegisterTemplate,matchRegisterTemplate,type CatalogTile,type CatalogTileInput,type CatalogDraft,type CatalogStock,type RegisterTemplateLine} from '../../lib/venue/register-catalog'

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
type TemplateActions={
 defaults:Readonly<Partial<Record<'bar'|'merch',readonly RegisterTemplateLine[]>>>
 saveDefault:(station:'bar'|'merch')=>Promise<boolean>
 applyDefault:(station:'bar'|'merch')=>Promise<boolean>
}
type Draft={tileId:string|null;fields:CatalogDraft}
const initial=(station:CatalogDraft['station']):Draft=>({tileId:null,fields:{station,menu:station==='bar'?'softs':'t-shirts',name:'',description:'',inventoryItemId:'',price:''}})
function openTile(tile:CatalogTile):Draft{
 const {station,menu,name,description,inventoryItemId}=tile
 return {tileId:tile.id,fields:{station,menu,name,description,inventoryItemId,price:tile.station==='bar'?String(tile.voucherPrice):(tile.priceCents/100).toFixed(2)}}
}

/** Editor surface only. Authorized integration must upload through the approved
 * media pipeline and archive tiles without deleting stock or booking history. */
export function RegisterCatalogEditor({locale,tiles,inventory,saveTile,archiveTile,templateActions}:{
 locale:keyof typeof labels
 tiles:readonly CatalogTile[]
 inventory:readonly CatalogStock[]
 templateActions?:TemplateActions
 saveTile:(tileId:string|null,input:CatalogTileInput,photo:File|null)=>Promise<boolean>
 archiveTile:(tileId:string)=>Promise<boolean>
}){
 const [draft,setDraft]=useState<Draft|null>(null)
 const [remove,setRemove]=useState<string|null>(null)
 const [photo,setPhoto]=useState<File|null>(null)
 const [pending,setPending]=useState(false)
 const [failed,setFailed]=useState(false)
 const busy=useRef(false)
 const [title,add,edit,deleteLabel,name,text,category,stock,voucherPrice,cents,upload,save,cancel,confirm,error]=labels[locale]
 const photoOf=(id:string)=>tiles.find(tile=>tile.id===id)?.imageSrc
 function reset(next:Draft|null){
  setDraft(next);setRemove(null);setPhoto(null);setFailed(false)
 }
 async function execute(action:()=>Promise<boolean>){
  if(busy.current)return
  busy.current=true;setPending(true);setFailed(false)
  try{if(await action())reset(null);else setFailed(true)}
  catch{setFailed(true)}
  finally{busy.current=false;setPending(false)}
 }
 const stationTitle=(station:CatalogDraft['station'])=>station==='bar'?'Bar':merchLabels[locale][4]
 const menus=draft?.fields.station==='bar'?barMenus:merchMenus
 const menuNames=draft?.fields.station==='bar'?['Softs','Strongs','Food']:merchLabels[locale]
 function change(key:keyof Omit<CatalogDraft,'station'>,value:string){
  setDraft(current=>current?{...current,fields:{...current.fields,[key]:value}}:null)
 }
 return <section className="space-y-4 rounded-2xl border p-4">
  <h2 className="text-xl font-bold">{title}</h2>
  {failed&&<p role="alert">{error}</p>}
  {(['bar','merch'] as const).map(station=><section key={station} className="space-y-2">
   <h3 className="font-semibold">{stationTitle(station)}</h3>
   <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>reset(initial(station))}>{add}</button>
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
    <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>reset(openTile(tile))}>{edit}</button>
    <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>{reset(null);setRemove(tile.id)}}>{deleteLabel}</button>
   </li>)}</ul>
  </section>)}
  {remove&&<div className="flex flex-wrap gap-2" role="group" aria-label={confirm}>
   <p>{tiles.find(tile=>tile.id===remove)?.name}</p>
   <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>void execute(()=>archiveTile(remove))}>{confirm}</button>
   <button type="button" className="rounded border px-3 py-2" disabled={pending} onClick={()=>reset(null)}>{cancel}</button>
  </div>}
  {draft&&<form onSubmit={event=>{
   event.preventDefault()
   const input=normalizeCatalogDraft(draft.fields)
   if(!input||!inventory.some(item=>item.id===input.inventoryItemId)||(photo&&!isCatalogPhoto(photo))){setFailed(true);return}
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
     <option value="">{stock}</option>{inventory.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <label>{draft.fields.station==='bar'?voucherPrice:cents}<input required inputMode={draft.fields.station==='bar'?'numeric':'decimal'} value={draft.fields.price} onChange={event=>change('price',event.currentTarget.value)}/></label>
    {draft.tileId&&photoOf(draft.tileId)&&
     // eslint-disable-next-line @next/next/no-img-element -- Authorized short-lived URL.
     <img className="size-20 rounded object-cover" alt="" src={photoOf(draft.tileId)}/>}
    <label>{upload}<input key={draft.tileId??draft.fields.station} type="file" accept={acceptCatalogPhoto} onChange={event=>setPhoto(event.currentTarget.files?.[0]??null)}/></label>
    <div className="flex flex-wrap gap-2">
     <button type="submit" className="rounded border px-3 py-2">{save}</button>
     <button type="button" className="rounded border px-3 py-2" onClick={()=>reset(null)}>{cancel}</button>
    </div>
   </fieldset>
  </form>}
 </section>
}
