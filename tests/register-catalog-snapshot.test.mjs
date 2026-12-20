import test from 'node:test'
import assert from 'node:assert/strict'
import {readRegisterCatalogSnapshot as read} from '../lib/venue/register-catalog-snapshot.ts'

const bar={id:'drink',name:'Water',description:'',inventoryItemId:'stock-a',menu:'softs',price:2,color:null,hasPhoto:true}
const base={mode:'own',station:'bar',canConfigure:false,canArchive:true,canEdit:true,
 workplaces:[{id:'desk',name:'Toog'}],stock:[],tiles:[bar]}

test('complete register keeps all tiles and permits older tiles whose stock is inactive',()=>{
 assert.deepEqual(read(base,'desk').tiles,[{id:'drink',station:'bar',name:'Water',description:'',inventoryItemId:'stock-a',menu:'softs',voucherPrice:2}])
 assert.deepEqual(read(base,'desk').photoIds,['drink'])
 const merch=read({...base,station:'merch',tiles:[{...bar,menu:'t-shirts',price:1238}]},'desk')
 assert.equal(merch.tiles[0].priceCents,1238)
 assert.ok(read({...base,mode:'eventpay',station:null,canEdit:false,tiles:[]},'desk'))
 assert.ok(read({...base,mode:null,station:null,canEdit:false,tiles:[]},''))
})

test('incomplete data, wrong workplace and repeated identities never enable the grid or its writes',()=>{
 for(const patch of [
  {mode:'unknown'},{mode:'eventpay'},{station:undefined},{canEdit:1},{canArchive:undefined},
  {workplaces:[]},{workplaces:[...base.workplaces,...base.workplaces]},
  {stock:undefined},{stock:[{id:'x',name:'X',catalogItemId:false}]},{tiles:undefined},
  {tiles:[bar,{...bar}]},{tiles:[bar,{...bar,id:'extra'}]},
  ...[{price:0},{price:2.4},{price:10000},{menu:'obsolete'},{color:'bad'},{hasPhoto:undefined},{description:null}].map(invalid=>
   ({tiles:[bar,{...bar,id:'changed',inventoryItemId:'stock-b',...invalid}]})),
 ])assert.equal(read({...base,...patch},'desk'),null,JSON.stringify(patch))
 assert.equal(read(base,'another-desk'),null)
 assert.equal(read(base,''),null)
})

test('ordinary Tokens setup has a status but no inventory editor; old snapshots remain readable',()=>{
 const token={...base,station:'tokens',canEdit:false,tiles:[],checkoutEnabled:true,tariffReady:true}
 assert.equal(read(base,'desk').checkoutEnabled,null)
 assert.equal(read(token,'desk').checkoutEnabled,true)
 assert.equal(read({...token,tiles:[bar]},'desk'),null)
 assert.equal(read({...token,canEdit:true},'desk'),null)
 assert.equal(read({...token,checkoutEnabled:'true'},'desk'),null)
})

test('configured tile previews keep the contract when optional stock and photo details are absent',()=>{
 const stock=[{id:'stock-active',name:'Water',catalogItemId:null},{id:'stock-catalogued',name:'Sap',catalogItemId:'catalogue-1'}]
 const x={...base,checkoutEnabled:false,tariffReady:false,stock,tiles:[{...bar,hasPhoto:false}]}
 assert.deepEqual(read(x,'desk')?.stock,stock)
 assert.deepEqual(read(x,'desk')?.photoIds,[])
 assert.equal(read(x,'desk')?.checkoutEnabled,false)
 assert.equal(read(x,'desk')?.tariffReady,false)
 for(const stock of [[{id:'',name:'Water'}],[{id:' working',name:'Water'}],[{id:'working',name:' '}],
  [{id:'stock-a',name:'Water',catalogItemId:''}],[{id:'same',name:'Water'},{id:'same',name:'Sap'}]]){
  assert.equal(read({...x,stock},'desk'),null)
 }
 assert.equal(read({...x,tariffReady:1},'desk'),null)
 assert.equal(read({...x,mode:'eventpay',station:null,canEdit:false,canConfigure:true,tiles:[],stock:[],checkoutEnabled:null},'desk'),null)
 assert.equal(read({...x,mode:null,station:null,canEdit:false,tiles:[],stock:[],checkoutEnabled:true},'desk'),null)
 const merch=read({...x,station:'merch',tiles:[{...bar,hasPhoto:false,menu:'hoodies',price:9999999,color:'#aabbcc'}]},'desk')
 assert.equal(merch?.tiles[0].priceCents,9999999)
 assert.equal(merch?.tiles[0].color,'#aabbcc')
 assert.equal(read({...x,station:'merch',tiles:[{...bar,menu:'hoodies',price:10000000}]},'desk'),null)
})
