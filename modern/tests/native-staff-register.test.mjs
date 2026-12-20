import test from 'node:test'
import assert from 'node:assert/strict'
import {withSignedStaffWorker} from './staff-register-http-fixture.mjs'

const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0')
const staff={id:id(42),role:'staff',effective_role:'staff',is_owner:false,approved:true,account_blocked:false}
const scope={station:'tokens',eventId:id(1),workplaceId:id(2),workSessionId:id(3)}
const ref={...scope,requestId:id(4)}
const receipt={...ref,receiptId:id(5),tariffRevision:1,lines:[{amountCents:500,quantity:2}],originalCents:1000,cashCents:1000,
 issuedVouchers:5,vouchersPerStrip:5,strips:1,looseVouchers:0,redeemedHalfUnits:0}
const order={...ref,tariffRevision:1,receivedCents:1000,tiles:[{amountCents:500,quantity:2}]}

test('the real native cashier route is closed before session lookup by default and outside its exact configured runtime',async()=>{
 await withSignedStaffWorker({actor:staff.id,testEvent:scope.eventId,lookupIdentity:()=>[staff],replayRpc:()=>scope},async ({call,calls,configured})=>{
  for(const {env,origin,status} of [
   {env:{...configured,UPT_STAFF_REGISTER_HTTP_ENABLED:undefined},status:404},
   {env:{...configured,UPT_STAFF_REGISTER_PILOT_EXPIRES_AT:undefined},status:404},
   {env:{...configured,UPT_STAFF_REGISTER_PILOT_EXPIRES_AT:'2000-01-01T00:00:00Z'},status:404},
   {env:{...configured,UPT_STAFF_REGISTER_RUNTIME:undefined},status:404},
   {env:{...configured,UPT_STAFF_REGISTER_RUNTIME:'production'},status:404},
   {env:{...configured,UPT_MIGRATION_ALLOW_WRITES:'false'},status:404},
   {env:{...configured,UPT_STAFF_REGISTER_MAIN_TEST_EVENT:undefined},status:404},
   {env:{...configured,UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR:'invalid'},status:404},
   {env:{...configured,UPT_STAFF_REGISTER_MAIN_TEST_EVENT:'00000000-0000-0000-0000-000000000000'},status:404},
   {env:{...configured,UPT_MIGRATION_RUNTIME_TARGET:'main-qa'},origin:'https://uptilldawn-modern-main.uptilldawn.workers.dev',status:404},
   {env:configured,origin:'https://www.example.invalid',status:503},
  ]){
   const response=await call('active-register',{env,origin})
   assert.equal(response.status,status)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
  }
  assert.deepEqual(calls,[])
 })
})

test('normal staff cookie authority cannot be substituted with role flags or elevated previews',async()=>{
 let identity=null
 await withSignedStaffWorker({actor:staff.id,testEvent:scope.eventId,lookupIdentity:()=>identity?[identity]:[],replayRpc:()=>scope},async ({call,calls})=>{
  const noSession=await call('active-register',{cookies:'role=staff',extra:{Authorization:'Bearer fixture'}})
  assert.equal(noSession.status,401)
  assert.deepEqual(calls,[])
  const crossOrigin=await call('checkout',{body:order,extra:{Origin:'https://other.invalid'}})
  assert.equal(crossOrigin.status,403)
  assert.deepEqual(calls,[])
  for(const fields of [null,{role:'admin'},{role:'responsible_lead'},{is_owner:true},{approved:false},{account_blocked:true},{effective_role:'admin'}]){
   identity=fields?{...staff,...fields}:null
   assert.equal((await call('active-register')).status,401)
  }
  assert.deepEqual(calls,Array(7).fill('/rest/v1/rpc/upt_current_session_context'))
 })
})

test('the real native route dispatches only once, recovers exact receipt with the same signed employee, and does not widen scope',async()=>{
 const commands=[]
 let saved=null
 await withSignedStaffWorker({actor:staff.id,testEvent:scope.eventId,lookupIdentity:()=>[staff],replayRpc:args=>{
  commands.push(args)
  if(args.p_command==='discover')return scope
  if(args.p_command==='checkout'){saved=receipt;throw new TypeError('lost commit response')}
  if(args.p_command==='catalogue')throw Error('wrong work assignment')
  if(args.p_command==='receipt')return {receipt:saved,closure:null}
  throw Error('unexpected command')
 }},async ({call,calls})=>{
  assert.deepEqual(await (await call('active-register')).json(),scope)
  const otherEvent=await call('catalogue?'+new URLSearchParams({...scope,eventId:id(91)}))
  assert.equal(otherEvent.status,503)
  assert.deepEqual(commands.map(x=>x.p_command),['discover'],'no database register RPC for a foreign event')
  const mismatch=await call('catalogue?'+new URLSearchParams({...scope,workplaceId:id(99)}))
  assert.equal(mismatch.status,503)
  const forged=await call('checkout',{body:{...order,actorId:id(97)}})
  assert.equal(forged.status,400)
  const response=await call('checkout',{body:order})
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{status:'unavailable'})
  assert.deepEqual(await (await call('receipt?'+new URLSearchParams(ref))).json(),{status:'found',receipt})
  assert.deepEqual(commands.map(x=>x.p_command),['discover','catalogue','checkout','receipt'])
  assert.deepEqual(commands[2],{p_command:'checkout',p_station:'tokens',p_event:scope.eventId,p_workplace:scope.workplaceId,
   p_session:scope.workSessionId,p_request:ref.requestId,p_received:1000,p_tiles:order.tiles,p_tariff:1})
  assert.equal(calls.filter(x=>x.endsWith('/upt_own_register_staff_transport')).length,4)
 })
})

test('a different signed account cannot use the test event, and a mismatched discovery returns no register',async()=>{
 await withSignedStaffWorker({actor:staff.id,testEvent:scope.eventId,lookupIdentity:()=>[staff],
  replayRpc:()=>({...scope,eventId:id(91)})},async({call,calls,configured})=>{
  const wrong=await call('active-register',{env:{...configured,UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR:id(43)}})
  assert.equal(wrong.status,401)
  assert.deepEqual(calls,['/rest/v1/rpc/upt_current_session_context'])
  const foreign=await call('active-register')
  assert.equal(foreign.status,200)
  assert.equal(await foreign.json(),null)
 })
})

