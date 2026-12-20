import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeCatalogDraft,isCatalogPhoto,makeRegisterTemplate,matchRegisterTemplate,shiftCatalogTile} from '../lib/venue/register-catalog.ts'

const bar={station:'bar',menu:'softs',name:'  Sparkling water ',description:'  With lemon ',inventoryItemId:' source-water ',price:' 02 ',color:' #AB12EF '}
const merch={station:'merch',menu:'hoodies',name:' Stage Hoodie ',description:' ',inventoryItemId:' source-hoodie ',price:'19,95'}
const water={station:'bar',menu:'softs',name:'Sparkling water',description:'With lemon',inventoryItemId:'source-water',voucherPrice:2,color:'#ab12ef'}
const hoodie={station:'merch',menu:'hoodies',name:'Stage Hoodie',description:'',inventoryItemId:'source-hoodie',priceCents:1995}
const stock=[
 {id:'source-water',name:'Water',catalogItemId:'water'},
 {id:'source-hoodie',name:'Hoodie',catalogItemId:'hoodie'},
 {id:'source-cola',name:'Cola',catalogItemId:'cola'},
]
const cola={...water,name:'Cola',inventoryItemId:'source-cola',color:undefined,voucherPrice:1}
const tiles=[{...hoodie,id:'h'},{...water,id:'w'},{...cola,id:'c'}]

test('Original register catalog validates and normalizes bar vouchers, merch cents and optional tile color',()=>{
 assert.deepEqual(normalizeCatalogDraft(bar),water)
 assert.deepEqual(normalizeCatalogDraft(merch),hoodie)
 for(const [draft,price,want] of [[merch,'0.01',1],[merch,'99999.99',9_999_999],[merch,'10',1000],[merch,'10,5',1050]]){
  assert.deepEqual(normalizeCatalogDraft({...draft,price}),{...hoodie,priceCents:want})
 }
 for(const [draft,change] of [
  [bar,{price:'0'}],[bar,{price:'1.5'}],[bar,{price:'10000'}],[bar,{menu:'hoodies'}],
  [merch,{price:'0'}],[merch,{price:'0,00'}],[merch,{price:'17,501'}],[merch,{menu:'softs'}],
  [bar,{name:' '}],[bar,{name:'N'.repeat(81)}],[bar,{description:'N'.repeat(201)}],
  [bar,{inventoryItemId:''}],[bar,{inventoryItemId:'N'.repeat(101)}],[bar,{color:'#fff'}],
 ]){
  assert.equal(normalizeCatalogDraft({...draft,...change}),null)
 }
 for(const media of ['image/png','image/jpeg','image/webp'])assert.equal(isCatalogPhoto({type:media,size:5*1024*1024}),true)
 for(const image of [{type:'image/png',size:0},{type:'image/png',size:5*1024*1024+1},{type:'image/png',size:0.5},{type:'image/heic',size:1390}])
  assert.equal(isCatalogPhoto(image),false)
})

test('Original register template keeps stable catalogue products, prices, colors and order when moved to different event stock',()=>{
 const barTemplate=makeRegisterTemplate('bar',tiles,stock),merchTemplate=makeRegisterTemplate('merch',tiles,stock)
 const {inventoryItemId:waterSource,...waterTemplate}=water
 const {inventoryItemId:hoodieSource,...hoodieTemplate}=hoodie
 assert.equal(waterSource,'source-water')
 assert.equal(hoodieSource,'source-hoodie')
 assert.deepEqual(barTemplate,[{...waterTemplate,catalogItemId:'water'},
  {station:'bar',menu:'softs',name:'Cola',description:'With lemon',voucherPrice:1,catalogItemId:'cola'}])
 assert.deepEqual(merchTemplate,[{...hoodieTemplate,catalogItemId:'hoodie'}])
 const destination=stock.map(item=>({...item,id:item.id.replace('source','target')}))
 assert.deepEqual(matchRegisterTemplate('bar',barTemplate,[tiles[0]],destination),[
  {...water,inventoryItemId:'target-water'},
  {station:'bar',menu:'softs',name:'Cola',description:'With lemon',voucherPrice:1,inventoryItemId:'target-cola'},
 ])
 assert.deepEqual(matchRegisterTemplate('merch',merchTemplate,[tiles[1]],destination),[{...hoodie,inventoryItemId:'target-hoodie'}])
 assert.deepEqual(tiles.map(tile=>tile.inventoryItemId),['source-hoodie','source-water','source-cola'])
 assert.equal(normalizeCatalogDraft({...merch,color:' '} ).color,undefined)
})

test('Original register template never partially applies if station, inventory identity, existing tiles or import limits disagree',()=>{
 const barTemplate=makeRegisterTemplate('bar',tiles,stock)
 for(const [lines,destination,current] of [
  [[],stock,[]],
  [Array.from({length:151},()=>barTemplate[0]),stock,[]],
  [barTemplate,stock,[tiles[1]]],
  [barTemplate,stock.filter(row=>row.catalogItemId!=='cola'),[]],
  [barTemplate,[...stock,{id:'duplicate-water',name:'Water second delivery',catalogItemId:'water'}],[]],
  [[barTemplate[0],barTemplate[0]],stock,[]],
  [[{...barTemplate[0],voucherPrice:0}],stock,[]],
  [makeRegisterTemplate('merch',tiles,stock),stock,[]],
 ]){
  assert.equal(matchRegisterTemplate('bar',lines,current,destination),null)
 }
 assert.equal(makeRegisterTemplate('bar',[],stock),null)
 assert.equal(makeRegisterTemplate('bar',Array.from({length:151},()=>tiles[1]),stock),null)
 assert.equal(makeRegisterTemplate('bar',tiles,stock.filter(row=>row.catalogItemId!=='cola')),null)
 assert.equal(makeRegisterTemplate('bar',tiles,stock.map(row=>row.catalogItemId==='cola'?{...row,catalogItemId:'water'}:row)),null)
})

test('Original register tile priority changes only the chosen menu and is a no-op at either edge or after deletion',()=>{
 const layout=[tiles[1],tiles[0],{...water,menu:'food',id:'food'},tiles[2]]
 assert.deepEqual(shiftCatalogTile(layout,'w',1)?.map(tile=>tile.id),['c','h','food','w'])
 assert.deepEqual(shiftCatalogTile(layout,'c',-1)?.map(tile=>tile.id),['c','h','food','w'])
 assert.equal(shiftCatalogTile(layout,'w',-1),null)
 assert.equal(shiftCatalogTile(layout,'c',1),null)
 assert.equal(shiftCatalogTile(layout,'removed',1),null)
 assert.equal(shiftCatalogTile(layout,'food',1),null)
 assert.deepEqual(layout.map(tile=>tile.id),['w','h','food','c'])
})
