import assert from 'node:assert/strict'
import test from 'node:test'
import {readOperatorCatalogue} from '../lib/venue/operator-register-catalogue.ts'

const id=n=>`f0400000-0000-4000-8000-${String(n).padStart(12,'0')}`
const scope={station:'bar',eventId:id(1),workplaceId:id(2),workSessionId:id(3)}
const tile={id:id(4),menu:'softs',name:'Cola',color:'#112233',price:2,available:0}
const bar={...scope,tariff:{allowHalf:true,vouchersPerStrip:5},tiles:[tile]}
test('operator catalogue accepts exact owned station, maintains order and does not invent stock',()=>{
 assert.deepEqual(readOperatorCatalogue(scope,bar),bar)
 const ordered={...bar,tiles:[{...tile,id:id(50),available:3},tile]}
 assert.deepEqual(readOperatorCatalogue(scope,ordered),ordered)
 for(const x of [{...bar,workSessionId:id(9)},{...bar,workplaceId:id(9)},{...bar,eventId:id(9)},
  {...bar,station:'merch'},{...bar,tiles:[tile,tile]},{...bar,unverified:true},{...bar,tariff:null},
  {...bar,tiles:[{...tile,available:-1}]},{...bar,tiles:[{...tile,menu:'t-shirts'}]},
  {...bar,tiles:[{...tile,inventoryItemId:id(7)}]}, {...bar,tiles:[{...tile,name:' '}]},
  {...bar,tiles:Array.from({length:101},(_,i)=>({...tile,id:id(i+100)}))}])
  assert.equal(readOperatorCatalogue(scope,x),null)
})
test('tokens and merch reject a response for the wrong station without falling back',()=>{
 const tokenScope={...scope,station:'tokens'},merchScope={...scope,station:'merch'}
 const tokens={...tokenScope,tariff:{voucherCents:200,vouchersPerStrip:5,minimumCents:1000,amounts:[200,500,1000],revision:1},tiles:[]}
 assert.deepEqual(readOperatorCatalogue(tokenScope,tokens),tokens)
 assert.equal(readOperatorCatalogue(tokenScope,{...tokens,tariff:{...tokens.tariff,amounts:[200,200]}}),null)
 assert.equal(readOperatorCatalogue(tokenScope,{...tokens,tiles:[tile]}),null)
 const merch={...merchScope,tariff:null,tiles:[{...tile,menu:'accessories',price:1238}]}
 assert.deepEqual(readOperatorCatalogue(merchScope,merch),merch)
 assert.equal(readOperatorCatalogue(merchScope,{...merch,tariff:bar.tariff}),null)
})

test('operator catalogue accepts only a boolean indicator, not inline photo bytes or caller-supplied URLs',()=>{
 const image={...tile,hasPhoto:true}
 assert.equal(readOperatorCatalogue(scope,{...bar,tiles:[image]})?.tiles[0].hasPhoto,true)
 assert.equal(readOperatorCatalogue(scope,{...bar,tiles:[{...tile,hasPhoto:false}]})?.tiles[0].hasPhoto,undefined)
 for(const additional of [{hasPhoto:'/any'},{jpeg:'/9j/4AAA/9k='},{imageSrc:'https://example.invalid'}])
  assert.equal(readOperatorCatalogue(scope,{...bar,tiles:[{...tile,...additional}]}),null)
})

test('a saved but non-payable Tokens tariff cannot activate a signed register catalogue',()=>{
 const tokenScope={...scope,station:'tokens'}
 const tariff={voucherCents:1,vouchersPerStrip:5,minimumCents:1000,amounts:[1,2],revision:1}
 const payload={...tokenScope,tariff,tiles:[]}
 assert.deepEqual(readOperatorCatalogue(tokenScope,payload),payload)
 for(const variant of [{...tariff,amounts:[1]},{...tariff,minimumCents:1100,amounts:[1100]}]){
  assert.equal(readOperatorCatalogue(tokenScope,{...payload,tariff:variant}),null)
 }
})
