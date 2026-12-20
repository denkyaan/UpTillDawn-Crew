import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const source=new URL('../components/crew/use-staff-register.ts',import.meta.url).href
const slot=Symbol.for('upt.staff-register-hook.runtime')
const load=registerHooks({resolve(id,ctx,next){
 if(ctx.parentURL===source){
  if(id==='react')return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(
   'const fixture=()=>globalThis[Symbol.for("upt.staff-register-hook.runtime")];'+
   'export const useRef=(...args)=>fixture().ref(...args), useState=(...args)=>fixture().state(...args), useEffect=(...args)=>fixture().effect(...args);')}
  if(id.startsWith('.')&&!id.endsWith('.ts'))return next(new URL(id+'.ts',source).href,ctx)
 }
 return next(id,ctx)
}})
const {useStaffRegister: renderRegisterFixture}=await import(source).finally(()=>load.deregister())

const id=n=>'f0000000-0000-4000-8000-'+String(n).padStart(12,'0')
const scope={station:'tokens',eventId:id(1),workplaceId:id(2),workSessionId:id(3)}
const actorId=id(4)
const order={station:'tokens',tariffRevision:2,receivedCents:1000,tiles:[{amountCents:500,quantity:2}]}
const catalogue=(revision=2)=>({...scope,tariff:{voucherCents:200,vouchersPerStrip:5,minimumCents:1000,amounts:[500,1000,2000],revision},tiles:[]})
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done});return {promise,resolve}}
const accepts=r=>Boolean(r.tokenSummary)

// Only React's control primitives and browser boundaries are injected. Catalogue
// validation, checkout handoff, receipts and the operator hook all run unchanged.
function setup(t,{transport,loadCatalogue=async()=>catalogue(),missingStorage=false,records=[],denyTenderMarker=false,keepTenderMarker=false}={}){
 const positions=[],map=new Map(records),restorations=[]
 let cursor=0,effect,cleanup,unavailable=missingStorage
 const storage={
  get length(){return map.size},key:index=>[...map.keys()][index]??null,
  getItem:k=>map.get(k)??null,
  setItem(k,v){if(denyTenderMarker&&k.startsWith('upt-register-tender-v1:'))throw Error('Local browser storage is full');map.set(k,v)},
  removeItem(k){if(!(keepTenderMarker&&k.startsWith('upt-register-tender-v1:')))map.delete(k)},
 }
 const held=new Set()
 const locks={async request(k,_opts,fn){
  if(held.has(k))return fn(null)
  held.add(k)
  try{return await fn({name:k})}finally{held.delete(k)}
 }}
 for(const [name,value] of [
  ['window',{get localStorage(){if(unavailable)throw Error('storage is unavailable');return storage}}],
  ['navigator',{locks}],
 ]){
  const before=Object.getOwnPropertyDescriptor(globalThis,name)
  Object.defineProperty(globalThis,name,{value,configurable:true})
  restorations.push(()=>before?Object.defineProperty(globalThis,name,before):delete globalThis[name])
 }
 globalThis[slot]={
  state(initial){const i=cursor++;if(!(i in positions))positions[i]=initial;return [positions[i],value=>{positions[i]=value}]},
  ref(initial){const i=cursor++;return positions[i]??={current:initial}},
  effect(fn){effect??=fn},
 }
 const props={actorId,scope,loadCatalogue,transport:{checkout:async()=>({status:'absent'}),receipt:async()=>({status:'absent'}),...transport}}
 const render=()=>{cursor=0;return renderRegisterFixture(props,accepts)}
 render()
 cleanup=effect()
 function unmount(){cleanup?.();cleanup=undefined}
 t.after(()=>{unmount();delete globalThis[slot];restorations.reverse().forEach(fn=>fn())})
 return {render,map,unmount,allowStorage(){unavailable=false}}
}

test('operator only resumes catalogue after browser storage is restored on this shift',async t=>{
 let reads=0
 const f=setup(t,{missingStorage:true,loadCatalogue:async()=>{reads++;return catalogue()}})
 await flush()
 assert.equal(f.render().state.kind,'unavailable')
 assert.equal(await f.render().verifyCatalogue(()=>true),'unavailable')
 assert.equal(reads,0)
 f.allowStorage()
 await f.render().retry()
 assert.equal(f.render().state.kind,'ready')
 assert.equal(reads,1)
 assert.equal(await f.render().submit(order),false,'checkout requires tender confirmation')
 assert.equal(f.map.size,0)
})