test('ordinary Main uses only the signed operational RPC, never a fixture binding or role hint',async()=>{
 let identity=staff
 const seen=[]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[identity],replayRpc:args=>{
  seen.push(args)
  return args.p_command==='discover'?scope:receipt
 }},async({call,calls,configured})=>{
  assert.equal(configured.UPT_STAFF_REGISTER_HTTP_ENABLED,undefined)
  assert.equal(configured.UPT_STAFF_REGISTER_MAIN_TEST_OPERATOR,undefined)
  assert.deepEqual(await (await call('active-register')).json(),scope)
  assert.deepEqual(seen,[{p_command:'discover'}])
  assert.ok(calls.includes('/rest/v1/rpc/upt_own_register_staff_operational'))
  assert.ok(!calls.includes('/rest/v1/rpc/upt_own_register_staff_transport'))
  for(const denial of [{approved:false},{account_blocked:true},{effective_role:'admin'},{is_owner:true}]){
   identity={...staff,...denial}
   assert.equal((await call('checkout',{body:order})).status,401)
  }
  identity=staff
  assert.equal((await call('checkout',{body:order,env:{...configured,UPT_MIGRATION_ALLOW_WRITES:'false'}})).status,404)
  assert.deepEqual(seen,[{p_command:'discover'}])
 })
})

test('ordinary cashier cancellation reaches signed transport and leaves exact receipt recovery available',async()=>{
 const client=new AbortController()
 let started,finish
 const dispatched=new Promise(resolve=>{started=resolve})
 const delayed=new Promise(resolve=>{finish=resolve})
 const commands=[]
 let dbSignal
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],async replayRpc(args,signal){
  commands.push(args.p_command)
  if(args.p_command==='checkout'){dbSignal=signal;started();await delayed;return receipt}
  if(args.p_command==='receipt')return {receipt,closure:null}
  assert.fail('Unexpected register command')
 }},async({call})=>{
  const pending=call('checkout',{body:order,signal:client.signal})
  await dispatched
  client.abort()
  const response=await pending
  assert.equal(response.status,503)
  assert.deepEqual(await response.json(),{status:'unavailable'})
  assert.equal(dbSignal.aborted,true)
  finish()
  assert.deepEqual(await (await call('receipt?'+new URLSearchParams(ref))).json(),{status:'found',receipt})
  assert.deepEqual(commands,['checkout','receipt'])
 })
})

test('ordinary cashier cannot confirm a rolled-over receipt date and can recheck without replay',async()=>{
 const commands=[]
 let recordedAt='2034-02-29T23:59:49Z'
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args.p_command)
  const saved={...receipt,recordedAt}
  if(args.p_command==='checkout')return saved
  if(args.p_command==='receipt')return {receipt:saved,closure:null}
  assert.fail('Unexpected register command')
 }},async({call})=>{
  const first=await call('checkout',{body:order})
  assert.equal(first.status,503)
  assert.deepEqual(await first.json(),{status:'unavailable'})
  recordedAt='2032-02-29T23:59:49.123456+01:00'
  const recovered=await call('receipt?'+new URLSearchParams(ref))
  assert.equal(recovered.status,200)
  assert.deepEqual(await recovered.json(),{status:'found',receipt:{...receipt,recordedAt}})
  assert.deepEqual(commands,['checkout','receipt'])
 })
})

test('operational cashier returns station-specific totals and private catalogue photos only for the confirmed scope',async()=>{
 const totals={receiptCount:2,originalCashSalesCents:1000,bookedCashCents:1004,issuedHalfUnits:10,redeemedHalfUnits:0}
 const jpeg='/9j/4AAA/9k='
 const tileId=id(7)
 const query=values=>'?'+new URLSearchParams(values)
 const commands=[]
 let reply
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args)
  return reply
 }},async({call})=>{
  for(const [station,expected] of [
   ['tokens',totals],['merch',{...totals,issuedHalfUnits:0}],
   ['bar',{receiptCount:2,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:3}],
  ]){
   const active={...scope,station}
   reply={...active,totals:{...expected,internal:'not for delivery'}}
   const summary=await call('shift-summary'+query(active))
   assert.equal(summary.status,200)
   assert.equal(summary.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(await summary.json(),{...active,totals:expected})
   const inconsistent=station==='bar'?{redeemedHalfUnits:1}:station==='merch'?{issuedHalfUnits:2}:{bookedCashCents:1005}
   reply={...active,totals:{...expected,...inconsistent}}
   assert.equal((await call('shift-summary'+query(active))).status,503)
  }
  reply={...scope,workSessionId:id(9),totals}
  assert.equal((await call('shift-summary'+query(scope))).status,503)
  reply={...scope,tariff:{revision:1,voucherCents:200,minimumCents:1000,vouchersPerStrip:5,amounts:[500,1000]},tiles:[]}
  assert.deepEqual(await (await call('catalogue'+query(scope))).json(),reply)
  reply={...reply,workplaceId:id(99)}
  assert.equal((await call('catalogue'+query(scope))).status,503)

  const desk={...scope,station:'bar',tileId}
  reply={...desk,jpeg}
  const photo=await call('tile-photo'+query(desk))
  assert.equal(photo.status,200)
  assert.equal(photo.headers.get('cache-control'),'private, no-store')
  assert.equal(photo.headers.get('content-type'),'image/jpeg')
  assert.equal(photo.headers.get('cross-origin-resource-policy'),'same-origin')
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()),Buffer.from(jpeg,'base64'))
  assert.deepEqual(commands.at(-1),{p_command:'tile-photo',p_station:'bar',p_event:scope.eventId,
   p_workplace:scope.workplaceId,p_session:scope.workSessionId,p_request:tileId})
  reply={...desk,tileId:id(8),jpeg}
  const wrong=await call('tile-photo'+query(desk))
  assert.equal(wrong.status,503)
  assert.deepEqual(await wrong.json(),{status:'unavailable'})
  reply=null
  assert.equal((await call('tile-photo'+query(desk))).status,404)
  const before=commands.length
  assert.equal((await call('tile-photo'+query({...desk,station:'tokens'}))).status,400)
  assert.equal((await call('shift-summary'+query(scope)+'&station=bar')).status,400)
  assert.equal(commands.length,before)
 })
})

