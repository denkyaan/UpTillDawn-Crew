import test from 'node:test'
import assert from 'node:assert/strict'
import {createRegisterCheckoutHandoff,earlierRegisterAttempts,scanEarlierRegisterReceipts,scanEarlierUnsubmittedTenders,resolveEarlierUnsubmittedTender,inspectEarlierRegisterReply,prepareRegisterCheckout,registerPendingKey,registerSettlementItems,validRegisterReceipt} from '../lib/venue/register-checkout-intent.ts'

const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope=(station='tokens',workSessionId=id(3))=>({station,eventId:id(1),workplaceId:id(2),workSessionId})
const order={
 tokens:{station:'tokens',tariffRevision:2,receivedCents:1000,tiles:[{amountCents:500,quantity:2}]},
 bar:{station:'bar',receivedHalfUnits:9,receivedHalfPieces:1,tiles:[{tileId:id(8),quantity:3,unitVouchers:2}]},
 merch:{station:'merch',receivedCents:4500,tiles:[{tileId:id(7),quantity:2,unitCents:1500},{tileId:id(6),quantity:1,unitCents:1500}]},
}
const ref=(role,session=id(3))=>({...scope(role,session),requestId:id(4)})
const receipt=(role,session=id(3),receiptId=id(5))=>({...ref(role,session),receiptId})
const no=()=>Promise.resolve({status:'absent'})
function fake(){
 const map=new Map(),held=new Set()
 const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
 const locks={async request(k,_opts,fn){
  if(held.has(k))return fn(null)
  held.add(k)
  try{return await fn({name:k})}finally{held.delete(k)}
 }}
 return {map,storage,locks}
}
const handoff=(state,c,transport,extra={})=>createRegisterCheckoutHandoff({actorId:id(9),scope:c,...state,
 transport,randomId:()=>id(4),timeout:100,...extra})

test('strict intent preserves manual tender and canonical tiles without accepting client totals or other tender types',()=>{
 assert.deepEqual(prepareRegisterCheckout(scope(),id(4),order.tokens),{...ref('tokens'),...order.tokens})
 assert.deepEqual(prepareRegisterCheckout(scope('bar'),id(4),order.bar),{...ref('bar'),...order.bar})
 assert.deepEqual(prepareRegisterCheckout(scope('merch'),id(4),order.merch).tiles,[...order.merch.tiles].reverse())
 for(const line of [{tileId:id(8),quantity:3},{...order.bar.tiles[0],unitVouchers:0},{...order.bar.tiles[0],unitVouchers:1.5},{...order.bar.tiles[0],unitVouchers:10000}]){
  assert.equal(prepareRegisterCheckout(scope('bar'),id(4),{...order.bar,tiles:[line]}),null)
 }
 for(const line of [{tileId:id(7),quantity:2},{...order.merch.tiles[0],unitCents:1238.5},{...order.merch.tiles[0],unitCents:0}]){
  assert.equal(prepareRegisterCheckout(scope('merch'),id(4),{...order.merch,tiles:[line]}),null)
 }
 for(const invalid of [{...order.tokens,quantity:10},{...order.tokens,provider:'PayPal'},
  {...order.tokens,receivedCents:1.02},{...order.tokens,tiles:[order.tokens.tiles[0],order.tokens.tiles[0]]},
  {...order.tokens,tiles:[{...order.tokens.tiles[0],stockId:id(20)}]}])
  assert.equal(prepareRegisterCheckout(scope(),id(4),invalid),null)
 for(const invalid of [{...order.bar,receivedHalfPieces:2},{...order.bar,receivedHalfUnits:9.1},
  {...order.bar,receivedHalfPieces:10},{...order.bar,receivedCents:1200}])
  assert.equal(prepareRegisterCheckout(scope('bar'),id(4),invalid),null)
 assert.equal(prepareRegisterCheckout(scope(),id(4),order.merch),null)
 assert.equal(prepareRegisterCheckout(scope(),'',order.tokens),null)
 assert.equal(prepareRegisterCheckout({...scope(),workSessionId:id(3).replace('f','F')},id(4),order.tokens),null)
})

for(const role of Object.keys(order)){
 test(role+' lost reply, cross-shift recovery and renewed signed read without replay',async()=>{
  const state=fake(),calls=[]
  const sender=handoff(state,scope(role),{
   checkout:async intent=>{calls.push(['checkout',intent]);throw Error('response lost after server commit')},
   receipt:no,
  })
  assert.equal((await sender.submit(order[role],false)).status,'bad_input')
  assert.equal(state.map.size,0)
  assert.equal((await sender.submit(order[role],true)).status,'unverified')
  assert.equal(calls.length,1)
  assert.equal(calls[0][1].workSessionId,id(3))
  const old=scope(role),fresh=scope(role,id(11))
  assert.equal(registerPendingKey(id(9),old),registerPendingKey(id(9),fresh))
  assert.notEqual(registerPendingKey(id(12),fresh),registerPendingKey(id(9),fresh))
  assert.deepEqual(JSON.parse([...state.map.values()][0]),{v:1,reference:ref(role),receiptId:null})
  const next=handoff(state,fresh,{checkout:async x=>{calls.push(['unexpected',x]);return {status:'absent'}},
   receipt:async reference=>{calls.push(['receipt',reference]);return {status:'found',receipt:receipt(role)}}})
  assert.equal((await next.submit(order[role],true)).status,'pending')
  assert.equal(await next.dismiss(id(55)),false)
  assert.deepEqual(await next.recover(),{status:'confirmed',receipt:receipt(role)})
  assert.equal(await next.dismiss(id(5)),true)
  assert.deepEqual(calls.map(x=>x[0]),['checkout','receipt','receipt','receipt'])
  assert.deepEqual(calls.slice(1).map(x=>x[1]),[ref(role),ref(role),ref(role)])
  assert.equal(state.map.size,0)
  assert.equal((await next.recover()).status,'empty')
 })
}

test('an incomplete receipt cannot pin a different ID and block staff recovery',async()=>{
 const state=fake(),c=scope('merch'),key=registerPendingKey(id(9),c),calls=[]
 const complete={...receipt('merch'),originalCents:4500,cashCents:4500,issuedVouchers:0,redeemedHalfUnits:0,lines:[
  {tileId:id(6),label:'Shirt',quantity:1,unitCents:1500},{tileId:id(7),label:'Hoodie',quantity:2,unitCents:1500},
 ]}
 let response={status:'found',receipt:receipt('merch',id(3),id(99))}
 const desk=handoff(state,c,{
  checkout:async intent=>{calls.push(intent.requestId);return response},receipt:async()=>response,
 },{acceptReceipt:r=>Boolean(r.merchSummary)})
 assert.equal((await desk.submit(order.merch,true)).status,'unverified')
 assert.deepEqual(JSON.parse(state.map.get(key)),{v:1,reference:ref('merch'),receiptId:null})
 assert.equal((await desk.recover()).status,'unverified')
 response={status:'found',receipt:complete}
 const result=await desk.recover()
 assert.equal(result.status,'confirmed')
 assert.equal(result.receipt.receiptId,id(5))
 assert.equal(result.receipt.merchSummary.cashCents,4500)
 assert.equal(JSON.parse(state.map.get(key)).receiptId,id(5))
 assert.equal(await desk.dismiss(id(5)),true)
 assert.deepEqual(calls,[id(4)])
})

