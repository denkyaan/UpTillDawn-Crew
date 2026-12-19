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