test('operational cashier never treats a mismatched unbooked closure as proof and never voids a booked sale',async()=>{
 const closure={status:'closed-unbooked',...ref}
 const commands=[]
 let reply={...closure,requestId:id(9)}
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args)
  return reply
 }},async({call})=>{
  assert.equal((await call('close-unbooked',{body:{ref,tenderClear:false}})).status,400)
  assert.deepEqual(commands,[])
  const close=()=>call('close-unbooked',{body:{ref,tenderClear:true}})
  const uncertain=await close()
  assert.equal(uncertain.status,503)
  assert.deepEqual(await uncertain.json(),{status:'unavailable'})
  assert.deepEqual(commands,[{p_command:'close',p_station:'tokens',p_event:scope.eventId,p_workplace:scope.workplaceId,
   p_session:scope.workSessionId,p_request:ref.requestId,p_tender_clear:true}])
  const read=()=>call('receipt?'+new URLSearchParams(ref))
  reply={receipt:null,closure}
  assert.deepEqual(await (await read()).json(),{status:'closed-unbooked',closure})
  assert.deepEqual(commands.map(x=>x.p_command),['close','receipt'],'do not replay a state change to recheck the result')
  reply={status:'recorded',receipt}
  assert.deepEqual(await (await close()).json(),{status:'found',receipt})
  reply={receipt,closure}
  assert.equal((await read()).status,503)
  reply={receipt:null,closure:null}
  assert.deepEqual(await (await read()).json(),{status:'absent'})
 })
})

for(const [station,summary,mismatch,expected] of [
 ['tokens',{...receipt},{looseVouchers:1},'issuedVouchers'],
 ['bar',{originalCents:0,cashCents:0,issuedVouchers:0,redeemedHalfUnits:9,receivedHalfPieces:1,
  lines:[{tileId:id(7),label:'Fixture soft drink',quantity:1,unitHalfUnits:8}],cupEligible:1,cupReturned:0,cupUnitHalfUnits:1},
  {cupReturned:2},'redeemedHalfUnits'],
 ['merch',{originalCents:975,cashCents:975,issuedVouchers:0,redeemedHalfUnits:0,
  lines:[{tileId:id(8),label:'Fixture merchandise',quantity:3,unitCents:325}]},
  {cashCents:970},'cashCents'],
])test(station+' previous receipt recovers only after its full item and tender totals agree',async()=>{
 const requested={...ref,station}
 const confirmed={...summary,...requested,receiptId:id(5)}
 let reply={receipt:{...confirmed,...mismatch},closure:null}
 const reads=[]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  reads.push(args)
  return reply
 }},async({call})=>{
  const read=()=>call('receipt?'+new URLSearchParams(requested))
  const refused=await read()
  assert.equal(refused.status,503)
  assert.deepEqual(await refused.json(),{status:'unavailable'})
  reply={receipt:confirmed,closure:null}
  const good=await read()
  assert.equal(good.status,200)
  assert.equal(good.headers.get('cache-control'),'private, no-store')
  const result=await good.json()
  assert.equal(result.status,'found')
  assert.equal(result.receipt[expected],confirmed[expected])
  assert.deepEqual(result.receipt,confirmed)
  assert.deepEqual(reads,[{p_command:'receipt',p_station:station,p_event:requested.eventId,p_workplace:requested.workplaceId,
   p_session:requested.workSessionId,p_request:requested.requestId},{p_command:'receipt',p_station:station,p_event:requested.eventId,
   p_workplace:requested.workplaceId,p_session:requested.workSessionId,p_request:requested.requestId}])
 })
})

test('operational register recovers only reconciled bar, merch and token receipts without replaying checkout',async()=>{
 const tile1=id(7),tile2=id(8)
 const bar={...ref,station:'bar'}
 const merch={...ref,station:'merch'}
 const barLine={tileId:tile1,label:'Cola',quantity:2,unitHalfUnits:2}
 const merchandiseLine={tileId:tile2,label:'T-shirt',quantity:2,unitCents:1500}
 const barReceipt={...bar,receiptId:id(5),redeemedHalfUnits:5,receivedHalfPieces:1,
  originalCents:0,cashCents:0,issuedVouchers:0,cupEligible:2,cupReturned:1,cupUnitHalfUnits:1,lines:[barLine]}
 const merchReceipt={...merch,receiptId:id(6),redeemedHalfUnits:0,originalCents:3000,cashCents:3000,
  issuedVouchers:0,lines:[merchandiseLine]}
 const matrices=[
  [ref,receipt,[
   {vouchersPerStrip:0},{strips:2},{looseVouchers:3},{tariffRevision:0},{redeemedHalfUnits:1},
   {lines:[{amountCents:500,quantity:1}]},{lines:[{amountCents:500,quantity:1},{amountCents:500,quantity:1}]},
   {receivedHalfPieces:{unexpected:true}}, {cashCents:999}, {issuedVouchers:3}, {lines:[]},
  ]],
  [bar,barReceipt,[
   {receivedHalfPieces:0},{receivedHalfPieces:6},{originalCents:10},{cupEligible:3},{cupReturned:3},{cupUnitHalfUnits:0},
   {lines:[{...barLine,quantity:1}]},{lines:[{...barLine,label:'  '}]},{lines:[{...barLine,unitHalfUnits:0}]},
   {lines:[{...barLine,quantity:1},{...barLine,quantity:1}]},{redeemedHalfUnits:0},{lines:[]},
  ]],
  [merch,merchReceipt,[
   {lines:[{...merchandiseLine,quantity:1}]},{lines:[{...merchandiseLine,tileId:''}]},
   {lines:[{...merchandiseLine,label:''}]},{lines:[{...merchandiseLine,unitCents:0}]},
   {lines:[{...merchandiseLine,quantity:1},{...merchandiseLine,quantity:1}]},{cashCents:2998},
   {issuedVouchers:1},{redeemedHalfUnits:2},{lines:[]},
  ]],
 ]
 const commands=[]
 let current
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args)
  assert.equal(args.p_command,'receipt','recovery must never submit a new checkout')
  return {receipt:current,closure:null}
 }},async({call})=>{
  for(const [reference,valid,patches] of matrices){
   const url='receipt?'+new URLSearchParams(reference)
   for(const patch of patches){
    current={...valid,...patch}
    const result=await call(url)
    assert.equal(result.status,503,JSON.stringify(patch))
    assert.deepEqual(await result.json(),{status:'unavailable'})
   }
   current={...valid,internalNote:'Not part of the receipt'}
   const result=await call(url)
   assert.equal(result.status,200)
   assert.deepEqual(await result.json(),{status:'found',receipt:valid})
  }
 })
 assert.equal(commands.length,matrices.reduce((n,[,,patches])=>n+patches.length+1,0))
})

