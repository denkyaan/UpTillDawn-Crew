import assert from 'node:assert/strict'
import test from 'node:test'
import {addressLookupProviderNotice,fetchAddressSuggestions} from '../lib/address-suggestions.ts'

const clock=(t)=>t.mock.timers.enable({apis:['setTimeout']})
const fetchStub=(t,implementation)=>t.mock.method(globalThis,'fetch',implementation)
const base={id:'fixture-address',formatted:'Teststraat 1, 3000 Leuven',latitude:50.8798,longitude:4.7005}
const body=(payload,status=200)=>new Response(JSON.stringify(payload),{status,headers:{'Content-Type':'application/json'}})

for(const locale of ['nl','fr','en','de']){
 test('address lookup in '+locale+' uses one uncached same-origin request and maps optional address fields',async t=>{
  const query='Teststraat 1, Leuven & omgeving'
  const spy=fetchStub(t,(path,options)=>{
   const url=new URL(path,'http://127.0.0.1')
   assert.equal(url.origin,'http://127.0.0.1')
   assert.equal(url.pathname,'/api/geocode/autocomplete')
   assert.deepEqual(Object.fromEntries(url.searchParams),{q:query,lang:locale})
   assert.equal(options.cache,'no-store')
   assert.equal(options.headers.Accept,'application/json')
   assert.equal(options.signal.aborted,false)
   return body({results:[{...base,city:'Leuven',postalCode:'3000',countryCode:'BE'}]})
  })
  assert.deepEqual(await fetchAddressSuggestions(query,locale,new AbortController().signal),{
   kind:'found',suggestions:[{...base,name:'',addressLine1:'',addressLine2:'',resultType:'',
    streetAddress:'',postalCode:'3000',city:'Leuven',countryCode:'BE'}],
  })
  assert.equal(spy.mock.callCount(),1)
  assert.match(addressLookupProviderNotice[locale],/Geoapify/)
 })
}
test('address lookup distinguishes no matches, missing provider setup and unavailable service',async t=>{
 const cases=[
  [body({results:[]}),{kind:'found',suggestions:[]}],
  [body({code:'lookup_unconfigured'},503),{kind:'unconfigured'}],
  [body({code:'lookup_unconfigured'},502),{kind:'unavailable'}],
  [body({code:'lookup_unavailable'},503),{kind:'unavailable'}],
  [new Response('<html>Unavailable</html>',{status:502}),{kind:'unavailable'}],
 ]
 for(const [response,result] of cases){
  const stub=fetchStub(t,()=>response)
  try{assert.deepEqual(await fetchAddressSuggestions('Fixture','nl',new AbortController().signal),result)}
  finally{stub.mock.restore()}
 }
})
test('address lookup refuses invalid or duplicate suggestions instead of showing an empty list',async t=>{
 const malformed=[
  null,[],{},{results:null},{results:[null]},{results:[[]]},
  {results:[base,base]},{results:Array.from({length:7},(_,i)=>({...base,id:String(i)}))},
  ...[
   {id:''},{id:1},{formatted:' '},{formatted:null},{latitude:91},{latitude:'50.8'},
   {longitude:-181},{longitude:null},{postalCode:3000},{city:null},{countryCode:'Belgium'},
  ].map(change=>({results:[{...base,...change}]})),
 ]
 for(const payload of malformed){
  const stub=fetchStub(t,()=>body(payload))
  try{assert.deepEqual(await fetchAddressSuggestions('Fixture','fr',new AbortController().signal),{kind:'unavailable'})}
  finally{stub.mock.restore()}
 }
})
test('a replaced address field does not query again after cancellation or use a late decoded response',async t=>{
 let finish,requestSignal
 const stub=fetchStub(t,(_path,options)=>{
  requestSignal=options.signal
  return {ok:true,status:200,json:()=>new Promise(resolve=>{finish=resolve})}
 })
 const ctrl=new AbortController()
 const lookup=fetchAddressSuggestions('Fixture','de',ctrl.signal)
 await new Promise(setImmediate)
 ctrl.abort()
 assert.equal(requestSignal.aborted,true)
 finish({results:[base]})
 assert.deepEqual(await lookup,{kind:'unavailable'})
 assert.deepEqual(await fetchAddressSuggestions('Fixture','de',ctrl.signal),{kind:'unavailable'})
 assert.equal(stub.mock.callCount(),1)
})
test('a stalled address response body cancels by the deadline without a second request',async t=>{
 clock(t)
 let requestSignal
 const stub=fetchStub(t,(_path,options)=>{
  requestSignal=options.signal
  return {ok:true,status:200,json:()=>new Promise((_,reject)=>{
   requestSignal.addEventListener('abort',()=>reject(requestSignal.reason),{once:true})
  })}
 })
 const ctrl=new AbortController()
 const lookup=fetchAddressSuggestions('Fixture','en',ctrl.signal)
 await new Promise(setImmediate)
 t.mock.timers.tick(9999)
 assert.equal(requestSignal.aborted,false)
 t.mock.timers.tick(1)
 assert.equal(requestSignal.aborted,true)
 assert.equal(ctrl.signal.aborted,false)
 assert.deepEqual(await lookup,{kind:'unavailable'})
 assert.equal(stub.mock.callCount(),1)
})
test('a decoder that ignores cancellation cannot keep optional address lookup pending',async t=>{
 clock(t)
 let retrieve,requestSignal
 const stub=fetchStub(t,(_path,options)=>{
  requestSignal=options.signal
  return {ok:true,status:200,json:()=>new Promise(resolve=>{retrieve=resolve})}
 })
 const lookup=fetchAddressSuggestions('Fixture','en',new AbortController().signal)
 await new Promise(setImmediate)
 assert.equal(typeof retrieve,'function')
 t.mock.timers.tick(10_000)
 assert.equal(requestSignal.aborted,true)
 assert.deepEqual(await lookup,{kind:'unavailable'})
 retrieve({results:[base]})
 assert.equal(stub.mock.callCount(),1)
})
test('a canceled transport that replies late never starts body decoding',async t=>{
 let respond,decodeCount=0
 const stub=fetchStub(t,()=>new Promise(resolve=>{respond=resolve}))
 const ctrl=new AbortController()
 const lookup=fetchAddressSuggestions('Fixture','nl',ctrl.signal)
 await new Promise(setImmediate)
 ctrl.abort()
 assert.deepEqual(await lookup,{kind:'unavailable'})
 respond({ok:true,status:200,json:()=>{decodeCount++;return {results:[base]}}})
 await new Promise(setImmediate)
 assert.equal(decodeCount,0)
 assert.equal(stub.mock.callCount(),1)
})
