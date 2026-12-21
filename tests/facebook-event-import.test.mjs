import test from 'node:test'
import assert from 'node:assert/strict'
import {fetchFacebookEventInfo} from '../lib/facebook-event.ts'

const url='https://www.facebook.com/events/1234/'
const script=value=>'<script type="application/ld+json">'+value+'</script>'
const html=(context,body)=>context.mock.method(globalThis,'fetch',async input=>{
 assert.equal(input,url)
 return new Response(body,{headers:{'content-type':'text/html'}})
})

test('quoted titles and venue names do not discard structured Facebook event details',async t=>{
 const mock=html(t,script(JSON.stringify({'@graph':[{'@type':'Organization'},{'@type':['Thing','Event'],
  name:'Night &quot;One&quot; &amp; Friends',location:{name:'Hall &quot;A&quot;',address:{streetAddress:'Teststraat 1',postalCode:'3000',addressLocality:'Leuven'}},
  startDate:'2026-12-20T21:00:00+01:00',endDate:'2026-12-21T04:30:00+01:00',image:[{url:'https://example.invalid/fixture.jpg'}],
 }]})))
 const event=await fetchFacebookEventInfo(url)
 assert.equal(mock.mock.callCount(),1)
 assert.deepEqual(event,{sourceUrl:url+'#upt-image=https://example.invalid/fixture.jpg',name:'Night "One" & Friends',
  venue:'Hall "A"',address:'Teststraat 1, 3000, Leuven',startAt:'2026-12-20T20:00:00.000Z',
  endAt:'2026-12-21T03:30:00.000Z',imageUrl:'https://example.invalid/fixture.jpg'})
})

test('literal entity-looking names are kept and address parts have one separator',async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'Atelier &amp;quot;Lumière&amp;quot; &amp; Scène',
  location:{name:' Halle &quot;Nord&quot; ',address:{streetAddress:'  Rue des Fêtes 1 ',postalCode:' 1000 ',addressLocality:' Bruxelles  ',addressRegion:' ',addressCountry:' BE '}},
 })))
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.name,'Atelier &quot;Lumière&quot; & Scène')
 assert.equal(event.venue,'Halle "Nord"')
 assert.equal(event.address,'Rue des Fêtes 1, 1000, Bruxelles, BE')
})

test('fallback preserves the literal spelling of an entity in the event title',async t=>{
 html(t,`<meta property="og:title" content="Werkplaats &amp;lt;3 &amp; zomer | Facebook">`)
 assert.equal((await fetchFacebookEventInfo(url)).name,'Werkplaats &lt;3 & zomer')
})

test('whole-script HTML escaping still imports and invalid earlier scripts are skipped',async t=>{
 const metadata={'@type':'Event',name:'Fictional gig',location:{name:'Hall B',address:'Teststraat 2'},startDate:1797796800}
 html(t,script('invalid json')+script(JSON.stringify(metadata).replaceAll('"','&quot;')))
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.name,'Fictional gig')
 assert.equal(event.address,'Teststraat 2')
 assert.equal(event.startAt,new Date(1797796800*1000).toISOString())
 assert.equal(event.endAt,null)
})

test('HTML metadata fallback preserves ordinary apostrophes, quotes and attribute order',async t=>{
 html(t,`<!doctype html>
  <meta content="DJ's Night &amp; Friends | Facebook" property="og:title">
  <meta PROPERTY='og:image' CONTENT="https://example.invalid/night.jpg">
 `)
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.name,"DJ's Night & Friends")
 assert.equal(event.imageUrl,'https://example.invalid/night.jpg')
})

test('fallback accepts quotes and greater-than inside the matching attribute delimiters',async t=>{
 html(t,`<meta property='og:title' content='Stage "B" > Stage "A" &amp; Friends'>
  <meta data-property='og:image' content='https://example.invalid/not-a-real-og-image.jpg'>`)
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.name,'Stage "B" > Stage "A" & Friends')
 assert.equal(event.imageUrl,null)
})

