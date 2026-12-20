import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
const hook=registerHooks({resolve(specifier,context,nextResolve){
 if(specifier==='server-only')return {url:'data:text/javascript,export%20%7B%7D',shortCircuit:true}
 return nextResolve(specifier,context)
}})
const {autocompleteGeoapify,geocodeGeoapify,drivingRouteGeoapify,drivingMinutesGeoapify}=await import('../lib/geoapify.ts')
hook.deregister()

function fixture(t,replies=[],key='  fake-routing-only  '){
 const previous=process.env.GEOAPIFY_API_KEY
 if(key)process.env.GEOAPIFY_API_KEY=key;else delete process.env.GEOAPIFY_API_KEY
 t.after(()=>previous===undefined?delete process.env.GEOAPIFY_API_KEY:process.env.GEOAPIFY_API_KEY=previous)
 const calls=[]
 t.mock.method(globalThis,'fetch',async(address,options)=>{
  const url=new URL(address)
  assert.equal(url.origin,'https://api.geoapify.com')
  assert.equal(options.cache,'no-store')
  assert.equal(options.headers.Accept,'application/json')
  assert.ok(options.signal instanceof AbortSignal)
  assert.ok(replies.length,'unexpected fetch')
  assert.equal(url.searchParams.get('apiKey'),'fake-routing-only')
  calls.push(url)
  const reply=replies.shift()
  if(reply instanceof Error)throw reply
  return reply
 })
 return calls
}
const place={place_id:'place-fixture',lat:50.8,lon:4.7,name:'Fixture venue',formatted:'Teststraat 7, 3000 Teststad',
 address_line1:'Teststraat 7',address_line2:'3000 Teststad',street:'Teststraat',housenumber:'7',postcode:'3000',city:'Teststad',
 country_code:'be',result_type:'building'}
const from={latitude:50.8,longitude:4.7},to={latitude:50.9,longitude:4.5}
const route=(time,distance)=>Response.json({features:[{properties:{time,distance}}]})

test('tiny searches, empty addresses and invalid setup perform no external work',async t=>{
 const calls=fixture(t,[],'')
 assert.deepEqual(await autocompleteGeoapify(' a '),[])
 assert.equal(await geocodeGeoapify('   '),null)
 await assert.rejects(autocompleteGeoapify('a'.repeat(201)),/Zoekopdracht is te lang/)
 await assert.rejects(geocodeGeoapify('Fixture location'),/nog niet geconfigureerd/)
 assert.deepEqual(calls,[])
})

test('autocomplete normalizes response fields, rejects missing coordinates, and clamps bounds',async t=>{
 const f=fixture(t,[Response.json({results:[place,{address_line1:'No coordinates'},{
  address_line1:'Second test venue',address_line2:'Other village',lat:50,lon:4,country_code:'not-country',town:'Other town'
 },{lat:3,lon:4}]})])
 const rows=await autocompleteGeoapify('  Teststraat & co  ','fr',50)
 assert.deepEqual(rows,[{id:'place-fixture',name:'Fixture venue',formatted:'Teststraat 7, 3000 Teststad',
  addressLine1:'Teststraat 7',addressLine2:'3000 Teststad',latitude:50.8,longitude:4.7,resultType:'building',
  streetAddress:'Teststraat 7',postalCode:'3000',city:'Teststad',countryCode:'BE'},
 {id:'50:4:2',name:'Second test venue',formatted:'Second test venue, Other village',
  addressLine1:'Second test venue',addressLine2:'Other village',latitude:50,longitude:4,
  resultType:'unknown',streetAddress:'Second test venue',postalCode:'',city:'Other town',countryCode:''}])
 assert.equal(f[0].pathname,'/v1/geocode/autocomplete')
 assert.equal(f[0].searchParams.get('text'),'Teststraat & co')
 assert.equal(f[0].searchParams.get('lang'),'fr')
 assert.equal(f[0].searchParams.get('limit'),'10')
})

