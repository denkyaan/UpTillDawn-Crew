import test from "node:test"
import assert from "node:assert/strict"
import {encode} from "../../lib/migration/wire.ts"
import {megaPeopleResponse} from "../src/api/native-mega-people-actions.ts"
import {megaOperationsResponse} from "../src/api/native-mega-operations-actions.ts"
import {megaMakerResponse} from "../src/api/native-mega-maker-actions.ts"
import {finalAgreementsResponse} from "../src/api/native-final-agreements-actions.ts"
import {makerReadResponse} from "../src/api/native-maker-reads.ts"

const origin="https://fixtures.example.test"
const user="aaaabbbb-cccc-4ddd-8eee-000000000001"
const actor={id:user,role:"admin",effective_role:"admin",approved:true,account_blocked:false,is_owner:true}
const setup=()=>{
 const calls=[]
 const db={
  auth:{getUser:async()=>({data:{user:{id:user}},error:null})},
  rpc(name){
   calls.push(name)
   const result=name==="upt_current_session_context"?[actor]:true
   return Object.assign(Promise.resolve({data:result,error:null}),{
    retry(value){assert.equal(value,false);return this},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}
   })
  },
  from(name){calls.push("table:"+name);throw Error("unexpected table access")}
 }
 return {db,calls}
}
const build=(id,args)=>{
 const body=new FormData()
 body.set("_id",id)
 body.set("_args",JSON.stringify(encode(args,body)))
 return new Request(origin+"/api/migration/actions",{method:"POST",headers:{origin},body})
}
for(const [kind,action,id,args,expected] of [
 ["people",megaPeopleResponse,"lib/actions/personnel.ts#unregisteredFixture",[new FormData()],["upt_current_session_context"]],
 ["operations",megaOperationsResponse,"lib/actions/platform.ts#unregisteredFixture",[new FormData()],["upt_current_session_context"]],
 ["agreement",finalAgreementsResponse,"app/(app)/portals/administration/modules/artists/[id]/agreement/page.tsx#unregisteredFixture",[new FormData()],["upt_current_session_context"]],
 ["maker",megaMakerResponse,"lib/actions/god-mode.ts#unregisteredFixture",[],["upt_current_session_context","upt_current_is_owner"]],
]){
 test(kind+" internal dispatch rejects an unimplemented contract without applying changes",async()=>{
  const {db,calls}=setup()
  const response=await action(build(id,args),db,id)
  assert.equal(response.status,404)
  assert.equal((await response.json()).code,"unknown_action")
  assert.equal(response.headers.get("location"),null)
  assert.match(response.headers.get("cache-control"),/no-store/)
  assert.deepEqual(calls,expected)
 })
}
test("a Maker session cannot turn an unimplemented read into a fallback data query",async()=>{
 const {db,calls}=setup()
 const path="/api/god/unregistered-fixture"
 const response=await makerReadResponse(db,new Request(origin+path),"uptilldawn-god-session=fixture-session",path)
 assert.equal(response.status,500)
 assert.match(response.headers.get("cache-control"),/no-store/)
 assert.deepEqual(Object.keys(await response.json()),["error"])
 assert.deepEqual(calls,["upt_god_session_valid"])
})
test("Maker data reports a private error rather than publishing an unserializable adapter response",async()=>{
 const {db,calls}=setup()
 const original=db.rpc
 db.rpc=name=>name==="upt_god_data_catalog"
  ?(calls.push(name),Promise.resolve({data:[{count:1n}],error:null}))
  :original(name)
 const path="/api/god/data"
 const response=await makerReadResponse(db,new Request(origin+path),"uptilldawn-god-session=fixture-session",path)
 assert.equal(response.status,500)
 assert.match(response.headers.get("cache-control"),/no-store/)
 assert.deepEqual(Object.keys(await response.json()),["error"])
 assert.deepEqual(calls,["upt_god_session_valid","upt_god_data_catalog"])
})
test("an invalid Unicode Maker receipt cannot set a session cookie or return success",async()=>{
 const {db,calls}=setup()
 const original=db.rpc
 db.rpc=name=>name==="upt_god_login_owner"
  ?(calls.push(name),Object.assign(Promise.resolve({data:"\uD800",error:null}),{
    retry(value){assert.equal(value,false);return this},
    abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this}
   }))
  :original(name)
 const action="lib/actions/god-mode.ts#enterGodModeFromMakerSession"
 const response=await megaMakerResponse(build(action,[]),db,action)
 assert.equal(response.status,422)
 assert.equal((await response.json()).code,"action_failed")
 assert.equal(response.headers.get("set-cookie"),null)
 assert.equal(response.headers.get("location"),null)
 assert.deepEqual(calls,["upt_current_session_context","upt_current_is_owner","upt_god_login_owner"])
})

test("the Worker fallback distinguishes missing methods, disabled writes and unavailable native reads",async()=>{
 const {unavailableOriginalApi}=await import("../src/api/main-source.ts")
 for(const [path,method,writes,status,code] of [
  ["/api/test-auth-session","POST",true,404,"not_found"],
  ["/api/administration/peppol/prepare","DELETE",true,404,"not_found"],
  ["/api/administration/peppol/prepare","GET",false,503,"native_route_unavailable"],
  ["/api/administration/peppol/prepare","POST",false,503,"migration_writes_disabled"],
  ["/api/administration/peppol/prepare","POST",true,503,"native_route_unavailable"],
  ["/api/migration/view-data","POST",false,503,"native_route_unavailable"],
  ["/api/administration/integrations/oauth/sumup/start","GET",false,503,"migration_writes_disabled"],
  ["/api/administration/integrations/weeztix/callback","GET",false,503,"migration_writes_disabled"],
 ]){
  const res=unavailableOriginalApi(path,method,writes)
  assert.equal(res.status,status,method+" "+path)
  assert.deepEqual(await res.json(),{error:code},method+" "+path)
  assert.equal(res.headers.get("location"),null)
 }
})
