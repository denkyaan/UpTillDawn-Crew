import {normalizeCatalogDraft,type CatalogStock,type CatalogTile} from './register-catalog.ts'

type Station='bar'|'merch'|'tokens'
type Snapshot={mode:'own'|'eventpay'|null;station:Station|null;canConfigure:boolean;canArchive:boolean;canEdit:boolean;
 checkoutEnabled:boolean|null;tariffReady:boolean|null;
 workplaces:{id:string;name:string}[];stock:CatalogStock[];tiles:CatalogTile[];photoIds:string[]}
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=100&&v.trim()===v

function namedRows(v:unknown,stock:boolean):CatalogStock[]|null{
 if(!Array.isArray(v))return null
 const seen=new Set<string>()
 const rows:CatalogStock[]=[]
 for(const item of v){
  if(!record(item)||!id(item.id)||typeof item.name!=='string'||!item.name.trim()||seen.has(item.id))return null
  const catalog=stock?item.catalogItemId:undefined
  if(catalog!==undefined&&catalog!==null&&!id(catalog))return null
  seen.add(item.id)
  rows.push({id:item.id,name:item.name,...(catalog===undefined?{}:{catalogItemId:catalog})})
 }
 return rows
}

/** Do not display a partial editable register if one saved tile cannot be
 * rendered. The current desk must be in the signed event snapshot. */
export function readRegisterCatalogSnapshot(input:unknown,workplace:string):Snapshot|null{
 if(!record(input))return null
 const {mode,station,canConfigure,canArchive,canEdit}=input
 if((mode!==null&&mode!=='own'&&mode!=='eventpay')||(station!==null&&station!=='bar'&&station!=='merch'&&station!=='tokens')||
  typeof canConfigure!=='boolean'||typeof canArchive!=='boolean'||typeof canEdit!=='boolean'||
  (station!==null&&(!workplace||mode!=='own'))||((station===null||station==='tokens')&&canEdit)||(mode==='eventpay'&&canConfigure))return null
 const checkoutEnabled=input.checkoutEnabled===undefined?null:input.checkoutEnabled
 const tariffReady=input.tariffReady===undefined?null:input.tariffReady
 if((checkoutEnabled!==null&&typeof checkoutEnabled!=='boolean')||(tariffReady!==null&&typeof tariffReady!=='boolean')||
  (station===null&&checkoutEnabled!==null))return null
 const workplaces=namedRows(input.workplaces,false),stock=namedRows(input.stock,true)
 if(!workplaces||!stock||(workplace&&!workplaces.some(row=>row.id===workplace))||!Array.isArray(input.tiles)||
  ((station===null||station==='tokens')&&(stock.length||input.tiles.length)))return null
 const tiles:CatalogTile[]=[],photoIds:string[]=[]
 const tileIds=new Set<string>(),inventoryIds=new Set<string>()
 for(const tile of input.tiles){
  if(!station||station==='tokens'||!record(tile)||!id(tile.id)||!id(tile.inventoryItemId)||typeof tile.name!=='string'||typeof tile.description!=='string'||
   typeof tile.menu!=='string'||(tile.color!==null&&typeof tile.color!=='string')||
   typeof tile.price!=='number'||!Number.isSafeInteger(tile.price)||tile.price<1||tile.price>(station==='bar'?9999:9999999)||
   typeof tile.hasPhoto!=='boolean'||tileIds.has(tile.id)||inventoryIds.has(tile.inventoryItemId))return null
  const parsed=normalizeCatalogDraft({station,name:tile.name,description:tile.description,inventoryItemId:tile.inventoryItemId,
   menu:tile.menu,color:tile.color??undefined,price:station==='bar'?String(tile.price):(tile.price/100).toFixed(2)})
  if(!parsed)return null
  tileIds.add(tile.id)
  inventoryIds.add(tile.inventoryItemId)
  tiles.push({...parsed,id:tile.id})
  if(tile.hasPhoto)photoIds.push(tile.id)
 }
 return {mode,station,canConfigure,canArchive,canEdit,checkoutEnabled,tariffReady,workplaces,stock,tiles,photoIds}
}