test('Next cannot pin a different receipt if the previously verified ID could not be stored',async()=>{
 const state=fake(),c=scope(),key=registerPendingKey(id(9),c)
 let rejectPersistence=true
 const storage={...state.storage,setItem(k,v){
  if(rejectPersistence&&JSON.parse(v).receiptId)throw Error('Storage write interrupted')
  state.storage.setItem(k,v)
 }}
 let response={status:'found',receipt:receipt('tokens')}
 const desk=handoff(state,c,{checkout:async()=>response,receipt:async()=>response},{storage})
 assert.equal((await desk.submit(order.tokens,true)).receipt.receiptId,id(5))
 rejectPersistence=false
 response={status:'found',receipt:receipt('tokens',id(3),id(99))}
 assert.equal(await desk.dismiss(id(5)),false)
 assert.equal(JSON.parse(state.map.get(key)).receiptId,null)
 response={status:'found',receipt:receipt('tokens')}
 assert.equal(await desk.dismiss(id(5)),true)
 assert.equal(state.map.size,0)
})

test('absent, wrong shift/cashier scope, or replaced receipt never releases unknown payment',async()=>{
 const state=fake(),c=scope(),key=registerPendingKey(id(9),c),calls=[]
 let answer={status:'absent'}
 const operation=handoff(state,c,{checkout:async()=>{calls.push('post');return answer},
  receipt:async pinned=>{calls.push(pinned);return answer}})
 assert.equal((await operation.submit(order.tokens,true)).status,'unverified')
 assert.equal((await operation.recover()).status,'unverified')
 assert.equal(await operation.dismiss(id(5)),false)
 assert.ok(state.map.has(key))
 for(const wrong of [{...receipt('tokens'),eventId:id(100)},{...receipt('tokens'),requestId:id(100)},
  receipt('bar'),receipt('tokens',id(100)),{...receipt('tokens'),workplaceId:id(110)},{...receipt('tokens'),receiptId:''}]){
  answer={status:'found',receipt:wrong}
  assert.equal((await operation.recover()).status,'unverified')
 }
 answer={status:'found',receipt:receipt('tokens')}
 assert.equal((await operation.recover()).status,'confirmed')
 answer={status:'found',receipt:receipt('tokens',id(3),id(24))}
 assert.equal((await operation.recover()).status,'unverified')
 assert.equal(await operation.dismiss(id(5)),false)
 assert.equal(calls.filter(x=>x==='post').length,1)
 const other=handoff(state,c,{checkout:no,receipt:no},{actorId:id(100)})
 assert.equal((await other.recover()).status,'empty')
})

test('unavailable storage, missing browser lock and cross-tab attempts yield no extra writes',async()=>{
 const state=fake(),c=scope(),transport={checkout:async()=>++posts&&{status:'absent'},receipt:no}
 let posts=0
 const denied=handoff(state,c,transport,{storage:{...state.storage,setItem(){throw Error('quota')}}})
 const noLock=handoff(state,c,transport,{locks:undefined})
 assert.equal((await denied.submit(order.tokens,true)).status,'unavailable')
 assert.equal((await noLock.submit(order.tokens,true)).status,'unavailable')
 assert.equal(posts,0)
 let complete
 let signal
 const slow=handoff(state,c,{checkout:(_payload,a)=>new Promise(resolve=>{complete=resolve;signal=a}),receipt:no},{timeout:10})
 const other=handoff(state,c,transport)
 const first=slow.submit(order.tokens,true)
 assert.equal((await other.submit(order.tokens,true)).status,'busy')
 assert.equal((await first).status,'unverified')
 assert.equal(signal.aborted,true)
 complete({status:'found',receipt:receipt('tokens')})
 assert.equal((await other.submit(order.tokens,true)).status,'pending')
 assert.equal(posts,0)
})

for(const role of Object.keys(order)){
 test(role+' physical tender only opens in one tab and never over a pending sale',async()=>{
  const state=fake()
  let writes=0
  const transport={checkout:async()=>{writes++;return {status:'unavailable'}},receipt:no}
  const a=handoff(state,scope(role),transport),b=handoff(state,scope(role),transport)
  const signal=new AbortController()
  const next=()=>new Promise(resolve=>setImmediate(resolve))
  assert.equal(await a.beginTender(signal.signal),true)
  assert.equal(a.hasTender(),true)
  assert.equal(await a.beginTender(signal.signal),false)
  assert.equal(await b.beginTender(signal.signal),false)
  assert.equal(state.map.size,0,'opening the physical step stores no sale or tender data')
  a.endTender()
  await next()
  assert.equal(await b.beginTender(signal.signal),true)
  signal.abort()
  await next()
  assert.equal(b.hasTender(),false)
  assert.equal(await a.beginTender(signal.signal),false)
  assert.equal(await a.beginTender(new AbortController().signal),true)
  assert.equal((await a.submit(order[role],true)).status,'unverified')
  a.endTender()
  await next()
  assert.equal(await b.beginTender(new AbortController().signal),false)
  assert.equal(writes,1,'waiting or checking a pending reference never creates another sale')
  assert.equal(state.map.size,1,'an unconfirmed reference remains pinned')
 })
}

test('storage or browser lock failure is rejected before physical tender',async()=>{
 const state=fake(),signal=new AbortController().signal,transport={checkout:no,receipt:no}
 assert.equal(await handoff(state,scope(),transport,{locks:undefined}).beginTender(signal),false)
 assert.equal(await handoff(state,scope(),transport,{storage:{...state.storage,getItem(){throw Error('disabled')}}}).beginTender(signal),false)
 assert.equal(await handoff(state,scope(),transport,{locks:{request(){throw Error('not supported')}}}).beginTender(signal),false)
 assert.equal(state.map.size,0)
})

test('a late browser lock cannot leave checkout waiting or open a stale physical tender',async()=>{
 const state=fake(),calls=[]
 let writes=0
 const register=handoff(state,scope(),{checkout:async()=>{writes++;return {status:'unavailable'}},receipt:no},{
  timeout:30,
  locks:{request:(_key,_options,fn)=>new Promise(resolve=>calls.push(async()=>{
   await fn({name:'fixture-tender'})
   resolve()
  }))},
 })
 async function observed(result){
  let timer
  try{return await Promise.race([result,new Promise(resolve=>{timer=setTimeout(()=>resolve('stuck'),500)})])}
  finally{clearTimeout(timer)}
 }
 const expired=register.beginTender(new AbortController().signal)
 await Promise.resolve()
 assert.equal(await observed(expired),false)
 assert.equal(register.hasTender(),false)
 const cancelled=new AbortController()
 const waiting=register.beginTender(cancelled.signal)
 await Promise.resolve()
 cancelled.abort()
 assert.equal(await observed(waiting),false)
 await calls.shift()()
 await calls.shift()()
 assert.equal(register.hasTender(),false)
 assert.equal(state.map.size,0)
 const current=register.beginTender(new AbortController().signal)
 await Promise.resolve()
 const release=calls.shift()()
 assert.equal(await current,true)
 assert.equal(register.hasTender(),true)
 register.endTender()
 await release
 assert.equal(writes,0)
})

test('Bar recovery shows only the exact persisted, fully reconcilable order details',async()=>{
 const state=fake()
 const line={tileId:id(8),label:'Cola',quantity:1,unitHalfUnits:4}
 let envelope={...receipt('bar'),redeemedHalfUnits:4,lines:[line]}
 const transport={checkout:no,receipt:async()=>({status:'found',receipt:envelope})}
 const register=handoff(state,scope('bar'),transport)
 assert.equal((await register.submit(order.bar,true)).status,'unverified')
 let recovered=await register.recover()
 assert.deepEqual(recovered.receipt.barSummary,{receivedHalfUnits:4,lines:[line]})
 for(const detail of [
  {redeemedHalfUnits:3,lines:[line]},
  {redeemedHalfUnits:4,lines:[{...line,label:''}]},
  {redeemedHalfUnits:8,lines:[line,line]},
  {redeemedHalfUnits:4,lines:[{...line,inventoryId:id(80)}]},
 ]){
  envelope={...receipt('bar'),...detail}
  recovered=await register.recover()
  assert.equal(recovered.receipt.receiptId,id(5),'valid reference stays recoverable')
  assert.equal(recovered.receipt.barSummary,undefined,'bad totals never appear on the slip')
 }
 assert.equal(await register.dismiss(id(5)),true)
})

