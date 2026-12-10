import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {assertScopedTrialRunner} from './main-staff-trial-cloud.mjs'

const source=readFileSync(new URL('../../scripts/main-staff-trial-fixture-preflight.sql',import.meta.url),'utf8').trim()
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const tag=/^standalone-staff:[0-9]{1,15}:[0-9]{1,4}:[a-f0-9]{40}$/
const reader=/^upt_main_trial_readonly$/
const keys=['exact_active_test_event','exact_tagged_staff','exact_three_desks','one_exact_started_fixture_shift',
 'no_unrelated_event_roles','empty_own_ledger','no_workflow_inputs','signed_transport_still_closed']
const check=(ok,code)=>{if(!ok)throw Error('MAIN_STAFF_TRIAL_FIXTURE_'+code)}

// This runner reads narrowly scoped booleans from Main with an independent
// dedicated read role. It never uses the browser or a general service key.
export function makeClosedMainTrialFixtureReader({env,commit,scope,exec=execFileSync}){
 assertScopedTrialRunner({env,commit})
 const {MAIN_STAFF_TRIAL_DB_READER:user,MAIN_STAFF_TRIAL_DB_PASSWORD:password,MAIN_STAFF_TRIAL_DB_ROOT_CERT:ca}=env
 check(reader.test(user??'')&&typeof password==='string'&&password.length>0&&typeof ca==='string'&&ca.startsWith('/')&&
  !/[\r\n\x00]/.test(ca),'READ_CONFIGURATION')
 const values=[scope.event,scope.actor,scope.tokensDesk,scope.barDesk,scope.merchDesk,scope.qaTag]
 check(values.slice(0,5).every(v=>uuid.test(v??'')&&v!=='00000000-0000-0000-0000-000000000000')&&
  new Set(values.slice(0,5)).size===5&&tag.test(values[5]??'')&&values[5].endsWith(':'+commit),'INPUT')
 const labels=['proof_event','proof_actor','proof_tokens','proof_bar','proof_merch','proof_tag']
 const query=source.replace(/\$(\d+)/g,(_,n)=>":'"+labels[Number(n)-1]+"'").replace(/;\s*$/,'')
 const statement="BEGIN READ ONLY; SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='1s';\n"+
  "SELECT json_build_object('readOnly', current_setting('transaction_read_only')='on', 'checks', q.checks) FROM ("+query+") q;\nROLLBACK;\n"
 return async()=>{
  let audit
  try{
   const output=exec('psql',['-X','--quiet','--tuples-only','--no-align','--set=ON_ERROR_STOP=1',
    '--host=db.npbjrtiolqperdgljnhi.supabase.co','--port=5432','--dbname=postgres',
    ...labels.flatMap((name,i)=>['--set',name+'='+values[i]])],
   {encoding:'utf8',input:statement,timeout:12000,maxBuffer:16000,
    env:{PATH:env.PATH,HOME:env.HOME,PGUSER:user,PGPASSWORD:password,PGSSLMODE:'verify-full',PGSSLROOTCERT:ca,PGCONNECT_TIMEOUT:'5'}})
   audit=JSON.parse(output.trim())
  }catch{check(false,'READ_UNCONFIRMED')}
  check(audit?.readOnly===true&&audit.checks&&Object.keys(audit.checks).length===keys.length,'RESULT')
  check(keys.every(key=>audit.checks[key]===true),'CHECKS')
  return {target:'main-standalone',event:values[0],actor:values[1],hostedReadOnly:true,
   isolated:true,zeroReceipts:true,closed:true,ownRegisterOnly:true}
 }
}
