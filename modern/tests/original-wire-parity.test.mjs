import test from "node:test"
import assert from "node:assert/strict"
import {encode,decode} from "../../lib/migration/wire.ts"
import {boundedMigrationForm} from "../../lib/migration/bounded-form.ts"
import {registerHooks} from "node:module"

// Exercise the real transport source, resolving its Vite extensionless import.
const hook=registerHooks({resolve(id,context,next){
 if(id==='../../../lib/migration/wire'&&context.parentURL?.endsWith('/src/original/transport.ts'))return next(id+'.ts',context)
 if(id==='../original/transport'&&context.parentURL?.endsWith('/src/compat/headers.ts'))return next(id+'.ts',context)
 return next(id,context)
}})
const [{invokeOriginalAction,invokeOriginalRead},{cookies}]=await Promise.all([
 import('../src/original/transport.ts'),import('../src/compat/headers.ts'),
]).finally(()=>hook.deregister())

test("original source action wire round-trips exact user input, nested values, duplicate fields, dates, and binary attachments",async()=>{
 const form=new FormData()
 form.append("crew","first")
 form.append("crew","second")
 form.append("attachment",new File([new Uint8Array([0,42,127,255])],"proof.png",{type:"image/png"}))
 const original={name:"Création – Äpfel & evenementen",when:new Date("2026-11-20T08:30:00.000Z"),
  nested:{approved:false,none:null,unknown:undefined},ids:[7,"abc",0],form}
 const attachments=new FormData(),envelope=encode(original,attachments)
 const output=decode(envelope,attachments)
 assert.equal(output.name,original.name)
 assert.equal(output.when.toISOString(),original.when.toISOString())
 assert.deepEqual(output.nested,original.nested)
 assert.deepEqual(output.ids,original.ids)
 assert.deepEqual(output.form.getAll("crew"),["first","second"])
 const proof=output.form.get("attachment")
 assert.equal(proof.name,"proof.png")
 assert.equal(proof.type,"image/png")
 assert.deepEqual([...new Uint8Array(await proof.arrayBuffer())],[0,42,127,255])
})
test("wire rejects invalid tags, nonfinite values, excessive nesting and 20k+ decode nodes",()=>{
 assert.throws(()=>encode(Number.POSITIVE_INFINITY,new FormData()),/Unsupported wire/)
 assert.throws(()=>encode(()=>null,new FormData()),/Unsupported wire/)
 assert.throws(()=>decode(["unsupported",true],new FormData()),/Invalid wire tag/)
 assert.throws(()=>decode(["date","not-a-date"],new FormData()),/Invalid wire tag/)
 assert.throws(()=>decode(["file","file:missing"],new FormData()),/Invalid file/)
 const deep=Array.from({length:20001},()=>["value",1])
 assert.throws(()=>decode(["array",deep],new FormData()),/Invalid wire/)
})
test("bounded original multipart parser preserves FormData without duplicating file bytes",async()=>{
 const body=new FormData()
 body.set("_id","lib/actions/uptilldawn.ts#createEvent")
 body.set("_args",'["array",[]]')
 body.append("file:0",new File([new Uint8Array([1,2,3])],"logo.jpg",{type:"image/jpeg"}))
 const request=new Request("https://uptilldawn-main.uptilldawn.workers.dev/api/migration/actions",{method:"POST",body})
 const parsed=await boundedMigrationForm(request)
 assert.equal(parsed.get("_id"),"lib/actions/uptilldawn.ts#createEvent")
 assert.equal(parsed.get("file:0").name,"logo.jpg")
 const oversize=new Request("https://uptilldawn-main.uptilldawn.workers.dev/api/migration/actions",{
  method:"POST",headers:{"content-type":"multipart/form-data; boundary=fixture","content-length":"40000000"},body:"x"})
 await assert.rejects(boundedMigrationForm(oversize),/too_large/)
})
test("actual candidate action call keeps the original action ID and preserves user data without executing a Main mutation",async()=>{
 const old=globalThis.fetch
 let requests=0
 try{
  globalThis.fetch=async (input,options)=>{
   requests++
   assert.equal(input,"/api/migration/actions")
   assert.equal(options.method,"POST")
   assert.equal(options.credentials,"same-origin")
   assert.equal(options.redirect,"error")
   const form=options.body
   const action=form.get("_id")
   assert.equal(action,"lib/actions/uptilldawn.ts#createEvent")
   const args=decode(JSON.parse(form.get("_args")),form)
   assert.equal(args[0].event,"Original crew event")
   assert.equal(args[0].date.toISOString(),"2026-11-20T21:00:00.000Z")
   assert.deepEqual(args[1].getAll("shift"),["first","second"])
   return Response.json({value:encode({saved:false,acceptedByOriginal:false},new FormData()),refresh:false})
  }
  const form=new FormData();form.append("shift","first");form.append("shift","second")
  const result=await invokeOriginalAction("lib/actions/uptilldawn.ts#createEvent",[
   {event:"Original crew event",date:new Date("2026-11-20T21:00:00.000Z")},form])
  assert.deepEqual(result,{saved:false,acceptedByOriginal:false})
  assert.equal(requests,1)
 }finally{globalThis.fetch=old}
})
test("candidate view-data bridge reports authorization failures instead of falsely returning sensitive data",async()=>{
 const old=globalThis.fetch
 try{
  globalThis.fetch=async(input,options)=>{
   assert.equal(input,"/api/migration/view-data")
   assert.equal(options.method,"POST")
   assert.equal(options.credentials,"same-origin")
   assert.deepEqual(JSON.parse(options.body),{id:"portal-preference",args:[]})
   return Response.json({error:"view_data_unavailable"},{status:401})
  }
  await assert.rejects(invokeOriginalRead("portal-preference",[]),/gegevens konden niet worden geladen/)
 }finally{globalThis.fetch=old}
})

