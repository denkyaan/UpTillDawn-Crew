import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'

const {PGlite}=await import(pathToFileURL(process.argv[2]).href)
const db=new PGlite()
const migrate=await readFile(new URL('../supabase/migrations/20261205084500_record_role_watcher_successful_checks.sql',import.meta.url),'utf8')
const check=key=>db.query('select upt_private.check_role_operational_automation($1) n',[key]).then(r=>r.rows[0].n)
async function all(){
 return (await db.query('select automation_key,enabled,(last_run_at is not null) checked from public.automation_rules order by automation_key')).rows
}
try{
 await db.exec(`
 create role anon;create role authenticated;create schema upt_private;create schema cron;
 grant usage on schema upt_private to authenticated,anon;
 create table public.automation_rules(automation_key text primary key,enabled boolean,last_run_at timestamptz);
 insert into public.automation_rules values
   ('staff_ops_watch',true,null),('responsible_ops_watch',true,null),('unrelated',true,null);
 create table cron.job(jobid bigint primary key,jobname text,database text,schedule text,command text,active boolean);
 insert into cron.job values
   (1,'uptilldawn-staff-ops',current_database(),'2-59/5 * * * *','select upt_private.refresh_staff_operational_automations();',true),
   (2,'uptilldawn-responsible-ops',current_database(),'1-59/5 * * * *','select upt_private.refresh_responsible_operational_automations()',false),
   (3,'uptilldawn-staff-ops','otherdb','*/5 * * * *','select upt_private.refresh_staff_operational_automations()',true);
 create function cron.alter_job(job_id bigint,command text)
 returns void language sql as $f$update cron.job j set command=$2 where j.jobid=$1$f$;
 create function upt_private.automation_enabled(k text,b boolean) returns boolean language sql stable as $f$
  select coalesce((select enabled from public.automation_rules where automation_key=k),b)
 $f$;
 create function upt_private.refresh_staff_operational_automations()
 returns integer language sql stable as $f$select 0$f$;
 create function upt_private.refresh_responsible_operational_automations()
 returns integer language plpgsql as $f$begin raise exception 'isolated watcher failure'; end$f$;
 `)
 await db.exec(migrate);await db.exec(migrate)
 const config=(await db.query('select jobid::int,command,schedule,active from cron.job order by jobid')).rows
 assert.deepEqual(config,[
  {jobid:1,command:"select upt_private.check_role_operational_automation('staff_ops_watch')",schedule:'2-59/5 * * * *',active:true},
  {jobid:2,command:"select upt_private.check_role_operational_automation('responsible_ops_watch')",schedule:'1-59/5 * * * *',active:false},
  {jobid:3,command:'select upt_private.refresh_staff_operational_automations()',schedule:'*/5 * * * *',active:true},
 ])
 assert.equal(await check('staff_ops_watch'),0)
 await assert.rejects(check('responsible_ops_watch'),/isolated watcher failure/)
 await assert.rejects(check('unrelated'),{code:'22023'})
 assert.deepEqual(await all(),[
  {automation_key:'responsible_ops_watch',enabled:true,checked:false},
  {automation_key:'staff_ops_watch',enabled:true,checked:true},
  {automation_key:'unrelated',enabled:true,checked:false},
 ])
 await db.exec("update public.automation_rules set enabled=false where automation_key='responsible_ops_watch'")
 assert.equal(await check('responsible_ops_watch'),0)
 assert.equal((await all())[0].checked,false)
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role)
  await assert.rejects(check('staff_ops_watch'),{code:'42501'})
  await db.exec('reset role')
 }
 console.log('Role watcher health: zero-delivery success advances its own check timestamp, failure and disabled remain untouched; cron cadence/active/other-project preserved, no duplicates or client permissions.')
}finally{await db.close()}