test('an unknown language uses Dutch; an invalid low limit still asks for one result',async t=>{
 const f=fixture(t,[Response.json({results:[]})])
 assert.deepEqual(await autocompleteGeoapify('Test','xx',0),[])
 assert.equal(f[0].searchParams.get('lang'),'nl')
 assert.equal(f[0].searchParams.get('limit'),'1')
})

test('forward geocoding returns the first usable point or no result in the chosen language',async t=>{
 const f=fixture(t,[Response.json({results:[{lat:'unusable'},place]}),Response.json({results:[]})])
 assert.equal((await geocodeGeoapify(' Teststraat ','de')).id,'place-fixture')
 assert.equal(await geocodeGeoapify('Nowhere','en'),null)
 assert.ok(f.every(url=>url.pathname==='/v1/geocode/search'&&url.searchParams.get('limit')==='1'))
 assert.deepEqual(f.map(url=>url.searchParams.get('lang')),['de','en'])
})

test('an unavailable address service reports failure instead of an empty successful result',async t=>{
 fixture(t,[new Response(null,{status:503}),new Error('fixture network down')])
 await assert.rejects(autocompleteGeoapify('Test'),/Locaties konden niet/)
 await assert.rejects(geocodeGeoapify('Test'),/Locaties konden niet worden opgezocht/)
})

test('driving uses the exact ordered points and reports rounded duration and distance',async t=>{
 const calls=fixture(t,[route(181,789),route(0,0)])
 assert.deepEqual(await drivingRouteGeoapify(from,to),{minutes:4,kilometers:0.79})
 assert.equal(await drivingMinutesGeoapify(from,to),1)
 assert.ok(calls.every(url=>url.pathname==='/v1/routing'&&url.searchParams.get('mode')==='drive'))
 assert.equal(calls[0].searchParams.get('waypoints'),'50.8,4.7|50.9,4.5')
})

test('a refused or invalid route never invents a drive time',async t=>{
 fixture(t,[new Response(null,{status:403}),route(-3,5000),Response.json({features:[]})])
 await assert.rejects(drivingRouteGeoapify(from,to),/Autoroute kon niet/)
 await assert.rejects(drivingRouteGeoapify(from,to),/Autorijtijd kon niet/)
 await assert.rejects(drivingRouteGeoapify(from,to),/Autorijtijd kon niet/)
})

test('a provider response without a real bounded distance cannot book as zero kilometers',async t=>{
 fixture(t,[route(180),route(180,-1),route(180,2000001),route(86401,5000),route(0,0)])
 for(let i=0;i<4;i++)await assert.rejects(drivingRouteGeoapify(from,to),/Autorijtijd kon niet/)
 assert.deepEqual(await drivingRouteGeoapify(from,to),{minutes:1,kilometers:0})
})


test('driver routing does not follow a moved endpoint or accept oversized and malformed replies',async t=>{
 const options=[]
 const responses=[
  new Response(null,{status:302,headers:{location:'https://fixture.invalid/moved'}}),
  Response.json({features:[{properties:{time:500,distance:2500}}],padding:'x'.repeat(1024*1024)}),
  new Response('{not json'),
  route(181,789)
 ]
 const calls=fixture(t,responses)
 const observed=globalThis.fetch
 t.mock.method(globalThis,'fetch',(url,opts)=>{
  options.push(opts.redirect)
  return observed(url,opts)
 })
 await assert.rejects(drivingRouteGeoapify(from,to),/Autoroute kon niet/)
 await assert.rejects(drivingRouteGeoapify(from,to),/Autorijtijd kon niet/)
 await assert.rejects(drivingRouteGeoapify(from,to),/Autorijtijd kon niet/)
 assert.deepEqual(await drivingRouteGeoapify(from,to),{minutes:4,kilometers:0.79})
 assert.deepEqual(options,['manual','manual','manual','manual'])
 assert.equal(calls.length,4)
})
