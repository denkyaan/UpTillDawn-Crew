import test from 'node:test'
import assert from 'node:assert/strict'
import {staffRegisterRequest} from '../lib/venue/staff-register-request.ts'
import {privateStaffRegisterBackend} from '../lib/venue/private-staff-register-backend.ts'

const origin='https://crew.example.invalid'
const prefix='/api/uptilldawn/staff-register'
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={station:'tokens',eventId:id(1),workplaceId:id(2),workSessionId:id(3)}
const ref={...scope,requestId:id(4)}
const receipt={...ref,receiptId:id(5),tariffRevision:1,lines:[{amountCents:500,quantity:2}],originalCents:1000,cashCents:1000,
 issuedVouchers:5,vouchersPerStrip:5,strips:1,looseVouchers:0,redeemedHalfUnits:0}
const tender={...ref,tariffRevision:1,receivedCents:1000,tiles:[{amountCents:500,quantity:2}]}
const catalogue={...scope,tariff:{revision:1,voucherCents:200,minimumCents:1000,vouchersPerStrip:5,amounts:[500,1000]},tiles:[]}
const query=o=>'?'+new URLSearchParams(o)
const request=(path,{body,headers={},method=body===undefined?'GET':'POST',host=origin}={})=>new Request(host+prefix+path,{
 method,headers:{'Sec-Fetch-Site':'same-origin',...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...headers},
 ...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)}),
})
function fixture({signed=true,override={}}={}){
 const auth=[],calls=[]
 const handler=staffRegisterRequest({origin,prefix,authorize:async request=>{
  auth.push(request.method)
  if(!signed)return null
  return {
   discover:async()=>{calls.push(['discover']);return scope},
   catalogue:async scope=>{calls.push(['catalogue',scope]);return catalogue},
   receipt:async ref=>{calls.push(['receipt',ref]);return {status:'found',receipt}},
   checkout:async intent=>{calls.push(['checkout',intent]);return {status:'found',receipt}},
   closeUnbooked:async (ref,clear)=>{calls.push(['close',ref,clear]);return {status:'closed-unbooked',closure:{...ref,status:'closed-unbooked'}}},
   ...override,
  }
 }})
 return {handler,auth,calls}
}

test('register requests admit only the exact origin, path, method and authorized operator',async()=>{
 const bad=fixture({signed:false})
 assert.equal((await bad.handler(request('/active-register'))).status,401)
 assert.deepEqual(bad.calls,[])
 const f=fixture()
 for(const [req,status] of [
  [request('/active-register',{host:'https://other.invalid'}),404],
  [request('/checkout/admin',{body:tender}),404],
  [request('/checkout'),405],
  [request('/receipt'+query(ref),{headers:{'Sec-Fetch-Site':'cross-site'}}),403],
  [request('/checkout',{body:tender,headers:{Origin:'https://other.invalid'}}),403],
  [new Request(origin+prefix+'/checkout',{method:'POST',body:JSON.stringify(tender)}),403],
 ])assert.equal((await f.handler(req)).status,status)
 assert.deepEqual(f.auth,[])
 assert.deepEqual(f.calls,[])
})

test('register accepts strict identifiers, separate manual tender evidence and no caller actor',async()=>{
 const f=fixture()
 for(const req of [
  request('/active-register?actorId='+id(7)),
  request('/catalogue'+query({...scope,actorId:id(7)})),
  request('/catalogue'+query(scope)+'&station=bar'),
  request('/receipt'+query({...ref,requestId:'bad'})),
  request('/checkout',{body:{...tender,actorId:id(7)}}),
  request('/checkout',{body:{...tender,tiles:[{...tender.tiles[0],label:'wrong'}]}}),
  request('/checkout',{body:{...tender,station:'bar'}}),
  request('/checkout',{body:tender,headers:{'Content-Type':'text/plain'}}),
  request('/checkout'+query(scope),{body:tender}),
  request('/close-unbooked',{body:{ref,tenderClear:false}}),
  request('/close-unbooked',{body:{ref:{...ref,actorId:id(7)},tenderClear:true}}),
  request('/checkout',{body:'{'}),
 ])assert.equal((await f.handler(req)).status,400)
 assert.equal((await f.handler(request('/checkout',{body:'a'.repeat(16001)}))).status,413)
 assert.deepEqual(f.calls,[])
})