test('voucher-only bar recovery never confirms a receipt that also claims cash or issued vouchers',async()=>{
 const state=fake()
 const base={...receipt('bar'),redeemedHalfUnits:4,lines:[
  {tileId:id(8),label:'Cola',quantity:1,unitHalfUnits:4},
 ]}
 let envelope=base
 const register=handoff(state,scope('bar'),{checkout:no,receipt:async()=>({status:'found',receipt:envelope})},
  {acceptReceipt:result=>Boolean(result.barSummary)})
 assert.equal((await register.submit(order.bar,true)).status,'unverified')
 for(const field of ['originalCents','cashCents','issuedVouchers']){
  envelope={...base,[field]:1}
  assert.equal(validRegisterReceipt(envelope,ref('bar')),false,field)
  assert.equal((await register.recover()).status,'unverified',field)
  assert.equal(await register.dismiss(id(5)),false,'contradictory receipt cannot release the pending record')
 }
 envelope={...base,originalCents:0,cashCents:0,issuedVouchers:0}
 assert.equal((await register.recover()).status,'confirmed')
})

test('Bar reconstructs only the stored physical half-voucher count',async()=>{
 const state=fake()
 const line={tileId:id(8),label:'Cola',quantity:1,unitHalfUnits:4}
 const base={...receipt('bar'),redeemedHalfUnits:4,lines:[line]}
 let envelope=base
 const register=handoff(state,scope('bar'),{checkout:no,receipt:async()=>({status:'found',receipt:envelope})})
 assert.equal((await register.submit(order.bar,true)).status,'unverified')
 assert.equal((await register.recover()).receipt.barSummary.receivedHalfPieces,undefined)
 for(const known of [0,2,4]){
  envelope={...base,receivedHalfPieces:known}
  assert.equal((await register.recover()).receipt.barSummary.receivedHalfPieces,known)
 }
 for(const invalid of [-2,1,6,'2',null]){
  envelope={...base,receivedHalfPieces:invalid}
  assert.equal((await register.recover()).receipt.barSummary,undefined)
  assert.equal(await register.dismiss(id(5),r=>Boolean(r.barSummary)),false)
 }
})
test('Merch cash receipt reconciles the rounded amount and immutable lines before Next',async()=>{
 const state=fake()
 const line={tileId:id(8),label:'Shirt',quantity:1,unitCents:1238}
 const saved={...receipt('merch'),originalCents:1238,cashCents:1240,issuedVouchers:0,redeemedHalfUnits:0,lines:[line]}
 let envelope=saved
 const register=handoff(state,scope('merch'),{checkout:no,receipt:async()=>({status:'found',receipt:envelope})})
 assert.equal((await register.submit(order.merch,true)).status,'unverified')
 assert.deepEqual((await register.recover()).receipt.merchSummary,{grossCents:1238,cashCents:1240,lines:[line]})
 for(const invalid of [{cashCents:1238},{issuedVouchers:1},{lines:[{...line,quantity:2}]},{lines:[{...line,unitCents:1240}]}]){
  envelope={...saved,...invalid}
  assert.equal((await register.recover()).receipt.merchSummary,undefined)
  assert.equal(await register.dismiss(id(5),r=>Boolean(r.merchSummary)),false)
 }
 envelope=saved
 assert.equal(await register.dismiss(id(5),r=>Boolean(r.merchSummary)),true)
})

test('only an exact server-closed attempt releases the desk; absence and changed shift never do',async()=>{
 const state=fake(),c=scope(),key=registerPendingKey(id(9),c),calls=[]
 const closure={status:'closed-unbooked',...ref('tokens')}
 let answer={status:'absent'}
 const transport={
  checkout:async()=>{calls.push('checkout');return {status:'absent'}},
  receipt:async()=>answer,
  closeUnbooked:async(reference,tenderClear)=>{
   calls.push('close');assert.deepEqual(reference,ref('tokens'));assert.equal(tenderClear,true)
   return {status:'unavailable'} // The acknowledgement can be lost separately.
  },
 }
 const desk=handoff(state,c,transport)
 assert.equal((await desk.submit(order.tokens,true)).status,'unverified')
 assert.equal((await desk.closeUnbooked(false)).status,'bad_input')
 assert.equal((await handoff(state,scope('tokens',id(44)),transport).closeUnbooked(true)).status,'pending')
 assert.deepEqual(calls,['checkout'])
 assert.equal((await desk.closeUnbooked(true)).status,'unverified')
 assert.equal(await desk.dismissClosedUnbooked(),false)
 for(const invalid of [{...closure,requestId:id(75)},{...closure,workplaceId:id(75)},{...closure,workSessionId:id(75)},{...closure,status:'absent'}]){
  answer={status:'closed-unbooked',closure:invalid}
  assert.equal((await desk.recover()).status,'unverified')
  assert.equal(await desk.dismissClosedUnbooked(),false)
 }
 assert.ok(state.map.has(key))
 assert.equal((await desk.submit(order.tokens,true)).status,'pending')
 answer={status:'closed-unbooked',closure}
 assert.deepEqual(await desk.recover(),{status:'closed-unbooked',reference:ref('tokens')})
 assert.ok(state.map.has(key),'first proof does not silently clear the desk')
 assert.equal(await desk.dismissClosedUnbooked(),true)
 assert.equal(state.map.size,0)
 assert.deepEqual(calls,['checkout','close'])
})

test('a pinned known receipt cannot be closed as unbooked',async()=>{
 const state=fake(),c=scope()
 let reads={status:'found',receipt:receipt('tokens')},closed=0
 const desk=handoff(state,c,{
  checkout:async()=>reads,receipt:async()=>reads,closeUnbooked:async()=>{closed++;return reads},
 })
 assert.equal((await desk.submit(order.tokens,true)).status,'confirmed')
 reads={status:'closed-unbooked',closure:{status:'closed-unbooked',...ref('tokens')}}
 assert.equal((await desk.closeUnbooked(true)).status,'pending')
 assert.equal(await desk.dismissClosedUnbooked(),false)
 assert.equal((await desk.recover()).status,'unverified')
 assert.equal(closed,0)
 assert.equal(state.map.size,1)
})

