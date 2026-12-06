import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {requiredPreflightChecks} from '../modern/tests/required-preflight-checks.mjs'

const project='eakoavcieossazqzplke'
const reader='upt_production_preflight'
const declarations=new URL('./production-preflight-readonly.sql',import.meta.url)
const guard=`SELECT 'ROLE_GUARD', current_user = 'upt_production_preflight' AND
  current_setting('transaction_read_only') = 'on' AND EXISTS (
   SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname=current_user AND r.rolcanlogin
    AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid)
  );`


export function productionPreflightConnection(connection){
 // Only the project-bound role with limited metadata reads can be used.
 // Never inherit connection inputs, options or credentials from the host.
 let url
 try{url=new URL(connection)}catch{throw Error('Missing or invalid production preflight connection')}
 const direct=url.hostname==='db.'+project+'.supabase.co'
 const pooler=/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname)
 const user=direct?reader:reader+'.'+project
 if(url.protocol!=='postgresql:'||(!direct&&!pooler)||url.pathname!=='/postgres'||
    url.search||url.hash||decodeURIComponent(url.username)!==user||
    !url.password||(url.port!==''&&url.port!=='5432'))throw Error('Production preflight must use the dedicated role on the pinned database')
 return {PGHOST:url.hostname,PGPORT:'5432',PGDATABASE:'postgres',PGUSER:user,PGPASSWORD:decodeURIComponent(url.password),
  PGSSLMODE:'verify-full',PGSSLROOTCERT:'system',PGCONNECT_TIMEOUT:'12',
  PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=20000 -c lock_timeout=5000'}
}

export function productionLivePreflight({connection,release,execute=execFileSync,sql=readFileSync(declarations,'utf8')}){
 if(!/^[a-f0-9]{40}$/.test(release??''))throw Error('Production preflight requires exact release SHA')
 const env=productionPreflightConnection(connection)
 let result
 try{
  result=execute('psql',['-X','--no-password','-qAt','-F','|','-v','ON_ERROR_STOP=1'],{
   input:'BEGIN READ ONLY;\n'+guard+'\n'+sql+'\nROLLBACK;\n',timeout:45_000,maxBuffer:512_000,encoding:'utf8',
   env:{...env,PATH:process.env.PATH??'/usr/bin:/bin',LC_ALL:'C'},stdio:['pipe','pipe','pipe'],
  })
 }catch{
  // Do not surface transport stderr, it may contain connection details.
  throw Error('Production preflight query did not complete successfully')
 }
 if(typeof result!=='string')throw Error('Malformed Production preflight result')
 const [guardResult,...rows]=result.trim().split(/\r?\n/)
 if(guardResult!=='ROLE_GUARD|t')throw Error('Production preflight database role is not read-only and isolated')
 if(rows.some(line=>!/^[a-z0-9_]+\|(?:t\|t\|PASS|t\|f\|BLOCK RELEASE|f\|t\|PASS|f\|f\|REVIEW ALIGNMENT)$/.test(line)))throw Error('Malformed Production preflight result')
 const {required}=requiredPreflightChecks(sql,rows.join('\n'))
 if(required.length<38)throw Error('Production preflight omits required contracts')
 return {release,required:required.length,passed:required.length,preflightSha256:createHash('sha256').update(sql).digest('hex')}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const result=productionLivePreflight({connection:process.env.PRODUCTION_PREFLIGHT_DATABASE_URL,release:process.env.RELEASE_SHA})
  console.log('PRODUCTION_LIVE_PREFLIGHT '+JSON.stringify(result))
 }catch(error){console.error(error.message);process.exitCode=1}
}
