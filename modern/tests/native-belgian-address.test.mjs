import {addressRpc} from './fixtures/address-rpc.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {nativeGeoapifyAutocompleteResponse} from '../src/api/native-standalone-routes.ts'
import {searchBelgianAddresses} from '../src/api/native-belgian-address.ts'

const row=(fullName,kind,id,coordinates=[4.39215291,50.84586241])=>({fullName,[kind]:id,geometry:{type:'Point',coordinates}})
const cities=[
 row('Grote Markt, 3000 LEUVEN','streetId','nl-fixture',[4.70138887,50.8790949]),
 row('Avenue de Cortenbergh 115, 1000 Bruxelles','addressId','fr-fixture'),
 row('Gare de Liège-Guillemins, 4000 Liège','featureId','place-fixture',[5.56692452,50.62388514]),
 row('4700 Eupen','municipalityId','de-fixture',[6.02735,50.63012]),
]
const signed=(approve=true,allow=true)=>({rpc:addressRpc(async name=>({data:name==='upt_is_approved'?approve:{allowed:allow},error:null}))})
const request=q=>new Request('https://uptilldawn-main.uptilldawn.workers.dev/api/geocode/autocomplete?'+new URLSearchParams({q,lang:'fr'}))
const response=(rows=cities)=>Response.json(rows)

test('keyless Belgian lookup stays signed and throttled; only the fixed public provider receives the query',async t=>{
 const calls=[]
 t.mock.method(globalThis,'fetch',async(u,init)=>{calls.push([new URL(u),init]);return response()})
 assert.equal((await nativeGeoapifyAutocompleteResponse(signed(false),request('Leuven'),'',true)).status,403)
 assert.equal((await nativeGeoapifyAutocompleteResponse(signed(true,false),request('Leuven'),'',true)).status,429)
 assert.equal((await nativeGeoapifyAutocompleteResponse(signed(),request('Leuven'),'',false)).status,503)
 assert.equal((await nativeGeoapifyAutocompleteResponse(signed(),request('Le'),'',true)).status,200)
 assert.equal((await nativeGeoapifyAutocompleteResponse(signed(),request('a'.repeat(201)),'',true)).status,400)
 assert.equal(calls.length,0)
 const q='Grote Markt & Leuven'
 const out=await nativeGeoapifyAutocompleteResponse(signed(),request(q),'',true)
 assert.equal(out.status,200)
 assert.equal(out.headers.get('cache-control'),'no-store')
 assert.equal(calls.length,1)
 const [url,init]=calls[0]
 assert.equal(url.origin,'https://geosearch.ngi.be')
 assert.equal(url.pathname,'/suggestions')
 assert.deepEqual(Object.fromEntries(url.searchParams),{q,projection:'4326',count:'6',fullGeometries:'false'})
 assert.deepEqual(init.headers,{Accept:'application/json'})
 assert.equal(init.redirect,'manual')
 const body=await out.json()
 assert.equal(body.source,'ngi-be')
 assert.deepEqual(body.results.map(x=>[x.streetAddress,x.postalCode,x.city,x.resultType]),[
  ['','3000','LEUVEN','ngi-street'],['Avenue de Cortenbergh 115','1000','Bruxelles','ngi-address'],
  ['','4000','Liège','ngi-place'],['','4700','Eupen','ngi-municipality'],
 ])
 assert.ok(body.results.every(x=>x.countryCode==='BE'))
})

test('keeps preferred configured Geoapify and treats invalid Belgian payloads as errors, not false no-results',async t=>{
 let data
 const urls=[]
 t.mock.method(globalThis,'fetch',async (url,init)=>{
  const u=new URL(url)
  urls.push(u.origin)
  if(u.origin==='https://api.geoapify.com')return response({results:[]})
  if(data==='redirect'){
   assert.equal(init.redirect,'manual')
   return new Response('',{status:302,headers:{Location:'https://example.test'}})
  }
  return response(data)
 })
 assert.deepEqual(await (await nativeGeoapifyAutocompleteResponse(signed(),request('Leuven'),'existing-test-key',true)).json(),{results:[]})
 assert.deepEqual(urls,['https://api.geoapify.com'])
 for(const bad of [{rows:[]},[row('Leuven','streetId','bad',[50,4])],
  new Array(7).fill(cities[0]),[{fullName:'x'.repeat(65536)}],'redirect']){
  data=bad
  await assert.rejects(searchBelgianAddresses('Leuven',new AbortController().signal))
 }
 assert.ok(urls.slice(1).every(origin=>origin==='https://geosearch.ngi.be'))
 data=[cities[0],cities[0]]
 assert.equal((await searchBelgianAddresses('Leuven',new AbortController().signal)).length,1)
 data=[]
 assert.deepEqual(await searchBelgianAddresses('Other',new AbortController().signal),[])
})

test('pending lookup configuration times out without sending a late address',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let start,finish
 const started=new Promise(resolve=>{start=resolve})
 const fetchMock=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected provider')})
 const pending=nativeGeoapifyAutocompleteResponse(signed(),request('Leuven'),()=>
  new Promise(resolve=>{finish=resolve;start()}),true)
 await started
 t.mock.timers.tick(1500)
 assert.equal((await pending).status,503)
 finish('')
 await Promise.resolve()
 assert.equal(fetchMock.mock.callCount(),0)
})

test('keyless lookup also stops reading a stalled provider response',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let cancelCount=0,start
 const started=new Promise(resolve=>{start=resolve})
 t.mock.method(globalThis,'fetch',async()=>{
  start()
  return new Response(new ReadableStream({pull(){return new Promise(()=>{})},cancel(){cancelCount++}}))
 })
 const pending=nativeGeoapifyAutocompleteResponse(signed(),request('Leuven'),'',true)
 await started
 t.mock.timers.tick(5000)
 assert.equal((await pending).status,502)
 assert.equal(cancelCount,1)
})

test('Belgian address search keeps a valid suggestion when other results are unusable',async t=>{
 const calls=[]
 const controller=new AbortController()
 const preview=row('Leuven Centrum','addressId','no-postal-code')
 const localityOnly=row('3000 Leuven','municipalityId','municipality')
 const full=row('Jan van Stopenberghestraat 2, 3000 Leuven','addressId','valid')
 const responses=[null,{...full,geometry:{type:'Point',coordinates:[4.7]}},row('Fictional town','streetId','not-in-belgium',[7,51]),
  row('\tInvalid label','streetId','bad-label'),{...full,addressId:'',featureId:''},preview,localityOnly,full]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls.push([String(url),init])
  return response(responses.slice(0,6))
 })
 assert.deepEqual(await searchBelgianAddresses('ab',controller.signal),[])
 await assert.rejects(searchBelgianAddresses('a'.repeat(201),controller.signal),/invalid_belgian_lookup_length/)
 assert.deepEqual(calls,[])
 const [partial]=await searchBelgianAddresses('Leuven',controller.signal)
 assert.deepEqual([partial.name,partial.addressLine1,partial.addressLine2,partial.streetAddress,partial.postalCode,partial.city],
  ['Leuven Centrum','Leuven Centrum','','','',''])
 responses.splice(0,6)
 const [municipality,address]=await searchBelgianAddresses('Leuven',controller.signal)
 assert.deepEqual([municipality.name,municipality.streetAddress,municipality.addressLine2],['Leuven','','3000 Leuven'])
 assert.deepEqual([address.name,address.streetAddress,address.postalCode,address.city],
  ['Jan van Stopenberghestraat 2','Jan van Stopenberghestraat 2','3000','Leuven'])
 assert.equal(calls.length,2)
})