test('operator request routes do not turn an unknown outcome into a receipt or a second booking',async()=>{
 const f=fixture()
 for(const [req,wanted] of [
  [request('/active-register'),scope],
  [request('/catalogue'+query(scope)),catalogue],
  [request('/checkout',{body:tender}),{status:'found',receipt}],
  [request('/receipt'+query(ref)),{status:'found',receipt}],
  [request('/close-unbooked',{body:{ref,tenderClear:true}}),{status:'closed-unbooked',closure:{...ref,status:'closed-unbooked'}}],
 ]){
  const res=await f.handler(req)
  assert.equal(res.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await res.json(),wanted)
 }
 assert.deepEqual(f.calls,[['discover'],['catalogue',scope],['checkout',tender],['receipt',ref],['close',ref,true]])
 const broken=fixture({override:{checkout:async()=>{throw new Error('test secret response')}}})
 const lost=await broken.handler(request('/checkout',{body:tender}))
 assert.equal(lost.status,503)
 assert.deepEqual(await lost.json(),{status:'unavailable'})
})

test('cross-station, unknown and malformed backend replies do not get through the operator boundary',async()=>{
 const f=fixture({override:{
  discover:async()=>({...scope,actorId:id(6)}),
  catalogue:async()=>({...catalogue,workplaceId:id(6)}),
  receipt:async()=>({status:'found',receipt:{...receipt,requestId:id(6)}}),
  checkout:async()=>({status:'absent'}),
  closeUnbooked:async()=>({status:'closed-unbooked',closure:{status:'closed-unbooked',...ref,requestId:id(6)}}),
 }})
 for(const req of [request('/active-register'),request('/catalogue'+query(scope)),request('/receipt'+query(ref)),request('/checkout',{body:tender}),
  request('/close-unbooked',{body:{ref,tenderClear:true}})])
  assert.equal((await f.handler(req)).status,503)
 const explicit=fixture({override:{receipt:async()=>({status:'absent'}),discover:async()=>null}})
 assert.deepEqual(await (await explicit.handler(request('/receipt'+query(ref)))).json(),{status:'absent'})
 assert.equal(await (await explicit.handler(request('/active-register'))).json(),null)
 const minimized=fixture({override:{receipt:async()=>({status:'found',receipt:{...receipt,privateNote:'omitted',operatorId:id(6)}})}})
 assert.deepEqual(await (await minimized.handler(request('/receipt'+query(ref)))).json(),{status:'found',receipt})
})


test('the private adapter sends only fixed parameterized statements and reads both outcomes in one snapshot',async()=>{
 const seen=[]
 let outcome={receipt,closure:null}
 const backend=privateStaffRegisterBackend(async (statement,args)=>{
  seen.push({statement,args})
  if(statement.includes('jsonb_build_object'))return outcome
  if(statement.includes('close_own_register'))return {status:'recorded',receipt}
  if(statement.includes('settle_own_register'))return receipt
  return null
 })
 assert.deepEqual(await backend.checkout(tender),{status:'found',receipt})
 assert.deepEqual(await backend.receipt(ref),{status:'found',receipt})
 assert.deepEqual(await backend.closeUnbooked(ref,true),{status:'found',receipt},'previously booked attempt is never turned into a cancellation')
 const base=['tokens',scope.eventId,scope.workplaceId,scope.workSessionId,ref.requestId]
 assert.deepEqual(seen.map(call=>call.args),[
  [...base,1000,JSON.stringify(tender.tiles),1,null],
  base,
  [...base,true],
 ])
 assert.ok(seen[1].statement.includes('own_register_receipt_for_operator($1,$2,$3,$4,$5)')&&
  seen[1].statement.includes('own_register_unbooked_for_operator($1,$2,$3,$4,$5)'))
 assert.ok(seen.every(call=>!call.statement.includes(ref.requestId)&&!call.statement.includes(scope.workplaceId)))
 outcome={receipt:null,closure:null}
 assert.deepEqual(await backend.receipt(ref),{status:'absent'})
 outcome={receipt,closure:{...ref,status:'closed-unbooked'}}
 assert.deepEqual(await backend.receipt(ref),{status:'unavailable'})
 outcome={closure:null}
 assert.deepEqual(await backend.receipt(ref),{status:'unavailable'})
})