test('Drank checkout carries only an event tariff revision and manually marked eco returns',()=>{
 const base={...order.bar,ecoCup:{revision:1,returned:1}}
 const scoped=prepareRegisterCheckout(scope('bar'),id(4),base)
 assert.deepEqual(scoped.ecoCup,base.ecoCup)
 assert.deepEqual(registerSettlementItems(scoped),{items:base.tiles,ecoCup:base.ecoCup})
 assert.deepEqual(registerSettlementItems(prepareRegisterCheckout(scope('bar'),id(4),order.bar)),base.tiles)
 for(const ecoCup of [null,undefined,{revision:1,returned:-1},{revision:1,returned:1001},
  {revision:0,returned:1},{revision:1,returned:1,unitHalfUnits:0},{revision:1,returned:'1'}]){
  assert.equal(prepareRegisterCheckout(scope('bar'),id(4),{...base,ecoCup}),null)
 }
 assert.equal(prepareRegisterCheckout(scope('merch'),id(4),{...order.merch,ecoCup:base.ecoCup}),null)
})
test('eco receipt keeps booked tender equal to the exact lines plus only the unreturned deposit',()=>{
 const bar=ref('bar')
 const receipt={...bar,receiptId:id(9),originalCents:0,cashCents:0,issuedVouchers:0,
  redeemedHalfUnits:5,receivedHalfPieces:1,
  lines:[{tileId:id(8),label:'Fixture drink',quantity:1,unitHalfUnits:4}],
  cupEligible:1,cupReturned:0,cupUnitHalfUnits:1}
 assert.equal(validRegisterReceipt(receipt,bar),true)
 assert.equal(validRegisterReceipt({...receipt,redeemedHalfUnits:4,receivedHalfPieces:0,cupReturned:1},bar),true)
 for(const broken of [{cupReturned:2},{cupEligible:2},{cupUnitHalfUnits:undefined},{cupReturned:1},{cashCents:10}]){
  assert.equal(validRegisterReceipt({...receipt,...broken},bar),false)
 }
})

test('earlier cashier attempts are confined to the same operator and event, exclude the open desk, and never write storage',()=>{
 const actor=id(9),earlier=ref('tokens'),current={...scope('bar'),workplaceId:id(14)}
 const otherEvent={...earlier,eventId:id(111)}
 const malformed={...earlier,workplaceId:id(70)}
 const map=new Map([[registerPendingKey(actor,earlier),JSON.stringify({v:1,reference:earlier,receiptId:null})],
  [registerPendingKey(id(19),earlier),JSON.stringify({v:1,reference:earlier,receiptId:null})],
  [registerPendingKey(actor,otherEvent),JSON.stringify({v:1,reference:otherEvent,receiptId:null})],
  [registerPendingKey(actor,malformed),JSON.stringify({v:1,reference:earlier,receiptId:null})],
  [registerPendingKey(actor,current),JSON.stringify({v:1,reference:{...current,requestId:id(4)},receiptId:null})]])
 const reads=[]
 const storage={length:map.size,key:i=>[...map.keys()][i],getItem:key=>{reads.push(key);return map.get(key)??null}}
 assert.deepEqual(earlierRegisterAttempts(actor,{eventIds:[current.eventId],active:current},storage),[{v:1,reference:earlier,receiptId:null}])
 assert.deepEqual(reads,[registerPendingKey(actor,earlier),registerPendingKey(actor,malformed)])
 const unchanged=JSON.stringify([...map])
 reads.length=0
 const ended=earlierRegisterAttempts(actor,{eventIds:[current.eventId],active:null},storage)
 assert.deepEqual(ended.map(x=>x.reference),[{...current,requestId:id(4)},earlier])
 assert.deepEqual(reads,[registerPendingKey(actor,earlier),registerPendingKey(actor,malformed),registerPendingKey(actor,current)])
 const scan=scanEarlierRegisterReceipts(actor,{eventIds:[current.eventId],active:current},storage)
 assert.equal(scan.incomplete,true)
 assert.deepEqual(scan.attempts.map(entry=>entry.reference),[earlier])
 assert.deepEqual(scanEarlierRegisterReceipts(actor,{eventIds:[],active:null},storage),{attempts:[],incomplete:false})
 assert.deepEqual(earlierRegisterAttempts(actor,{eventIds:[],active:null},storage),[])
 assert.equal(JSON.stringify([...map]),unchanged)
})

test('earlier cashier receipt requires a complete exact reply or an exact closed-without-sale result',()=>{
 const original=ref('tokens'),pin={v:1,reference:original,receiptId:null}
 const confirmed={...receipt('tokens'),originalCents:1000,cashCents:1000,issuedVouchers:5,vouchersPerStrip:5,
  strips:1,looseVouchers:0,tariffRevision:2,redeemedHalfUnits:0,lines:[{amountCents:500,quantity:2}]}
 assert.equal(inspectEarlierRegisterReply(pin,{status:'found',receipt:confirmed}).status,'confirmed')
 for(const wrong of [{...confirmed,looseVouchers:5},{...confirmed,workSessionId:id(55)}])
  assert.equal(inspectEarlierRegisterReply(pin,{status:'found',receipt:wrong}).status,'unverified')
 assert.equal(inspectEarlierRegisterReply({...pin,receiptId:id(789)},{status:'found',receipt:confirmed}).status,'unverified')
 const closure={status:'closed-unbooked',...original}
 assert.deepEqual(inspectEarlierRegisterReply(pin,{status:'closed-unbooked',closure}),{status:'closed-unbooked'})
 assert.equal(inspectEarlierRegisterReply({...pin,receiptId:id(18)},{status:'closed-unbooked',closure}).status,'unverified')
 assert.equal(inspectEarlierRegisterReply(pin,{status:'absent'}).status,'unverified')
})

test('unconfirmed payment from a closed shift is identified for read-only recovery at the same till',async()=>{
 for(const station of ['tokens','bar','merch']){
  const state=fake(),calls=[]
  const old=handoff(state,scope(station),{checkout:async()=>({status:'absent'}),receipt:no})
  assert.equal((await old.submit(order[station],true)).status,'unverified')
  let answer={status:'absent'}
  const fresh=handoff(state,scope(station,id(11)),{
   checkout:()=>assert.fail('never repeat payment'),
   receipt:async pinned=>{calls.push(pinned);return answer},
   closeUnbooked:()=>assert.fail('a different shift cannot close the attempt'),
  })
  assert.equal((await fresh.recover()).status,'previous-session')
  assert.equal((await fresh.closeUnbooked(true)).status,'pending')
  assert.deepEqual(calls,[ref(station)])
  assert.equal(state.map.size,1)
  answer={status:'found',receipt:receipt(station)}
  assert.equal((await fresh.recover()).receipt.receiptId,id(5))
  assert.equal(await fresh.dismiss(id(5)),true)
  assert.equal((await fresh.recover()).status,'empty')
 }
})


test('signed same-desk closure keeps old pending reference until the exact outcome is read',async()=>{
 for(const station of ['tokens','bar','merch']){
  const state=fake()
  let response={status:'absent'}, sends=0
  const old=handoff(state,scope(station),{checkout:async()=>response,receipt:no})
  assert.equal((await old.submit(order[station],true)).status,'unverified')
  const fresh=handoff(state,scope(station,id(11)),{
   checkout:()=>assert.fail('never repeat payment'),
   receipt:async()=>response,closePreviousUnbooked:true,
   closeUnbooked:async(reference,clear)=>{
    assert.deepEqual(reference,ref(station));assert.equal(clear,true);sends++
    return {status:'unavailable'}
   },
  })
  assert.equal((await fresh.recover()).status,'previous-session-closeable')
  assert.equal((await fresh.closeUnbooked(false)).status,'bad_input')
  assert.equal((await fresh.closeUnbooked(true)).status,'unverified')
  assert.equal(await fresh.dismissClosedUnbooked(),false)
  assert.equal(sends,1)
  assert.equal(state.map.size,1)
  response={status:'closed-unbooked',closure:{...ref(station),status:'closed-unbooked'}}
  assert.equal((await fresh.recover()).status,'closed-unbooked')
  assert.equal(await fresh.dismissClosedUnbooked(),true)
  assert.equal(state.map.size,0)
 }
})