test('normal cashier validates station-specific tender and receipt URLs before any register RPC',async()=>{
 const sent=[]
 const bar={...ref,station:'bar',receivedHalfUnits:5,receivedHalfPieces:1,
  tiles:[{tileId:id(7),quantity:2,unitVouchers:1}],ecoCup:{revision:2,returned:1}}
 const merch={...ref,station:'merch',receivedCents:3000,tiles:[{tileId:id(8),quantity:2,unitCents:1500}]}
 const invalidCheckouts=[
  {...order,tiles:[]},{...order,tariffRevision:0},{...order,tiles:[{amountCents:500,quantity:0}]},
  {...order,tiles:[...order.tiles,...order.tiles]},{...order,station:'other'},
  {...bar,tiles:[]},{...bar,ecoCup:null},{...bar,ecoCup:{revision:0,returned:1}},
  {...bar,ecoCup:{revision:1,returned:1001}},{...bar,receivedHalfPieces:0},{...bar,receivedHalfUnits:0},
  {...bar,tiles:[...bar.tiles,...bar.tiles]},{...bar,cashCents:500},
  {...merch,tiles:[]},{...merch,tiles:[{tileId:id(8),quantity:2,unitCents:0}]},
  {...merch,tiles:[...merch.tiles,...merch.tiles]},{...merch,receivedCents:0},
  {...merch,requestId:null},
 ]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){sent.push(args);return null}},async({call})=>{
  for(const body of invalidCheckouts)assert.equal((await call('checkout',{body})).status,400,JSON.stringify(body))
  for(const url of [
   'active-register?extra=1',
   'shift-summary?'+new URLSearchParams({...scope,workSessionId:'invalid'}),
   'catalogue?'+new URLSearchParams({...scope,eventId:'invalid'}),
   'receipt?'+new URLSearchParams({...ref,requestId:'invalid'}),
  ])assert.equal((await call(url)).status,400,url)
  for(const body of [null,[],true])assert.equal((await call('checkout',{body})).status,400)
  assert.deepEqual(sent,[])
  const response=await call('checkout',{body:bar})
  assert.equal(response.status,503,'null response does not imply a sale')
  assert.equal(sent.length,1)
  assert.deepEqual(sent[0].p_tiles,{items:bar.tiles,ecoCup:bar.ecoCup})
 })
})

test('old bar receipts distinguish no composition evidence, zero half pieces and explicit cup exchange',async()=>{
 const requested={...ref,station:'bar'}
 const legacy={...requested,receiptId:id(15),redeemedHalfUnits:4,
  lines:[{tileId:id(7),label:'Fixture lemonade',quantity:2,unitHalfUnits:2}]}
 const composition={...legacy,receivedHalfPieces:0}
 const cup={...composition,originalCents:0,cashCents:0,issuedVouchers:0,cupEligible:1,cupReturned:1,cupUnitHalfUnits:2}
 const commands=[]
 let reply
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args.p_command);return {receipt:reply,closure:null}
 }},async({call})=>{
  const read=()=>call('receipt?'+new URLSearchParams(requested))
  for(const candidate of [legacy,composition,cup]){
   reply=candidate
   const response=await read()
   assert.equal(response.status,200)
   assert.deepEqual(await response.json(),{status:'found',receipt:candidate})
  }
  for(const candidate of [
   {...cup,issuedVouchers:undefined},{...cup,cupReturned:undefined},{...cup,cupEligible:undefined},
   {...cup,receiptId:null},{...cup,workSessionId:id(17)},{...cup,station:'unknown'},
  ]){
   reply=candidate
   const response=await read()
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{status:'unavailable'})
  }
  assert.deepEqual(commands,Array(9).fill('receipt'))
 })
})

test('cashier sends only ordinary sorted product selections and never interprets an unconfirmed reply as checkout success',async()=>{
 const commands=[]
 const bar={...ref,station:'bar',receivedHalfUnits:8,receivedHalfPieces:0,
  tiles:[{tileId:id(9),quantity:1,unitVouchers:2},{tileId:id(7),quantity:2,unitVouchers:1}]}
 const merch={...ref,station:'merch',receivedCents:2200,
  tiles:[{tileId:id(9),quantity:1,unitCents:200},{tileId:id(8),quantity:2,unitCents:1000}]}
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args);return 'temporarily unavailable'
 }},async({call})=>{
  for(const checkout of [bar,merch]){
   const submitted=await call('checkout',{body:checkout})
   assert.equal(submitted.status,503)
   assert.deepEqual(await submitted.json(),{status:'unavailable'})
   assert.equal((await call('receipt?'+new URLSearchParams({...ref,station:checkout.station}))).status,503)
  }
  for(const body of [
   {...bar,tiles:[{...bar.tiles[0],unitVouchers:10_000}]},
   {...bar,tiles:[{...bar.tiles[0],quantity:0}]},
   {...merch,tiles:[{tileId:id(8),quantity:1001,unitCents:1000}]},
   {...merch,tiles:[{tileId:id(8),quantity:1}]},
  ])assert.equal((await call('checkout',{body})).status,400)
  const oversized=await call('checkout',{body:{...bar,notes:'x'.repeat(16_001)}})
  assert.equal(oversized.status,413)
  assert.deepEqual(commands.map(x=>x.p_command),['checkout','receipt','checkout','receipt'])
  assert.deepEqual(commands[0].p_tiles,[bar.tiles[1],bar.tiles[0]])
  assert.deepEqual(commands[2].p_tiles,[merch.tiles[1],merch.tiles[0]])
 })
})

