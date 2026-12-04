import {barMenus,type BarMenu} from './paper-register.ts'
import {merchMenus,type MerchMenu} from './register-menu.ts'

type TileDescription={name:string;description:string;inventoryItemId:string;color?:string}
export type CatalogTileInput=TileDescription&(
 {station:'bar';menu:BarMenu;voucherPrice:number}|
 {station:'merch';menu:MerchMenu;priceCents:number}
)

export type CatalogTile=CatalogTileInput&{id:string;imageSrc?:string}
export type CatalogDraft={station:'bar'|'merch';menu:string;name:string;description:string;inventoryItemId:string;price:string;color?:string}
export function normalizeCatalogDraft(draft:CatalogDraft):CatalogTileInput|null{
 const name=draft.name.trim(),description=draft.description.trim(),inventoryItemId=draft.inventoryItemId.trim()
 if(!name||name.length>80||description.length>200||!inventoryItemId||inventoryItemId.length>100)return null
 const color=draft.color?.trim().toLowerCase()
 if(color&&!/^#[a-f0-9]{6}$/.test(color))return null
 const common={name,description,inventoryItemId,...(color?{color}:{})}
 const price=draft.price.trim()
 if(draft.station==='bar'){
  if(!barMenus.some(menu=>menu===draft.menu)||!/^\d{1,4}$/.test(price))return null
  const voucherPrice=Number(price)
  if(voucherPrice<1)return null
  return {...common,station:'bar',menu:draft.menu as BarMenu,voucherPrice}
 }
 if(draft.station!=='merch'||!merchMenus.some(menu=>menu===draft.menu)||!/^\d{1,5}(?:[.,]\d{1,2})?$/.test(price))return null
 const [whole,fraction='']=price.replace(',','.').split('.')
 const priceCents=Number(whole)*100+Number(fraction.padEnd(2,'0'))
 if(priceCents<1)return null
 return {...common,station:'merch',menu:draft.menu as MerchMenu,priceCents}
}

export const acceptCatalogPhoto='image/jpeg,image/png,image/webp'
export function isCatalogPhoto(file:{size:number;type:string}){
 // Convenience check only. Server must verify the image bytes and manage private storage.
 return Number.isSafeInteger(file.size)&&file.size>0&&file.size<=5*1024*1024&&acceptCatalogPhoto.split(',').includes(file.type)
}

export type CatalogStock={id:string;name:string;catalogItemId?:string|null}
type TemplateSource<T>=T extends CatalogTileInput?Omit<T,'inventoryItemId'>&{catalogItemId:string}:never
export type RegisterTemplateLine=TemplateSource<CatalogTileInput>
/** Translate stock-linked tiles to durable catalogue identities, not event stock IDs. */
export function makeRegisterTemplate(station:'bar'|'merch',tiles:readonly CatalogTile[],stock:readonly CatalogStock[]){
 const selected=tiles.filter(tile=>tile.station===station)
 if(!selected.length||selected.length>150)return null
 const refs=new Map(stock.map(row=>[row.id,row.catalogItemId]))
 const used=new Set<string>()
 const lines:RegisterTemplateLine[]=[]
 for(const tile of selected){
  const catalogItemId=refs.get(tile.inventoryItemId)
  if(!catalogItemId||used.has(catalogItemId))return null
  used.add(catalogItemId)
  const {name,description,color}=tile
  lines.push(tile.station==='bar'?
   {station:tile.station,menu:tile.menu,voucherPrice:tile.voucherPrice,name,description,catalogItemId,...(color?{color}:{})}:
   {station:tile.station,menu:tile.menu,priceCents:tile.priceCents,name,description,catalogItemId,...(color?{color}:{})})
 }
 return lines
}

/** Apply only to an empty destination, and never guess a stock mapping. If a
 * product is missing or ambiguous no partial template is returned. */
export function matchRegisterTemplate(station:'bar'|'merch',template:readonly RegisterTemplateLine[],current:readonly CatalogTile[],stock:readonly CatalogStock[]){
 if(!template.length||template.length>150||current.some(tile=>tile.station===station))return null
 const refs=new Map<string,string[]>()
 for(const row of stock)if(row.catalogItemId)refs.set(row.catalogItemId,[...(refs.get(row.catalogItemId)??[]),row.id])
 const used=new Set<string>()
 const lines:CatalogTileInput[]=[]
 for(const line of template){
  const ids=refs.get(line.catalogItemId)
  if(line.station!==station||!ids||ids.length!==1||used.has(ids[0]))return null
  const {name,description,color}=line
  const input=normalizeCatalogDraft({station,menu:line.menu,name,description,inventoryItemId:ids[0],color,
   price:line.station==='bar'?String(line.voucherPrice):(line.priceCents/100).toFixed(2)})
  if(!input)return null
  used.add(ids[0])
  lines.push(input)
 }
 return lines
}


/** Preserve other menus/stations when changing the order within one menu. */
export function shiftCatalogTile(tiles:readonly CatalogTile[],id:string,direction:-1|1){
 const from=tiles.findIndex(tile=>tile.id===id)
 if(from<0)return null
 const {station,menu}=tiles[from]
 const inMenu=tiles.flatMap((tile,index)=>tile.station===station&&tile.menu===menu?[index]:[])
 const to=inMenu[inMenu.indexOf(from)+direction]
 if(to===undefined)return null
 const next=[...tiles]
 ;[next[from],next[to]]=[next[to],next[from]]
 return next
}