for(const role of Object.keys(order)){
 test(role+' records only a marker after verification and requires physical resolution after tab loss',async()=>{
  const state=fake(),calls=[]
  const transport={checkout:async()=>{calls.push('checkout');return {status:'absent'}},receipt:async()=>{calls.push('receipt');return {status:'absent'}}}
  const a=handoff(state,scope(role),transport),b=handoff(state,scope(role,id(91)),transport)
  const signal=new AbortController()
  assert.equal(await a.beginTender(signal.signal),true)
  assert.equal(state.map.size,0,'a catalogue read has not invited physical tender yet')
  assert.equal(a.markTender(),true)
  const entries=[...state.map.entries()]
  assert.deepEqual(entries,[[['upt-register-tender-v1',id(9),role,id(1),id(2)].join(':'),'1']])
  assert.equal((await b.recover()).status,'tender-recovery')
  assert.equal(await b.resolveInterruptedTender(true),false,'a live tab still holds this drawer')
  signal.abort()
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(state.map.size,1,'an aborted browser releases a lock, not the marker')
  assert.equal(await b.beginTender(new AbortController().signal),false)
  assert.equal(await b.resolveInterruptedTender(false),false)
  assert.equal(await b.resolveInterruptedTender(true),true)
  assert.equal((await b.recover()).status,'empty')
  assert.deepEqual(calls,[],'clearing an unsubmitted physical step performs no server read, checkout or refund')
 })
}

test('if writing the marker fails the browser cannot invite receiving physical tender',async()=>{
 const state=fake(),transport={checkout:no,receipt:no}
 const broken=handoff(state,scope(),transport,{storage:{...state.storage,setItem(){throw Error('quota')}}})
 assert.equal(await broken.beginTender(new AbortController().signal),true)
 assert.equal(broken.markTender(),false)
 broken.endTender()
 assert.equal(state.map.size,0)
})

test('a submitted checkout always takes precedence over an unresolved physical marker',async()=>{
 const state=fake()
 let reads=0
 const transport={checkout:no,receipt:async()=>{reads++;return {status:'found',receipt:receipt('tokens')}}}
 const sender=handoff(state,scope(),transport)
 const second=handoff(state,scope(),transport)
 assert.equal(await sender.beginTender(new AbortController().signal),true)
 assert.equal(sender.markTender(),true)
 assert.equal((await sender.submit(order.tokens,true)).status,'unverified')
 sender.endTender()
 assert.equal(await second.resolveInterruptedTender(true),false,'physical return cannot dismiss a possible server booking')
 assert.equal((await second.recover()).status,'confirmed')
 assert.equal(reads,1)
 assert.equal(await second.dismiss(id(5)),true)
 assert.equal(state.map.size,0)
})


test('an unsubmitted tender is still visible and blocks tender after transfer to another desk',async()=>{
 const state=fake()
 const storage={...state.storage,get length(){return state.map.size},key:i=>[...state.map.keys()][i]}
 const prior=scope('bar'),current={...scope('merch'),workplaceId:id(75)}
 const signed={active:current,eventIds:[current.eventId]}
 const calls=[]
 const transport={checkout:async()=>{calls.push('checkout');return {status:'absent'}},receipt:async()=>{calls.push('receipt');return {status:'absent'}}}
 const list=()=>{const result=scanEarlierUnsubmittedTenders(id(9),signed,storage);assert.equal(result.incomplete,false);return result.items}
 const old=handoff(state,prior,transport),fresh=handoff(state,current,transport,{hasEarlierTender:()=>list().length>0})
 const signal=new AbortController(),freshSignal=new AbortController()
 assert.equal(await fresh.beginTender(freshSignal.signal),true)
 assert.equal(await old.beginTender(signal.signal),true)
 assert.equal(old.markTender(),true)
 assert.equal(fresh.markTender(),false,'recheck after a prior desk records a marker during catalogue verification')
 fresh.endTender()
 await new Promise(resolve=>setImmediate(resolve))
 const desk={station:'bar',eventId:prior.eventId,workplaceId:prior.workplaceId}
 assert.deepEqual(list(),[desk])
 assert.equal(await fresh.beginTender(freshSignal.signal),false)
 assert.equal(await resolveEarlierUnsubmittedTender(id(9),signed,desk,storage,state.locks,false),false)
 assert.equal(await resolveEarlierUnsubmittedTender(id(9),signed,desk,storage,state.locks,true),false,'not while previous tab holds the physical lock')
 signal.abort()
 await new Promise(resolve=>setImmediate(resolve))
 const foreignActor='upt-register-tender-v1:'+id(8)+':bar:'+prior.eventId+':'+prior.workplaceId
 const foreignEvent='upt-register-tender-v1:'+id(9)+':bar:'+id(13)+':'+prior.workplaceId
 storage.setItem(foreignActor,'1')
 storage.setItem(foreignEvent,'1')
 assert.deepEqual(list(),[desk])
 const pin=registerPendingKey(id(9),prior)
 storage.setItem(pin,'unexpected submitted reference')
 assert.deepEqual(list(),[],'submitted or unreadable pins supersede the tender warning')
 assert.equal(await resolveEarlierUnsubmittedTender(id(9),signed,desk,storage,state.locks,true),false)
 storage.removeItem(pin)
 assert.equal(await resolveEarlierUnsubmittedTender(id(9),signed,desk,storage,state.locks,true),true)
 assert.deepEqual([...state.map.keys()],[foreignActor,foreignEvent])
 assert.equal(await fresh.beginTender(freshSignal.signal),true)
 freshSignal.abort()
 assert.deepEqual(calls,[])
})

test('cancelling live, unsubmitted tender releases only the local physical marker',async()=>{
 for(const station of Object.keys(order)){
  const state=fake(),calls=[]
  const transport={checkout:async()=>{calls.push('checkout');return {status:'absent'}},
   receipt:async()=>{calls.push('receipt');return {status:'absent'}}}
  const a=handoff(state,scope(station),transport),b=handoff(state,scope(station),transport)
  assert.equal(a.releaseLiveTender(),true)
  assert.equal(await a.beginTender(new AbortController().signal),true)
  assert.equal(a.markTender(),true)
  assert.equal(await b.beginTender(new AbortController().signal),false)
  assert.equal(a.releaseLiveTender(),true)
  assert.equal(a.hasTender(),false)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(state.map.size,0)
  assert.equal(await b.beginTender(new AbortController().signal),true)
  b.endTender()
  assert.deepEqual(calls,[])
 }
})

test('cancelling live tender never discards a pending checkout or a marker storage could not remove',async()=>{
 for(const situation of ['submitted','storage-offline']){
  const state=fake(),calls=[]
  const transport={checkout:async()=>{calls.push('checkout');return {status:'unavailable'}},
   receipt:async()=>{calls.push('receipt');return {status:'absent'}}}
  const storage=situation==='storage-offline'?{...state.storage,removeItem(){throw Error('Storage unavailable')}}:state.storage
  const operation=handoff(state,scope(),transport,{storage})
  assert.equal(await operation.beginTender(new AbortController().signal),true)
  assert.equal(operation.markTender(),true)
  if(situation==='submitted')assert.equal((await operation.submit(order.tokens,true)).status,'unverified')
  const persisted=[...state.map]
  assert.equal(operation.releaseLiveTender(),false)
  assert.equal(operation.hasTender(),false)
  assert.deepEqual([...state.map],persisted)
  assert.deepEqual(calls,situation==='submitted'?['checkout']:[])
  const reopened=handoff(state,scope(),transport)
  assert.equal(await reopened.beginTender(new AbortController().signal),false)
 }
})