test('Worker catalogue keeps ordinary sold-out tiles, explicit cup rules and station-specific menus consistent',async()=>{
 const bar={...scope,station:'bar'}
 const merch={...scope,station:'merch'}
 const soft={id:id(70),name:'Fixture cola',color:'#aabbcc',menu:'softs',price:2,available:0,hasPhoto:false}
 const merchItem={id:id(71),name:'Fixture hoodie',color:null,menu:'hoodies',price:2500,available:3,hasPhoto:true}
 const cup={revision:3,unitHalfUnits:3}
 const validBar={...bar,tariff:{allowHalf:true,vouchersPerStrip:5,ecoCup:cup},tiles:[soft]}
 const validMerch={...merch,tariff:null,tiles:[merchItem]}
 const commands=[]
 let reply
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args)
  assert.equal(args.p_command,'catalogue','catalogue recovery must not submit or reprice a checkout')
  return reply
 }},async({call})=>{
  for(const [desk,value,status] of [
   [bar,validBar,200], [bar,{...validBar,tariff:{allowHalf:false,vouchersPerStrip:5}},200],
   [bar,{...validBar,tariff:{...validBar.tariff,allowHalf:false}},503],
   [bar,{...validBar,tariff:{...validBar.tariff,allowHalf:false,ecoCup:{...cup,unitHalfUnits:4}}},200],
   [bar,{...validBar,tariff:{...validBar.tariff,ecoCup:{...cup,revision:0}}},503],
   [bar,{...validBar,tiles:[{...soft,menu:'hoodies'}]},503],
   [bar,{...validBar,tiles:[{...soft,available:-1}]},503],
   [bar,{...validBar,tiles:[{...soft,color:'#abc'}]},503],
   [bar,{...validBar,tiles:[{...soft,hasPhoto:'true'}]},503],
   [bar,{...validBar,tiles:[soft,soft]},503],
   [bar,{...validBar,tiles:[]},200],
   [merch,validMerch,200], [merch,{...validMerch,tariff:validBar.tariff},503],
   [merch,{...validMerch,tiles:[{...merchItem,menu:'softs'}]},503],
   [merch,{...validMerch,tiles:Array.from({length:101},(_,i)=>({...merchItem,id:id(i+200)}))},503],
   [merch,{...validMerch,tiles:Array.from({length:100},(_,i)=>({...merchItem,id:id(i+200)}))},200],
  ]){
   reply=value
   const response=await call('catalogue?'+new URLSearchParams(desk))
   assert.equal(response.status,status,JSON.stringify([desk.station,value.tariff,value.tiles.length]))
   const data=await response.json()
   if(status!==200){assert.deepEqual(data,{status:'unavailable'});continue}
   const normalized={...value,tiles:value.tiles.map(item=>{
    if(item.hasPhoto===false){const tile={...item};delete tile.hasPhoto;return tile}
    return item
   })}
   assert.deepEqual(data,normalized)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
  }
 })
 assert.deepEqual(commands.map(x=>x.p_station),[...Array(11).fill('bar'),...Array(5).fill('merch')])
})

test('Worker token catalogue stays unavailable until a selectable amount can purchase whole paper vouchers',async()=>{
 const base={...scope,tiles:[],tariff:{voucherCents:200,minimumCents:1000,vouchersPerStrip:5,revision:2,amounts:[200,500,1000,2000,5000]}}
 let reply
 const calls=[]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  calls.push(args.p_command)
  return reply
 }},async({call})=>{
  for(const tariff of [
   {...base.tariff,revision:0},{...base.tariff,amounts:[500,500]},
   {...base.tariff,amounts:[100],minimumCents:100000},
   {...base.tariff,amounts:[499999],minimumCents:499999,voucherCents:500000},
  ]){
   reply={...base,tariff}
   const response=await call('catalogue?'+new URLSearchParams(scope))
   assert.equal(response.status,503,JSON.stringify(tariff))
   assert.deepEqual(await response.json(),{status:'unavailable'})
  }
  reply=base
  const corrected=await call('catalogue?'+new URLSearchParams(scope))
  assert.equal(corrected.status,200)
  assert.deepEqual(await corrected.json(),base)
 })
 assert.deepEqual(calls,Array(5).fill('catalogue'))
})

test('cashier shift reconciliation separates closed empty tills and paper movements from stale or impossible counts',async()=>{
 const zero={receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
 const tokenTotals={...zero,receiptCount:3,originalCashSalesCents:3005,bookedCashCents:3000,issuedHalfUnits:6}
 const merchTotals={...zero,receiptCount:2,originalCashSalesCents:1004,bookedCashCents:1000}
 const barTotals={...zero,receiptCount:2,redeemedHalfUnits:3}
 const variants=[
  ['bar',zero,true],['tokens',zero,true],['merch',zero,true],
  ['tokens',tokenTotals,true],['tokens',{...tokenTotals,issuedHalfUnits:4},false],
  ['tokens',{...tokenTotals,issuedHalfUnits:7},false],['tokens',{...tokenTotals,redeemedHalfUnits:1},false],
  ['tokens',{...tokenTotals,bookedCashCents:2998},false],
  ['merch',merchTotals,true],['merch',{...merchTotals,bookedCashCents:999},false],
  ['merch',{...merchTotals,bookedCashCents:0},false],['merch',{...merchTotals,redeemedHalfUnits:1},false],
  ['merch',{...merchTotals,receiptCount:'2'},false],
  ['bar',barTotals,true],['bar',{...barTotals,receiptCount:0},false],
  ['bar',{...barTotals,bookedCashCents:1},false],['bar',{...barTotals,issuedHalfUnits:1},false],
 ]
 let reply
 const calls=[]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  calls.push(args);return reply
 }},async({call})=>{
  for(const [station,totals,valid] of variants){
   const active={...scope,station}
   reply={...active,totals}
   const response=await call('shift-summary?'+new URLSearchParams(active))
   assert.equal(response.status,valid?200:503,JSON.stringify([station,totals]))
   assert.deepEqual(await response.json(),valid?reply:{status:'unavailable'})
  }
  reply={...scope,workSessionId:id(19),totals:tokenTotals}
  const stale=await call('shift-summary?'+new URLSearchParams(scope))
  assert.equal(stale.status,503)
  assert.deepEqual(await stale.json(),{status:'unavailable'})
 })
 assert.deepEqual(calls.map(x=>[x.p_command,x.p_session]),
  Array(variants.length+1).fill(['shift-summary',scope.workSessionId]))
})