test('shift totals return only the active signed scope with no stale or inconsistent values',async()=>{
 const totals={receiptCount:1,originalCashSalesCents:1000,bookedCashCents:1000,issuedHalfUnits:10,redeemedHalfUnits:0}
 const member=fixture({override:{shiftSummary:async requested=>{
  assert.deepEqual(requested,scope)
  return {...scope,totals,rawDiagnostic:'not for browser'}
 }}})
 const shiftRequest=request('/shift-summary'+query(scope))
 const ok=await member.handler(shiftRequest)
 assert.equal(ok.status,200)
 assert.equal(ok.headers.get('cache-control'),'private, no-store')
 assert.deepEqual(await ok.json(),{...scope,totals})
 assert.equal((await fixture({signed:false}).handler(shiftRequest)).status,401)
 assert.equal((await member.handler(request('/shift-summary'+query({...scope,actorId:id(9)})))).status,400)
 for(const bad of [{...scope,workSessionId:id(9),totals},{...scope,totals:{...totals,receiptCount:0}},
  {...scope,totals:{...totals,issuedHalfUnits:9}},{...scope,totals:{...totals,redeemedHalfUnits:1}},null]){
  assert.equal((await fixture({override:{shiftSummary:async()=>bad}}).handler(shiftRequest)).status,503)
 }
 const forbiddenCash={...scope,station:'bar',totals:{...totals,issuedHalfUnits:0}}
 assert.equal((await fixture({override:{shiftSummary:async()=>forbiddenCash}})
  .handler(request('/shift-summary'+query({...scope,station:'bar'})))).status,503)
})

test('photos are private single-tile reads, not extra catalogue data or settlement',async()=>{
 const desk={...scope,station:'bar',tileId:id(7)}
 const jpeg='/9j/4AAA/9k='
 const f=fixture({override:{photo:async asked=>{
  assert.deepEqual(asked,desk)
  return {...desk,jpeg}
 }}})
 const response=await f.handler(request('/tile-photo'+query(desk)))
 assert.equal(response.status,200)
 assert.equal(response.headers.get('content-type'),'image/jpeg')
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin')
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),Buffer.from(jpeg,'base64'))
 for(const [req,status] of [
  [request('/tile-photo'+query({...desk,station:'tokens'})),400],
  [request('/tile-photo'+query({...desk,actorId:id(8)})),400],
  [request('/tile-photo'+query(desk)+'&tileId='+id(8)),400],
  [request('/tile-photo'+query(desk),{body:{}}),405],
  [request('/tile-photo'+query(desk),{headers:{'Sec-Fetch-Site':'cross-site'}}),403],
 ])assert.equal((await f.handler(req)).status,status)
 assert.deepEqual(f.calls,[])
 const blocked=fixture({signed:false,override:{photo:assert.fail}})
 assert.equal((await blocked.handler(request('/tile-photo'+query(desk)))).status,401)
 const absent=fixture({override:{photo:async()=>null}})
 assert.equal((await absent.handler(request('/tile-photo'+query(desk)))).status,404)
 for(const extra of [{tileId:id(8)},{station:'merch'},{jpeg:'a'.repeat(88000)},{jpeg:'R0lGODlhAAA='},{internal:'do not expose'}]){
  const altered=fixture({override:{photo:async()=>({...desk,jpeg,...extra})}})
  const invalid=await altered.handler(request('/tile-photo'+query(desk)))
  assert.equal(invalid.status,503)
  assert.deepEqual(await invalid.json(),{status:'unavailable'})
 }
})

test('leaving during the identity check never starts a late checkout',async()=>{
 const abort=new AbortController()
 let identityStarted,allowIdentity,settlements=0
 const started=new Promise(resolve=>{identityStarted=resolve})
 const identity=new Promise(resolve=>{allowIdentity=resolve})
 const handler=staffRegisterRequest({origin,prefix,async authorize(){
  identityStarted()
  await identity
  return {async checkout(){settlements++;return {status:'found',receipt}}}
 }})
 const source=request('/checkout',{body:tender})
 const response=handler(new Request(source,{signal:abort.signal}))
 await started
 abort.abort()
 allowIdentity()
 assert.equal((await response).status,503)
 assert.equal(settlements,0)
})

test('incomplete checkout body is cancelled and never reaches the signed database',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const f=fixture()
 let streamCancelled=false,pulling
 const pulled=new Promise(resolve=>{pulling=resolve})
 const input=new ReadableStream({pull(){pulling()},cancel(){streamCancelled=true}},{highWaterMark:0})
 const pending=f.handler(new Request(origin+prefix+'/checkout',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:input,duplex:'half',
 }))
 await pulled
 t.mock.timers.tick(3000)
 const response=await pending
 assert.equal(response.status,503)
 assert.equal(streamCancelled,true)
 assert.deepEqual(f.calls,[])
})

