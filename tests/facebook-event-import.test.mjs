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
