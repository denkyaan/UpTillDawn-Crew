
import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
test("the shared original offline upload queue rechecks ownership at every awaited upload boundary",()=>{
 const source=readFileSync("lib/crew-queue.ts","utf8")
 assert.ok(source.includes("ensureOfflineReplayOwner(userId,upload.userId,'uploads')"))
 assert.match(source,/await verifyUploadOwner\(s,userId\)[\s\S]*?const result=await withRequestDeadline\(12000,\(\)=>s\.storage/)
 assert.match(source,/await verifyUploadOwner\(s,userId\)\s+const slash=/)
 assert.match(source,/await verifyUploadOwner\(s,userId\)\s+const scan=await replayRpcOnce\(\(\)=>s\.rpc/)
 assert.match(source,/const replayRpcOnce=[^\n]+withRequestDeadline\(8000,signal=>requestQueryOnce\(load\(\),signal\)\)/)
 const uploadThenOwner="await ensureUploaded(upload,s,userId);await verifyUploadOwner(s,userId);"
 assert.ok(source.includes(uploadThenOwner+"const {data:attached,error}=await replayRpcOnce(()=>s.rpc('upt_attach_incident_photo'"))
 assert.ok(source.includes(uploadThenOwner+"const {data,error}=await replayRpcOnce(()=>s.rpc('upt_send_chat_photo_message_operation_v2'"))
 assert.ok(source.includes("error.message==='UPLOAD_SESSION_MISMATCH')throw error"))
})

import {ensureOfflineUploadPath} from "../lib/offline-sync-policy.ts"
test("offline upload must match exact authenticated owner, operation UUID and extension",()=>{
 const u="00000000-0000-4000-8000-000000000001",id="00000000-0000-4000-8000-000000000002"
 assert.doesNotThrow(()=>ensureOfflineUploadPath(u,id,u+"/"+id+".jpg","jpg"))
 for(const path of [id+"/"+id+".jpg",u+"/../"+id+".jpg",u+"/"+id+".pdf",u+"//"+id+".jpg",u+"/"+id+".jpg?x=1"])
  assert.throws(()=>ensureOfflineUploadPath(u,id,path,"jpg"),/UPLOAD_PATH_MISMATCH/)
 const source=readFileSync("lib/crew-queue.ts","utf8")
 assert.ok(source.indexOf("ensureOfflineUploadPath(userId,upload.id")<source.indexOf("const incident=await replayRpcOnce(()=>s.rpc"))
})
