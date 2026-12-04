'use client'

import {useEffect,useRef,useState,type CSSProperties,type PointerEvent} from 'react'
import {RegisterTileFace} from '../crew/paper-bar-register'
import styles from '../crew/paper-bar-register.module.css'
import {barMenus} from '../../lib/venue/paper-register'
import {merchLabels,merchMenus} from '../../lib/venue/register-menu'
import type {CatalogTile,CatalogDraft} from '../../lib/venue/register-catalog'

const labels={
 nl:['Tegel toevoegen','Tik op een tegel om die te bewerken. Houd ingedrukt om te rangschikken.','Kies waar deze tegel moet komen.','Rangschikking annuleren','Tegels gerangschikt','Kon de volgorde niet opslaan.','bonnetje','bonnetjes'],
 en:['Add tile','Tap a tile to edit. Hold to reorder.','Choose where to move this tile.','Cancel reorder','Tiles reordered','Could not save the order.','voucher','vouchers'],
 fr:['Ajouter une tuile','Touchez une tuile pour la modifier. Maintenez pour la déplacer.','Choisissez la nouvelle position.','Annuler le déplacement','Tuiles réordonnées','Impossible d’enregistrer l’ordre.','ticket','tickets'],
 de:['Kachel hinzufügen','Tippe zum Bearbeiten. Halte die Kachel zum Verschieben gedrückt.','Wähle die neue Position.','Verschieben abbrechen','Kacheln neu sortiert','Reihenfolge konnte nicht gespeichert werden.','Bon','Bons'],
} as const

type Hold={id:number;x:number;y:number;timer:ReturnType<typeof setTimeout>}
export function RegisterCatalogGrid({tiles,station,locale,canAdd,readOnly,busy,add,edit,reorder}:{
 tiles:readonly CatalogTile[];station:CatalogDraft['station'];locale:keyof typeof labels;
 canAdd:boolean;readOnly:boolean;busy:boolean;add:(menu:string)=>void;edit:(tile:CatalogTile)=>void;
 reorder:(menu:string,order:string[])=>Promise<boolean>;
}){
 const menus=station==='bar'?barMenus:merchMenus
 const menuNames=station==='bar'?['Softs','Strongs','Food']:merchLabels[locale]
 const [menu,setMenu]=useState<string>(menus[0])
 const [moving,setMoving]=useState<string|null>(null)
 const [status,setStatus]=useState('')
 const hold=useRef<Hold|null>(null)
 const ignoreClick=useRef(false)
 const [addText,help,choose,abort,done,fail,singular,plural]=labels[locale]
 const visible=tiles.filter(tile=>tile.menu===menu&&tile.station===station)
 const euros=new Intl.NumberFormat({nl:'nl-BE',fr:'fr-BE',en:'en-IE',de:'de-BE'}[locale],{style:'currency',currency:'EUR'})
 function stopPress(){if(hold.current){clearTimeout(hold.current.timer);hold.current=null}}
 useEffect(()=>()=>{if(hold.current)clearTimeout(hold.current.timer)},[])
 function begin(event:PointerEvent<HTMLButtonElement>,tile:CatalogTile){
  ignoreClick.current=false
  if(readOnly||busy||moving||visible.length<2||!event.isPrimary||event.button!==0)return
  stopPress()
  const {pointerId:id,clientX:x,clientY:y}=event
  hold.current={id,x,y,timer:setTimeout(()=>{ignoreClick.current=true;hold.current=null;setMoving(tile.id);setStatus('')},500)}
 }
 function move(event:PointerEvent<HTMLButtonElement>){
  const active=hold.current
  if(active?.id===event.pointerId&&Math.hypot(event.clientX-active.x,event.clientY-active.y)>10){stopPress();ignoreClick.current=true}
 }
 async function place(id:string){
  const ids=visible.map(tile=>tile.id)
  const from=ids.indexOf(moving??''),to=ids.indexOf(id)
  if(from<0||to<0||from===to){setMoving(null);return}
  ids.splice(to,0,ids.splice(from,1)[0])
  try{setStatus(await reorder(menu,ids)?done:fail)}catch{setStatus(fail)}
  setMoving(null)
 }
 return <div className={styles.register} style={{minHeight:'auto'}} data-admin-register-grid>
  <div className={styles.menus}>
   {menus.map((key,i)=><button type="button" key={key} data-menu={key} aria-pressed={menu===key} disabled={busy}
     onClick={()=>{stopPress();setMoving(null);setStatus('');setMenu(key)}}>{menuNames[i]}</button>)}
  </div>
  {!readOnly&&<p className={styles.help}>{moving?choose:help}</p>}
  {moving&&<button type="button" onClick={()=>setMoving(null)} disabled={busy}>{abort}</button>}
  <div className={styles.grid}>
   {visible.map(tile=>{
    const unit=tile.station==='bar'?tile.voucherPrice:tile.priceCents
    const price=tile.station==='bar'?`${unit} ${unit===1?singular:plural}`:euros.format(unit/100)
    return <button type="button" key={tile.id} className={styles.tile} data-selected={moving===tile.id}
     style={tile.color?{'--product-accent':tile.color} as CSSProperties:undefined} disabled={busy||readOnly}
     aria-label={tile.name} aria-pressed={moving?moving===tile.id:undefined}
     onPointerDown={e=>begin(e,tile)} onPointerUp={stopPress} onPointerLeave={stopPress}
     onPointerMove={move} onPointerCancel={()=>{stopPress();ignoreClick.current=true}}
     onContextMenu={e=>e.preventDefault()}
     onKeyDown={e=>{
      if(e.key==='Escape'){setMoving(null);return}
      if(e.key===' '&&e.shiftKey&&visible.length>1){e.preventDefault();setMoving(tile.id);return}
     }}
     onClick={e=>{
      if(e.detail>0&&ignoreClick.current){ignoreClick.current=false;return}
      if(moving){void place(tile.id);return}
      edit(tile)
     }}>
     <RegisterTileFace product={tile} price={price}/>
    </button>
   })}
   {!readOnly&&<button type="button" disabled={busy||!canAdd||Boolean(moving)} className={styles.tile} aria-label={addText} onClick={()=>add(menu)}>
    <span className={styles.photo} aria-hidden="true">＋</span><span className={styles.name}>{addText}</span>
   </button>}
  </div>
  <p role="status" className={styles.help}>{status}</p>
 </div>
}