test('all stations keep tender recovery local if the browser silently drops the first order reference',async()=>{
 for(const station of Object.keys(order)){
  const state=fake(),c=scope(station),key=registerPendingKey(id(9),c)
  let drop=true
  let posts=0
  const desk=handoff(state,c,{checkout:async()=>{posts++;return {status:'found',receipt:receipt(station)}},receipt:no},
   {storage:{...state.storage,setItem(k,v){if(!drop||k!==key)state.storage.setItem(k,v)}}})
  assert.equal(await desk.beginTender(new AbortController().signal),true)
  assert.equal(desk.markTender(),true)
  assert.equal((await desk.submit(order[station],true)).status,'unavailable')
  desk.endTender()
  assert.equal(posts,0)
  assert.equal((await desk.recover()).status,'tender-recovery')
  assert.equal(await desk.resolveInterruptedTender(true),true)
  assert.equal((await desk.recover()).status,'empty')
  drop=false
  assert.equal(await desk.beginTender(new AbortController().signal),true)
  assert.equal(desk.markTender(),true)
  assert.equal((await desk.submit(order[station],true)).status,'confirmed')
  desk.endTender()
  assert.equal(posts,1)
 }
})

test('Next cannot clear a confirmed receipt or closure while storage ignores either removal',async()=>{
 for(const kind of ['confirmed','closed-unbooked']){
  const state=fake(),c=scope(),key=registerPendingKey(id(9),c)
  const marker=key.replace('upt-register-intent-v1:','upt-register-tender-v1:')
  const result=kind==='confirmed'?{status:'found',receipt:receipt('tokens')}:
   {status:'closed-unbooked',closure:{status:'closed-unbooked',...ref('tokens')}}
  let ignored=marker
  let posts=0
  const desk=handoff(state,c,{checkout:async()=>{posts++;return result},receipt:async()=>result},
   {storage:{...state.storage,removeItem(k){if(k!==ignored)state.storage.removeItem(k)}}})
  assert.equal(await desk.beginTender(new AbortController().signal),true)
  assert.equal(desk.markTender(),true)
  assert.equal((await desk.submit(order.tokens,true)).status,kind)
  desk.endTender()
  const finish=()=>kind==='confirmed'?desk.dismiss(id(5)):desk.dismissClosedUnbooked()
  assert.equal(await finish(),false)
  assert.equal(state.map.get(marker),'1')
  assert.ok(state.map.has(key))
  ignored=key
  assert.equal(await finish(),false)
  assert.ok(state.map.has(key))
  assert.equal(state.map.has(marker),false)
  assert.equal((await desk.recover()).status,kind)
  ignored=null
  assert.equal(await finish(),true)
  assert.equal(state.map.size,0)
  assert.equal(posts,1)
 }
})

test('a late register lock cannot leave the desk checking or write a stale sale', {timeout: 1000}, async () => {
 const state=fake(),request=state.locks.request,c=scope()
 let releaseLate, stall=true, checkout=0
 state.locks.request=(name,options,visit)=>{
  if(!stall)return request(name,options,visit)
  return new Promise(resolve=>{releaseLate=async()=>resolve(await visit({name}))})
 }
 const desk=handoff(state,c,{checkout:async()=>{checkout++;return {status:'found',receipt:receipt('tokens')}},receipt:no},{timeout:25})
 assert.equal((await desk.recover()).status,'unavailable')
 const finishInitial=releaseLate
 assert.equal((await desk.submit(order.tokens,true)).status,'unavailable')
 const finishOldSale=releaseLate
 assert.equal(checkout,0)
 assert.equal(state.map.size,0)
 stall=false
 assert.equal((await desk.recover()).status,'empty')
 await finishInitial()
 await finishOldSale()
 assert.equal(checkout,0)
 assert.equal(state.map.size,0)
 assert.equal((await desk.submit(order.tokens,true)).status,'confirmed')
 assert.equal(checkout,1)
})

test('interrupted tender remains pinned when acquiring its local lock times out', {timeout: 1000}, async () => {
 const state=fake(),request=state.locks.request,c=scope('bar')
 const desk=handoff(state,c,{checkout:async()=>assert.fail('never replay tender'),receipt:no},{timeout:25})
 const signal=new AbortController().signal
 assert.equal(await desk.beginTender(signal),true)
 assert.equal(desk.markTender(),true)
 desk.endTender()
 let finishLate
 state.locks.request=(name,_options,visit)=>new Promise(resolve=>{finishLate=async()=>resolve(await visit({name}))})
 assert.equal(await desk.resolveInterruptedTender(true),false)
 assert.deepEqual([...state.map.values()],['1'])
 await finishLate()
 assert.deepEqual([...state.map.values()],['1'])
 state.locks.request=request
 assert.equal((await desk.recover()).status,'tender-recovery')
 assert.equal(await desk.resolveInterruptedTender(true),true)
 assert.equal((await desk.recover()).status,'empty')
})

test('earlier workplace release times out and late physical or checkout locks cannot clear the marker',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const prior=scope('bar'),signed={active:{...scope('merch'),workplaceId:id(75)},eventIds:[prior.eventId]}
 const desk={station:prior.station,eventId:prior.eventId,workplaceId:prior.workplaceId}
 const actor=id(9),marker='upt-register-tender-v1:'+actor+':bar:'+prior.eventId+':'+prior.workplaceId
 for(const delayed of [1,2]){
  const state=fake()
  state.map.set(marker,'1')
  const storage={...state.storage,get length(){return state.map.size},key:i=>[...state.map.keys()][i]}
  let requests=0,finish
  const locks={async request(name,_options,fn){
   if(++requests===delayed)return new Promise(resolve=>{finish=()=>resolve(fn({name}))})
   return fn({name})
  }}
  const action=resolveEarlierUnsubmittedTender(actor,signed,desk,storage,locks,true)
  await Promise.resolve()
  assert.equal(typeof finish,'function')
  t.mock.timers.tick(8_000)
  assert.equal(await action,false)
  finish()
  assert.equal(storage.getItem(marker),'1')
  assert.equal(requests,delayed)
  assert.equal(await resolveEarlierUnsubmittedTender(actor,signed,desk,storage,state.locks,true),true)
  assert.equal(storage.getItem(marker),null)
 }
})

test('earlier bar and merch receipts render separated physical totals, including valid historical bar slips',()=>{
 const bar=ref('bar'),merch=ref('merch')
 const barLine={tileId:id(6),label:'Fixture soft drink',quantity:1,unitHalfUnits:3}
 const item={tileId:id(7),label:'Fixture hoodie',quantity:1,unitCents:1238}
 for(const testCase of [
  {reference:bar,receipt:{...receipt('bar'),redeemedHalfUnits:3,lines:[barLine]},
   summary:{barSummary:{receivedHalfUnits:3,lines:[barLine]}}},
  {reference:merch,receipt:{...receipt('merch'),originalCents:1238,cashCents:1240,issuedVouchers:0,redeemedHalfUnits:0,lines:[item]},
   summary:{merchSummary:{grossCents:1238,cashCents:1240,lines:[item]}}},
 ]){
  const attempt={v:1,reference:testCase.reference,receiptId:id(5)}
  assert.equal(validRegisterReceipt(testCase.receipt,testCase.reference),true)
  const result=inspectEarlierRegisterReply(attempt,{status:'found',receipt:testCase.receipt})
  assert.equal(result.status,'confirmed')
  assert.equal(result.receiptId,id(5))
  for(const key of ['tokenSummary','barSummary','merchSummary'])assert.deepEqual(result[key],testCase.summary[key],key)
 }
})