test('interrupted receipt and tile-photo reads recover separately without inventing a missing sale or image',async()=>{
 const image={...scope,station:'merch',tileId:id(7)}
 const jpeg='/9j/4AAA/9k='
 const calls=[]
 let raw
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  calls.push(args);return raw
 }},async({call})=>{
  const receiptRead=()=>call('receipt?'+new URLSearchParams(ref))
  const photoRead=()=>call('tile-photo?'+new URLSearchParams(image))
  for(const body of [null,[],{receipt:null},{closure:null},{receipt:[],closure:null},{receipt:null,closure:[]} ]){
   raw=body
   const response=await receiptRead()
   assert.equal(response.status,503)
   assert.deepEqual(await response.json(),{status:'unavailable'})
  }
  raw={receipt:null,closure:null}
  const empty=await receiptRead()
  assert.equal(empty.status,200)
  assert.deepEqual(await empty.json(),{status:'absent'})
  raw={receipt,closure:null}
  const confirmed=await receiptRead()
  assert.equal(confirmed.status,200)
  assert.deepEqual(await confirmed.json(),{status:'found',receipt})
  for(const value of [
   [],{...image,jpeg:'a==='},{...image,jpeg:'a'.repeat(9)},
   {...image,jpeg:Buffer.from('JPEG upload interrupted').toString('base64')},
   {...image,jpeg:Buffer.from([255,216,255,1,2,3]).toString('base64')},
   {...image,jpeg:Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(65532),Buffer.from([255,217])]).toString('base64')},
  ]){
   raw=value
   const faulty=await photoRead()
   assert.equal(faulty.status,503)
   assert.deepEqual(await faulty.json(),{status:'unavailable'})
  }
  raw=null
  assert.equal((await photoRead()).status,404)
  raw={...image,jpeg}
  const photo=await photoRead()
  assert.equal(photo.status,200)
  assert.equal(photo.headers.get('content-type'),'image/jpeg')
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()),Buffer.from(jpeg,'base64'))
 })
 assert.deepEqual(calls.map(x=>x.p_command),[...Array(8).fill('receipt'),...Array(8).fill('tile-photo')])
})

test('cashier discovery distinguishes confirmed no shift from stale metadata, then opens the newly confirmed active till',async()=>{
 const discovery=[],bar={...scope,station:'bar',workSessionId:id(15)},merch={...scope,station:'merch',workSessionId:id(16)}
 let current
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  discovery.push(args)
  if(current instanceof Error)throw current
  return current
 }},async({call})=>{
  for(const [value,status,result] of [
   [null,200,null],
   [[],503,{status:'unavailable'}],
   [{station:'bar',eventId:scope.eventId,workplaceId:scope.workplaceId},503,{status:'unavailable'}],
   [{...bar,station:'closed'},503,{status:'unavailable'}],
   [{...bar,closedAt:'2026-12-20T14:00:00Z'},503,{status:'unavailable'}],
   [new TypeError('Fixture offline'),503,{status:'unavailable'}],
   [bar,200,bar],
   [merch,200,merch],
  ]){
   current=value
   const response=await call('active-register')
   assert.equal(response.status,status,JSON.stringify(value))
   assert.deepEqual(await response.json(),result)
   assert.equal(response.headers.get('cache-control'),'private, no-store')
  }
 })
 assert.deepEqual(discovery,Array(8).fill({p_command:'discover'}))
})

test('cashier read-only endpoints reject incomplete station or receipt details before opening a database read',async()=>{
 const commands=[]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args)
  return args.p_command==='discover'?scope:{receipt:null,closure:null}
 }},async({call})=>{
  for(const path of [
   'active-register?station=tokens',
   'shift-summary?'+new URLSearchParams({station:'tokens',eventId:scope.eventId,workplaceId:scope.workplaceId}),
   'catalogue?'+new URLSearchParams({...scope,station:'closed'}),
   'receipt?'+new URLSearchParams({...ref,requestId:''}),
   'receipt?'+new URLSearchParams(scope),
   'tile-photo?'+new URLSearchParams({...scope,tileId:id(7)}),
  ]){
   const response=await call(path)
   assert.equal(response.status,400,path)
   assert.deepEqual(await response.json(),{status:'unavailable'})
  }
  assert.deepEqual(commands,[])
  const active=await call('active-register')
  const absent=await call('receipt?'+new URLSearchParams(ref))
  assert.deepEqual(await active.json(),scope)
  assert.deepEqual(await absent.json(),{status:'absent'})
 })
 assert.deepEqual(commands,[{p_command:'discover'},
  {p_command:'receipt',p_station:'tokens',p_event:scope.eventId,p_workplace:scope.workplaceId,p_session:scope.workSessionId,p_request:ref.requestId}])
})

test('token setup accepts a genuinely reachable whole-voucher amount assembled from different tiles',async()=>{
 const mixed={...scope,tiles:[],tariff:{voucherCents:200,minimumCents:1000,vouchersPerStrip:5,revision:10,amounts:[1999,2001]}}
 // Neither €19.99 nor €20.01 can alone reach an exact whole-bon purchase
 // under the order limit; a selection of one of each buys 20 whole bonnen.
 const attempts=[]
 let current
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  attempts.push(args)
  return current
 }},async({call})=>{
  for(const [tariff,status] of [
   [{...mixed.tariff,amounts:[1999]},503],
   [{...mixed.tariff,amounts:[2001]},503],
   [{...mixed.tariff,voucherCents:1,minimumCents:1001},503],
   [mixed.tariff,200],
   [{...mixed.tariff,amounts:[200,500,1000],vouchersPerStrip:10,revision:11},200],
  ]){
   current={...mixed,tariff}
   const response=await call('catalogue?'+new URLSearchParams(scope))
   assert.equal(response.status,status,JSON.stringify(tariff))
   assert.deepEqual(await response.json(),status===200?current:{status:'unavailable'})
   assert.equal(response.headers.get('cache-control'),'private, no-store')
  }
 })
 assert.deepEqual(attempts,Array(5).fill({
  p_command:'catalogue',p_station:'tokens',p_event:scope.eventId,p_workplace:scope.workplaceId,p_session:scope.workSessionId,
 }))
})