test('fallback skips blank metadata, supports HTML name attributes and does not infer a missing photo',async t=>{
 html(t,`<meta property=og:title content='  '>
  <meta content='  Open &gt; Close  ' name=og:title>
  <meta property='og:image' content='relative-image.jpg'>`)
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.name,'Open > Close')
 assert.equal(event.imageUrl,null)
 assert.equal(event.sourceUrl,url)
})

test('a blank structured title does not discard the confirmed metadata title',async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'   '}) )+"<meta name='og:title' content='Visible name | Facebook'>")
 assert.equal((await fetchFacebookEventInfo(url)).name,'Visible name')
})

test('fallback reads correctly quoted seconds and milliseconds without inventing timestamps from partial numbers',async t=>{
 html(t,`<meta property="og:title" content="Fictional gig">
  <script>const item={"event_start_timestamp": 17977968000000,
   "start_timestamp": 1797796800, 'event_end_timestamp' : "1797800400000"}</script>`)
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.name,'Fictional gig')
 assert.equal(event.startAt,new Date(1797796800000).toISOString())
 assert.equal(event.endAt,new Date(1797800400000).toISOString())
})
test('unconfirmed calendar days or absent timezones cannot pre-fill a different event time', async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'Fictional gig',
  startDate:'2026-02-31T21:00:00+01:00',endDate:'2026-12-21T04:30:00',
 })))
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.startAt,null)
 assert.equal(event.endAt,null)
 assert.equal(event.name,'Fictional gig')
})
test('metadata fallback remains usable when structured dates are not confirmed',async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'Fictional gig',
  startDate:'2026-12-20',endDate:'2026-12-20T24:00:00Z',
 }))+ `<script>const fallback={"startTimestamp":"1797796800","end_time":1797800400000}</script>`)
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.startAt,'2026-12-20T20:00:00.000Z')
 assert.equal(event.endAt,'2026-12-20T21:00:00.000Z')
})

test('redirects share one import time limit, including a stalled response body',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const moved='https://www.facebook.com/events/5678/'
 let requestSignal,reading
 const atBody=new Promise(resolve=>{reading=resolve})
 let bodyCancelled=false
 const mock=t.mock.method(globalThis,'fetch',async(input,options)=>{
  if(input===url){requestSignal=options.signal;return Response.redirect(moved)}
  assert.equal(input,moved)
  assert.equal(options.signal,requestSignal)
  return new Response(new ReadableStream({
   pull(){reading();return new Promise(()=>{})},
   cancel(){bodyCancelled=true},
  },{highWaterMark:0}),{headers:{'content-type':'text/html'}})
 })
 const result=fetchFacebookEventInfo(url)
 const rejection=assert.rejects(result,{name:'TimeoutError'})
 await atBody
 t.mock.timers.tick(7999)
 assert.equal(requestSignal.aborted,false)
 t.mock.timers.tick(1)
 await rejection
 assert.equal(bodyCancelled,true)
 assert.equal(requestSignal.aborted,true)
 assert.equal(mock.mock.callCount(),2)
})

test('dismissed import stops promptly and a late redirect cannot start another read',async t=>{
 const controller=new AbortController()
 let finish,requestSignal
 const mock=t.mock.method(globalThis,'fetch',async(_input,options)=>{
  requestSignal=options.signal
  return new Promise(resolve=>{finish=resolve})
 })
 const result=fetchFacebookEventInfo(url,controller.signal)
 const rejection=assert.rejects(result,{name:'AbortError'})
 await Promise.resolve()
 controller.abort()
 await rejection
 assert.ok(requestSignal.aborted)
 finish(Response.redirect('https://www.facebook.com/events/5678/'))
 await new Promise(resolve=>setImmediate(resolve))
 await assert.rejects(fetchFacebookEventInfo(url,controller.signal),{name:'AbortError'})
 assert.equal(mock.mock.callCount(),1)
})

