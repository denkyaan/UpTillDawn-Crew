// Reuse exact data already created through signed native actions in the same
// disposable run. This helper is strictly read-only; it cannot seed a project,
// look up user data outside the fixture, send anything, or process an invoice.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'

const db='http://127.0.0.1:54321'
const localPostgres='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i

export function readDynamicRouteFixtures(root){
 assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL,db)
 assert.equal(process.env.BOT_SUPABASE_URL,db)
 assert.equal(process.env.BOT_DB_URL,localPostgres)
 const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
 const report=JSON.parse(readFileSync(resolve(root,'test-results/phase-two-three-local-native/report.json'),'utf8'))
 assert.match(sha,/^[a-f0-9]{40}$/)
 assert.equal(report.validatedSha,sha)
 assert.equal(report.runId,process.env.GITHUB_RUN_ID)
 assert.equal(report.runAttempt,process.env.GITHUB_RUN_ATTEMPT)
 assert.equal(report.scope,'disposable-loopback-native-handlers-with-signed-users')
 assert.equal(report.failed,null)
 const prefix='PHASE23-'+sha.slice(0,12)
 const query=`select json_build_object(
   'events',(select json_agg(id) from public.events where name='${prefix} Artist event'),
   'artist',(select json_agg(json_build_object('booking',b.id,'version',v.id))
    from public.admin_artist_bookings b join public.admin_artist_agreement_versions v on v.booking_id=b.id
    where b.artist_name='${prefix} Artist booking' and v.version_number=1),
   'invoices',(select json_agg(id) from public.admin_financial_documents
    where document_number='${prefix} Peppol draft' and status='draft'))`
 const rows=JSON.parse(execFileSync('psql',[localPostgres,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',query],
  {encoding:'utf8',timeout:5000,stdio:['ignore','pipe','pipe']}).trim())
 for(const key of ['events','artist','invoices'])assert.equal(rows[key]?.length,1,'DYNAMIC_FIXTURE_MISSING_'+key.toUpperCase())
 const [event]=rows.events,[{booking,version}]=rows.artist,[invoice]=rows.invoices
 assert.ok([event,booking,version,invoice].every(x=>typeof x==='string'&&uuid.test(x)))
 const artist='/portals/administration/modules/artists/'+booking
 const doc='/portals/administration/modules/invoices/'+invoice
 return {
  head_admin:['/events/'+event+'/command','/portals/administration/modules/events/'+event+'/command'],
  administration:[artist,artist+'/agreement',artist+'/agreement/signing-check/'+version,doc,doc+'/peppol']
 }
}