test('Bar and Merch refresh publish only a complete current-shift inventory with clear sold-out quantities',async()=>{
 const commands=[]
 let current
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args)
  assert.equal(args.p_command,'catalogue')
  return current
 }},async({call})=>{
  for(const [station,menu,otherMenu,price,tariff] of [
   ['bar','softs','food',2,{allowHalf:false,vouchersPerStrip:5}],
   ['merch','t-shirts','accessories',2000,null],
  ]){
   const selected={...scope,station}
   const first={id:id(70),name:'Fixture first item',color:'#abcdef',menu,price,available:4}
   const second={id:id(71),name:'Fixture next item',color:null,menu:otherMenu,price,available:2,hasPhoto:true}
   const before={...selected,tariff,tiles:[first,second]}
   const after={...selected,tariff,tiles:[{...second,available:7},{...first,available:0}]}
   for(const [reply,status,expected] of [
    [before,200,before],
    [{...before,workSessionId:id(75)},503,null],
    [{...before,tiles:[first,null]},503,null],
    [{...before,tiles:[first,{...second,name:'   '}]},503,null],
    [{...before,tiles:[first,{...second,available:1.5}]},503,null],
    [{...before,tiles:[first,{...second,price:0}]},503,null],
    [{...before,tiles:[first,{...second,available:'2'}]},503,null],
    [after,200,after],
   ]){
    current=reply
    const response=await call('catalogue?'+new URLSearchParams(selected))
    assert.equal(response.status,status,JSON.stringify(reply))
    assert.deepEqual(await response.json(),expected??{status:'unavailable'})
   }
  }
 })
 assert.deepEqual(commands.map(({p_station,p_session})=>[p_station,p_session]),[
  ...Array(8).fill(['bar',scope.workSessionId]),...Array(8).fill(['merch',scope.workSessionId]),
 ])
})

test('operational register retains read-only recovery when optional receipt metadata is invalid',async()=>{
 const requested={...ref,station:'bar'}
 const historical={...requested,receiptId:id(15),redeemedHalfUnits:4,
  lines:[{tileId:id(7),label:'Fixture lemonade',quantity:2,unitHalfUnits:2}]}
 const calls=[]
 let value=historical
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  calls.push(args.p_command)
  return {receipt:value,closure:null}
 }},async({call})=>{
  const fetchReceipt=()=>call('receipt?'+new URLSearchParams(requested))
  for(const patch of [
   {tariffRevision:'2'},{originalCents:0.5},{recordedAt:''},{recordedAt:'2026-04-31T12:53:00Z'},
   {recordedAt:'2026-12-20T24:00:00Z'},{receivedHalfPieces:{value:0}},
  ]){
   value={...historical,...patch}
   const refused=await fetchReceipt()
   assert.equal(refused.status,503,JSON.stringify(patch))
   assert.deepEqual(await refused.json(),{status:'unavailable'})
  }
  for(const recordedAt of ['2032-02-29T23:59:59.999999Z','2026-12-20T13:14:00+01:00']){
   value={...historical,recordedAt}
   const verified=await fetchReceipt()
   assert.equal(verified.status,200)
   assert.deepEqual(await verified.json(),{status:'found',receipt:value})
  }
 })
 assert.deepEqual(calls,Array(8).fill('receipt'))
})

test('shift summary never presents stale or partial till counts as an empty current shift',async()=>{
 const active={...scope,station:'merch'}
 const totals={receiptCount:0,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:0}
 const fresh={...active,totals}
 const malformed=[
  null,[],{...fresh,totals:[]},{...fresh,station:'tokens'},
  {...fresh,eventId:id(21)},{...fresh,workplaceId:id(22)},{...fresh,workSessionId:id(23)},
  ...Object.keys(totals).flatMap(field=>[
   {...fresh,totals:Object.fromEntries(Object.entries(totals).filter(([key])=>key!==field))},
   {...fresh,totals:{...totals,[field]:-1}},
   {...fresh,totals:{...totals,[field]:Number.MAX_SAFE_INTEGER+1}},
  ]),
  {...fresh,totals:{...totals,receiptCount:1,originalCashSalesCents:0,bookedCashCents:1}},
  {...fresh,totals:{...totals,receiptCount:1,originalCashSalesCents:500,bookedCashCents:503}},
 ]
 let responseFixture
 const reads=[]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  reads.push([args.p_command,args.p_session]);return responseFixture
 }},async({call})=>{
  const load=()=>call('shift-summary?'+new URLSearchParams(active))
  for(const candidate of malformed){
   responseFixture=candidate
   const response=await load()
   assert.equal(response.status,503,JSON.stringify(candidate))
   assert.deepEqual(await response.json(),{status:'unavailable'})
  }
  for(const known of [totals,
   {...totals,receiptCount:1,originalCashSalesCents:498,bookedCashCents:500},
   {...totals,receiptCount:1,originalCashSalesCents:502,bookedCashCents:500},
  ]){
   responseFixture={...active,totals:known}
   const response=await load()
   assert.equal(response.status,200)
   assert.deepEqual(await response.json(),responseFixture)
  }
 })
 assert.deepEqual(reads,Array(malformed.length+3).fill(['shift-summary',active.workSessionId]))
})

test('cashier session read interruption never masquerades as an empty receipt and read-only retry restores the exact record',async()=>{
 const register=[]
 let available=false
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity(){
  if(!available)throw new TypeError('Temporary fixture session lookup outage')
  return [staff]
 },replayRpc(args){
  register.push(args)
  if(args.p_command==='discover')return scope
  if(args.p_command==='receipt')return {receipt,closure:null}
  return assert.fail('Read recovery must not submit or amend a checkout')
 }},async({call})=>{
  const query='receipt?'+new URLSearchParams(ref)
  const unavailable=await call(query)
  assert.equal(unavailable.status,503)
  assert.deepEqual(await unavailable.json(),{status:'unavailable'})
  assert.equal(unavailable.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(register,[])
  available=true
  assert.deepEqual(await (await call('active-register')).json(),scope)
  const recovered=await call(query)
  assert.equal(recovered.status,200)
  assert.deepEqual(await recovered.json(),{status:'found',receipt})
 })
 assert.deepEqual(register,[{p_command:'discover'},{
  p_command:'receipt',p_station:scope.station,p_event:scope.eventId,p_workplace:scope.workplaceId,
  p_session:scope.workSessionId,p_request:ref.requestId,
 }])
})

