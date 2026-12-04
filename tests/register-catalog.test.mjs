import {test} from 'node:test'
import assert from 'node:assert/strict'
import {isCatalogPhoto,normalizeCatalogDraft} from '../lib/venue/register-catalog.ts'
import {registerDisplayedTotal} from '../lib/venue/register-menu.ts'
const base={station:'merch',menu:'t-shirts',name:'  Shirt  ',description:'  Zwart  ',inventoryItemId:'stock-1',price:'12,38'}
test('admin can configure merch display independently of bar vouchers',()=>{
 assert.deepEqual(normalizeCatalogDraft(base),{station:'merch',menu:'t-shirts',name:'Shirt',description:'Zwart',inventoryItemId:'stock-1',priceCents:1238})
 assert.equal(normalizeCatalogDraft({...base,menu:'softs'}),null)
 const bar={...base,station:'bar',menu:'softs',price:'3'}
 assert.equal(normalizeCatalogDraft(bar)?.voucherPrice,3)
 for(const change of [{price:'1.5'},{menu:'hoodies'},{name:''},{inventoryItemId:''}]){
  assert.equal(normalizeCatalogDraft({...bar,...change}),null)
 }
})
test('photo picker only accepts bounded common raster formats',()=>{
 assert.equal(isCatalogPhoto({type:'image/webp',size:200}),true)
 assert.equal(isCatalogPhoto({type:'image/svg+xml',size:200}),false)
 assert.equal(isCatalogPhoto({type:'image/png',size:5*1024*1024+1}),false)
})
test('cash alone rounds the merch total; PayPal and bar are exact',()=>{
 assert.equal(registerDisplayedTotal(1238,'merch','cash'),1240)
 assert.equal(registerDisplayedTotal(1238,'merch','paypal_qr'),1238)
 assert.equal(registerDisplayedTotal(3,'bar',null),3)
})

test('templates map to new event inventory, not stock, sales or media URLs from the old event',async()=>{
 const {makeRegisterTemplate,matchRegisterTemplate}=await import('../lib/venue/register-catalog.ts')
 const tile={...normalizeCatalogDraft(base),id:'old-tile',imageSrc:'old-signed-photo-url'}
 const previous=[{id:'stock-1',catalogItemId:'catalog-shirt',name:'Shirt'}]
 const next=[{id:'new-stock',catalogItemId:'catalog-shirt',name:'Shirt'}]
 const template=makeRegisterTemplate('merch',[tile],previous)
 assert.deepEqual(template,[{station:'merch',name:'Shirt',description:'Zwart',menu:'t-shirts',catalogItemId:'catalog-shirt',priceCents:1238}])
 assert.deepEqual(matchRegisterTemplate('merch',template,[],next),[{...normalizeCatalogDraft(base),inventoryItemId:'new-stock'}])
 assert.equal(matchRegisterTemplate('merch',template,[tile],next),null)
 assert.equal(matchRegisterTemplate('merch',template,[],[]),null)
 assert.equal(matchRegisterTemplate('merch',template,[],[...next,{...next[0],id:'ambiguous'}]),null)
 assert.equal(matchRegisterTemplate('bar',template,[],next),null)
 assert.equal(makeRegisterTemplate('merch',[tile],[{...previous[0],catalogItemId:null}]),null)
})

test('tile colour is a validated RGB value and stays with the default template',async()=>{
 const {makeRegisterTemplate,matchRegisterTemplate}=await import('../lib/venue/register-catalog.ts')
 const input=normalizeCatalogDraft({...base,color:'#AA55FF'})
 assert.equal(input.color,'#aa55ff')
 assert.equal(normalizeCatalogDraft({...base,color:'url(example.invalid)'}),null)
 const catalogue=[{id:'stock-1',catalogItemId:'catalog-shirt',name:'Shirt'}]
 const template=makeRegisterTemplate('merch',[{id:'tile-A',...input}],catalogue)
 assert.equal(template[0].color,'#aa55ff')
 assert.equal(matchRegisterTemplate('merch',template,[],catalogue)[0].color,'#aa55ff')
})
test('reordering moves only neighbouring tiles within one menu',async()=>{
 const {shiftCatalogTile}=await import('../lib/venue/register-catalog.ts')
 const soft={station:'bar',menu:'softs'}
 const original=[{...soft,id:'one'},{station:'bar',menu:'food',id:'food'},{...soft,id:'two'},{station:'merch',menu:'hoodies',id:'merch'}]
 assert.deepEqual(shiftCatalogTile(original,'two',-1).map(x=>x.id),['two','food','one','merch'])
 assert.equal(shiftCatalogTile(original,'one',-1),null)
 assert.equal(shiftCatalogTile(original,'food',1),null)
 assert.equal(shiftCatalogTile(original,'two',1),null)
})
