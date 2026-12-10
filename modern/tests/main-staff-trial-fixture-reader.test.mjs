import test from 'node:test'
import assert from 'node:assert/strict'
import {makeClosedMainTrialFixtureReader} from '../scripts/main-staff-trial-fixture-reader.mjs'

const sha='a'.repeat(40)
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'denkyaan/UpTillDawn-Crew',GITHUB_REF:'refs/heads/main',
 GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'denkyaan',GITHUB_SHA:sha,GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',
 UPT_MAIN_STAFF_TRIAL_STAGE:'1',MAIN_STAFF_TRIAL_DB_READER:'upt_main_trial_readonly',
 MAIN_STAFF_TRIAL_DB_PASSWORD:'unused-fixture-secret',MAIN_STAFF_TRIAL_DB_ROOT_CERT:'/fixture/ca.crt'}
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0')
const scope={event:id(1),actor:id(2),tokensDesk:id(3),barDesk:id(4),merchDesk:id(5),qaTag:'standalone-staff:123:1:'+sha}
const checks={exact_active_test_event:true,exact_tagged_staff:true,exact_three_desks:true,one_exact_started_fixture_shift:true,
 no_unrelated_event_roles:true,empty_own_ledger:true,no_workflow_inputs:true,signed_transport_still_closed:true}
test('uses fixed Main database, dedicated read-only role and named parameters',async()=>{
 const read=makeClosedMainTrialFixtureReader({env,commit:sha,scope,exec:(command,args,options)=>{
  assert.equal(command,'psql')
  assert.ok(args.includes('--host=db.npbjrtiolqperdgljnhi.supabase.co'))
  assert.ok(args.includes('--dbname=postgres'))
  assert.ok(!args.join(' ').includes(env.MAIN_STAFF_TRIAL_DB_PASSWORD))
  assert.equal(options.env.PGSSLMODE,'verify-full')
  assert.match(options.input,/^BEGIN READ ONLY;/)
  assert.match(options.input,/:'proof_event'::uuid/)
  assert.match(options.input,/;\s*ROLLBACK;\s*$/)
  return JSON.stringify({readOnly:true,checks})
 }})
 const proof=await read()
 assert.deepEqual(proof,{target:'main-standalone',event:scope.event,actor:scope.actor,hostedReadOnly:true,
  isolated:true,zeroReceipts:true,closed:true,ownRegisterOnly:true})
})
test('unverified read roles, malformed identifiers and test tags fail before psql',()=>{
 for(const bad of [{MAIN_STAFF_TRIAL_DB_READER:'postgres'},{MAIN_STAFF_TRIAL_DB_ROOT_CERT:''},{GITHUB_EVENT_NAME:'pull_request'}])
  assert.throws(()=>makeClosedMainTrialFixtureReader({env:{...env,...bad},commit:sha,scope,exec:()=>assert.fail('wrong workflow')}),/CONFIGURATION|RUNNER/)
 for(const bad of [{actor:'not-an-id'},{barDesk:scope.tokensDesk},{qaTag:'standalone-staff:123:1:'+'b'.repeat(40)}])
  assert.throws(()=>makeClosedMainTrialFixtureReader({env,commit:sha,scope:{...scope,...bad},exec:()=>assert.fail('wrong input')}),/INPUT/)
})
test('an active scope or unclear transport result prevents any positive fixture proof',async()=>{
 for(const row of [{readOnly:false,checks},{readOnly:true,checks:{...checks,signed_transport_still_closed:false}},{}]){
  const read=makeClosedMainTrialFixtureReader({env,commit:sha,scope,exec:()=>JSON.stringify(row)})
  await assert.rejects(read(),/RESULT|CHECKS/)
 }
 const broken=makeClosedMainTrialFixtureReader({env,commit:sha,scope,exec:()=>{throw Error('do not surface server output')}})
 await assert.rejects(broken(),/READ_UNCONFIRMED/)
})
