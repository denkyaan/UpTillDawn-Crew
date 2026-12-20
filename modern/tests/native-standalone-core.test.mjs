import {addressRpc} from './fixtures/address-rpc.mjs'
import test from "node:test"
import assert from "node:assert/strict"
import app from "../src/api/worker.ts"
import {nativePortalSwitchResponse,nativeFacebookEventResponse,
 nativeGeoapifyAutocompleteResponse,normalizeGeoapifyRow} from "../src/api/native-standalone-routes.ts"
import {nativeFinanceExportResponse} from "../src/api/native-finance-export.ts"

const origin="https://uptilldawn-modern-main.uptilldawn.workers.dev"
const admin="11111111-1111-4111-8111-111111111111"
const signed=(role="staff",owner=false)=>({
 id:admin,full_name:"QA",role,effective_role:null,
 approved:true,account_blocked:false,is_owner:owner
})
const candidate={SUPABASE_URL:"https://npbjrtiolqperdgljnhi.supabase.co",
 SUPABASE_ANON_KEY:"sb_publishable_test",UPT_MIGRATION_ALLOW_WRITES:"false"}

test("native portal switch preserves source destinations, secure cookie and signed roles",async()=>{
 const calls=[]
 const db={rpc:name=>{
  calls.push(name)
  return {retry(){return this},abortSignal:async()=>({data:[{portal:"promotion",role:"promoter",approved:true,revoked_at:null}],error:null})}
 }}
 const promo=await nativePortalSwitchResponse(db,signed(),new Request(origin+"/portals/switch/promotion"),"promotion")
 assert.equal(promo.status,307)
 assert.equal(promo.headers.get("location"),"/portals/promotion")
 assert.match(promo.headers.get("set-cookie"),/uptilldawn-last-portal=promotion/)
 assert.match(promo.headers.get("set-cookie"),/HttpOnly/i)
 assert.match(promo.headers.get("set-cookie"),/Secure/i)
 assert.match(promo.headers.get("set-cookie"),/SameSite=Lax/i)
 const event=await nativePortalSwitchResponse(db,signed(),new Request(origin+"/portals/switch/events"),"events")
 assert.equal(event.headers.get("location"),"/")
 assert.deepEqual(calls,["upt_my_portal_assignments"])
 const unknown=await nativePortalSwitchResponse(db,signed(),new Request(origin+"/portals/switch/../admin"),"../admin")
 assert.equal(unknown.headers.get("location"),"/portals")
 assert.equal(unknown.headers.has("set-cookie"),false)
})
test("portal switch fails closed on broken delegated role lookup, but permanent Admin/Owner survives",async()=>{
 const unavailable={rpc:()=>({retry(){return this},abortSignal:async()=>({data:null,error:{code:"UNAVAILABLE"}})})}
 const url=new Request(origin+"/portals/switch/promotion")
 const staff=await nativePortalSwitchResponse(unavailable,signed("staff"),url,"promotion")
 assert.equal(staff.status,503)
 assert.equal(staff.headers.get("location"),null)
 assert.equal(staff.headers.has("set-cookie"),false)
 for(const identity of [signed("admin"),signed("staff",true)]){
  const response=await nativePortalSwitchResponse(unavailable,identity,url,"promotion")
  assert.equal(response.headers.get("location"),"/portals/promotion")
 }
 const blocked={...signed(),account_blocked:true}
 assert.equal((await nativePortalSwitchResponse(unavailable,blocked,url,"events")).headers.get("location"),"/portals")
})
test("Facebook metadata rejects non-admin before fetching and invalid public URLs remain source 422",async()=>{
 const calls=[]
 const db={rpc:addressRpc(async name=>{
  calls.push(name)
  return {data:true,error:null}
 })}
 const denied={rpc:addressRpc(async name=>({data:name!=="upt_is_admin",error:null}))}
 const url=new Request(origin+"/api/facebook-event?url=https://internal.invalid/")
 assert.equal((await nativeFacebookEventResponse(denied,signed(),url)).status,403)
 const response=await nativeFacebookEventResponse(db,signed("admin"),url)
 assert.equal(response.status,422)
 assert.match((await response.json()).error,/Facebook/)
 assert.deepEqual(calls.sort(),["upt_is_admin","upt_is_approved"])
})
test("Facebook import bounds incomplete signed reads and cannot fetch after late permission",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const url=new Request(origin+"/api/facebook-event?url=https://www.facebook.com/events/123/")
 const approvals=[]
 let resolveLate
 const db={rpc:name=>({
  retry(enabled){assert.equal(enabled,false);return this},
  abortSignal(signal){
   approvals.push(signal)
   return name==="upt_is_approved"?Promise.resolve({data:true,error:null}):
    new Promise(resolve=>{resolveLate=resolve})
  }
 })}
 const upstream=t.mock.method(globalThis,"fetch",async()=>assert.fail("no external request allowed"))
 const response=nativeFacebookEventResponse(db,signed("admin"),url)
 await new Promise(setImmediate)
 t.mock.timers.tick(4000)
 const failed=await response
 assert.equal(failed.status,503)
 assert.equal(failed.headers.get("cache-control"),"no-store")
 assert.ok(approvals.length===2&&approvals.every(signal=>signal.aborted))
 resolveLate({data:true,error:null})
 await new Promise(setImmediate)
 assert.equal(upstream.mock.callCount(),0)
 const uncertain={rpc:addressRpc(async()=>({data:null,error:{code:"UNAVAILABLE"}}))}
 assert.equal((await nativeFacebookEventResponse(uncertain,signed("admin"),url)).status,503)
})

