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
function setup(t,{transport,loadCatalogue=async()=>catalogue(),missingStorage=false,records=[]}={}){
 const positions=[],map=new Map(records),restorations=[]
 let cursor=0,effect,cleanup,unavailable=missingStorage
 const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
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