test('inconsistent register lines and token strips retain the waiting checkout reference',()=>{
 const line={tileId:id(7),label:'Fixture hoodie',quantity:1,unitCents:1500}
 const merch={...receipt('merch'),originalCents:1500,cashCents:1500,issuedVouchers:0,redeemedHalfUnits:0,lines:[line]}
 const tokenLine={amountCents:500,quantity:2}
 const tokens={...receipt('tokens'),originalCents:1000,cashCents:1000,issuedVouchers:5,vouchersPerStrip:5,
  strips:1,looseVouchers:0,tariffRevision:2,redeemedHalfUnits:0,lines:[tokenLine]}
 const barLine={tileId:id(8),label:'Fixture soda',quantity:1,unitHalfUnits:2}
 const bar={...receipt('bar'),redeemedHalfUnits:2,lines:[barLine]}
 for(const [role,valid,variants] of [
  ['tokens',tokens,[
   ['not a till line',{lines:[null]}],['invalid denomination',{lines:[{...tokenLine,amountCents:0}]}],
   ['subtotal differs',{lines:[{...tokenLine,quantity:1}]}],['duplicate denomination',{lines:[{amountCents:500,quantity:1},{amountCents:500,quantity:1}]}],
   ['strip division differs',{strips:2}],['cash amount differs',{cashCents:995}],['tariff revision missing',{tariffRevision:undefined}],
  ]],
  ['merch',merch,[
   ['not an item row',{lines:['Shirt']}],['blank label',{lines:[{...line,label:' '}]}],
   ['zero quantity',{lines:[{...line,quantity:0}]}],['duplicate tile',{originalCents:3000,cashCents:3000,lines:[line,line]}],
   ['nonzero vouchers',{redeemedHalfUnits:2}],
  ]],
  ['bar',bar,[
   ['no line detail',{lines:[]}],['not a drink row',{lines:[null]}],['impossible half-voucher split',{receivedHalfPieces:1}],
   ['if present, cup tariff must be positive',{cupEligible:1,cupReturned:1,cupUnitHalfUnits:0,originalCents:0,cashCents:0,issuedVouchers:0}],
  ]],
 ]){
  assert.equal(validRegisterReceipt(valid,ref(role)),true,role)
  const attempt={v:1,reference:ref(role),receiptId:null}
  for(const [label,change] of variants){
   const candidate={...valid,...change}
   assert.equal(validRegisterReceipt(candidate,attempt.reference),false,role+' '+label)
   assert.deepEqual(inspectEarlierRegisterReply(attempt,{status:'found',receipt:candidate}),{status:'unverified'})
  }
 }
})

test('incomplete till recovery preserves references and never asks to collect money again',async()=>{
 const state=fake(),c=scope(),actor=id(9),key=registerPendingKey(actor,c),tender=key.replace('intent','tender'),calls=[]
 const desk=handoff(state,c,{
  checkout:async intent=>{calls.push(intent);return {status:'unavailable'}},
  receipt:async reference=>{calls.push(reference);return {status:'absent'}},
  closeUnbooked:async reference=>{calls.push(reference);return {status:'absent'}},
 })
 assert.deepEqual(await desk.closeUnbooked(true),{status:'empty'})
 assert.equal(await desk.resolveInterruptedTender(true),true)
 state.map.set(tender,'unreadable')
 assert.deepEqual(await desk.recover(),{status:'unavailable'})
 assert.equal(await desk.resolveInterruptedTender(true),false)
 assert.equal(await desk.beginTender(new AbortController().signal),false)
 assert.equal(state.map.get(tender),'unreadable')
 assert.deepEqual(await desk.submit({...order.tokens,tiles:[]},true),{status:'bad_input'})
 assert.equal(state.map.has(key),false)
 assert.equal(calls.length,0)
 const listing={active:null,eventIds:[c.eventId]}
 const enumerated={get length(){return state.map.size},key:i=>[...state.map.keys()][i]??null,...state.storage}
 for(const raw of ['{"v":2,"reference":null,"receiptId":null}','{"v":1,"reference":null,"receiptId":null}']){
  state.map.set(key,raw)
  assert.deepEqual(scanEarlierRegisterReceipts(actor,listing,enumerated),{attempts:[],incomplete:true})
  assert.deepEqual(await desk.recover(),{status:'unavailable'})
  assert.equal(await desk.dismiss(id(5)),false)
  assert.equal(state.map.get(key),raw)
 }
 assert.deepEqual(scanEarlierUnsubmittedTenders(actor,listing,enumerated),{items:[],incomplete:false})
 assert.deepEqual(scanEarlierRegisterReceipts('no active account',listing,enumerated),{attempts:[],incomplete:false})
 assert.deepEqual(scanEarlierUnsubmittedTenders('no active account',listing,enumerated),{items:[],incomplete:false})
 assert.equal(validRegisterReceipt(null,ref('tokens')),false)
 assert.equal(calls.length,0)
})

test('duplicated product tiles at bar and merch never create a second line or reach transport',async()=>{
 for(const station of ['bar','merch']){
  const state=fake(),calls=[]
  const desk=handoff(state,scope(station),{checkout:async value=>{calls.push(value);return {status:'absent'}},receipt:no})
  const tile=order[station].tiles[0]
  assert.deepEqual(await desk.submit({...order[station],tiles:[tile,{...tile,quantity:1}]},true),{status:'bad_input'})
  assert.equal(await desk.dismiss('missing receipt'),false)
  assert.equal(state.map.size,0)
  assert.deepEqual(calls,[])
 }
})

test('failed storage removal ends the live tender lock but keeps the physical handoff pending',async()=>{
 const state=fake(),desk=handoff(state,scope(),{checkout:async()=>assert.fail('must not sell'),receipt:no})
 assert.equal(await desk.beginTender(new AbortController().signal),true)
 assert.equal(desk.markTender(),true)
 const remove=state.storage.removeItem
 state.storage.removeItem=()=>{throw new Error('device storage unavailable')}
 assert.equal(desk.releaseLiveTender(),false)
 assert.equal(desk.hasTender(),false)
 assert.deepEqual(await desk.recover(),{status:'tender-recovery'})
 state.storage.removeItem=remove
 assert.equal(await desk.resolveInterruptedTender(true),true)
 assert.deepEqual(await desk.recover(),{status:'empty'})
})

test('all stations keep malformed and oversized baskets out of checkout transport and local pending storage',async()=>{
 for(const station of ['tokens','bar','merch']){
  const state=fake(),current=order[station]
  const desk=handoff(state,scope(station),{
   checkout:async()=>assert.fail('an invalid basket must not reach checkout'),
   receipt:async()=>assert.fail('an invalid basket has no receipt reference'),
  })
  const tile=current.tiles[0],maxTiles=station==='tokens'?12:100
  for(const tiles of [null,[],[null],[{...tile,quantity:0}],[{...tile,quantity:1001}],
   [...Array(maxTiles+1).fill(tile)], Array(1)]){
   assert.equal((await desk.submit({...current,tiles},true)).status,'bad_input',station)
   assert.equal(state.map.size,0,station)
  }
  assert.equal((await desk.recover()).status,'empty')
 }
 for(const change of [{tariffRevision:0},{tariffRevision:2147483648},{receivedCents:5000001}]){
  assert.equal(prepareRegisterCheckout(scope(),id(4),{...order.tokens,...change}),null)
 }
 for(const ecoCup of [null,{revision:0,returned:1},{revision:1,returned:1001},{revision:1,returned:0,rounded:true}]){
  assert.equal(prepareRegisterCheckout(scope('bar'),id(4),{...order.bar,ecoCup}),null)
 }
 const supported={...order.bar,ecoCup:{revision:2147483647,returned:0}}
 assert.deepEqual(registerSettlementItems(prepareRegisterCheckout(scope('bar'),id(4),supported)),
  {items:order.bar.tiles,ecoCup:supported.ecoCup})
})