test("a hung view-data request or body cannot leave the page in an endless loading state",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 for(const pending of ["request","body"]){
  const signal=[]
  const fetch=t.mock.method(globalThis,"fetch",(_url,opts)=>{
   signal.push(opts.signal)
   const awaitAbort=()=>opts.signal.aborted?Promise.reject(opts.signal.reason):new Promise((_,reject)=>opts.signal.addEventListener("abort",()=>reject(opts.signal.reason),{once:true}))
   return pending==="request"?awaitAbort():Promise.resolve({ok:true,json:awaitAbort})
  })
  const checking=invokeOriginalRead("portal-preference",[])
  for(let i=0;i<5;i++)await Promise.resolve()
  const check=assert.rejects(checking,/gegevens konden niet worden geladen/)
  assert.equal(signal.length,1)
  assert.ok(signal[0] instanceof AbortSignal)
  t.mock.timers.tick(1799)
  assert.equal(signal[0].aborted,false)
  t.mock.timers.tick(1)
  await check
  assert.equal(signal[0].aborted,true)
  fetch.mock.restore()
 }
})

test("only external-service read failures get one delayed retry with the same deadline",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const calls=[]
 let failingMethod=0
 const fetch=t.mock.method(globalThis,"fetch",(_url,options)=>{
  calls.push(options)
  if(calls.length===1){
   if(failingMethod===1)return Promise.reject(Error("synthetic transport loss"))
   return Promise.resolve({ok:false,status:503})
  }
  return Promise.resolve({ok:true,json:async()=>({value:{rows:[],confirmed:true}})})
 })
 for(failingMethod=0;failingMethod<2;failingMethod++){
  calls.length=0
  const result=invokeOriginalRead("external-services-view",[])
  for(let i=0;i<5;i++)await Promise.resolve()
  assert.equal(calls.length,1)
  t.mock.timers.tick(1799)
  assert.equal(calls.length,1)
  t.mock.timers.tick(1)
  assert.deepEqual(await result,{rows:[],confirmed:true})
  assert.equal(calls.length,2)
  assert.equal(calls[0].signal,calls[1].signal)
  assert.equal(calls[0].body,calls[1].body)
  assert.equal(calls[0].redirect,"error")
 }
 fetch.mock.restore()
})

test("external-service retry does not start when the first response used the remaining deadline",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 let response
 let count=0
 t.mock.method(globalThis,"fetch",()=>{
  count++
  return new Promise(resolve=>{response=resolve})
 })
 const checking=invokeOriginalRead("external-services-view",[])
 const check=assert.rejects(checking,/gegevens konden niet worden geladen/)
 await Promise.resolve()
 t.mock.timers.tick(11_999)
 response({ok:false,status:503})
 for(let i=0;i<5;i++)await Promise.resolve()
 t.mock.timers.tick(1)
 await check
 t.mock.timers.tick(1800)
 assert.equal(count,1)
})

test("a second failed integration read is final; ordinary and non-transient reads do not retry",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 for(const [id,status,count] of [
  ["external-services-view",502,2],["external-services-view",503,2],
  ["external-services-view",504,2],["external-services-view",401,1],
  ["external-services-view",429,1],["portal-preference",503,1],
 ]){
  const fetch=t.mock.method(globalThis,"fetch",async()=>({ok:false,status}))
  const check=assert.rejects(invokeOriginalRead(id,[]),/gegevens konden niet worden geladen/)
  for(let i=0;i<5;i++)await Promise.resolve()
  t.mock.timers.tick(1800)
  await check
  assert.equal(fetch.mock.callCount(),count,id+" / "+status)
  fetch.mock.restore()
 }
})

test('the portal chooser only uses a confirmed last-used badge; no valid menu depends on that read',async t=>{
 const fixture='uptilldawn-last-portal=administration; invalid; ui=de'
 const ordinary=await cookies(false,fixture)
 assert.equal(ordinary.get('ui')?.value,'de')
 assert.equal(ordinary.get('invalid'),undefined)
 assert.deepEqual(ordinary.getAll().map(x=>x.name),['uptilldawn-last-portal','ui'])
 assert.throws(()=>ordinary.set(),/Server cookies require/)
 for(const [response,expected] of [
  [Response.json({value:{lastPortal:'promotion'}}),'promotion'],
  [Response.json({value:{lastPortal:'events'}}),'events'],
  [Response.json({value:{lastPortal:'administration'}}),'administration'],
  [Response.json({value:null}),undefined],
  [Response.json({value:{lastPortal:[]}}),undefined],
  [Response.json({error:'private fixture'},{status:503}),undefined],
 ]){
  const read=t.mock.method(globalThis,'fetch',async()=>response)
  try{
   const selected=await cookies(true,fixture)
   assert.equal(selected.get('uptilldawn-last-portal')?.value,expected)
   assert.equal(selected.get('ui')?.value,'de')
   assert.equal(read.mock.callCount(),1)
  }finally{read.mock.restore()}
 }
})