test('operator cannot book against a changed catalogue and may explicitly retry',async t=>{
 const verification=deferred()
 let reads=0
 const f=setup(t,{loadCatalogue:()=>++reads===2?verification.promise:Promise.resolve(catalogue(reads>1?3:2))})
 await flush()
 const validating=f.render().verifyCatalogue(latest=>latest.tariff.revision===2)
 await flush()
 assert.equal(f.render().busy,true)
 assert.equal(await f.render().verifyCatalogue(()=>true),'unavailable')
 verification.resolve(catalogue(3))
 assert.equal(await validating,'changed')
 assert.equal(f.render().busy,false)
 assert.equal(f.render().state.catalogue.tariff.revision,3)
 assert.equal(await f.render().submit(order),false)
 assert.equal(await f.render().verifyCatalogue(latest=>latest.tariff.revision===3),'matching')
 f.render().releaseTender()
 assert.equal(await f.render().submit({...order,tariffRevision:3}),false)
})

test('lost register response recovers the original receipt, not a second payment',async t=>{
 let intent,readMode='wrong',reads=0,posts=0
 const receipt=(different=false)=>({...scope,requestId:intent.requestId,receiptId:id(different?7:6),
  originalCents:1000,cashCents:1000,issuedVouchers:5,redeemedHalfUnits:0,vouchersPerStrip:5,strips:1,looseVouchers:0,tariffRevision:2,lines:order.tiles})
 const f=setup(t,{transport:{
  async checkout(value){intent=value;posts++;throw Error('response lost after mock booking')},
  async receipt(reference){
   reads++
   assert.equal(reference.requestId,intent.requestId)
   return {status:'found',receipt:readMode==='wrong'?{...receipt(),workSessionId:id(99)}:receipt(readMode==='different')}
  },
 }})
 await flush()
 assert.equal(await f.render().verifyCatalogue(()=>true),'matching')
 assert.equal(await f.render().submit(order),false)
 assert.equal(f.render().state.kind,'uncertain')
 await f.render().retry()
 assert.equal(f.render().state.kind,'uncertain')
 readMode='correct'
 await f.render().retry()
 assert.equal(f.render().state.kind,'confirmed')
 assert.equal(f.render().state.receipt.receiptId,id(6))
 readMode='different'
 await f.render().next()
 assert.equal(f.render().state.kind,'uncertain')
 readMode='correct'
 await f.render().retry()
 await f.render().next()
 assert.equal(f.render().state.kind,'ready')
 assert.equal(posts,1)
 assert.ok(reads>=4)
 assert.equal(f.map.size,0)
})

test('leaving the register aborts the catalogue read and cannot open a stale checkout',async t=>{
 const response=deferred()
 let signal
 const f=setup(t,{loadCatalogue:(_scope,abort)=>{signal=abort;return response.promise}})
 await flush()
 assert.equal(f.render().state.kind,'checking')
 f.unmount()
 assert.equal(signal.aborted,true)
 response.resolve(catalogue())
 await flush()
 assert.equal(f.render().state.kind,'checking')
 assert.equal(await f.render().retry(),undefined)
 assert.equal(await f.render().submit(order),false)
})

test('unsubmitted physical tender only clears after the operator confirms it was returned',async t=>{
 const key=['upt-register-tender-v1',actorId,scope.station,scope.eventId,scope.workplaceId].join(':')
 let serverCalls=0
 const blocked=async()=>{serverCalls++;return {status:'unavailable'}}
 const f=setup(t,{transport:{checkout:blocked,receipt:blocked},records:[[key,'1']]})
 await flush()
 assert.equal(f.render().state.kind,'tender-recovery')
 assert.equal(await f.render().resolveInterruptedTender(false),false)
 assert.equal(f.render().state.kind,'tender-recovery')
 assert.equal(f.map.get(key),'1')
 assert.equal(await f.render().resolveInterruptedTender(true),true)
 assert.equal(f.render().state.kind,'ready')
 assert.equal(f.map.size,0)
 assert.equal(serverCalls,0,'physical tender reset never calls server writes or reads')
})