test('unconfirmed checkout is never replayed; a separate exact receipt read can recover it',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let started,finish
 const dispatched=new Promise(resolve=>{started=resolve})
 const delayed=new Promise(resolve=>{finish=resolve})
 let settlements=0
 const f=fixture({override:{checkout(){settlements++;started();return delayed}}})
 const pending=f.handler(request('/checkout',{body:tender}))
 await dispatched
 t.mock.timers.tick(7000)
 const result=await pending
 assert.equal(result.status,503)
 assert.deepEqual(await result.json(),{status:'unavailable'})
 finish({status:'found',receipt})
 const read=await f.handler(request('/receipt'+query(ref)))
 assert.equal(read.status,200)
 assert.deepEqual(await read.json(),{status:'found',receipt})
 assert.equal(settlements,1)
 assert.deepEqual(f.calls,[['receipt',ref]])
})

test('cashier receipt dates cannot roll over to a different calendar day',async()=>{
 const cases=[
  ['2032-02-29T23:59:49.123456+01:00',200],
  ['2034-01-03T08:30:09Z',200],
  ['2034-02-29T23:59:49Z',503],
  ['2034-04-31T08:30:09+02:00',503],
  ['2034-01-03T08:30:09',503],
  ['2034-01-03',503],
  ['2',503],
  [null,503],
 ]
 for(const [recordedAt,expected] of cases){
  let reads=0
  const body={...receipt,recordedAt}
  const f=fixture({override:{receipt:async r=>{
   reads++
   assert.deepEqual(r,ref)
   return {status:'found',receipt:body}
  }}})
  const res=await f.handler(request('/receipt'+query(ref)))
  assert.equal(res.status,expected,String(recordedAt))
  assert.deepEqual(await res.json(),expected===200?{status:'found',receipt:body}:{status:'unavailable'})
  assert.equal(reads,1)
  assert.deepEqual(f.calls,[],'reading a receipt never starts another sale')
 }
})

test('bar and merch return the confirmed station-specific totals without changing tender type',async()=>{
 const bar={...ref,station:'bar'}
 const merch={...ref,station:'merch'}
 for(const [desk,order,summary] of [
  [bar,{receivedHalfUnits:10,receivedHalfPieces:0,tiles:[{tileId:id(7),quantity:2,unitVouchers:2}],ecoCup:{revision:1,returned:1}},
   {redeemedHalfUnits:10,receivedHalfPieces:0,originalCents:0,cashCents:0,issuedVouchers:0,cupEligible:2,cupReturned:1,cupUnitHalfUnits:2,
    lines:[{tileId:id(7),label:'Fixture drink',quantity:2,unitHalfUnits:4}]}],
  [merch,{receivedCents:1100,tiles:[{tileId:id(8),quantity:1,unitCents:1099}]},
   {originalCents:1099,cashCents:1100,redeemedHalfUnits:0,issuedVouchers:0,
    lines:[{tileId:id(8),label:'Fixture shirt',quantity:1,unitCents:1099}]}],
 ]){
  const confirmed={...desk,receiptId:id(5),...summary}
  const checkout={...desk,...order}
  const f=fixture({override:{
   checkout:async intent=>{assert.deepEqual(intent,checkout);return {status:'found',receipt:confirmed}},
   receipt:async selected=>{assert.deepEqual(selected,desk);return {status:'found',receipt:confirmed}},
  }})
  for(const req of [request('/checkout',{body:checkout}),request('/receipt'+query(desk))]){
   const response=await f.handler(req)
   assert.equal(response.status,200,desk.station)
   assert.deepEqual(await response.json(),{status:'found',receipt:confirmed})
  }
  const different={...confirmed,cashCents:desk.station==='bar'?500:1099}
  const mismatch=fixture({override:{checkout:async()=>({status:'found',receipt:different})}})
  const response=await mismatch.handler(request('/checkout',{body:checkout}))
  assert.equal(response.status,503,desk.station)
  assert.deepEqual(await response.json(),{status:'unavailable'})
 }
})

test('old register sessions only expose resolution controls when the backend can confirm them',async()=>{
 const notAvailable=fixture({override:{shiftSummary:undefined,closeUnbooked:undefined,photo:undefined}})
 for(const req of [
  request('/shift-summary'+query(scope)),
  request('/tile-photo'+query({...scope,station:'merch',tileId:id(8)})),
  request('/close-unbooked',{body:{ref,tenderClear:true}}),
 ]){
  const response=await notAvailable.handler(req)
  assert.equal(response.status,404)
  assert.deepEqual(await response.json(),{status:'unavailable'})
 }
 assert.deepEqual(notAvailable.calls,[])
})

