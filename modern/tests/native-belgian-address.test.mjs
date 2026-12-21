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

test('lookup distinguishes an offline or indeterminate address service from a confirmed empty search and retries only on request',async t=>{
 const calls=[]
 const outcomes=[()=>{throw new TypeError('Network unavailable')},
  ()=>new Response(null,{status:503}),()=>response({results:[{lat:50.8,lon:4.7}]}),
  ()=>response({results:[]}),()=>response({results:[{lat:50.8,lon:4.7,formatted:'Leuven, België'}]})]
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  calls.push([new URL(url).pathname,init.signal])
  return outcomes.shift()()
 })
 const attempt=()=>nativeGeoapifyAutocompleteResponse(signed(),request(' Leuven '),'local-fixture-key',false)
 for(let i=0;i<3;i++){
  const result=await attempt()
  assert.equal(result.status,502)
  assert.deepEqual(await result.json(),{error:'Locaties konden niet worden opgezocht.'})
  assert.equal(calls.length,i+1)
 }
 assert.deepEqual(await (await attempt()).json(),{results:[]})
 const recovered=await (await attempt()).json()
 assert.deepEqual(recovered.results.map(row=>[row.formatted,row.latitude,row.longitude]),[['Leuven, België',50.8,4.7]])
 assert.deepEqual(calls.map(([path])=>path),Array(5).fill('/v1/geocode/autocomplete'))
 assert.equal(new Set(calls.map(([,signal])=>signal)).size,5)
})

test('autocomplete normalizes street or locality results, preserves accented terms, and limits duplicates to one suggestion',async t=>{
 const variants=[
  {place_id:'  building-1 ',lat:50.81,lon:4.71,address_line1:'Rue de l’Église 4',address_line2:'1300 Wavre',
   street:'Rue de l’Église',housenumber:'4',postcode:'1300',city:'Wavre',country_code:'be',result_type:'building'},
  {place_id:'building-1',lat:50.82,lon:4.71,formatted:'Duplicate result'},
  {lat:50.70,lon:4.20,address_line1:'Braine',town:'Braine',country_code:'Belgium'},
  {lat:50.71,lon:4.21,name:'Village',formatted:'Village, België',village:'Village',country_code:'BE'},
  {lat:50.72,lon:4.22,formatted:'Other 1'},{lat:50.73,lon:4.23,formatted:'Other 2'},
  {lat:50.74,lon:4.24,formatted:'Other 3'},{lat:50.75,lon:4.25,formatted:'Extra'},
 ]
 const queries=[]
 t.mock.method(globalThis,'fetch',async url=>{
  const parsed=new URL(url)
  queries.push([parsed.searchParams.get('text'),parsed.searchParams.get('lang')])
  return response({results:variants})
 })
 for(const language of ['NL-be','fr-BE','EN','de','es','']){
  const url=new URL(request(' Rue de l’Église 4 & Wavre ').url)
  url.searchParams.set('lang',language)
  const out=await nativeGeoapifyAutocompleteResponse(signed(),new Request(url),'local-fixture-key',false)
  assert.equal(out.status,200)
  const {results}=await out.json()
  assert.equal(results.length,6)
  assert.deepEqual(results.slice(0,3).map(row=>[row.id,row.formatted,row.streetAddress,row.city,row.countryCode,row.resultType]),[
   ['building-1','Rue de l’Église 4, 1300 Wavre','Rue de l’Église 4','Wavre','BE','building'],
   ['50.7:4.2:2','Braine','Braine','Braine','','unknown'],
   ['50.71:4.21:3','Village, België','','Village','BE','unknown'],
  ])
  assert.equal(results.at(-1).formatted,'Other 3')
 }
 assert.deepEqual(queries,['nl','fr','en','de','nl','nl'].map(lang=>['Rue de l’Église 4 & Wavre',lang]))
})

test('autocomplete waits for active cooldown before retry and reports the configured delay or safe fallback',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>response({results:[]}))
 for(const [retryValue,retryAfter] of [[4,'4'],[0,'60'],[1.5,'60'],['4','60'],[undefined,'60']]){
  const db={rpc:addressRpc(async name=>({data:name==='upt_is_approved'?true:{allowed:false,retry_after:retryValue},error:null}))}
  const out=await nativeGeoapifyAutocompleteResponse(db,request('Leuven'),'local-fixture-key')
  assert.equal(out.status,429)
  assert.equal(out.headers.get('retry-after'),retryAfter)
  assert.equal(out.headers.get('cache-control'),'no-store')
 }
 assert.equal(mock.mock.callCount(),0)
 const out=await nativeGeoapifyAutocompleteResponse(signed(),request('Leuven'),'local-fixture-key')
 assert.equal(out.status,200)
 assert.equal(out.headers.has('retry-after'),false)
 assert.equal(mock.mock.callCount(),1)
})