test("Facebook import cancels slow metadata and a fresh request returns ordinary event details",async t=>{
 const eventUrl="https://www.facebook.com/events/123/"
 const controller=new AbortController()
 const req=signal=>new Request(origin+"/api/facebook-event?url="+encodeURIComponent(eventUrl),{signal})
 const db={rpc:addressRpc(async()=>({data:true,error:null}))}
 let release
 let firstSignal
 let calls=0
 const provider=t.mock.method(globalThis,"fetch",async (address,init)=>{
  assert.equal(address,eventUrl)
  if(++calls===1){
   firstSignal=init.signal
   return new Promise(resolve=>{release=resolve})
  }
  return new Response('<script type="application/ld+json">{"@type":"Event","name":"Fixture event","location":{"name":"Fixture Hall","address":"Leuven"},"startDate":"2026-12-19T20:00:00Z"}</script>',{headers:{"Content-Type":"text/html"}})
 })
 const initial=nativeFacebookEventResponse(db,signed("admin"),req(controller.signal))
 await new Promise(setImmediate)
 assert.equal(provider.mock.callCount(),1)
 controller.abort()
 assert.equal((await initial).status,503)
 assert.equal(firstSignal.aborted,true)
 release(new Response(null,{status:302,headers:{Location:eventUrl}}))
 await new Promise(setImmediate)
 assert.equal(provider.mock.callCount(),1,"a late redirect must not issue another request")
 const corrected=await nativeFacebookEventResponse(db,signed("admin"),req())
 assert.equal(corrected.status,200)
 assert.deepEqual((await corrected.json()).event,{
  sourceUrl:eventUrl,name:"Fixture event",venue:"Fixture Hall",address:"Leuven",
  startAt:"2026-12-19T20:00:00.000Z",endAt:null,imageUrl:null
 })
})

test("Facebook import shares one elapsed budget across permissions and metadata",async t=>{
 t.mock.timers.enable({apis:["setTimeout"]})
 const eventUrl="https://www.facebook.com/events/123/"
 const pending=[]
 const db={rpc:addressRpc(async()=>new Promise(resolve=>pending.push(resolve)))}
 let providerSignal
 t.mock.method(globalThis,"fetch",async (address,init)=>{
  assert.equal(address,eventUrl)
  providerSignal=init.signal
  return new Promise(()=>{})
 })
 const req=new Request(origin+"/api/facebook-event?url="+encodeURIComponent(eventUrl))
 const response=nativeFacebookEventResponse(db,signed("admin"),req)
 await new Promise(setImmediate)
 t.mock.timers.tick(3500)
 for(const complete of pending)complete({data:true,error:null})
 await new Promise(setImmediate)
 assert.ok(providerSignal)
 t.mock.timers.tick(5500)
 assert.equal((await response).status,503)
 assert.equal(providerSignal.aborted,true)
})