test('cashier viewing keeps incomplete active shifts distinct from a confirmed inactive shift',async()=>{
 let active=scope
 const f=fixture({override:{discover:async()=>active}})
 for(const incomplete of [
  {},[],{...scope,workSessionId:null},{...scope,workplaceId:null},{...scope,eventId:null},
  {...scope,station:'entrance'},
 ]){
  active=incomplete
  const res=await f.handler(request('/active-register'))
  assert.equal(res.status,503)
  assert.deepEqual(await res.json(),{status:'unavailable'})
 }
 active=null
 assert.deepEqual(await (await f.handler(request('/active-register'))).json(),null)
 active={...scope,station:'bar'}
 assert.deepEqual(await (await f.handler(request('/active-register'))).json(),active)
 assert.deepEqual(f.calls,[])
})

test('cashier history distinguishes a confirmed absent or closed attempt from a temporarily incomplete read',async()=>{
 const closed={status:'closed-unbooked',closure:{...ref,status:'closed-unbooked'}}
 let read=null
 const f=fixture({override:{receipt:async selected=>{assert.deepEqual(selected,ref);return read}}})
 for(const [result,status,body] of [
  [null,503,{status:'unavailable'}], [[],503,{status:'unavailable'}],
  [{status:'absent',morePages:true},503,{status:'unavailable'}],
  [{status:'closed-unbooked',closure:{...ref}},503,{status:'unavailable'}],
  [{status:'absent'},200,{status:'absent'}],[closed,200,closed],
  [{status:'found',receipt},200,{status:'found',receipt}],
 ]){
  read=result
  const reply=await f.handler(request('/receipt'+query(ref)))
  assert.equal(reply.status,status)
  assert.deepEqual(await reply.json(),body)
 }
 assert.deepEqual(f.calls,[])
})

test('missing optional cashier capabilities do not prevent normal catalogue and receipt reads',async()=>{
 const f=fixture({override:{shiftSummary:undefined,photo:undefined,closeUnbooked:undefined}})
 const bar={...scope,station:'bar'}
 for(const req of [
  request('/shift-summary'+query(scope)),
  request('/tile-photo'+query({...bar,tileId:id(7)})),
  request('/close-unbooked',{body:{ref,tenderClear:true}}),
 ]){
  const res=await f.handler(req)
  assert.equal(res.status,404)
  assert.deepEqual(await res.json(),{status:'unavailable'})
 }
 assert.deepEqual(await (await f.handler(request('/catalogue'+query(scope)))).json(),catalogue)
 assert.deepEqual(await (await f.handler(request('/receipt'+query(ref)))).json(),{status:'found',receipt})
 assert.deepEqual(f.calls,[['catalogue',scope],['receipt',ref]])
})

test('register keeps receipt proof separate from incomplete shift and catalogue screens',async t=>{
 const bar={...scope,station:'bar'}
 const tile={...bar,tileId:id(15)}
 const complete='2026-12-20T19:16:00.123456+01:00'
 for(const [label,call,override,status,wanted] of [
  ['receipt timestamp',request('/receipt'+query(ref)),{receipt:async()=>({status:'found',receipt:{...receipt,recordedAt:complete}})},200,
   {status:'found',receipt:{...receipt,recordedAt:complete}}],
  ['receipt invalid calendar day',request('/receipt'+query(ref)),{receipt:async()=>({status:'found',receipt:{...receipt,recordedAt:'2026-02-29T19:16:00+01:00'}})},503],
  ['receipt missing timestamp value',request('/receipt'+query(ref)),{receipt:async()=>({status:'found',receipt:{...receipt,recordedAt:undefined}})},503],
  ['unconfirmed receipt service result',request('/receipt'+query(ref)),{receipt:async()=>null},503],
  ['shift totals not available for current release',request('/shift-summary'+query(scope)),{},404],
  ['tile photo service not available',request('/tile-photo'+query(tile)),{},404],
  ['unconfirmed catalogue refresh',request('/catalogue'+query(scope)),{catalogue:async()=>null},503],
  ['close service not available',request('/close-unbooked',{body:{ref,tenderClear:true}}),{closeUnbooked:undefined},404],
  ['unsubmitted checkout form',request('/checkout',{body:'null'}),{},400],
 ])await t.test(label,async()=>{
  const f=fixture({override})
  const response=await f.handler(call)
  assert.equal(response.status,status)
  assert.deepEqual(await response.json(),wanted??{status:'unavailable'})
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(f.calls,[],'no booking or unrelated follow-up is started')
 })
})
