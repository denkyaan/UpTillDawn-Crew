import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {spawnSync} from "node:child_process"

const config=JSON.parse(readFileSync("modern/wrangler.main-qa.jsonc","utf8"))
const script=readFileSync("modern/tests/qa-native-admin-signed-http.mjs","utf8")
const action=readFileSync("modern/src/api/native-admin-actions.ts","utf8")
test("focused signed HTTP QA script compiles before any credentialed job may run",()=>{
 const result=spawnSync(process.execPath,["--check","modern/tests/qa-native-admin-signed-http.mjs"],{
  encoding:"utf8",timeout:10000
 })
 assert.equal(result.status,0,result.stderr||"Native action QA script syntax invalid")
})

test("the signed HTTP fixture remains read-only against its hosted endpoint",()=>{
 assert.equal(config.vars.UPT_MIGRATION_ALLOW_WRITES,"false")
 assert.ok(!script.includes("MAIN_QA_SUPABASE_SECRET_KEY"))
 assert.ok(!script.includes("SERVICE_ROLE_KEY"))
 assert.match(script,/UPT_MIGRATION_ALLOW_WRITES:"true"/)
 assert.match(script,/sourceReadSession/)
 assert.match(script,/migration_writes_disabled/)
 assert.match(script,/fakeId=randomUUID\(\)/)
 assert.match(script,/assert\.equal\(forwards,0/)
 assert.match(script,/originalMainFailClosedParitySamples/)
 assert.match(script,/fullVisualOrProductionParityVerified:false/)
 assert.match(script,/publicWritesEnabled:false/)
 assert.equal((action.match(/"lib\/actions\/(?:guestlist|sales|platform)\.ts#[A-Za-z]+"/g)||[]).length,24)
})