test('oversized previews remain rejected even if stopping the stream never confirms',async t=>{
 let cancelled=false
 t.mock.method(globalThis,'fetch',async()=>new Response(new ReadableStream({
  start(stream){stream.enqueue(new Uint8Array(4_000_001))},
  cancel(){cancelled=true;return new Promise(()=>{})},
 }),{headers:{'content-type':'text/html'}}))
 await assert.rejects(fetchFacebookEventInfo(url),/te groot/)
 assert.equal(cancelled,true)
})

test('structured event import preserves a confirmed address without inventing a venue or thumbnail',async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'Synthetic fixture',location:{
  address:{streetAddress:'Teststraat 3',postalCode:3000,addressLocality:'Leuven',addressRegion:' ',addressCountry:'BE'},
 },startDate:1797796800000,endDate:8_640_000_000_000_001,image:{caption:'not a URL'}})))
 assert.deepEqual(await fetchFacebookEventInfo(url),{
  sourceUrl:url,name:'Synthetic fixture',venue:null,address:'Teststraat 3, Leuven, BE',
  startAt:'2026-12-20T20:00:00.000Z',endAt:null,imageUrl:null,
 })
})

test('incomplete structured place information does not get replaced by an unrelated event',async t=>{
 html(t,script(JSON.stringify([{'@type':'Organization'},{wrapper:{'@type':'Event',name:'Primary fixture',location:{name:' Main room ',address:' '},image:' https://example.invalid/main.jpg '}},{'@type':'Event',name:'Other fixture',location:{address:'Do not import'}}])))
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.name,'Primary fixture')
 assert.equal(event.venue,'Main room')
 assert.equal(event.address,null)
 assert.equal(event.imageUrl,'https://example.invalid/main.jpg')
})

test('an unfinished provider redirect or unavailable HTML cannot be presented as a completed event preview',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async input=>{
  assert.equal(input,url)
  return response
 })
 let response=new Response(null,{status:302})
 await assert.rejects(fetchFacebookEventInfo(url),/kon niet worden geopend/)
 response=new Response(null,{status:503})
 await assert.rejects(fetchFacebookEventInfo(url),/kon niet worden geopend/)
 response=new Response('{}',{headers:{'content-type':'application/json'}})
 await assert.rejects(fetchFacebookEventInfo(url),/geen geldige evenementpagina/)
 assert.equal(mock.mock.callCount(),3)
})

test('a stale structured photo does not mask the valid event thumbnail in page metadata',async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'Main stage fixture',image:'/photos/unavailable.jpg'}))+
  '<meta property="og:image" content="https://example.invalid/fixture-thumbnail.jpg">')
 assert.deepEqual(await fetchFacebookEventInfo(url),{
  sourceUrl:url+'#upt-image=https://example.invalid/fixture-thumbnail.jpg',name:'Main stage fixture',
  venue:null,address:null,startAt:null,endAt:null,imageUrl:'https://example.invalid/fixture-thumbnail.jpg',
 })
})

test('inconsistent provider end times never autofill an event ending before it starts',async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'After midnight fixture',startDate:'2026-12-20T23:00:00+01:00',
  endDate:'2026-12-20T22:00:00+01:00'}))+'<script>const event={"event_end_timestamp":1797796800,"endTimestamp":1797818400}</script>')
 const result=await fetchFacebookEventInfo(url)
 assert.equal(result.startAt,'2026-12-20T22:00:00.000Z')
 assert.equal(result.endAt,'2026-12-21T02:00:00.000Z')
})

test('an unconfirmed end time stays empty while the event name and start are preserved',async t=>{
 html(t,script(JSON.stringify({'@type':'Event',name:'Start-only fixture',startDate:'2026-12-20T23:00:00+01:00',
  endDate:'2026-12-20T23:00:00+01:00'}))+'<script>const event={"endTimestamp":1797796800}</script>')
 const result=await fetchFacebookEventInfo(url)
 assert.equal(result.startAt,'2026-12-20T22:00:00.000Z')
 assert.equal(result.endAt,null)
 assert.equal(result.name,'Start-only fixture')
})