test('earlier cashier receipt discovery keeps independently readable tills when one key lookup fails',()=>{
 const actor=id(9),token=ref('tokens'),merch=ref('merch'),booked={v:1,reference:token,receiptId:id(16)}
 const lookups=[],reads=[]
 const storage={length:3,key(index){
  lookups.push(index)
  if(index===1)throw Error('Storage key temporarily unavailable')
  return registerPendingKey(actor,index===0?merch:token)
 },getItem(key){
  reads.push(key)
  return JSON.stringify(key===registerPendingKey(actor,token)?booked:{v:1,reference:merch,receiptId:null})
 }}
 const result=scanEarlierRegisterReceipts(actor,{eventIds:[token.eventId],active:null},storage)
 assert.equal(result.incomplete,true)
 assert.deepEqual(result.attempts,[{v:1,reference:merch,receiptId:null},booked])
 assert.deepEqual(lookups,[0,1,2])
 assert.deepEqual(reads,[registerPendingKey(actor,merch),registerPendingKey(actor,token)])
})
test('unreadable cashier storage length never looks like a complete zero-receipt result',()=>{
 const storage={get length(){throw Error('Storage unavailable')},key:()=>assert.fail('cannot enumerate'),getItem:()=>assert.fail('cannot read')}
 assert.deepEqual(scanEarlierRegisterReceipts(id(9),{eventIds:[id(1)],active:null},storage),{attempts:[],incomplete:true})
 assert.deepEqual(scanEarlierRegisterReceipts(id(9),{eventIds:[],active:null},storage),{attempts:[],incomplete:false})
})

test('known earlier tender remains recoverable even when another till cannot be read',async()=>{
 const state=fake(),actor=id(9),bar=scope('bar'),merch={...scope('merch'),workplaceId:id(75)}
 const mark=desk=>'upt-register-tender-v1:'+actor+':'+desk.station+':'+desk.eventId+':'+desk.workplaceId
 const unavailable=registerPendingKey(actor,merch)
 state.storage.setItem(mark(merch),'1')
 state.storage.setItem(mark(bar),'1')
 const storage={...state.storage,get length(){return state.map.size},key:i=>[...state.map.keys()][i],getItem(key){
  if(key===unavailable)throw Error('Storage unavailable for the other till')
  return state.storage.getItem(key)
 }}
 const signed={active:null,eventIds:[bar.eventId]}
 const barDesk={station:bar.station,eventId:bar.eventId,workplaceId:bar.workplaceId}
 assert.deepEqual(scanEarlierUnsubmittedTenders(actor,signed,storage),{items:[barDesk],incomplete:true})
 assert.equal(await resolveEarlierUnsubmittedTender(actor,signed,barDesk,storage,state.locks,true),true)
 assert.equal(state.map.has(mark(bar)),false)
 assert.equal(state.map.get(mark(merch)),'1')
})

test('an incomplete earlier tender list cannot become permission to open a new register',async()=>{
 const state=fake(),actor=id(9),prior=scope('bar'),current={...scope('merch'),workplaceId:id(75)}
 const signed={active:current,eventIds:[current.eventId]}
 const marked='upt-register-tender-v1:'+actor+':bar:'+prior.eventId+':'+prior.workplaceId
 const storage={...state.storage,get length(){return state.map.size},key:i=>[...state.map.keys()][i]}
 state.storage.setItem(marked,'unknown')
 const scan=()=>scanEarlierUnsubmittedTenders(actor,signed,storage)
 assert.deepEqual(scan(),{items:[],incomplete:true})
 assert.deepEqual(scanEarlierUnsubmittedTenders(actor,signed,{...storage,get length(){throw Error('Disabled')}}),{items:[],incomplete:true})
 assert.deepEqual(scanEarlierUnsubmittedTenders(actor,{...signed,eventIds:[]},storage),{items:[],incomplete:false})
 const operations=handoff(state,current,{checkout:no,receipt:no},{storage,hasEarlierTender:()=>{
  const result=scan()
  return result.incomplete||result.items.length>0
 }})
 assert.equal(await operations.beginTender(new AbortController().signal),false)
 assert.equal(operations.hasTender(),false)
 assert.equal(state.map.get(marked),'unknown')
})

test('earlier checkout references remain sorted when browser storage loses a slot or a value mid-read',()=>{
 const actor=id(9), available=[{...ref('bar'),eventId:id(21)},{...ref('bar'),eventId:id(20)},{...ref('merch'),eventId:id(20)}]
 const entries=new Map(available.map(reference=>[registerPendingKey(actor,reference),JSON.stringify({v:1,reference,receiptId:id(5)})]))
 const vanished=registerPendingKey(actor,{...scope('tokens'),eventId:id(21)})
 const slots=[...entries.keys(),null,vanished]
 const storage={length:slots.length,key:i=>slots[i],getItem:key=>entries.get(key)??null}
 const visible={eventIds:[id(20),id(21)],active:null}
 const {attempts,incomplete}=scanEarlierRegisterReceipts(actor,visible,storage)
 assert.equal(incomplete,true)
 assert.deepEqual(attempts.map(({reference})=>[reference.station,reference.eventId]),[['bar',id(20)],['bar',id(21)],['merch',id(20)]])
 assert.deepEqual(scanEarlierUnsubmittedTenders(actor,visible,storage),{items:[],incomplete:true})
 assert.throws(()=>registerPendingKey(actor,{...scope(),workSessionId:''}),{message:'Invalid register scope'})
})

test('tender storage failure preserves the unsubmitted warning while releasing the live browser lock',async()=>{
 const state=fake(),c=scope(),controller=new AbortController()
 const marker=registerPendingKey(id(9),c).replace('upt-register-intent-v1:','upt-register-tender-v1:')
 let denied=true
 const storage={...state.storage,removeItem(key){
  if(denied)throw Error('Storage disabled after tender')
  state.storage.removeItem(key)
 }}
 const transport={checkout:()=>assert.fail('manual recovery must not submit an order'),receipt:no}
 const desk=handoff(state,c,transport,{storage})
 try{
  assert.equal(await desk.beginTender(controller.signal),true)
  assert.equal(desk.markTender(),true)
  assert.equal(desk.releaseLiveTender(),false)
  assert.equal(desk.hasTender(),false)
  assert.equal(state.map.get(marker),'1')
  assert.equal((await desk.recover()).status,'tender-recovery')
  denied=false
  assert.equal(await desk.resolveInterruptedTender(true),true)
  assert.equal(state.map.has(marker),false)
 }finally{controller.abort()}
})

test('a duplicate click while a checkout is busy makes no second transport call and permits later read confirmation',async()=>{
 const state=fake(),c=scope(),pending=Promise.withResolvers(),started=Promise.withResolvers()
 let submits=0,reads=0
 const desk=handoff(state,c,{
  checkout(){submits++;started.resolve();return pending.promise},
  receipt:async()=>{reads++;return {status:'found',receipt:receipt('tokens')}},
 })
 const submit=desk.submit(order.tokens,true)
 try{
  await started.promise
  assert.equal((await desk.submit(order.tokens,true)).status,'busy')
  assert.equal((await desk.recover()).status,'busy')
  assert.deepEqual([submits,reads],[1,0])
 }finally{pending.reject(TypeError('local transport interrupted'))}
 assert.equal((await submit).status,'unverified')
 assert.equal((await desk.recover()).status,'confirmed')
 assert.deepEqual([submits,reads],[1,1])
})