test('old shift remains blocked until its exact unbooked closure is acknowledged',async t=>{
 const previous={...scope,workSessionId:id(40),requestId:id(41)}
 const key=['upt-register-intent-v1',actorId,scope.station,scope.eventId,scope.workplaceId].join(':')
 const records=[[key,JSON.stringify({v:1,reference:previous,receiptId:null})]]
 let closes=0,confirmed=false
 const resolved={status:'closed-unbooked',closure:{...previous,status:'closed-unbooked'}}
 const f=setup(t,{records,transport:{
  checkout:()=>assert.fail('never repeat the old checkout'),
  receipt:async()=>confirmed?resolved:{status:'absent'},closePreviousUnbooked:true,
  closeUnbooked:async(reference,tenderClear)=>{
   assert.deepEqual(reference,previous)
   assert.equal(tenderClear,true)
   return ++closes===1?{status:'unavailable'}:resolved
  },
 }})
 await flush()
 assert.equal(f.render().state.kind,'previous-session-closeable')
 await f.render().closeUnbooked(false)
 assert.equal(closes,0)
 await f.render().closeUnbooked(true)
 assert.equal(f.render().state.kind,'previous-session-closeable')
 await f.render().closeUnbooked(true)
 assert.deepEqual(f.render().state,{kind:'closed-unbooked',workSessionId:previous.workSessionId})
 assert.ok(f.map.has(key))
 confirmed=true
 await f.render().next()
 assert.equal(f.render().state.kind,'ready')
 assert.equal(f.map.size,0)
})

const deskSuffix=[actorId,scope.station,scope.eventId,scope.workplaceId].join(':')
const tenderKey='upt-register-tender-v1:'+deskSuffix
const intentKey='upt-register-intent-v1:'+deskSuffix
const reference=(workSessionId=scope.workSessionId)=>({...scope,workSessionId,requestId:id(21)})
const pinned=reference=>[intentKey,JSON.stringify({v:1,reference,receiptId:null})]
const closed=reference=>({status:'closed-unbooked',closure:{...reference,status:'closed-unbooked'}})
const booked=reference=>({status:'found',receipt:{...reference,receiptId:id(6),
 originalCents:1000,cashCents:1000,issuedVouchers:5,redeemedHalfUnits:0,vouchersPerStrip:5,strips:1,
 looseVouchers:0,tariffRevision:2,lines:order.tiles}})

for(const [kind,reply]of [
 ['other desk',{...catalogue(),workplaceId:id(90)}],
 ['unavailable tariff',{...catalogue(),tariff:null}],
])test('register keeps checkout closed after the '+kind+' response and can refresh the original desk',async t=>{
 let reads=0,posts=0
 const f=setup(t,{transport:{checkout:async()=>{posts++;return {status:'absent'}}},
  loadCatalogue:async()=>{reads++;return reads<3?reply:catalogue()}})
 await flush()
 assert.equal(f.render().state.kind,'unavailable')
 await f.render().retry()
 assert.equal(f.render().state.kind,'unavailable')
 assert.equal(await f.render().submit(order),false)
 assert.equal(await f.render().resolveInterruptedTender(true),false)
 assert.equal(await f.render().next(),undefined)
 assert.deepEqual([f.map.size,posts],[0,0])
 await f.render().retry()
 assert.equal(f.render().state.kind,'ready')
})

test('temporary catalogue failure during tender verification does not lock the next explicit attempt',async t=>{
 let reads=0
 const f=setup(t,{loadCatalogue:async()=>{reads++;return reads===2?null:catalogue()}})
 await flush()
 assert.equal(await f.render().verifyCatalogue(()=>true),'unavailable')
 assert.equal(f.render().state.kind,'ready')
 assert.equal(f.map.size,0)
 assert.equal(await f.render().verifyCatalogue(()=>true),'matching')
 assert.equal(f.map.get(tenderKey),'1')
})

test('register will not invite tender when an earlier physical handoff blocks it',async t=>{
 const earlierKey=['upt-register-tender-v1',actorId,'merch',scope.eventId,id(50)].join(':')
 const blocked=setup(t,{records:[[earlierKey,'1']]})
 await flush()
 assert.equal(blocked.render().state.kind,'ready')
 assert.equal(await blocked.render().verifyCatalogue(()=>true),'unavailable')
 assert.equal(blocked.map.get(earlierKey),'1')
 assert.ok(!blocked.map.has(tenderKey))
})

test('failed tender marker persistence cannot lead to a checkout',async t=>{
 let posts=0
 const f=setup(t,{denyTenderMarker:true,transport:{checkout:async()=>{posts++;return {status:'absent'}}}})
 await flush()
 assert.equal(await f.render().verifyCatalogue(()=>true),'unavailable')
 assert.equal(await f.render().submit(order),false)
 assert.deepEqual([f.map.size,posts],[0,0])
})