test('import keeps the first usable image in a structured event image list',async t=>{
 const expected='https://images.example.com/confirmed.jpg'
 t.mock.method(globalThis,'fetch',async()=>new Response(`
  <meta property="og:image" content="https://images.example.com/generic.jpg">
  <script type="application/ld+json">${JSON.stringify({
    '@type':'Event',image:[null,{'url':' '},'http://images.example.com/unusable.jpg',{url:expected},'https://images.example.com/later.jpg'],
  })}</script>
 `,{headers:{'content-type':'text/html'}}))
 const event=await fetchFacebookEventInfo(url)
 assert.equal(event.imageUrl,expected)
 assert.equal(event.sourceUrl,`${url}#upt-image=${expected}`)
})

test('the public preview keeps a single selected event from structured lists with incomplete entries',async t=>{
 const fixture={
  '@graph':[false,null,'metadata',[null],{
   '@type':'Event',name:' Venue change | Facebook ',location:{name:' ',address:{postalCode:'3000',addressRegion:'Vlaams-Brabant'}},
   startDate:'2028-02-29T23:59+0100',endDate:'2028-03-01T04:05:06.123456+01:00',
  },{'@type':'Event',name:'Do not merge later event'}],
 }
 html(t,script(JSON.stringify(fixture)))
 const result=await fetchFacebookEventInfo(url)
 assert.deepEqual(result,{
  sourceUrl:url,name:'Venue change',venue:null,address:'3000, Vlaams-Brabant',imageUrl:null,
  startAt:'2028-02-29T22:59:00.000Z',endAt:'2028-03-01T03:05:06.123Z',
 })
})

test('incomplete location fields stay editable without discarding the name and confirmed date',async t=>{
 const mock=t.mock.method(globalThis,'fetch',async()=>new Response(script(JSON.stringify(metadata)),{
  headers:{'content-type':'application/xhtml+xml; charset=utf-8'},
 }))
 let metadata
 const date='2026-01-01T00:00:00+14:00'
 for(const [location, venue] of [[undefined,null],[null,null],[{name:' Main Hall '},'Main Hall'],[{name:'Main Hall',address:{}},'Main Hall'],[{name:'Main Hall',address:42},'Main Hall']]){
  metadata={'@type':'Event',name:'Fictional imported event',startDate:date,location}
  const out=await fetchFacebookEventInfo(url)
  assert.equal(out.name,'Fictional imported event')
  assert.equal(out.startAt,'2025-12-31T10:00:00.000Z')
  assert.equal(out.venue,venue)
  assert.equal(out.address,null)
 }
 assert.equal(mock.mock.callCount(),5)
})

test('an empty provider body or document with no explicit content type never invents event fields',async t=>{
 let response=new Response(null,{status:204})
 t.mock.method(globalThis,'fetch',async()=>response)
 const blank={sourceUrl:url,name:null,venue:null,address:null,startAt:null,endAt:null,imageUrl:null}
 assert.deepEqual(await fetchFacebookEventInfo(url),blank)
 response=new Response(new TextEncoder().encode('<meta property="og:title" content="Fictional link without a MIME header">'))
 assert.equal((await fetchFacebookEventInfo(url)).name,'Fictional link without a MIME header')
})

test('a renamed event can follow ordinary relative provider redirects and keeps its returned canonical URL',async t=>{
 const next='https://www.facebook.com/events/2222/'
 const last='https://www.facebook.com/events/3333/'
 const response=new Response('<meta property="og:title" content="Current event">',{headers:{'content-type':'text/html'}})
 Object.defineProperty(response,'url',{value:last})
 const mock=t.mock.method(globalThis,'fetch',async(input,options)=>{
  assert.equal(options.redirect,'manual')
  if(input===url)return new Response(null,{status:301,headers:{location:'/events/2222/'}})
  if(input===next)return new Response(null,{status:302,headers:{location:'/events/3333/'}})
  assert.equal(input,last)
  return response
 })
 assert.equal((await fetchFacebookEventInfo(url)).sourceUrl,last)
 assert.deepEqual(mock.mock.calls.map(call=>call.arguments[0]),[url,next,last])
})