test("Geoapify input normalization and database rate-limits preserve old contract",async()=>{
 assert.deepEqual(normalizeGeoapifyRow({lat:50.8,lon:4.7,street:"Kerkstraat",
  housenumber:"7",country_code:"be",city:"Leuven",formatted:"Kerkstraat 7"},0),{
  id:"50.8:4.7:0",name:"Kerkstraat 7",formatted:"Kerkstraat 7",
  addressLine1:"Kerkstraat 7",addressLine2:"",latitude:50.8,longitude:4.7,
  resultType:"unknown",streetAddress:"Kerkstraat 7",postalCode:"",city:"Leuven",
  countryCode:"BE"
 })
 assert.equal(normalizeGeoapifyRow({lat:Infinity,lon:4},0),null)
 const allowed={rpc:addressRpc(async name=>({data:name==="upt_is_approved"?true:{allowed:true},error:null}))}
 const noProvider=await nativeGeoapifyAutocompleteResponse(
  allowed,new Request(origin+"/api/geocode/autocomplete?q=X"),"dummy")
 assert.deepEqual(await noProvider.json(),{results:[]})
 const denied={rpc:addressRpc(async name=>({data:name==="upt_is_approved"?true:{allowed:false,retry_after:32},error:null}))}
 const rate=await nativeGeoapifyAutocompleteResponse(
  denied,new Request(origin+"/api/geocode/autocomplete?q=Leuven"),"dummy")
 assert.equal(rate.status,429)
 assert.equal(rate.headers.get("retry-after"),"32")
 const fail={rpc:addressRpc(async name=>name==="upt_is_approved"
  ?{data:true,error:null}:{data:null,error:{code:"NO"}})}
 assert.equal((await nativeGeoapifyAutocompleteResponse(
  fail,new Request(origin+"/api/geocode/autocomplete?q=Leuven"),"dummy")).status,503)
})
test("finance export computes exact-cent balance and retains CSV formula escaping",async()=>{
 const doc={id:"inv-1",kind:"sales_invoice",document_number:"=CMD",status:"issued",
  currency:"EUR",gross_amount:12.1,due_date:"2025-01-01",issue_date:"2024-12-01",original_invoice_id:null}
 const payment={id:"payment-1",document_id:"inv-1",amount:2.1}
 const db={
  rpc:async()=>({data:[{portal:"administration",role:"administrative_staff",approved:true,revoked_at:null}],error:null}),
  from:table=>{
   const q={select:()=>q,order:()=>q,range:async()=>{
    const data=table==="admin_financial_documents"?[doc]:[payment]
    return {data,error:null,count:1}
   }}
   return q
  }
 }
 const response=await nativeFinanceExportResponse(db,signed("staff"))
 assert.equal(response.status,200)
 assert.match(response.headers.get("content-type"),/text\/csv/)
 const bytes=new Uint8Array(await response.arrayBuffer())
 assert.deepEqual([...bytes.slice(0,3)],[0xEF,0xBB,0xBF])
 const csv=new TextDecoder().decode(bytes)
 assert.match(csv,/'=CMD/)
 assert.match(csv,/10\.00/)
 assert.match(csv,/0\.00/)
 const noAccess={...db,rpc:async()=>({data:[],error:null}),
  from:()=>{throw Error("Unauthorized data read")}}
 const denied=await nativeFinanceExportResponse(noAccess,signed("staff"))
 assert.equal(denied.status,403)
})
test("direct native auth needs explicit flag and QA origin, never a Main binding",async()=>{
 const fields=new FormData()
 fields.set("portal","staff");fields.set("email","");fields.set("password","")
 const makeRequest=()=>new Request(origin+"/api/auth/portal-login",{
  method:"POST",headers:{Origin:origin,"Sec-Fetch-Site":"same-origin"},body:fields
 })
 const direct={...candidate,UPT_MIGRATION_NATIVE_AUTH_ENABLED:"true"}
 const response=await app.request(makeRequest(),{},direct)
 assert.equal(response.status,200)
 assert.equal(response.headers.get("x-uptilldawn-auth-runtime"),"native-original-source")
 assert.deepEqual(await response.json(),{error:"E-mail en wachtwoord zijn verplicht."})
 const without=await app.request(makeRequest(),{},candidate)
 assert.equal(without.status,503)
 const wrong=await app.request(makeRequest(),{},{
  ...direct,SUPABASE_URL:"https://production.invalid"
 })
 assert.equal(wrong.status,503)
 const callback=await app.request(origin+"/auth/callback?error=denied",{},direct)
 assert.equal(callback.status,307)
 assert.match(callback.headers.get("location"),/^https:\/\/uptilldawn-modern-main\.uptilldawn\.workers\.dev\/verify-email/)
})
test("unknown forged action is rejected locally even when QA writes are explicitly enabled",async()=>{
 let upstream=0
 const env={...candidate,UPT_MIGRATION_ALLOW_WRITES:"true",
  MAIN_AUTH:{fetch:async()=>{upstream++;throw Error("FORBIDDEN_BRIDGE")}}}
 const fd=new FormData()
 fd.set("_id","lib/actions/uptilldawn.ts#nonexistent")
 fd.set("_args","[]")
 const response=await app.request(new Request(origin+"/api/migration/actions",{
  method:"POST",headers:{Origin:origin,"X-UpTillDawn-Action-Hint":"lib/actions/uptilldawn.ts#nonexistent"},body:fd
 }),{},env)
 assert.equal(response.status,404)
 assert.deepEqual(await response.json(),{error:"unknown_action"})
 assert.equal(upstream,0)
})
test("public QA remains write-disabled and unauthenticated native routes never reach legacy",async()=>{
 const res=await app.request(origin+"/api/migration/actions",{
  method:"POST",headers:{Origin:origin},body:new FormData()
 },candidate)
 assert.equal(res.status,503)
 assert.deepEqual(await res.json(),{error:"migration_writes_disabled"})
 const result=await app.request(origin+"/api/administration/finance/export",{},candidate)
 assert.equal(result.status,401)
})

test("unconfigured online address lookup reports its state without forwarding the address",async()=>{
 const original=globalThis.fetch
 let calls=0
 globalThis.fetch=async()=>{calls++;throw Error("provider must not be called")}
 try{
  const actor={rpc:addressRpc(async name=>({data:name==="upt_is_approved"?true:{allowed:true},error:null}))}
  const response=await nativeGeoapifyAutocompleteResponse(actor,
   new Request(origin+"/api/geocode/autocomplete?q=Example"),"")
  assert.equal(response.status,503)
  assert.equal((await response.json()).code,"lookup_unconfigured")
  assert.equal(calls,0)
 }finally{globalThis.fetch=original}
})

test('Facebook preview returns only verified event times from the structured or HTML fallback',async t=>{
 const eventUrl='https://www.facebook.com/events/123/'
 const db={rpc:addressRpc(async()=>({data:true,error:null}))}
 const request=new Request(origin+'/api/facebook-event?url='+encodeURIComponent(eventUrl))
 const provider=t.mock.method(globalThis,'fetch',async target=>{
  assert.equal(target,eventUrl)
  return new Response(`<script type="application/ld+json">
    {"@type":"Event","name":"Fixture event","startDate":"2026-02-31T12:00:00Z","endDate":"2026-12-20T21:00:00"}
   </script><script>const event={ "event_start_timestamp" : '1797796800', "endTimestamp": 1797800400000.5 }</script>`,{
    headers:{'content-type':'text/html'},
   })
 })
 const response=await nativeFacebookEventResponse(db,signed('admin'),request)
 assert.equal(response.status,200)
 assert.equal(provider.mock.callCount(),1)
 assert.deepEqual((await response.json()).event,{
  sourceUrl:eventUrl,name:'Fixture event',venue:null,address:null,
  startAt:'2026-12-20T20:00:00.000Z',endAt:null,imageUrl:null,
 })
})

test('Facebook preview prefers a later valid structured image over a generic page thumbnail',async t=>{
 const eventUrl='https://www.facebook.com/events/123/'
 const photo='https://images.example.com/preview.jpg'
 const db={rpc:addressRpc(async()=>({data:true,error:null}))}
 const request=new Request(origin+'/api/facebook-event?url='+encodeURIComponent(eventUrl))
 t.mock.method(globalThis,'fetch',async target=>{
  assert.equal(target,eventUrl)
  return new Response(`<meta property="og:image" content="https://images.example.com/generic.jpg">
   <script type="application/ld+json">${JSON.stringify({'@type':'Event',name:'Fixture event',
    image:[{url:'not a URL'},'http://images.example.com/old.jpg',photo]})}</script>`,{
    headers:{'content-type':'text/html'},
   })
 })
 const response=await nativeFacebookEventResponse(db,signed('admin'),request)
 assert.equal(response.status,200)
 assert.deepEqual((await response.json()).event,{
  sourceUrl:`${eventUrl}#upt-image=${photo}`,name:'Fixture event',venue:null,address:null,
  startAt:null,endAt:null,imageUrl:photo,
 })
})