for(const [state,reply]of [['confirmed',booked],['closed-unbooked',closed]])test('submit uses an exact '+state+' receipt and releases only after an exact reread',async t=>{
 let posts=0,reads=0,confirmation
 const f=setup(t,{transport:{
  async checkout(intent){
   posts++
   confirmation={...scope,requestId:intent.requestId}
   return reply(confirmation)
  },
  async receipt(value){reads++;assert.deepEqual(value,confirmation);return reply(confirmation)},
 }})
 await flush()
 assert.equal(await f.render().verifyCatalogue(()=>true),'matching')
 assert.equal(await f.render().submit(order),state==='confirmed')
 assert.equal(f.render().state.kind,state)
 assert.ok(f.map.has(intentKey))
 await f.render().next()
 assert.equal(f.render().state.kind,'ready')
 assert.deepEqual([posts,reads,f.map.size],[1,1,0])
})

test('a malformed input after tender was marked returns to manual tender recovery without writing',async t=>{
 let posts=0
 const f=setup(t,{transport:{checkout:async()=>{posts++;return {status:'absent'}}}})
 await flush()
 assert.equal(await f.render().verifyCatalogue(()=>true),'matching')
 assert.equal(await f.render().submit({...order,tiles:[]}),false)
 assert.equal(f.render().state.kind,'tender-recovery')
 assert.ok(!f.map.has(intentKey))
 assert.equal(f.map.get(tenderKey),'1')
 assert.equal(posts,0)
 assert.equal(await f.render().resolveInterruptedTender(true),true)
 assert.equal(f.render().state.kind,'ready')
})

test('a physical tender marker which cannot be removed is shown as recovery, never a cleared order',async t=>{
 const f=setup(t,{keepTenderMarker:true})
 await flush()
 assert.equal(await f.render().verifyCatalogue(()=>true),'matching')
 f.render().releaseTender()
 await flush()
 assert.equal(f.render().state.kind,'tender-recovery')
 assert.equal(f.map.get(tenderKey),'1')
 assert.ok(!f.map.has(intentKey))
})

test('operator finds an already closed checkout at mount and remains blocked if reread loses its exact receipt',async t=>{
 for(const previous of [scope.workSessionId,id(50)]){
  const selected=reference(previous)
  let reads=0
  const f=setup(t,{records:[pinned(selected)],transport:{receipt:async actual=>{
   assert.deepEqual(actual,selected)
   return ++reads===1?closed(selected):{status:'absent'}
  }}})
  await flush()
  assert.deepEqual(f.render().state,{kind:'closed-unbooked',workSessionId:previous})
  await f.render().next()
  assert.equal(f.render().state.kind,previous===scope.workSessionId?'uncertain':'previous-session')
  assert.ok(f.map.has(intentKey))
  f.unmount()
 }
})

test('operator closure accepts an exact paid receipt if it completed before the close request',async t=>{
 const selected=reference()
 const f=setup(t,{records:[pinned(selected)],transport:{
  receipt:async()=>({status:'absent'}),
  closeUnbooked:async (actual,tenderClear)=>{
   assert.deepEqual(actual,selected)
   assert.equal(tenderClear,true)
   return booked(selected)
  },
 }})
 await flush()
 assert.equal(f.render().state.kind,'uncertain')
 await f.render().closeUnbooked(true)
 assert.equal(f.render().state.kind,'confirmed')
 assert.equal(f.render().state.receipt.receiptId,id(6))
 assert.ok(f.map.has(intentKey))
})

for(const transition of ['initial-recovery','submit','close','next'])test('leaving during '+transition+' prevents a stale register screen update',async t=>{
 const selected=reference()
 const response=deferred(),started=deferred()
 const hold=value=>{started.resolve(value);return response.promise}
 let initial=true
 const f=setup(t,{records:transition==='submit'?[]:[pinned(selected)],transport:{
  checkout:hold,
  receipt(value){
   if(transition==='initial-recovery')return hold(value)
   if(transition==='next'){if(initial){initial=false;return Promise.resolve(booked(selected))}return hold(value)}
   return Promise.resolve({status:'absent'})
  },
  closeUnbooked:hold,
 }})
 await flush()
 let pending
 if(transition==='submit'){
  assert.equal(await f.render().verifyCatalogue(()=>true),'matching')
  pending=f.render().submit(order)
 }
 if(transition==='close')pending=f.render().closeUnbooked(true)
 if(transition==='next')pending=f.render().next()
 const value=await started.promise
 const before=f.render().state
 f.unmount()
 response.resolve(booked(value))
 await pending
 await flush()
 assert.deepEqual(f.render().state,before)
})

test('closing immediately cancels the queued register recovery before any lookup',async t=>{
 const f=setup(t,{transport:{receipt:()=>assert.fail('unmounted register must not recover')},
  loadCatalogue:()=>assert.fail('unmounted register must not load a catalogue')})
 f.unmount()
 await flush()
 assert.equal(f.render().state.kind,'checking')
 assert.equal(f.map.size,0)
})
