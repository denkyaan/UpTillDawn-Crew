import test from "node:test"
import assert from "node:assert/strict"
import {readFileSync} from "node:fs"
import {fixtureVerdict,expectedOperations} from "../modern/scripts/qa-fixture-verdict.mjs"
const read=path=>readFileSync(path,"utf8")
test("fixture-only credentials are isolated from read-only QA and ordinary fast CI",()=>{
 const _p=readFileSync('.github/workflows/deploy-main.yml','utf8')
 const _f=readFileSync('.github/workflows/fast-change-validation.yml','utf8')
 const active=_p.split('  qa-published-standalone-main:')[1].split('  validate-trigger:')[0]
 assert.doesNotMatch(active,/SERVICE_ROLE_KEY|SERVICE_KEY|SUPABASE_SECRET_KEY|CLOUDFLARE_API_TOKEN/)
 assert.match(_f,/psql.*|postgresql:\/\/postgres:postgres@127\.0\.0\.1/)
 assert.match(_f,/supabase@2\.117\.0 stop --no-backup/)
})

test("fixture outcome, exact operation evidence and independent cleanup must all match commit, run and attempt",()=>{
 const good={QA_VALIDATED_SHA:"a".repeat(40),GITHUB_RUN_ID:"123",GITHUB_RUN_ATTEMPT:"2",QA_FIXTURE_OUTCOME:"success",QA_FIXTURE_CLEANUP_OUTCOME:"success"}
 const base={validatedSha:good.QA_VALIDATED_SHA,runId:"123",runAttempt:"2",cleaned:true,failed:false,all163ActionsVerified:false,productionReady:false}
 const ops=expectedOperations.map(([id,outcome])=>({id,outcome,name:"verified"}))
 const tx={...base,cleanupOnly:false,positiveActions:8,operations:ops,checks:Array(14).fill("verified")}
 const cleanup={...base,cleanupOnly:true,positiveActions:0,operations:[],checks:["cleanup"]}
 const v=fixtureVerdict(good,tx,cleanup)
 assert.equal(v.positiveFixtureTransactionsVerified,true)
 assert.equal(v.uniquePositiveActionIds,7)
 assert.equal(v.remainingUnverifiedOriginalActionIds,156)
 for(const k of ["QA_FIXTURE_OUTCOME","QA_FIXTURE_CLEANUP_OUTCOME"])
  for(const status of ["failure","cancelled","skipped",undefined])
   assert.equal(fixtureVerdict({...good,[k]:status},tx,cleanup).positiveFixtureTransactionsVerified,false)
 for(const bad of [{...tx,runAttempt:"1"},{...tx,validatedSha:"b".repeat(40)},{...tx,operations:ops.slice(1)},{...tx,operations:ops.map((x,i)=>i===0?{...x,id:"wrong"}:x)},{...tx,failed:true},null])
  assert.equal(fixtureVerdict(good,bad,cleanup).positiveFixtureTransactionsVerified,false)
 assert.equal(fixtureVerdict(good,tx,{...cleanup,runId:"124"}).positiveFixtureTransactionsVerified,false)
 assert.equal(fixtureVerdict(good,tx,null).positiveFixtureTransactionsVerified,false)
 assert.equal(fixtureVerdict(good,tx,{...cleanup,cleaned:false}).positiveFixtureTransactionsVerified,false)
 assert.equal(fixtureVerdict({...good,QA_VALIDATED_SHA:"invalid"},tx,cleanup).positiveFixtureTransactionsVerified,false)
 assert.equal(v.businessWriteParityVerified,false)
 assert.equal(v.verifiedActionIds.length,new Set(v.verifiedActionIds).size)
 assert.equal(v.uniquePositiveActionIds+v.remainingUnverifiedOriginalActionIds,163)
 assert.equal(v.productionReady,false)
})
test("anonymous login waits for hydration and actual input state; screenshots remain exact",()=>{
 const script=read("modern/tests/login-parity-qa.mjs")
 assert.ok(script.includes('form[data-login-hydrated="true"]'))
 assert.ok(script.includes("await locator.tap()"))
 assert.ok(script.includes('await waitAttr(page,passwordSelector,"type"'))
 assert.ok(script.includes("legacy.pixels.equals(modern.pixels)"))
 assert.ok(script.includes("pixelTolerance:0"))
 assert.ok(script.includes("comparisons!==48||interactionComparisons!==160"))
 assert.ok(script.includes("await current?.page.close()"))
})


test("native fixture cleanup removes only its exact owned booking audit before the RESTRICT parent",()=>{
 const source=read("modern/tests/qa-native-fixture-transactions.mjs")
 assert.ok(source.includes("booking.created_by!==office.id"))
 assert.ok(source.includes('eq("event_id",event.id).eq("artist_name",bookingName)'))
 assert.ok(source.includes("CLEANUP_UNEXPECTED_COMMUNICATIONS"))
 assert.ok(source.includes("row.actor_id!==office.id"))
 assert.ok(source.includes('eq("booking_id",booking.id).eq("actor_id",office.id).eq("previous_length",0)'))
 assert.ok(source.indexOf('from("admin_artist_booking_note_audit").delete()')<source.indexOf('from("admin_artist_bookings").delete()'))
 assert.ok(source.includes("CLEANUP_NOTE_AUDIT_RESIDUAL"))
 assert.ok(source.includes("CLEANUP_BOOKING_RESIDUAL"))
 assert.ok(source.includes("await removeFixtureBooking(event)"))
 assert.ok(source.includes("CLEANUP_UNCLASSIFIED"))
})