test('cashier method and form mismatches leave a pending order available for ordinary receipt recovery',async()=>{
 const register=[]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  register.push(args.p_command)
  if(args.p_command==='receipt')return {receipt,closure:null}
  return assert.fail('Invalid form must not alter a register')
 }},async({call})=>{
  for(const [path,opts,status] of [
   ['checkout',{},405],
   ['active-register',{body:order},405],
   ['receipt',{body:ref},405],
   ['checkout',{body:order,extra:{'Content-Type':'text/plain'}},400],
   ['close-unbooked',{body:{ref,tenderClear:true},extra:{'Content-Type':'text/plain'}},400],
   ['checkout?preview=1',{body:order},400],
   ['close-unbooked?preview=1',{body:{ref,tenderClear:true}},400],
   ['checkout',{body:[]},400],
   ['close-unbooked',{body:[]},400],
  ]){
   const response=await call(path,opts)
   assert.equal(response.status,status,path)
   assert.deepEqual(await response.json(),{status:'unavailable'})
   assert.equal(response.headers.get('cache-control'),'private, no-store')
   assert.deepEqual(register,[])
  }
  const recovered=await call('receipt?'+new URLSearchParams(ref))
  assert.equal(recovered.status,200)
  assert.deepEqual(await recovered.json(),{status:'found',receipt})
 })
 assert.deepEqual(register,['receipt'])
})

test('one-receipt shift totals confirm the exact station cash rule before showing its counted total',async()=>{
 let reply
 const calls=[]
 const cases=[
  [1000,1000,200],[1000,1001,503],[1001,1000,200],[1002,1004,503],
  [1002,1000,200],[1003,1005,200],[1003,1001,503],[1004,1005,200],[1005,1005,200],
  [5_000_000,5_000_000,200],[5_000_001,5_000_000,503],
 ]
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  calls.push(args)
  return reply
 }},async({call})=>{
  for(const station of ['tokens','merch']){
   const active={...scope,station}
   const moneyCases=station==='merch'?[...cases,[1,1,200],[4,4,200],[4,5,503],[5,4,503],[5,5,200],[6,5,200],[6,6,503]]:cases
   for(const [originalCashSalesCents,bookedCashCents,status] of moneyCases){
    reply={...active,totals:{receiptCount:1,originalCashSalesCents,bookedCashCents,
     issuedHalfUnits:station==='tokens'?2:0,redeemedHalfUnits:0}}
    const res=await call('shift-summary?'+new URLSearchParams(active))
    assert.equal(res.status,status,JSON.stringify(reply))
    assert.equal(res.headers.get('cache-control'),'private, no-store')
    assert.deepEqual(await res.json(),status===200?reply:{status:'unavailable'})
   }
  }
  const active={...scope,station:'bar'}
  reply={...active,totals:{receiptCount:1,originalCashSalesCents:0,bookedCashCents:0,issuedHalfUnits:0,redeemedHalfUnits:1}}
  const vouchers=await call('shift-summary?'+new URLSearchParams(active))
  assert.equal(vouchers.status,200)
  assert.deepEqual(await vouchers.json(),reply)
 })
 assert.deepEqual(calls.map(x=>[x.p_command,x.p_session]),Array(30).fill(['shift-summary',scope.workSessionId]))
})

test('cashier receipt recheck does not confirm mixed-station evidence or an incomplete transport envelope',async()=>{
 const bar={...ref,station:'bar',receiptId:receipt.receiptId,redeemedHalfUnits:2,
  lines:[{tileId:id(7),label:'Fixture lemonade',quantity:1,unitHalfUnits:2}]}
 const merch={...ref,station:'merch',receiptId:receipt.receiptId,originalCents:1000,cashCents:1000,
  issuedVouchers:0,redeemedHalfUnits:0,lines:[{tileId:id(8),label:'Fixture shirt',quantity:1,unitCents:1000}]}
 const tokenFields={tariffRevision:2,vouchersPerStrip:5,strips:1,looseVouchers:0}
 const barFields={receivedHalfPieces:0,cupEligible:1,cupReturned:1,cupUnitHalfUnits:2}
 const commands=[]
 let data
 await withSignedStaffWorker({actor:staff.id,operational:true,lookupIdentity:()=>[staff],replayRpc(args){
  commands.push(args)
  return data
 }},async({call})=>{
  for(const [known,foreign] of [[receipt,barFields],[bar,tokenFields],[merch,{...tokenFields,...barFields}]]){
   const {station,eventId,workplaceId,workSessionId,requestId}=known
   const ref={station,eventId,workplaceId,workSessionId,requestId}
   const read=()=>call('receipt?'+new URLSearchParams(ref))
   for(const [field,value] of Object.entries(foreign)){
    data={receipt:{...known,[field]:value},closure:null}
    const noProof=await read()
    assert.equal(noProof.status,503,station+' '+field)
    assert.deepEqual(await noProof.json(),{status:'unavailable'})
   }
   for(const reply of [
    {receipt:null},{closure:null},{receipt:null,closure:null,status:'unavailable'},
    {receipt:known,closure:null,status:'unavailable'},
   ]){
    data=reply
    const noProof=await read()
    assert.equal(noProof.status,503,station+' '+JSON.stringify(reply))
    assert.deepEqual(await noProof.json(),{status:'unavailable'})
   }
   data={receipt:known,closure:null}
   const recovered=await read()
   assert.equal(recovered.status,200)
   assert.deepEqual(await recovered.json(),{status:'found',receipt:known})
   data={receipt:null,closure:null}
   const absent=await read()
   assert.equal(absent.status,200)
   assert.deepEqual(await absent.json(),{status:'absent'})
  }
 })
 assert.equal(commands.length,34)
 assert.ok(commands.every(c=>c.p_command==='receipt'&&c.p_request===ref.requestId))
})