test('Belgian map search retains real place suggestions without treating centroids or incomplete labels as street addresses',async t=>{
 let batch=[]
 const calls=t.mock.method(globalThis,'fetch',async()=>response(batch))
 const lookup=()=>nativeGeoapifyAutocompleteResponse(signed(),request('Fixtureplein'),'',true)
 batch=[
  row('  Fixtureplein 5, 1000 Brussel  ','addressId','real-house',[2.4,49.4]),
  row('1000 Brussel','addressId','postcode-only',[6.5,51.6]),
  row('Fixture station','featureId','station-no-city'),
  row('Fixtureplein 5, 1000 Brussel','addressId','duplicate-geometry',[4,51.60001]),
  row('Fixtureplein 6, 1000 Brussel','addressId','wrong-coordinate-type',['4.3',50.8]),
  {...row('Fixtureplein 6, 1000 Brussel','streetId','street-centroid'),addressId:'   '},
 ]
 const first=await lookup()
 assert.equal(first.status,200)
 assert.equal(first.headers.get('cache-control'),'no-store')
 assert.deepEqual((await first.json()).results.map(({id,name,streetAddress,city,postalCode,resultType,longitude,latitude})=>
  [id,name,streetAddress,city,postalCode,resultType,longitude,latitude]),[
  ['ngi:addressId:real-house','Fixtureplein 5','Fixtureplein 5','Brussel','1000','ngi-address',2.4,49.4],
  ['ngi:addressId:postcode-only','Brussel','','Brussel','1000','ngi-address',6.5,51.6],
  ['ngi:featureId:station-no-city','Fixture station','','','','ngi-place',4.39215291,50.84586241],
  ['ngi:streetId:street-centroid','Fixtureplein 6','','Brussel','1000','ngi-street',4.39215291,50.84586241],
 ])
 batch=[row('A'.repeat(501),'addressId','long-label'),row('Fixtureplein','addressId','a'.repeat(241)),
  {...row('Fixtureplein','featureId','point'),geometry:{type:'MultiPoint',coordinates:[[4.3,50.8]]}}]
 const unavailable=await lookup()
 assert.equal(unavailable.status,502)
 assert.deepEqual(await unavailable.json(),{error:'Locaties konden niet worden opgezocht.'})
 batch=[]
 const empty=await lookup()
 assert.equal(empty.status,200)
 assert.deepEqual(await empty.json(),{source:'ngi-be',results:[]})
 assert.equal(calls.mock.callCount(),3)
})

test('Belgian map lookup never picks an arbitrary address for inconsistent duplicate identities',async t=>{
 const first=row('Fixtureplein 5, 1000 Brussel','addressId','disputed')
 const differentLabel=row('Fixtureplein 6, 1000 Brussel','addressId','disputed')
 const differentPoint=row('Fixtureplein 5, 1000 Brussel','addressId','disputed',[4.4,50.9])
 const differentLatitude=row('Fixtureplein 5, 1000 Brussel','addressId','disputed',[4.39215291,50.9])
 const differentLongitude=row('Fixtureplein 5, 1000 Brussel','addressId','disputed',[4.4,50.84586241])
 const known=row('Fixtureplein 7, 1000 Brussel','addressId','known')
 let payload=[]
 const transport=t.mock.method(globalThis,'fetch',async()=>response(payload))
 for(const language of ['nl','fr','en','de']){
  const page=new URL(request('Fixtureplein').url)
  page.searchParams.set('lang',language)
  const lookup=()=>nativeGeoapifyAutocompleteResponse(signed(),new Request(page),'',true)
  for(const duplicate of [differentLabel,differentLatitude,differentLongitude]){
   payload=[first,duplicate,known,differentPoint,first,known]
   const recovered=await lookup()
   assert.equal(recovered.status,200)
   assert.deepEqual((await recovered.json()).results.map(x=>[x.id,x.streetAddress]),[['ngi:addressId:known','Fixtureplein 7']])
  }
  payload=[differentPoint,first,differentLabel]
  const unavailable=await lookup()
  assert.equal(unavailable.status,502)
  assert.equal(unavailable.headers.get('cache-control'),'no-store')
  payload=[first,first]
  const identified=await lookup()
  assert.equal(identified.status,200)
  assert.deepEqual((await identified.json()).results.map(x=>x.streetAddress),['Fixtureplein 5'])
 }
 assert.equal(transport.mock.callCount(),20)
})
